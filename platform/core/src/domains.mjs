/* النطاقات وSSL: نطاق فرعي تلقائي (project.sabyor.com) + نطاق مخصّص بالتحقق من الملكية عبر DNS + دورة شهادة SSL + تصدير مسارات الموزّع.
   يعيد استعمال منطق العناوين في platform/tenancy (لا تكرار). تحقق DNS وإصدار SSL عبر محوّلات تُحقن (resolver / sslProvider)؛ لا تغيير DNS حيّ هنا. */
import { createHmac } from "node:crypto";
import { domainToASCII } from "node:url";
import { isIP } from "node:net";
import { CoreError } from "./errors.mjs";
import { validateAddress } from "../../tenancy/src/address.mjs";

export const DOMAIN_STATES = Object.freeze(["pending_dns", "verified", "ssl_pending", "active", "failed"]);
const CLAIM_TTL_MS = 7 * 86400000, MAX_CLAIM_ATTEMPTS = 100, MAX_CLAIMS_PER_HOST = 50;   // مطالبة غير مُثبتة تنتهي بعد 7 أيام أو 100 محاولة تحقق؛ وإعادة الإضافة تفتح نافذة جديدة
const SERVING = ["verified", "ssl_pending", "active"];
const ck = (host, project) => `${host}@${project}`;   // مفتاح مطالبة معلّقة: «@» ليست مسموحة في أسماء المضيفات فلا تصطدم بمفاتيح المالكين
const PROTECTED_SUFFIXES = ["sabyor.com", "alyssumdz.com", "alyssumhub.fyi", "supabase.co", "supabase.com", "workers.dev", "pages.dev", "github.io", "localhost"];

