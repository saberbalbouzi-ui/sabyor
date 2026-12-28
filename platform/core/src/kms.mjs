/* إدارة مفاتيح الخزنة (Envelope): مفاتيح البيانات (DEK، 32 بايت عشوائياً) تُحفظ في state مغلَّفةً بمفتاح KMS؛ المفتاح الرئيسي لا يُخزَّن بجوارها أبداً.
   المحوّل المحلي localKms يشتق KEK من عبارة سرية عبر scrypt (للتطوير/عقدة واحدة)؛ في الإنتاج يُستبدل بمحوّل KMS خارجي بالواجهة نفسها {wrap,unwrap}.
   ملاحظة صادقة: التدوير يعيد تشفير الأسرار بمفتاح جديد؛ سحب مفتاح قديم لا يُسمح إلا بعد ألا يبقى سرّ مشفّر به. */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { CoreError } from "./errors.mjs";

export function localKms({ passphrase, id = "local-1" }) {
  if (typeof passphrase !== "string" || passphrase.length < 16) throw new CoreError("kms_config", "عبارة KMS قصيرة (16 حرفاً على الأقل)");
  const kek = (salt) => scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
  return { id,
    async wrap(buf) { const salt = randomBytes(16), iv = randomBytes(12), c = createCipheriv("aes-256-gcm", kek(salt), iv); c.setAAD(Buffer.from("sabyor-kms|" + id)); const ct = Buffer.concat([c.update(buf), c.final()]); return [salt, iv, c.getAuthTag(), ct].map((b) => b.toString("base64")).join("."); },
    async unwrap(s) { try { const [salt, iv, tag, ct] = String(s).split(".").map((x) => Buffer.from(x, "base64")); const d = createDecipheriv("aes-256-gcm", kek(salt), iv); d.setAAD(Buffer.from("sabyor-kms|" + id)); d.setAuthTag(tag); return Buffer.concat([d.update(ct), d.final()]); } catch { throw new CoreError("kms_unwrap_failed", "تعذّر فكّ مفتاح (عبارة خاطئة أو تلاعب)"); } },
  };
}
/** يحمّل/ينشئ حلقة المفاتيح من state. يُعيد {keyring, activeKeyId, rotate(), retire(id, inUse)} بصيغة تقبلها createVault مباشرة (keyring كائن حيّ). */
export async function loadKeyring({ state, kms, now = () => Date.now() }) {
  const keyring = {}; let active = null;
  for (const { key, value } of await state.list("vaultkeys")) { if (value.kmsId !== kms.id) throw new CoreError("kms_mismatch", "مفتاح مغلَّف بـKMS آخر"); keyring[key] = await kms.unwrap(value.wrapped); if (value.active) active = key; }
  const mint = async (activate) => { const id = "k" + String(now()).slice(-9) + randomBytes(2).toString("hex"), dek = randomBytes(32); await state.put("vaultkeys", id, { wrapped: await kms.wrap(dek), kmsId: kms.id, createdAt: now(), active: false }); keyring[id] = dek; if (activate) await setActive(id); return id; };
  const setActive = async (id) => { for (const { key, value } of await state.list("vaultkeys")) { if (value.active && key !== id) await state.put("vaultkeys", key, { ...value, active: false }); } const v = await state.get("vaultkeys", id); await state.put("vaultkeys", id, { ...v, active: true }); active = id; };
  if (!active) { if (Object.keys(keyring).length) await setActive(Object.keys(keyring).sort().pop()); else await mint(true); }
  const api = { keyring, get activeKeyId() { return active; },
    async rotate() { const id = await mint(true); return id; },
    async retire(id, { inUse }) { if (id === active) throw new CoreError("key_active", "لا يُسحب المفتاح النشط"); if (inUse > 0) throw new CoreError("key_in_use", `ما زال ${inUse} سرّاً مشفّراً بهذا المفتاح`); await state.delete("vaultkeys", id); delete keyring[id]; return { retired: id }; } };
  return api;
}
