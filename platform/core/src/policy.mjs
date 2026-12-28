/* سياسة الملفات المشتركة: ما لا يُنشَر أبداً، وما يُعدّ سرّاً، وما يُرفض كملف تنفيذي. مصدر واحد يستعمله الاستيراد والبناء والاستضافة. */

const SECRET_NAME_RES = [
  /^\.env$/i, /^\.env\.(?!example$|sample$|template$|defaults$)[^/]+$/i,           // .env, .env.local, .env.production … (ما عدا الأمثلة)
  /\.(pem|key|p12|pfx|jks|keystore|ppk)$/i, /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /^\.npmrc$/i, /^\.netrc$/i, /^\.pypirc$/i, /^\.htpasswd$/i, /^\.git-credentials$/i,
  /^(credentials|secrets?)\.(json|ya?ml|toml)$/i, /^service[-_]?account.*\.json$/i, /^google[-_]?services\.json$/i,
  /^\.dev\.vars$/i, /^terraform\.tfstate(\.backup)?$/i, /\.tfvars$/i,
];
export const isSecretFile = (path) => { const b = path.slice(path.lastIndexOf("/") + 1); return SECRET_NAME_RES.some((r) => r.test(b)); };
export const isEnvExample = (path) => /^\.env\.(example|sample|template|defaults)$/i.test(path.slice(path.lastIndexOf("/") + 1)) || /^\.env\.[^/]*\.(example|sample|template)$/i.test(path.slice(path.lastIndexOf("/") + 1));

const EXEC_EXT = new Set(["exe", "dll", "so", "dylib", "msi", "scr", "jar", "apk", "bin", "o", "a", "node"]);
const SCRIPT_EXT = new Set(["bat", "cmd", "com", "ps1", "vbs", "php", "py", "sh", "bash", "zsh", "rb", "pl", "cgi", "asp", "aspx", "jsp", "sql", "zip", "tar", "gz", "tgz", "7z", "rar", "bak", "swp", "log", "pem", "key"]);
export const ext = (p) => { const b = p.slice(p.lastIndexOf("/") + 1); const i = b.lastIndexOf("."); return i <= 0 ? "" : b.slice(i + 1).toLowerCase(); };
/** بصمة ملف تنفيذي ثنائي (ELF/PE/Mach-O/…): تُرفض عند الاستيراد ولو غُيّر امتدادها. */
export function execMagic(u8) {
  if (u8.length < 4) return null;
  const a = u8[0], b2 = u8[1], c = u8[2], d = u8[3];
  if (a === 0x7f && b2 === 0x45 && c === 0x4c && d === 0x46) return "elf";
  if (a === 0x4d && b2 === 0x5a && (u8.length < 64 || (u8[0x3c] !== undefined))) { if (u8.length >= 0x40) { const pe = u8[0x3c] | (u8[0x3d] << 8); if (pe + 4 < u8.length && u8[pe] === 0x50 && u8[pe + 1] === 0x45) return "pe"; } }
  const m = ((a << 24) | (b2 << 16) | (c << 8) | d) >>> 0;
  if ([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe].includes(m)) return "macho";
  return null;
}
export const isExecutableExt = (p) => EXEC_EXT.has(ext(p));

/** ما لا يُنشَر مطلقاً ضمن الاستضافة الثابتة (حتى لو كان في مخرجات البناء). */
export function isPublishable(path) {
  const parts = path.split("/"), base = parts[parts.length - 1];
  if (parts.some((s) => s.startsWith(".") && s !== ".well-known")) return false;       // الملفات/المجلدات المخفية
  if (isSecretFile(path) || isExecutableExt(path)) return false;
  if (SCRIPT_EXT.has(ext(path))) return false;
  if (["package.json", "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb", "tsconfig.json", "vite.config.js", "vite.config.ts", "dockerfile", "docker-compose.yml"].includes(base.toLowerCase()) && parts.length === 1) return false;
  if (parts[0] === "supabase" || parts[0] === "node_modules" || parts[0] === "src" && false) return false;
  return true;
}

/** أنماط أسرار داخل النصوص: تُعاد الأسماء وأرقام الأسطر فقط، لا القيم. */
const SECRET_PATTERNS = [
  ["private_key_block", /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY(?: BLOCK)?-----/],
  ["aws_access_key", /\bAKIA[0-9A-Z]{16}\b/],
  ["stripe_live_key", /\b[sr]k_live_[0-9A-Za-z]{16,}\b/],
  ["github_token", /\bgh[pousr]_[0-9A-Za-z]{30,}\b/],
  ["slack_token", /\bxox[abprs]-[0-9A-Za-z-]{10,}\b/],
  ["supabase_secret_key", /\bsb_secret_[0-9A-Za-z_-]{16,}\b/],
  ["google_api_key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["openai_like_key", /\bsk-[A-Za-z0-9]{32,}\b/],
];
function jwtRole(tok) { try { const p = JSON.parse(Buffer.from(tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")); return p.role || null; } catch { return null; } }
/** يفحص نصاً ويعيد [{pattern, line}] — لا يعيد أبداً النص المطابق. */
export function scanSecrets(text) {
  const hits = []; const lines = text.split("\n");
  for (let i = 0; i < lines.length && i < 20000; i++) {
    const ln = lines[i]; if (ln.length > 5000) continue;
    for (const [name, re] of SECRET_PATTERNS) if (re.test(ln)) hits.push({ pattern: name, line: i + 1 });
    const m = ln.match(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/);
    if (m && jwtRole(m[0]) === "service_role") hits.push({ pattern: "supabase_service_role_jwt", line: i + 1 });
  }
  return hits;
}
export const isProbablyText = (u8) => { const n = Math.min(u8.length, 4096); for (let i = 0; i < n; i++) if (u8[i] === 0) return false; return true; };
