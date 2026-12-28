/* خزنة الأسرار: تشفير AES-256-GCM بغلاف مفاتيح. الخادم فقط. لكل (مشروع، بيئة، اسم) مفتاح مشتق HKDF من المفتاح الرئيسي + ملح عشوائي،
   وسياق AAD يربط النص المشفّر بإحداثياته (نقله لمشروع آخر يفشل). لا قيمة تُرجَع من أي واجهة قائمة/حالة ولا تدخل سجلاً. */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { CoreError } from "./errors.mjs";
import { PUBLIC_PREFIXES, PLATFORM_PROVIDED } from "./detect.mjs";

export const ENVIRONMENTS = Object.freeze(["development", "preview", "production"]);
const NAME_RE = /^[A-Z][A-Z0-9_]{0,63}$/;
export const isPublicName = (n) => PUBLIC_PREFIXES.some((p) => n.startsWith(p));
/** أسماء تستطيع المنصة توليد قيمتها بنفسها (أسرار جلسات/تشفير داخلية للتطبيق). */
export const SELF_GENERATED_RE = /^((APP|SESSION|COOKIE|JWT|AUTH|NEXTAUTH|CSRF|ENCRYPTION)_SECRET|SECRET_KEY(_BASE)?|APP_KEY)$/;
const aad = (p, e, n) => Buffer.from(`sabyor-vault|v1|${p}|${e}|${n}`);
const projOk = (p) => { if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(String(p))) throw new CoreError("bad_project", "معرّف مشروع غير صالح"); return p; };
const envOk = (e) => { if (!ENVIRONMENTS.includes(e)) throw new CoreError("bad_env", "بيئة غير معروفة"); return e; };

