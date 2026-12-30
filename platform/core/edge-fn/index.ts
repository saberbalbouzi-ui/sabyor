// @ts-nocheck
/* SABYOR Web — دالة Edge «web»: حفظ مستند الموقع ونشره بلا خادم دائم. تُولَّد حزمتها من build.py (لا تُنشَر يدوياً).
   تعيد استعمال محرّك Core نفسه (siteengine) حرفياً؛ ما يخصّ هذه الدالة فقط: المصادقة، مخزن الحالة (جدول web_projects بتزامن متفائل)،
   مخزن الوسائط (حاوية web-media الخاصة)، والنشر إلى الحافة (حاوية sites + دوال المؤشر core_edge_*) بدل ZIP والطابور. */
import { Buffer } from "node:buffer";
globalThis.Buffer ||= Buffer;
import { createHash } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { supabaseAiProvider } from "./src/siteengine/llm-supabase.mjs";
import { createSiteEngine } from "./src/siteengine/engine.mjs";
import { createSiteRoutes } from "./src/siteengine/routes.mjs";
import { CoreError } from "./src/errors.mjs";
import { supabaseStorage, memoryStorage } from "./src/storage.mjs";
import { createEdgePublisher, supabasePointer } from "./src/edge.mjs";
import { mimeOf, SITE_RE } from "./src/hosting.mjs";
import { createWordPressRoutes } from "./src/wordpress/routes.mjs";
import { STATUS_BY_CODE } from "./src/status.mjs";
import { createDomains } from "./src/domains.mjs";
import { createDohResolver } from "./src/doh.mjs";
import { cloudflareSslProvider } from "./src/adapters/cloudflare-ssl.mjs";

