/* مزوّد SSL/DNS محلي للاختبار: يُصدر شهادات ذاتية التوقيع حقيقية عبر openssl (SAN، صلاحية قابلة للضبط) ويجدّدها. ليس CA موثوقاً: لا يُستعمل في الإنتاج.
   الواجهة التي يلتزم بها أي مزوّد حقيقي: issue(host)→{ref}، status(host,ref)→{state,notAfter,reason?}، renew(host,ref)→{ref,notAfter}، revoke(host). */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import dns from "node:dns/promises";
import { CoreError } from "../errors.mjs";

export function localSslProvider({ dir, validityDays = 90, now = () => Date.now(), failIssue = new Set(), failRenew = new Set() }) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const paths = (h) => ({ key: join(dir, h + ".key"), crt: join(dir, h + ".crt") });
  const mk = (h, days) => {
    if (!/^([a-z0-9-]+\.)+[a-z]{2,63}$/.test(h)) throw new CoreError("bad_domain", "نطاق غير صالح");
    const p = paths(h), r = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", p.key, "-out", p.crt, "-days", String(days), "-subj", "/CN=" + h, "-addext", "subjectAltName=DNS:" + h], { encoding: "utf8" });
    if (r.status !== 0) throw new CoreError("ssl_issue_failed", "فشل توليد الشهادة: " + String(r.stderr).slice(0, 80));
    return { ref: "local:" + h + ":" + now(), notAfter: now() + days * 86400000 };
  };
  const meta = new Map();
  return {
    kind: "local-selfsigned", failIssue, failRenew, paths,
    async issue(h) { if (failIssue.has(h)) throw new CoreError("ssl_issue_failed", "رفض المزوّد إصدار الشهادة"); const x = mk(h, validityDays); meta.set(h, x); return { ref: x.ref }; },
    async status(h, ref) { const x = meta.get(h); return x && x.ref === ref ? { state: "active", notAfter: x.notAfter } : { state: "failed", reason: "unknown_ref" }; },
    async renew(h) { if (failRenew.has(h)) throw new CoreError("ssl_renew_failed", "رفض المزوّد التجديد"); const x = mk(h, validityDays); meta.set(h, x); return { ref: x.ref, notAfter: x.notAfter }; },
    async revoke(h) { const p = paths(h); rmSync(p.crt, { force: true }); rmSync(p.key, { force: true }); meta.delete(h); },
    load(h) { const p = paths(h); return existsSync(p.crt) ? { cert: readFileSync(p.crt), key: readFileSync(p.key) } : null; },
  };
}
/** محلّل DNS حقيقي (node:dns) للإنتاج. */
export function nodeResolver() { return { resolveTxt: (n) => dns.resolveTxt(n), resolveCname: (n) => dns.resolveCname(n) }; }
/** منطقة DNS مُحاكاة (للاختبار فقط). */
export function zoneResolver() { const txt = new Map(), cname = new Map(); return { txt, cname, async resolveTxt(n) { if (!txt.has(n)) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" }); return [[txt.get(n)]]; }, async resolveCname(n) { if (!cname.has(n)) throw Object.assign(new Error("ENODATA"), { code: "ENODATA" }); return [cname.get(n)]; } }; }