export function normalizeHost(input) {
  const h = domainToASCII(String(input || "").trim().toLowerCase().replace(/\.$/, ""));
  if (!h) throw new CoreError("bad_domain", "اسم نطاق غير صالح");
  if (isIP(h) || /^\d+(\.\d+)*$/.test(h)) throw new CoreError("bad_domain", "عناوين IP غير مسموحة");
  if (h.length > 253 || !/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h)) throw new CoreError("bad_domain", "اسم نطاق غير صالح");
  return h;
}
export function createDomains({ state, resolver, sslProvider, secret, platformDomain = "sabyor.com", cnameTarget = "cname.sabyor.com", requireCname = true, beforeVerified = null, now = () => Date.now() }) {
  if (!secret || secret.length < 16) throw new CoreError("bad_config", "سرّ نطاقات غير كافٍ");
  const token = (project, host) => "sabyor-verify=" + createHmac("sha256", secret).update(`${project}|${host}`).digest("hex").slice(0, 32);
  const isPlatform = (h) => PROTECTED_SUFFIXES.some((s) => h === s || h.endsWith("." + s));
  const get = (h) => state.get("domains", h), put = (h, r) => state.put("domains", h, r);
  const dnsFor = (project, host) => ({ txt: { name: `_sabyor-verify.${host}`, value: token(project, host) }, cname: { name: host, target: cnameTarget, note: "للنطاق الجذر (apex) استعمل ALIAS/ANAME أو سجل CNAME flattening لدى مزوّدك" } });
  const api = {
    /** نطاق فرعي تلقائي. */
    async allocateSubdomain(project, wanted) {
      const taken = new Set((await state.list("domains")).map((x) => x.key)), host = (a) => `${a}.${platformDomain}`;
      const v = validateAddress(wanted, { isTaken: (a) => taken.has(host(a)) });
      if (!v.ok) throw new CoreError("bad_subdomain", v.error, { reason: v.error });
      await put(host(v.value), { host: host(v.value), project, type: "subdomain", status: "active", createdAt: now() });
      return { host: host(v.value), status: "active" };
    },
    /** مطالبة بنطاق مخصّص. المطالبات المعلّقة تتعايش (مفتاح لكل مشروع): لا أحد يُزيح مطالبة غيره، ويفوز من يضع TXT الصحيح فعلاً في DNS. */
    async addCustom(project, input) {
      const host = normalizeHost(input);
      if (isPlatform(host)) throw new CoreError("domain_reserved", "نطاق تابع للمنصة أو لمزوّد مشترك لا يُربط كنطاق مخصّص");
      const owner = await get(host), t = now();
      if (owner && owner.project !== project && owner.status !== "failed") throw new CoreError("domain_conflict", "النطاق مربوط بمشروع آخر");
      if (owner && owner.project === project) return { host, status: owner.status, dns: dnsFor(project, host) };
      let claim = await get(ck(host, project));
      const dead = !claim || t - claim.createdAt > CLAIM_TTL_MS || (claim.attempts || 0) >= MAX_CLAIM_ATTEMPTS;
      if (dead) {
        const all = await state.list("domains", host + "@"); let live = 0;
        for (const x of all) { if (t - x.value.createdAt > CLAIM_TTL_MS && x.value.project !== project) await state.delete("domains", x.key); else if (x.value.project !== project) live++; }   // تنظيف المنتهية
        if (live >= MAX_CLAIMS_PER_HOST) throw new CoreError("domain_claims_full", "مطالبات كثيرة على هذا النطاق؛ حاول لاحقاً");
        claim = { host, project, type: "custom", status: "pending_dns", createdAt: t, attempts: 0 };
      }
      await put(ck(host, project), claim); return { host, status: claim.status, dns: dnsFor(project, host) };
    },
    /** تحقق DNS (TXT للملكية + CNAME/ALIAS للتوجيه) ثم طلب الشهادة. */
    async verify(project, input) {
      const host = normalizeHost(input); let key = host, rec = await get(host);
      if (!(rec && rec.project === project)) { key = ck(host, project); rec = await get(key); }
      if (!rec || rec.project !== project || rec.type !== "custom") throw new CoreError("domain_unknown", "لا مطالبة بهذا النطاق لهذا المشروع");
      if (rec.status === "active") return { host, status: "active" };
      const isClaim = key !== host;
      if (isClaim && (now() - rec.createdAt > CLAIM_TTL_MS || (rec.attempts || 0) >= MAX_CLAIM_ATTEMPTS)) throw new CoreError("claim_expired", "انتهت صلاحية المطالبة؛ أعد إضافة النطاق");
      const want = token(project, host);
      let txts = []; try { txts = (await resolver.resolveTxt(`_sabyor-verify.${host}`)).flat(); } catch { /* غير موجود */ }
      let cnames = []; try { cnames = await resolver.resolveCname(host); } catch { /* غير موجود */ }
      const txtOk = txts.includes(want), cnameOk = cnames.map((c) => c.toLowerCase().replace(/\.$/, "")).includes(cnameTarget);
      const missing = [...(txtOk ? [] : [{ type: "TXT", name: `_sabyor-verify.${host}`, value: want }]), ...(cnameOk || !requireCname ? [] : [{ type: "CNAME", name: host, target: cnameTarget }])];   // requireCname=false: الملكية بـTXT وحده؛ الـCNAME يتحقق منه مزوّد الاستضافة (قد يُسطَّح عند مزوّد DNS فلا يظهر كـCNAME)
      if (missing.length) { await put(key, { ...rec, status: "pending_dns", attempts: (rec.attempts || 0) + 1, lastCheck: now() }); return { host, status: "pending_dns", missing }; }
      // الملكية أُثبتت: أي مطالبة أخرى غير مُتحقَّق منها على نفس النطاق لا أثر لها (الحجز بحسب آخر مُتحقّق)
      if (isClaim) { const cur = await get(host); if (cur && cur.project !== project && cur.status !== "failed") throw new CoreError("domain_conflict", "النطاق مربوط بمشروع آخر"); }
      if (beforeVerified) await beforeVerified(host, project);                      // حَكَم أخير (قيد فريد في قاعدة البيانات)؛ إن رمى لا نرفع المالك
      await put(host, { ...rec, status: "verified", verifiedAt: now(), cnameSeen: cnameOk });
      if (isClaim) for (const x of await state.list("domains", host + "@")) await state.delete("domains", x.key);   // الفائز واحد: تسقط كل المطالبات المعلّقة الأخرى (ومطالبته)
      if (!sslProvider) return { host, status: "verified", cnameSeen: cnameOk };   // بلا مزوّد شهادات (لا تفعيل استضافة بعد): الملكية مُثبتة والحالة تبقى verified ولا تُخدَم
      try { const r = await sslProvider.issue(host); await put(host, { ...(await get(host)), status: "ssl_pending", sslRef: r.ref }); return { host, status: "ssl_pending" }; }
      catch (e) { await put(host, { ...(await get(host)), status: "failed", reason: "ssl_issue_failed" }); return { host, status: "failed", reason: "ssl_issue_failed", message: String(e.message).slice(0, 120) }; }
    },
    async refreshSsl(project, input) {
      const host = normalizeHost(input), rec = await get(host);
      if (!rec || rec.project !== project) throw new CoreError("domain_unknown", "لا مطالبة بهذا النطاق لهذا المشروع");
      if (rec.status !== "ssl_pending") return { host, status: rec.status };
      const s = await sslProvider.status(host, rec.sslRef);
      if (s.state === "active") { await put(host, { ...rec, status: "active", activatedAt: now(), sslNotAfter: s.notAfter ?? null, reason: undefined }); return { host, status: "active", sslNotAfter: s.notAfter ?? null }; }
      if (s.state === "failed") { await put(host, { ...rec, status: "failed", reason: s.reason || "ssl_failed" }); return { host, status: "failed", reason: s.reason || "ssl_failed" }; }
      return { host, status: "ssl_pending" };
    },
    async remove(project, input) { const host = normalizeHost(input), rec = await get(host); let removed = false; if (await get(ck(host, project))) { await state.delete("domains", ck(host, project)); removed = true; } if (rec?.project === project) { if (rec.type === "custom" && sslProvider?.revoke) await sslProvider.revoke(host).catch(() => {}); await state.delete("domains", host); removed = true; } return { removed }; },
    /** تجديد الشهادات القريبة من الانتهاء (يُستدعى دورياً). فشل التجديد لا يُسقط النطاق قبل الانتهاء الفعلي، ويُسجَّل السبب ويُعاد بعد ذلك. */
    async renewDue({ withinDays = 14 } = {}) {
      const out = [], t = now(), win = withinDays * 86400000;
      for (const { value: r } of await state.list("domains")) {
        if (r.type !== "custom" || !["active", "failed"].includes(r.status) || r.sslNotAfter == null) continue;
        if (r.sslNotAfter - t > win && !(r.status === "failed" && r.reason === "ssl_expired")) continue;
        try { const x = await sslProvider.renew(r.host, r.sslRef); await put(r.host, { ...(await get(r.host)), status: "active", sslNotAfter: x.notAfter, renewedAt: t, renewFailures: 0, reason: undefined, sslRef: x.ref ?? r.sslRef }); out.push({ host: r.host, renewed: true, sslNotAfter: x.notAfter }); }
        catch (e) { const fails = (r.renewFailures || 0) + 1, expired = r.sslNotAfter <= t; await put(r.host, { ...(await get(r.host)), status: expired ? "failed" : r.status, reason: expired ? "ssl_expired" : r.reason, renewFailures: fails, lastRenewError: String(e.message).slice(0, 120), lastRenewAt: t }); out.push({ host: r.host, renewed: false, expired, failures: fails }); }
      }
      return out;
    },
    /** تشخيص مفهوم لحالة نطاق (لواجهة العميل): السبب والخطوة التالية. */
    async diagnose(project, input) {
      const host = normalizeHost(input); let rec = await get(host); if (!(rec && rec.project === project)) rec = await get(ck(host, project)); if (!rec || rec.project !== project) throw new CoreError("domain_unknown", "لا مطالبة بهذا النطاق لهذا المشروع");
      const next = { pending_dns: "أضف سجلّي TXT وCNAME المطلوبين ثم اضغط تحقق", verified: "الملكية أُثبتت؛ بانتظار إصدار الشهادة", ssl_pending: "بانتظار إصدار الشهادة", active: "يعمل", failed: rec.reason === "ssl_expired" ? "انتهت الشهادة وتعذّر تجديدها؛ تحقق من DNS ثم أعد التحقق" : "فشل إصدار الشهادة؛ أعد التحقق بعد التأكد من DNS" }[rec.status];
      const expired = rec.status === "pending_dns" && rec.type === "custom" && (now() - rec.createdAt > CLAIM_TTL_MS || (rec.attempts || 0) >= MAX_CLAIM_ATTEMPTS);
      if (expired) return { host, status: "pending_dns", reason: "claim_expired", next: "انتهت صلاحية المطالبة؛ أعد إضافة النطاق لتحصل على نافذة جديدة", dns: dnsFor(project, host) };
      return { host, status: rec.status, reason: rec.reason || null, next, sslNotAfter: rec.sslNotAfter ?? null, renewFailures: rec.renewFailures || 0, ...(rec.status === "pending_dns" ? { dns: dnsFor(project, host) } : {}) };
    },
    async list(project) { const t = now(); return (await state.list("domains")).map((x) => x.value).filter((r) => r.project === project && !(r.status === "pending_dns" && r.type === "custom" && (t - r.createdAt > CLAIM_TTL_MS || (r.attempts || 0) >= MAX_CLAIM_ATTEMPTS))).map(({ host, type, status, reason }) => ({ host, type, status, reason })); },
    /** مسارات للموزّع: النشطة فقط → المشروع. */
    async exportRoutes() { return (await state.list("domains")).map((x) => x.value).filter((r) => r.status === "active").map((r) => ({ host: r.host, project: r.project })).sort((a, b) => (a.host < b.host ? -1 : 1)); },
    async resolveHost(host) { const r = await get(String(host || "").toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "")); return r && r.status === "active" ? { project: r.project, type: r.type } : null; },
  };
  return api;
}
