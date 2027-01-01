/* التحقق من Blueprint v2: يقبل مخرجات النموذج (أو v1 القديمة) ويُنتج مخططاً متوافقاً مع blueprintToDocument الحالي + حقول v2 المنقّاة، وتقرير بكل ما أُسقط/قُصّ/رُفض.
   مبادئ: لا HTML ولا URL من النموذج (الروابط تُبنى من cta.target)، بيانات الاتصال من العميل فقط، مراجع الحقائق تُكشف وتُنقّى، الصور وصف فقط (حالتها pending، توليدها لاحق). */
import { CoreError } from "../errors.mjs";
import { cleanColor, cleanHref } from "../schema.mjs";
import { plain, slugOf, cleanContact } from "../blueprint.mjs";
import { isObj, has } from "./util.mjs";
import { DEFAULT_MANIFEST } from "./manifest.mjs";
import { scanFactRefs } from "./facts.mjs";
import { validateImageBrief } from "./image-brief.mjs";

const WHERE = /^pages\[\d{1,2}\](?:\.sections\[\d{1,2}\])?$/;
const pageHref = (slug) => (slug === "index" ? "/" : `/${slug}/`);

export function validateBlueprintV2(raw, { manifest = DEFAULT_MANIFEST, contact = null, availableFacts = null } = {}) {
  if (!isObj(raw)) throw new CoreError("bad_blueprint", "مخرجات الذكاء ليست مخططاً صالحاً");
  const M = manifest, L = M.limits, allowedFacts = availableFacts || M.factKeys;
  const report = { truncated: { pages: 0, sections: 0, items: 0 }, droppedSections: 0, kindFallbacks: 0, urlsIgnored: 0, modelContactIgnored: false, factRefs: [], unknownFactRefs: 0, ctaFallbacks: [], imageSlots: [], imageBriefsRejected: [], imageBriefsDropped: 0, suggestedSections: 0, suggestedItems: 0, designFallback: false, imagesRequireDisclosure: 0 };
  const fact = (s) => { const r = scanFactRefs(s, allowedFacts); report.factRefs.push(...r.refs); report.unknownFactRefs += r.unknown.length; return r.text; };
  const txt = (v, n) => fact(plain(v, n));

  const trusted = cleanContact(contact);
  if (isObj(raw.site?.contact)) report.modelContactIgnored = true;
  const site = { name: plain(raw.site?.name, 80), tagline: txt(raw.site?.tagline, 160), lang: M.langs.includes(raw.site?.lang) ? raw.site.lang : "ar", contact: trusted };

  const preset = typeof raw.design?.preset === "string" && has(M.presets, raw.design.preset) ? raw.design.preset : null;
  const base = M.presets[preset || "calm"], dc = isObj(raw.design?.colors) ? raw.design.colors : {}, tc = isObj(raw.theme) ? raw.theme : {};
  if (raw.design?.preset && !preset) report.designFallback = true;
  const colors = { primary: cleanColor(dc.primary) || cleanColor(tc.primary) || base.primary, accent: cleanColor(dc.accent) || cleanColor(tc.accent) || base.accent, dark: cleanColor(dc.dark) || cleanColor(tc.dark) || base.dark };

  const rawPages = Array.isArray(raw.pages) ? raw.pages : []; report.truncated.pages = Math.max(0, rawPages.length - L.pages);
  const used = new Set(); let n = 0;
  const slugs = rawPages.slice(0, L.pages).map((p, i) => { let s = i === 0 ? "index" : slugOf(p?.slug || p?.title, "page-" + i); while (used.has(s)) s += "-" + (++n); used.add(s); return s; });

  const ctaHref = (target, where) => {
    const t = String(target ?? "").trim(); let c = "";
    if (t === "contact") c = "#contact";
    else if (t === "tel" && trusted.phone) c = "tel:" + trusted.phone;
    else if (t === "whatsapp" && trusted.whatsapp) c = "https://wa.me/" + trusted.whatsapp.replace(/\D/g, "");
    else if (/^page:/.test(t) && slugs.includes(t.slice(5))) c = pageHref(t.slice(5));
    const ok = c ? cleanHref(c) : "";
    if (!ok) { report.ctaFallbacks.push({ where, target: t.slice(0, 40) }); return "#contact"; }
    return ok;
  };

  const pages = [];
  rawPages.slice(0, L.pages).forEach((p, pi) => {
    const rs = Array.isArray(p?.sections) ? p.sections : []; report.truncated.sections += Math.max(0, rs.length - L.sections);
    const sections = [];
    rs.slice(0, L.sections).forEach((s) => {
      if (!isObj(s)) { report.droppedSections++; return; }
      const where = `pages[${pi}].sections[${sections.length}]`;
      let kind = String(s.kind ?? ""); if (!M.offeredKinds.includes(kind)) { report.kindFallbacks++; kind = "text"; }
      const rawItems = Array.isArray(s.items) ? s.items : []; report.truncated.items += Math.max(0, rawItems.length - L.items);
      const items = rawItems.slice(0, L.items).map((i) => {
        if (typeof i === "string") return { title: txt(i, 80), text: "", meta: "" };
        const it = { title: txt(i?.title ?? i?.q, 80), text: txt(i?.text ?? i?.a, 240), meta: txt(i?.meta, 40), icon: [...String(i?.icon ?? "")].slice(0, 2).join("").replace(/[<>&"'`]/g, "") };
        if (i?.suggested === true) { it.suggested = true; report.suggestedItems++; }
        return it;
      }).filter((i) => i.title || i.text);
      if (s.href || s.url || s.cta?.href || s.cta?.url || s.image?.src || s.image?.url) report.urlsIgnored++;
      const cta = isObj(s.cta) && plain(s.cta.label, 40) ? { label: txt(s.cta.label, 40), href: ctaHref(s.cta.target, where) } : null;
      const sec = { kind, heading: txt(s.heading, L.head), text: txt(s.text, L.text), items, cta, image: null };
      if (s.suggested === true) { sec.suggested = true; report.suggestedSections++; }
      if (s.imageBrief !== undefined && s.imageBrief !== null) {
        if (!M.sectionKinds[kind].image) report.imageBriefsDropped++;
        else if (report.imageSlots.length >= M.imagePolicy.maxPerSite) report.imageBriefsRejected.push({ where, reason: "over_limit" });
        else { const r = validateImageBrief(s.imageBrief); if (!r.ok) report.imageBriefsRejected.push({ where, reason: r.reason }); else { sec.imageBrief = r.brief; report.imageSlots.push({ slot: where, page: slugs[pi], state: "pending", brief: r.brief }); report.imagesRequireDisclosure++; } }
      }
      sections.push(sec);
    });
    if (sections.length) pages.push({ slug: slugs[pi], title: plain(p?.title, 120) || site.name, desc: txt(p?.purpose ?? p?.desc, 200), sections });
  });
  if (!site.name || !pages.length) throw new CoreError("bad_blueprint", "المخطط بلا اسم أو بلا صفحات صالحة");

  const st = isObj(raw.strategy) ? raw.strategy : null;
  const strategy = st ? { siteType: M.siteTypes.includes(st.siteType) ? st.siteType : null, goals: (Array.isArray(st.goals) ? st.goals : []).slice(0, 3).map((g) => plain(g, 80)).filter(Boolean), tone: plain(st.tone, 40), rationale: plain(st.rationale, 400) } : null;
  const suggestions = (Array.isArray(raw.suggestions) ? raw.suggestions : []).slice(0, 10).map((x) => ({ where: WHERE.test(String(x?.where ?? "")) ? x.where : "", text: txt(x?.text, 200), reason: txt(x?.reason, 160) })).filter((x) => x.text);
  report.factRefs = [...new Set(report.factRefs)];
  return { blueprint: { site, theme: colors, pages, design: { preset, colors }, strategy, suggestions }, report };
}