export function createVault({ state, keyring, activeKeyId, now = () => Date.now() }) {
  const key = (id) => { const k = keyring[id]; if (!k || k.length !== 32) throw new CoreError("vault_key_missing", "مفتاح الخزنة غير متوفر"); return k; };
  const derive = (id, salt, p, e, n) => Buffer.from(hkdfSync("sha256", key(id), salt, aad(p, e, n), 32));
  const ns = (p, e) => `vault:${projOk(p)}:${envOk(e)}`;
  const audit = (p, rec) => state.append(`vaultlog:${p}`, { at: now(), ...rec });                                   // بلا قيم أبداً
  function seal(id, p, e, n, value) {
    const salt = randomBytes(16), iv = randomBytes(12), c = createCipheriv("aes-256-gcm", derive(id, salt, p, e, n), iv); c.setAAD(aad(p, e, n));
    const ct = Buffer.concat([c.update(Buffer.from(value, "utf8")), c.final()]);
    return { v: 1, kid: id, salt: salt.toString("base64"), iv: iv.toString("base64"), ct: ct.toString("base64"), tag: c.getAuthTag().toString("base64") };
  }
  function open(rec, p, e, n) {
    try { const d = createDecipheriv("aes-256-gcm", derive(rec.kid, Buffer.from(rec.salt, "base64"), p, e, n), Buffer.from(rec.iv, "base64")); d.setAAD(aad(p, e, n)); d.setAuthTag(Buffer.from(rec.tag, "base64")); return Buffer.concat([d.update(Buffer.from(rec.ct, "base64")), d.final()]).toString("utf8"); }
    catch (err) { if (err instanceof CoreError) throw err; throw new CoreError("vault_decrypt_failed", "تعذّر فك سرّ (تلاعب أو مفتاح خاطئ)"); }
  }
  const readSecret = async (p, e, name) => { const r = await state.get(ns(p, e), name); return r ? open(r, p, e, name) : null; };
  const api = {
    async set(p, e, name, value, { by = "system", generated = false } = {}) {
      if (!NAME_RE.test(name)) throw new CoreError("bad_secret_name", "اسم سرّ غير صالح (أحرف كبيرة وأرقام و_)");
      if (typeof value !== "string" || !value.length || Buffer.byteLength(value) > 8192) throw new CoreError("bad_secret_value", "قيمة سرّ فارغة أو أكبر من 8KB");
      if (PLATFORM_PROVIDED.includes(name)) throw new CoreError("platform_provided", "هذا المتغيّر توفّره المنصة ولا يُضبط يدوياً");
      await state.put(ns(p, e), name, { ...seal(typeof activeKeyId === "function" ? activeKeyId() : activeKeyId, p, e, name, value), updatedAt: now(), by, generated, public: isPublicName(name) });
      await audit(p, { action: generated ? "generate" : "set", env: e, name, by });
    },
    async delete(p, e, name, { by = "system" } = {}) { await state.delete(ns(p, e), name); await audit(p, { action: "delete", env: e, name, by }); },
    /** أسماء وبيانات وصفية فقط. */
    async names(p, e) { return (await state.list(ns(p, e))).map(({ key, value }) => ({ name: key, public: value.public, generated: value.generated, updatedAt: value.updatedAt, keyId: value.kid })); },
    /** متغيرات البناء: العامة فقط (VITE_/NEXT_PUBLIC_/…) — الأسرار الخادمية لا تدخل بناءً أبداً. */
    async resolveForBuild(p, e, manifest, platform = {}) {
      const out = {}, missing = [], secretValues = [];
      for (const n of manifest.env?.public ?? []) { const v = await readSecret(p, e, n); if (v == null) missing.push(n); else out[n] = v; }
      for (const n of manifest.env?.platform ?? []) if (isPublicName(n) && platform[n]) out[n] = platform[n];
      return { env: out, missing, secretValues };
    },
    /** متغيرات التشغيل للدوال: ما سُمّي صراحةً فقط. */
    async resolveForRuntime(p, e, names, platform = {}) {
      const out = {}, missing = [];
      for (const n of names) { if (PLATFORM_PROVIDED.includes(n)) { if (platform[n]) out[n] = platform[n]; else missing.push(n); continue; } const v = await readSecret(p, e, n); if (v == null) missing.push(n); else out[n] = v; }
      return { env: out, missing, secretValues: Object.values(out) };
    },
    /** ماذا ينقص المشروع؟ يفصل ما تولّده المنصة، وما توفّره، وما على العميل (خدمات خارجية). لا يخترع قيماً. */
    async requirements(p, e, manifest, { generate = false, by = "system" } = {}) {
      const have = new Set((await api.names(p, e)).map((x) => x.name)), r = { satisfied: [], generated: [], platform: [], customerMustProvide: [], publicMissing: [] };
      for (const n of manifest.env?.platform ?? []) r.platform.push(n);
      for (const n of manifest.env?.public ?? []) (have.has(n) ? r.satisfied : r.publicMissing).push(n);
      for (const n of manifest.env?.required ?? []) {
        if (have.has(n)) { r.satisfied.push(n); continue; }
        if (SELF_GENERATED_RE.test(n)) { if (generate) { await api.set(p, e, n, randomBytes(32).toString("hex"), { by, generated: true }); r.generated.push(n); } else r.generated.push(n + " (قابل للتوليد)"); continue; }
        r.customerMustProvide.push({ name: n, hint: "قيمة من خدمة خارجية (مفتاح/رمز) يضيفها صاحب المشروع؛ لن تُخترع" });
      }
      r.ready = r.customerMustProvide.length === 0 && r.publicMissing.length === 0; return r;
    },
    /** تدوير المفتاح الرئيسي: يعيد تشفير كل شيء بمفتاح جديد. */
    async rotate(newKeyId, projects) {
      let n = 0; key(newKeyId);
      for (const p of projects) for (const e of ENVIRONMENTS) for (const { key: name, value } of await state.list(ns(p, e))) { if (value.kid === newKeyId) continue; const plain = open(value, p, e, name); await state.put(ns(p, e), name, { ...value, ...seal(newKeyId, p, e, name, plain) }); n++; }
      return { reencrypted: n };
    },
    /** كم سرّاً ما زال مشفّراً بمفتاح معيّن (لسحبه بعد التدوير). */
    async countByKey(projects, kid) { let n = 0; for (const p of projects) for (const e of ENVIRONMENTS) for (const { value } of await state.list(ns(p, e))) if (value.kid === kid) n++; return n; },
    /** واجهات مقيّدة بالدور (فصل صلاحيات الكتابة/القراءة الوصفية/الاستعمال): customer يكتب ويسرد الأسماء فقط؛ builder يستعمل للبناء فقط؛ runtime للتشغيل فقط؛ admin للتدقيق/التدوير. لا دور يقرأ قيمة. */
    scoped(role) {
      const pick = { customer: ["set", "delete", "names", "requirements"], builder: ["resolveForBuild", "names"], runtime: ["resolveForRuntime", "names"], admin: ["names", "auditLog", "rotate", "countByKey"] }[role];
      if (!pick) throw new CoreError("bad_role", "دور غير معروف");
      const out = {}; for (const k of pick) out[k] = (...a) => api[k](...a); out.role = role; return Object.freeze(out);
    },
    auditLog: async (p) => (await state.list(`vaultlog:${projOk(p)}`)).map((x) => x.value),
    toJSON: () => ({ vault: "sealed" }),
  };
  return api;
}
