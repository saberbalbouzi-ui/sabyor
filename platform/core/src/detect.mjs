/* اكتشاف نوع المشروع وبناء «بيان المشروع» (Project Manifest). منطق نقي: يستقبل خريطة {مسار→بايتات} ولا يلمس القرص. */
import { isEnvExample } from "./policy.mjs";

const dec = new TextDecoder();
const text = (files, p) => (files.has(p) ? dec.decode(files.get(p)) : null);
const json = (files, p) => { try { return JSON.parse(text(files, p) ?? "null"); } catch { return null; } };

export const PUBLIC_PREFIXES = ["VITE_", "NEXT_PUBLIC_", "PUBLIC_", "REACT_APP_", "NUXT_PUBLIC_", "EXPO_PUBLIC_"];
export const PLATFORM_PROVIDED = Object.freeze(["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_DB_URL", "VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]);
const BUILTIN_ENV = new Set(["NODE_ENV", "MODE", "BASE_URL", "DEV", "PROD", "SSR", "CI", "PATH", "HOME", "PORT", "HOSTNAME", "TZ", "LANG", "PWD", "DENO_DEPLOYMENT_ID", "SUPABASE_PROJECT_ID"]);
const SERVER_FRAMEWORKS = ["express", "fastify", "koa", "@nestjs/core", "hapi", "@hapi/hapi", "restify", "socket.io", "apollo-server", "@remix-run/node", "nuxt", "@sveltejs/kit", "gatsby-plugin-ssr", "next-auth"];

/** يجد جذر المشروع: يزيل مجلد غلاف وحيداً، ثم يبحث (عمق ≤ 2) عن package.json/index.html/supabase. */
export function findRoot(files) {
  const paths = [...files.keys()];
  let prefix = "";
  for (let i = 0; i < 2; i++) {
    const rest = paths.map((p) => p.slice(prefix.length));
    const tops = new Set(rest.map((p) => (p.includes("/") ? p.slice(0, p.indexOf("/")) : null)));
    if (tops.size === 1 && !tops.has(null) && !rest.some((p) => !p.includes("/"))) prefix += [...tops][0] + "/"; else break;
  }
  const has = (pre, name) => files.has(pre + name);
  const marker = (pre) => has(pre, "package.json") || has(pre, "index.html") || [...files.keys()].some((p) => p.startsWith(pre + "supabase/"));
  if (marker(prefix)) return { root: prefix, candidates: [prefix] };
  const dirs = new Set();
  for (const p of paths) { if (!p.startsWith(prefix)) continue; const seg = p.slice(prefix.length).split("/"); if (seg.length >= 2) dirs.add(prefix + seg[0] + "/"); if (seg.length >= 3) dirs.add(prefix + seg[0] + "/" + seg[1] + "/"); }
  const cands = [...dirs].filter((d) => has(d, "package.json") || has(d, "index.html")).sort((a, b) => a.split("/").length - b.split("/").length);
  const shallow = cands.filter((c) => c.split("/").length === cands[0]?.split("/").length);
  if (shallow.length === 1) return { root: shallow[0], candidates: cands };
  return { root: null, candidates: cands };
}

const NAME_RE = /^[A-Z_][A-Z0-9_]*$/;
function envNamesFromExample(txt) { const out = []; for (const ln of txt.split("\n")) { const m = ln.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/); if (m && NAME_RE.test(m[1])) out.push(m[1]); } return out; }
function envNamesFromSource(files, root) {
  const names = new Set(); let scanned = 0;
  for (const [p, u8] of files) {
    if (!p.startsWith(root) || u8.length > 400000) continue;
    if (!/\.(m?[jt]sx?|vue|svelte|astro)$/.test(p)) continue;
    if (++scanned > 800) break;
    const t = dec.decode(u8);
    for (const m of t.matchAll(/(?:import\.meta\.env|process\.env)\.([A-Z_][A-Z0-9_]*)/g)) names.add(m[1]);
    for (const m of t.matchAll(/Deno\.env\.get\(\s*["']([A-Z_][A-Z0-9_]*)["']\s*\)/g)) names.add(m[1]);
  }
  return [...names];
}

/** يصنّف المتغيرات: public (مدمج بالبناء، يظهر للزائر) / platform (توفّره المنصة) / external (على العميل) / ignored. */
export function classifyEnv(names) {
  const required = [], pub = [], platform = [];
  for (const n of [...new Set(names)].sort()) {
    if (BUILTIN_ENV.has(n)) continue;
    if (PLATFORM_PROVIDED.includes(n)) { platform.push(n); continue; }
    if (PUBLIC_PREFIXES.some((p) => n.startsWith(p))) pub.push(n); else required.push(n);
  }
  return { required, public: pub, platform };
}

function detectFramework(pkg, files, root) {
  const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
  const has = (n) => n in deps;
  const cfg = (...names) => names.map((n) => text(files, root + n)).find((x) => x != null) ?? "";
  if (has("next")) { const c = cfg("next.config.js", "next.config.mjs", "next.config.ts", "next.config.cjs"); return /output\s*:\s*["']export["']/.test(c) ? { framework: "next-static", outputDir: "out", note: "Next.js بتصدير ثابت" } : { framework: "next", outputDir: null, server: true, note: "Next.js بوضع الخادم يحتاج Node runtime (غير مدعوم الآن)" }; }
  for (const s of ["nuxt", "@sveltejs/kit", "@remix-run/node", "@remix-run/react", "gatsby"]) if (has(s)) return s === "gatsby" ? { framework: "gatsby", outputDir: "public" } : { framework: s.replace(/^@/, "").replace(/\//g, "-"), outputDir: null, server: true, note: "إطار يحتاج Node runtime (غير مدعوم الآن)" };
  if (has("vite")) {
    const c = cfg("vite.config.js", "vite.config.ts", "vite.config.mjs", "vite.config.mts");
    const od = (c.match(/outDir\s*:\s*["']([^"']+)["']/) || [])[1] || "dist";
    const fw = has("vue") ? "vite-vue" : has("react") ? "vite-react" : has("svelte") ? "vite-svelte" : "vite";
    return { framework: fw, outputDir: od };
  }
  if (has("react-scripts")) return { framework: "cra", outputDir: "build" };
  if (has("@vue/cli-service")) return { framework: "vue-cli", outputDir: "dist" };
  if (has("astro")) return { framework: "astro", outputDir: "dist" };
  if (has("@angular/cli")) return { framework: "angular", outputDir: "dist", note: "Angular: المخرج في dist/<اسم المشروع>/browser (يُكتشف بعد البناء)" };
  if (pkg?.scripts?.build) return { framework: "generic-static-build", outputDir: "dist", note: "مخرجات البناء تُفترض في dist (يُتحقق بعد البناء)" };
  return { framework: "unknown", outputDir: null };
}

function packageManager(files, root) {
  if (files.has(root + "pnpm-lock.yaml")) return "pnpm"; if (files.has(root + "yarn.lock")) return "yarn"; if (files.has(root + "bun.lockb") || files.has(root + "bun.lock")) return "bun";
  return "npm";
}

/** نقطة الدخول: يبني البيان الكامل. root يأتي من findRoot. */
export function detectProject(files, root) {
  const risks = [], reasons = [];
  const addRisk = (level, code, message, extra = {}) => risks.push({ level, code, message, ...extra });
  const pkg = json(files, root + "package.json");
  if (files.has(root + "package.json") && !pkg) addRisk("high", "bad_package_json", "package.json غير صالح (JSON تالف)");
  const hasIndex = files.has(root + "index.html") || files.has(root + "public/index.html");
  const fn = new Set(), migs = [];
  for (const p of files.keys()) {
    if (!p.startsWith(root + "supabase/")) continue;
    const rel = p.slice((root + "supabase/").length);
    let m = rel.match(/^functions\/([A-Za-z0-9_-]+)\/index\.(ts|js|mjs)$/); if (m && !m[1].startsWith("_")) fn.add(m[1]);
    if (/^migrations\/[^/]+\.sql$/.test(rel)) migs.push(rel);
  }
  migs.sort();
  const functions = [...fn].sort();
  const fw = pkg ? detectFramework(pkg, files, root) : { framework: hasIndex ? "static" : "unknown", outputDir: hasIndex ? "." : null };
  const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
  const serverDeps = SERVER_FRAMEWORKS.filter((d) => d in deps && !["next-auth"].includes(d));
  const pm = pkg ? packageManager(files, root) : null;
  const scripts = pkg?.scripts || {};
  for (const k of ["preinstall", "install", "postinstall", "prepare", "prepublish"]) if (scripts[k]) addRisk("medium", "lifecycle_script", `سكربت دورة حياة «${k}» في المشروع — لا يُنفَّذ إلا داخل صندوق البناء المعزول`, { script: k });
  for (const [n, v] of Object.entries(deps)) { if (/^(git|git\+|https?:|file:|github:|link:)/.test(String(v))) addRisk("medium", "non_registry_dependency", `تبعية «${n}» من خارج سجل npm`, { name: n }); if (String(v) === "*" || String(v) === "latest") addRisk("low", "unpinned_dependency", `تبعية «${n}» بلا تثبيت إصدار`, { name: n }); }
  if (pkg && !files.has(root + "package-lock.json") && pm === "npm") addRisk("low", "no_lockfile", "لا package-lock.json: التبعيات غير مثبّتة (بناء غير قابل للتكرار)");
  if (pm && pm !== "npm") addRisk("low", "package_manager_converted", `مدير الحزم المكتشف ${pm}؛ البناء الحالي يستعمل npm فقط`);
  // البيئة
  const names = [];
  for (const p of files.keys()) if (p.startsWith(root) && isEnvExample(p)) names.push(...envNamesFromExample(text(files, p) || ""));
  names.push(...envNamesFromSource(files, root));
  const env = classifyEnv(names);
  // التصنيف
  let kind = "unsupported", supported = false, runtime = [];
  const server = fw.server || serverDeps.length > 0;
  if (server) { runtime.push("node-container"); reasons.push({ code: "needs_container_runtime", message: fw.note || `يعتمد على خادم Node طويل التشغيل (${serverDeps.join(", ") || fw.framework}) — يحتاج Node Container Runtime غير المتوفر بعد` }); }
  else if (pkg && !scripts.build && !hasIndex) reasons.push({ code: "no_build_script", message: "package.json بلا سكربت build ولا index.html" });
  else if (pkg && fw.framework === "unknown" && !scripts.build) reasons.push({ code: "unknown_framework", message: "إطار غير معروف وبلا سكربت build" });
  else if (!pkg && !hasIndex && !functions.length) reasons.push({ code: "no_entry", message: "لا index.html ولا package.json ولا دوال — لا يوجد ما يُنشر" });
  else {
    supported = true; runtime.push("static");
    if (functions.length) runtime.push("serverless");
    if (migs.length) runtime.push("database");
    kind = migs.length ? "fullstack" : functions.length ? "serverless" : "static";
  }
  if (functions.length && !server) { const tsOnly = functions.filter((n) => !files.has(`${root}supabase/functions/${n}/index.ts`)); if (tsOnly.length) addRisk("low", "js_function_entry", "دوال بمدخل js/mjs: يُفضَّل index.ts", { names: tsOnly }); }
  return {
    schema: 1, root, kind, supported, framework: fw.framework, packageManager: pm,
    build: { needed: !!(pkg && scripts.build && fw.outputDir !== "."), command: scripts.build ? "npm run build" : null, scriptName: scripts.build ? "build" : null, outputDir: fw.outputDir, note: fw.note || null },
    env, supabase: { functions, migrations: migs, config: files.has(root + "supabase/config.toml") },
    runtimeNeeds: runtime, reasons, risks,
    name: typeof pkg?.name === "string" ? pkg.name.slice(0, 80) : null,
  };
}