const SB = Deno.env.get("SUPABASE_URL"), KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), ANON = Deno.env.get("SUPABASE_ANON_KEY");
const PLATFORM_DOMAIN = Deno.env.get("PLATFORM_DOMAIN") || "sabyor.com";
const WEB_STATUS = { no_site_available: 409, site_unavailable: 409, rev_conflict: 409, path_not_supported: 422, url_import_disabled: 501, domain_unknown: 404, domain_limit: 409, domain_site_conflict: 409, claim_expired: 410, domain_claims_full: 429 };
const COL = "sitedocs", PUBLISH_PER_HOUR = 20, MAX_BODY = 8 * 1024 * 1024, MAX_WP_BODY = 20 * 1024 * 1024;
const enc = new TextEncoder(), sha = (u8) => createHash("sha256").update(u8).digest("hex");
const need = (c, code, m, extra) => { if (!c) throw new CoreError(code, m, extra); };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, apikey, x-client-info", "access-control-allow-methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS", "access-control-max-age": "600" };
const out = (status, json) => new Response(JSON.stringify(json), { status, headers: { ...CORS, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

/* ───── PostgREST بمفتاح الخدمة (الكتابة هنا فقط؛ لا وصول مباشر للعميل) ───── */
const RH = { apikey: KEY, Authorization: "Bearer " + KEY, "content-type": "application/json" };
async function rest(method, path, body, prefer) {
  const r = await fetch(`${SB}/rest/v1/${path}`, { method, headers: prefer ? { ...RH, Prefer: prefer } : RH, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (_) { /* */ }
  if (!r.ok) throw new CoreError("storage_error", "فشل الوصول إلى قاعدة البيانات", { status: r.status, pg: String(j?.code || "") });
  return j;
}
const rpc = (fn, args) => rest("POST", `rpc/${fn}`, args);

/* ───── المصادقة: رمز الجلسة يُتحقَّق منه عند GoTrue نفسه (لا ثقة بمحتوى الرمز) ───── */
async function whoIs(req) {
  const m = /^Bearer ([A-Za-z0-9._-]+)$/.exec(req.headers.get("authorization") || ""); if (!m) return null;
  const r = await fetch(`${SB}/auth/v1/user`, { headers: { apikey: ANON, Authorization: "Bearer " + m[1] } }); if (!r.ok) return null;
  const u = await r.json(); if (!u?.id || !u.email_confirmed_at) return null; return { sub: u.id, token: m[1] };
}

/* ───── مخزن الحالة: web_projects.rec مع تزامن متفائل (ver) عبر كل الأيزولات ───── */
const WPNS = "wpimports", WPB = "web-imports", DOMNS = "domains", MAX_DOMAINS = 3;
const state = {
  async get(col, id) {
    if (col === DOMNS) { const rows = await rest("GET", `web_domains?key=eq.${encodeURIComponent(id)}&select=rec`); return rows?.[0]?.rec || null; }
    if (col === WPNS) { const rows = await rest("GET", `web_wp_imports?id=eq.${encodeURIComponent(id)}&select=rec`); return rows?.[0]?.rec || null; }
    need(col === COL, "internal", "مجموعة غير مدعومة");
    const rows = await rest("GET", `web_projects?id=eq.${encodeURIComponent(id)}&select=rec,ver`); const row = rows?.[0]; if (!row || !row.rec) return null;
    Object.defineProperty(row.rec, "__ver", { value: row.ver, enumerable: false, writable: true }); return row.rec;
  },
  async put(col, id, r) {
    if (col === DOMNS) { await rest("POST", "web_domains?on_conflict=key", { key: id, host: r.host, project: r.project, owner: r.owner, rec: r, updated_at: new Date().toISOString() }, "resolution=merge-duplicates,return=minimal"); return; }
    if (col === WPNS) { await rest("POST", "web_wp_imports?on_conflict=id", { id, project: r.project, owner: r.owner, rec: r }, "resolution=merge-duplicates,return=minimal"); return; }
    need(col === COL, "internal", "مجموعة غير مدعومة"); let ver = r.__ver;
    if (ver === undefined) { const rows = await rest("GET", `web_projects?id=eq.${encodeURIComponent(id)}&select=ver`); need(rows?.[0], "not_found", "غير موجود"); ver = rows[0].ver; }
    const rows = await rest("PATCH", `web_projects?id=eq.${encodeURIComponent(id)}&ver=eq.${ver}`, { rec: r, ver: ver + 1, updated_at: new Date().toISOString() }, "return=representation");
    need(rows?.length === 1, "rev_conflict", "عُدّل الموقع من جلسة أخرى أثناء الحفظ؛ أعد التحميل", { current: null, base: null });
    Object.defineProperty(r, "__ver", { value: ver + 1, enumerable: false, writable: true });
  },
  async list(col, prefix) { if (col === DOMNS) { const rows = await rest("GET", `web_domains?select=key,rec${prefix ? "&key=like." + encodeURIComponent(prefix) + "*" : ""}&limit=1000`); return rows.map((x) => ({ key: x.key, value: x.rec })); } need(col === WPNS, "internal", "مجموعة غير مدعومة"); const project = String(prefix).replace(/:$/, ""); const rows = await rest("GET", `web_wp_imports?project=eq.${encodeURIComponent(project)}&select=rec&order=created_at.desc&limit=50`); return rows.map((x) => ({ value: x.rec })); },
  async delete(col, id) { if (col === DOMNS) { await rest("DELETE", `web_domains?key=eq.${encodeURIComponent(id)}`); return; } if (col === WPNS) { await rest("DELETE", `web_wp_imports?id=eq.${encodeURIComponent(id)}`); return; } need(col === COL, "internal", "مجموعة غير مدعومة"); await rest("PATCH", `web_projects?id=eq.${encodeURIComponent(id)}`, { rec: null, ver: 0 }); },
};
const importStore = () => supabaseStorage({ url: SB, key: KEY, bucket: WPB, guarded: false });
const mediaStore = () => supabaseStorage({ url: SB, key: KEY, bucket: "web-media", guarded: false });
const edgeStore = () => supabaseStorage({ url: SB, key: KEY, bucket: "sites" });

/* ───── النشر إلى الحافة: يعيد استعمال ناشر Core نفسه؛ مخزن المضيف هنا ذاكرة مؤقتة لهذا الطلب فقط ───── */
async function siteHost(project) {
  const rows = await rest("GET", `web_projects?id=eq.${encodeURIComponent(project)}&select=site_id`);
  const s = await rest("GET", `saas_sites?id=eq.${rows[0].site_id}&select=sub,customer_id`); const site = s?.[0]; need(site, "not_found", "غير موجود");
  let label = site.sub; if (!label) { const c = await rest("GET", `saas_customers?id=eq.${site.customer_id}&select=handle`); label = c?.[0]?.handle; }
  return label ? `${label}.${PLATFORM_DOMAIN}` : null;
}
async function publishFiles({ project, rev, files }) {
  const r = await state.get(COL, project); const hour = Date.now() - 3600_000;
  need((r?.publishes || []).filter((p) => p.at > hour).length < PUBLISH_PER_HOUR, "rate_limited", "تجاوزتَ حدّ النشر في الساعة؛ حاول لاحقاً");
  const keep = [...files].filter(([p]) => !p.split("/").some((s) => s.startsWith("."))).sort(([a], [b]) => (a < b ? -1 : 1));
  need(keep.some(([p]) => p === "index.html"), "no_index", "لا index.html في المخرجات");
  /* تخزين Supabase يرفض مفاتيح غير ASCII (InvalidKey، مُقاس) ⇒ رفض صريح بدل storage_error عام: روابط عربية/مشكّلة تحتاج مسار تخزين مُرمَّز (قرار مؤجَّل) */
  const nonAscii = keep.map(([p]) => p).filter((p) => /[^\x20-\x7e]/.test(p)); need(!nonAscii.length, "path_not_supported", "روابط الموقع تحوي أحرفاً غير لاتينية (مثل العربية) ولا يدعمها التخزين الحالي؛ غيّر الرابط الدائم للصفحات إلى لاتيني ثم أعد التصدير", { paths: nonAscii.slice(0, 10), total: nonAscii.length });
  const listing = keep.map(([p, u]) => ({ path: p, size: u.length, sha256: sha(u), type: mimeOf(p) }));
  const treeHash = sha(enc.encode(listing.map((l) => l.path + ":" + l.sha256).join("\n")));
  const pointer = supabasePointer({ url: SB, key: KEY }), cur = await pointer.get(project);
  const url = await siteHost(project).then((h) => (h ? `https://${h}/` : null));
  if (cur) { const m = await edgeStore().get(`${project}/v/${cur.version}/.deploy.json`); if (m && JSON.parse(new TextDecoder().decode(m.bytes)).treeHash === treeHash) return { version: cur.version, jobId: "j" + cur.version, url, deduped: true }; }
  const version = "v" + Date.now().toString(36) + "-" + treeHash.slice(0, 8), stage = memoryStorage();
  for (const [p, u8] of keep) await stage.put(`${project}/.v/${version}/${p}`, u8, { contentType: mimeOf(p) });
  await stage.put(`${project}/.v/${version}/.deploy.json`, enc.encode(JSON.stringify({ version, createdAt: Date.now(), treeHash, spa: false, files: listing, framework: null, manifestSha: null })), { contentType: "application/json" });
  const pub = createEdgePublisher({ storage: stage, edge: edgeStore(), pointer, keep: 5 });
  const res = await pub.publish(project, version, { actor: "web" });
  return { version, jobId: "j" + version, url, seq: res.seq };
}

/* «من الوصف»: ذكاء حقيقي عبر دالة site-ai (Gemini) بجلسة المستخدم نفسها. الرمز يُحمَل لكل طلب في AsyncLocalStorage (لا حالة مشتركة بين مستخدمين)، ومزوّد جديد لكل استدعاء فسقوف الميزانية لكل طلب لا لكل أيزولت.
   لا رجوع صامت إلى المولّد المحلي: الفشل يُظهَر للمستخدم (ai_failed/rate_limited…) ولا يُنشأ موقع بنص مولَّد غير ذكي. القوالب واليدوي لا يستعملان المزوّد. */
const aiCtx = new AsyncLocalStorage();
const llm = { id: "gemini-site-ai", generateSite: (o) => supabaseAiProvider({ url: SB, getToken: async () => aiCtx.getStore(), maxCalls: 2, maxTokens: 20000 }).generateSite(o), generateSection: (o) => supabaseAiProvider({ url: SB, getToken: async () => aiCtx.getStore(), maxCalls: 2, maxTokens: 20000 }).generateSection(o) };
const engine = createSiteEngine({ state, storage: mediaStore(), jobs: null, publishFiles, llm, mediaReady: false });
const siteRoutes = createSiteRoutes({ engine, limits: { genPerMin: 20, publishPerMin: 20, mediaPerMin: 120 } });
/* ───── النطاقات المخصصة (المرحلة B): ملكية بـTXT (DoH) + آلة حالات Core. لا مزوّد استضافة بعد ⇒ تبقى verified ولا يُخدَم شيء (C). ───── */
const DOMAIN_TARGET = "origin." + PLATFORM_DOMAIN, DOMAIN_SECRET = createHash("sha256").update("web-domain-claims|" + KEY).digest("hex");   // مشتق من مفتاح الخدمة: لا سرّ جديد، ولا يظهر للعميل؛ تدويره يُبطل مطالبات pending فقط
/* مزوّد الشهادات (Cloudflare for SaaS): معطَّل ما لم يُضبط DOMAINS_SERVING=1 (يلزمه أيضاً CF_API_TOKEN وCF_ZONE_ID). معطَّلاً تبقى النطاقات «verified» ولا يُخدَم شيء. */
const SERVING = Deno.env.get("DOMAINS_SERVING") === "1";
let cfProv = null; try { const t = Deno.env.get("CF_API_TOKEN"), z = Deno.env.get("CF_ZONE_ID"); if (t && z) cfProv = cloudflareSslProvider({ token: t, zoneId: z }); } catch (_) { cfProv = null; }
const sslProvider = SERVING ? cfProv : null, SERVING_ON = !!sslProvider;
const NEXT_B = SERVING_ON ? { pending_dns: "أضف سجل TXT المطلوب عند مزوّد DNS لنطاقك ثم اضغط تحقق", verified: "أُثبتت الملكية؛ جارٍ طلب الشهادة", ssl_pending: "أضف سجل CNAME إلى origin.sabyor.com ثم انتظر إصدار الشهادة (دقائق)", active: "يعمل", failed: "تعذّر التفعيل؛ تحقق من سجلات DNS ثم أعد المحاولة أو احذف النطاق وأضفه من جديد" } : { pending_dns: "أضف سجل TXT المطلوب عند مزوّد DNS لنطاقك ثم اضغط تحقق", verified: "أُثبتت ملكية النطاق. تفعيل النطاق على المنصة غير متاح بعد؛ سنُعلمك عند توفره", failed: "تعذّر التفعيل؛ أعد المحاولة أو احذف النطاق وأضفه من جديد" };
const domainsFor = (resolver, owner, project) => createDomains({ beforeVerified: (host) => syncSite(project, host, "verified"), state: { ...state, put: (c, i, r) => state.put(c, i, { ...r, owner }) }, resolver, sslProvider, requireCname: false, secret: DOMAIN_SECRET, platformDomain: PLATFORM_DOMAIN, cnameTarget: DOMAIN_TARGET });
const syncSite = async (project, host, st) => { const r = await rpc("web_domain_sync", { p_project: project, p_host: host, p_state: st }); if (!r?.ok) { if (r?.error === "domain_taken") throw new CoreError("domain_conflict", "النطاق مربوط بموقع آخر"); if (r?.error === "site_has_other_domain") throw new CoreError("domain_site_conflict", "لهذا الموقع نطاق مخصص آخر؛ احذفه أولاً"); throw new CoreError("bad_domain", "نطاق غير صالح"); } };
async function handleDomains({ method, id, who, seg, body }) {
  const resolver = createDohResolver(), dom = domainsFor(resolver, who.sub, id), host = seg[4] ? decodeURIComponent(seg[4]) : null, act = seg[5] || null;
  const cnameOf = (host) => ({ name: host, target: DOMAIN_TARGET, note: SERVING_ON ? "مطلوب لتفعيل الموقع. للنطاق الجذر (apex) استعمل www أو راجع الوثائق" : "اختياري الآن؛ يلزم عند تفعيل الاستضافة. للنطاق الجذر (apex) استعمل www أو راجع الوثائق" });
  // الواجهة تحتاج سجل CNAME في حالات verified/ssl_pending/failed أيضاً (لا TXT فيها)، لا في pending_dns فقط
  const view = async (h, extra = {}) => { const d = await dom.diagnose(id, h); return { host: d.host, status: d.status, reason: d.reason, next: NEXT_B[d.status] || d.next, ...(d.dns ? { dns: { txt: d.dns.txt, cname: cnameOf(d.host) } } : (d.status === "verified" || d.status === "ssl_pending" || d.status === "failed" ? { dns: { cname: cnameOf(d.host) } } : {})), ...(d.sslNotAfter ? { sslNotAfter: d.sslNotAfter } : {}), servingEnabled: SERVING_ON, ...extra }; };
  const refresh = async (h) => { const d = await dom.diagnose(id, h).catch(() => null); if (d?.status !== "ssl_pending") return; const r = await dom.refreshSsl(id, h); if (r.status === "active" || r.status === "failed") await syncSite(id, d.host, r.status); };
  if (!host) {
    if (method === "GET") { const ph = await siteHost(id), list = await dom.list(id); return out(200, { domains: [...(ph ? [{ host: ph, type: "platform", status: "active" }] : []), ...list.map((d) => ({ host: d.host, type: "custom", status: d.status, reason: d.reason || null }))], servingEnabled: SERVING_ON }); }
    if (method === "POST") {
      rate(who.sub, "dom-add", 10); let b = null; try { b = JSON.parse(new TextDecoder().decode(body)); } catch (_) { /* */ } need(b && typeof b.host === "string", "bad_request", "host مطلوب");
      const mine = (await dom.list(id)); need(mine.length < MAX_DOMAINS || mine.some((d) => d.host === String(b.host).trim().toLowerCase()), "domain_limit", `الحد الأقصى ${MAX_DOMAINS} نطاقات لكل موقع`);
      const r = await dom.addCustom(id, b.host); return out(201, await view(r.host));
    }
    return out(405, { error: { code: "method_not_allowed", message: "طريقة غير مسموحة" } });
  }
  if (host === "_provider" && method === "GET") { rate(who.sub, "dom-provider", 6); const pr = cfProv ? await cfProv.probe() : { reachable: false, reason: "not_configured" }; return out(200, { configured: !!cfProv, serving: SERVING_ON, ...pr }); }   // فحص قراءة فقط: لا قيم سرّية ولا بيانات حساب
  if (!act && method === "GET") { await refresh(host); return out(200, await view(host)); }
  if (!act && method === "DELETE") { const h = (await dom.diagnose(id, host).catch(() => null))?.host || host; const r = await dom.remove(id, host); if (r.removed) await syncSite(id, h, "removed"); return out(200, { removed: r.removed }); }
  if (act === "verify" && method === "POST") {
    rate(who.sub, "dom-verify", 12); const v = await dom.verify(id, host);
    if (v.status === "ssl_pending" || v.status === "active") await syncSite(id, v.host, v.status);   // «verified» يُزامَن داخل beforeVerified قبل رفع المالك
    if (v.status === "ssl_pending") await refresh(v.host);
    return out(200, await view(v.host, { ...(resolver.failed && v.status === "pending_dns" ? { lookupFailed: true, next: "تعذّر الاستعلام عن DNS الآن؛ أعد المحاولة بعد قليل" } : {}), ...(v.missing ? { missing: v.missing } : {}) }));
  }
  return out(404, { error: { code: "not_found", message: "غير موجود" } });
}
const wpRoutes = createWordPressRoutes({ state, storage: importStore(), jobs: null, fetcher: null, publishFiles, limits: { maxUploadBytes: 20 * 1024 * 1024 } });   // استيراد الرابط معطَّل على Edge (يحتاج حماية SSRF بتثبيت DNS)
const buckets = new Map();
const rate = (owner, key, per) => { const k = owner + ":" + key, t = Math.floor(Date.now() / 60000), b = buckets.get(k); if (!b || b.t !== t) buckets.set(k, { t, n: 1 }); else { b.n++; need(b.n <= per, "rate_limited", "طلبات كثيرة؛ انتظر قليلاً"); } if (buckets.size > 5000) buckets.clear(); };

/* ───── المشاريع: مرتبطة بمواقع المستأجر المعتمدة (الحصة والموافقة من بنية المنصة القائمة) ───── */
const asProject = (r) => ({ id: r.id, name: r.name, createdAt: Date.parse(r.created_at) || 0, siteId: r.site_id });
async function projectOf(uid, id) {
  need(SITE_RE.test(String(id)), "not_found", "غير موجود");
  const rows = await rest("GET", `web_projects?id=eq.${encodeURIComponent(id)}&select=id,name,owner,site_id,created_at`); const r = rows?.[0];
  if (!r || r.owner !== uid) throw new CoreError("not_found", "غير موجود");     // رسالة واحدة للغائب ولغير المملوك: لا كشف لوجود مشروع غيرك
  return r;
}
async function createProject(uid, b) {
  const name = String(b?.name || "").trim().slice(0, 120); need(name.length >= 1, "bad_request", "الاسم مطلوب");
  const id = String(b?.id || ""); need(SITE_RE.test(id), "bad_project", "معرّف المشروع غير صالح");
  const cs = await rest("GET", `saas_customers?owner_uid=eq.${uid}&tenant_managed=is.true&select=id`); need(cs?.length, "no_site_available", "لا موقع معتمد لحسابك بعد؛ اطلب موقعاً وانتظر الموافقة");
  const sites = await rest("GET", `saas_sites?customer_id=in.(${cs.map((c) => c.id).join(",")})&status=eq.active&lifecycle_managed=is.true&select=id&order=created_at.asc`);
  const used = new Set((await rest("GET", `web_projects?owner=eq.${uid}&select=site_id`)).map((x) => x.site_id));
  const pick = (b?.site ? sites.filter((s) => s.id === b.site) : sites).find((s) => !used.has(s.id)); need(pick, "no_site_available", "كل مواقعك المعتمدة لها مشاريع بالفعل");
  try { await rest("POST", "web_projects", { id, site_id: pick.id, owner: uid, name }, "return=minimal"); }
  catch (e) { if (e.pg === "23505") throw new CoreError("project_exists", "المعرّف مستعمل"); throw e; }
  try { await rpc("core_edge_bind", { p_project: id, p_site: pick.id, p_actor: "web" }); }
  catch (e) { await rest("DELETE", `web_projects?id=eq.${encodeURIComponent(id)}`); throw new CoreError("site_unavailable", "تعذّر ربط الموقع بالمشروع", { status: e.status }); }
  return { id, name };
}

async function handle(req) {
  const url = new URL(req.url), p = url.pathname.replace(/^\/(?:functions\/v1\/)?web(?=\/|$)/, "");
  const seg = p.split("/").filter(Boolean); const method = req.method;
  if (method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (seg[0] === "health" || (seg[0] === "v1" && seg[1] === "health")) return out(200, { ok: true, service: "sabyor-web" });
  if (seg[0] !== "v1" || seg[1] !== "projects") return out(404, { error: { code: "not_found", message: "غير موجود" } });
  const who = await whoIs(req); if (!who) return out(401, { error: { code: "unauthorized", message: "تسجيل الدخول مطلوب" } });
  const body = ["POST", "PATCH", "PUT"].includes(method) ? new Uint8Array(await req.arrayBuffer()) : new Uint8Array(0); need(body.length <= (seg[3] === "wordpress" ? MAX_WP_BODY : MAX_BODY), "payload_too_large", "الطلب أكبر من الحد");
  const q = Object.fromEntries(url.searchParams);
  if (seg.length === 2) {
    if (method === "GET") { const rows = await rest("GET", `web_projects?owner=eq.${who.sub}&select=id,name,site_id,created_at&order=created_at.desc&limit=100`); return out(200, { projects: rows.map(asProject) }); }
    if (method === "POST") { rate(who.sub, "project-create", 10); const b = body.length ? JSON.parse(new TextDecoder().decode(body)) : {}; return out(201, await createProject(who.sub, b)); }
  }
  const pr = await projectOf(who.sub, seg[2]), id = pr.id, sub = seg[3];
  if (seg.length === 3 && method === "GET") return out(200, asProject(pr));
  if (sub === "site") { const r = await aiCtx.run(who.token, () => siteRoutes({ req: { method, body, query: q }, who, p: pr, seg, acct: null, mplan: () => "free", rate })); return out(r.status, r.json); }
  if (sub === "wordpress") { const r = await wpRoutes({ req: { method, body, query: q }, who, p: pr, seg, acct: null, mplan: () => "free", rate }); return out(r.status, r.json); }
  if (sub === "versions" && method === "GET") { const cur = await supabasePointer({ url: SB, key: KEY }).get(id); const pub = createEdgePublisher({ storage: memoryStorage(), edge: edgeStore(), pointer: supabasePointer({ url: SB, key: KEY }) }); const vs = await pub.versions(id); return out(200, { versions: vs.slice().reverse().map((v) => ({ version: v, live: cur?.version === v, previous: cur?.previous === v })) }); }
  if (sub === "rollback" && method === "POST") { rate(who.sub, "rollback", 10); const b = body.length ? JSON.parse(new TextDecoder().decode(body)) : {}; const pub = createEdgePublisher({ storage: memoryStorage(), edge: edgeStore(), pointer: supabasePointer({ url: SB, key: KEY }) }); return out(200, await pub.rollback(id, { to: b.version || null, actor: "web" })); }
  if (sub === "jobs" && (seg.length === 4 || seg.length === 5) && method === "GET") {
    const r = await state.get(COL, id), host = await siteHost(id), toJob = (x) => ({ id: x.jobId, status: "succeeded", createdAt: x.at, rev: x.rev, result: { url: x.url || (host ? `https://${host}/` : null), version: x.version } });
    const imps = (await state.list(WPNS, id + ":")).filter((x) => x.value.owner === who.sub && x.value.status === "approved" && x.value.jobId).map((x) => toJob({ jobId: x.value.jobId, at: x.value.approvedAt, version: x.value.version, url: x.value.url }));
    const all = [...(r?.publishes || []).map(toJob), ...imps].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    if (seg.length === 4) return out(200, { jobs: all });
    const x = all.find((y) => y.id === seg[4]); need(x, "job_unknown", "مهمة غير معروفة"); return out(200, { job: x });
  }
  if (sub === "domains") return handleDomains({ method, id, who, seg, body });
  if (sub === "health" && method === "GET") return out(200, { ok: true });
  return out(404, { error: { code: "not_found", message: "غير موجود" } });
}

Deno.serve(async (req) => {
  try { return await handle(req); }
  catch (e) {
    if (e instanceof SyntaxError) return out(400, { error: { code: "bad_json", message: "JSON غير صالح" } });
    const code = e.code || "error", st = STATUS_BY_CODE[code] || WEB_STATUS[code] || (e instanceof CoreError ? 400 : 500);
    if (st === 500) console.error("[web] internal", String(e?.stack || e).slice(0, 1200));
    return out(st, { error: { code: st === 500 ? "internal" : code, message: st === 500 ? "خطأ داخلي" : String(e.message).slice(0, 200), ...(e.used != null ? { used: e.used, limit: e.limit } : {}), ...(e.code === "unsupported_elements" ? { details: { unsupported: e.unsupported, total: e.total, dropped: e.dropped } } : {}), ...(e.code === "rev_conflict" ? { current: e.current, base: e.base } : {}), ...(e.code === "path_not_supported" ? { details: { paths: e.paths, total: e.total } } : {}) } });
  }
});
