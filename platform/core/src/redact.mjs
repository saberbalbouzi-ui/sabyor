/* إخفاء القيم السرية من أي نص (سجلات البناء/الدوال/التقارير). يُستعمل بقيم معروفة + أنماط. */
import { scanSecrets } from "./policy.mjs";
export function makeRedactor(secretValues = []) {
  const vals = [...new Set(secretValues.filter((v) => typeof v === "string" && v.length >= 6))].sort((a, b) => b.length - a.length);
  return (text) => {
    let t = String(text ?? "");
    for (const v of vals) t = t.split(v).join("***");
    t = t.replace(/(-----BEGIN [A-Z ]*PRIVATE KEY-----)[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----)/g, "$1***$2");
    t = t.replace(/\b(AKIA[0-9A-Z]{16}|[sr]k_live_[0-9A-Za-z]{16,}|gh[pousr]_[0-9A-Za-z]{30,}|sb_secret_[0-9A-Za-z_-]{16,})\b/g, "***");
    t = t.replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "***jwt***");
    t = t.replace(/(authorization|x-api-key|apikey|password|passwd|secret|token)(["']?\s*[:=]\s*["']?)([^\s"',;]{6,})/gi, "$1$2***");
    return t;
  };
}
export const hasSecret = (t) => scanSecrets(String(t)).length > 0;
