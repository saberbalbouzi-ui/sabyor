/* محرّك البناء: يبني مشاريع العملاء داخل صندوق معزول. لا يشغّل شيفرة العميل على المضيف مباشرة أبداً.
   العزل المُنفَّذ (Linux user namespaces، بلا صلاحيات root): شبكة معزولة في مرحلة البناء، mount namespace يخفي /tmp /root /home /var/tmp /srv /mnt،
   بيئة نظيفة (env -i) بلا أي سرّ من المنصة، حدود موارد (cpu/ملف/عمليات/ملفات مفتوحة/ذاكرة Node)، مهلة مع قتل مجموعة العمليات، سقف مخرجات، فحص المخرجات (لا روابط رمزية).
   حدود صادقة: مرحلة التثبيت تحتاج الشبكة (سجل npm) ولا تُصفَّى بحسب المضيف هنا؛ سقف القرص يُفحَص بعد البناء + حد حجم الملف الواحد.
   إن لم يتوفر الصندوق: يرفض بناء المشاريع التي تحتاج تنفيذاً (sandbox_unavailable) ولا يعود لتشغيل بلا عزل. */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, readdirSync, lstatSync, rmSync, existsSync, mkdtempSync } from "node:fs";
import { join, dirname, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { CoreError } from "./errors.mjs";
import { makeRedactor } from "./redact.mjs";
import { isPublishable } from "./policy.mjs";

export const BUILD_LIMITS = Object.freeze({ installTimeoutMs: 300000, buildTimeoutMs: 300000, cpuSeconds: 600, fileMb: 256, maxProcs: 512, maxOpenFiles: 4096, nodeHeapMb: 2048, maxLogBytes: 64000, outputMaxFiles: 5000, outputMaxBytes: 300 * 1024 * 1024, outputFileMaxBytes: 50 * 1024 * 1024, diskMaxBytes: 1024 * 1024 * 1024 });
const HIDE = ["/tmp", "/var/tmp", "/root", "/home", "/srv", "/run/user", "/var/lib", "/var/log", "/var/spool", "/etc/ssh", "/etc/ssl/private", "/etc/sudoers.d", "/etc/letsencrypt", "/boot", "/mnt-host"];
const HIDE_FILES = ["/etc/shadow", "/etc/shadow-", "/etc/gshadow", "/etc/gshadow-", "/etc/sudoers", "/etc/security/opasswd"];

export function detectSandbox() {
  if (process.platform !== "linux") return { available: false, reason: "not_linux" };
  const r = spawnSync("unshare", ["-rnmpf", "--mount-proc", "bash", "-c", "mount -t tmpfs tmpfs /mnt && true"], { timeout: 8000 });
  return r.status === 0 ? { available: true, mode: "userns+netns+mountns+pidns" } : { available: false, reason: "unshare_failed", detail: String(r.stderr || "").slice(0, 120) };
}

const safeRel = (p) => { if (!p || p.startsWith("/") || p.includes("\0") || p.split("/").some((s) => s === ".." )) throw new CoreError("bad_path", "مسار غير آمن: " + p.slice(0, 60)); return p; };
function writeTree(dir, files) { for (const [p, u8] of files) { const f = join(dir, ...safeRel(p).split("/")); if (!resolve(f).startsWith(resolve(dir) + sep)) throw new CoreError("bad_path", "خروج عن مجلد البناء"); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, u8); } }
function walkOut(root, rel, out, lim) {
  for (const name of readdirSync(join(root, rel))) {
    const r = rel ? rel + "/" + name : name, st = lstatSync(join(root, r));
    if (st.isSymbolicLink()) throw new CoreError("output_symlink", "رابط رمزي في مخرجات البناء مرفوض", { path: r });
    if (st.isDirectory()) { walkOut(root, r, out, lim); continue; }
    if (!st.isFile()) throw new CoreError("output_special", "ملف خاص في المخرجات", { path: r });
    if (st.size > lim.outputFileMaxBytes) throw new CoreError("output_too_large", "ملف مخرجات أكبر من الحد", { path: r });
    out.bytes += st.size; if (++out.n > lim.outputMaxFiles || out.bytes > lim.outputMaxBytes) throw new CoreError("output_too_large", "حجم/عدد مخرجات البناء يفوق الحد");
    out.files.set(r, new Uint8Array(readFileSync(join(root, r))));
  }
}
function dirSize(d) { let t = 0; for (const n of readdirSync(d)) { const p = join(d, n), st = lstatSync(p); t += st.isDirectory() ? dirSize(p) : st.size; if (t > 4e9) break; } return t; }

/** يشغّل أمراً داخل الصندوق. network=false يعزل الشبكة. expose: ملفات تُربط للقراءة (مثل شهادة CA لمرحلة التثبيت). */
export function runSandboxed({ cwd, argv, env, network = false, timeoutMs, limits = BUILD_LIMITS, expose = {}, redact = (x) => x, hide = HIDE, signal = null, egress = null }) {
  const script = `set -e
mount -t tmpfs tmpfs /mnt; mkdir /mnt/w; mount --bind "$SBX_WORK" /mnt/w
${Object.keys(expose).map((_, i) => `touch /mnt/x${i}; mount --bind "$SBX_X${i}" /mnt/x${i} 2>/dev/null || true`).join("\n")}
for d in ${hide.join(" ")}; do [ -d "$d" ] && mount -t tmpfs tmpfs "$d" 2>/dev/null || true; done
for f in ${HIDE_FILES.join(" ")}; do [ -e "$f" ] && mount --bind /dev/null "$f" 2>/dev/null || true; done
mkdir -p /mnt/w/.home /mnt/w/.tmp
cd /mnt/w
ulimit -t ${limits.cpuSeconds}; ulimit -f ${limits.fileMb * 2048}; ulimit -u ${limits.maxProcs}; ulimit -n ${limits.maxOpenFiles}
exec env -i "$@"`;
  // egress: شبكة التثبيت داخل netns خاص لا يصله إلا وكيل مرشَّح بالمضيف (لا مسار آخر للإنترنت). بلا egress: network=true يعني شبكة المضيف (مرفوض في الإنتاج).
  const flags = network ? ["-rmpf", "--mount-proc"] : ["-rnmpf", "--mount-proc"];
  const prefix = egress ? ["ip", "netns", "exec", egress.netns, "unshare"] : ["unshare"];
  const ctl = { SBX_WORK: cwd, PATH: process.env.PATH || "/usr/bin:/bin" };
  Object.values(expose).forEach((src, i) => (ctl["SBX_X" + i] = src));
  const baseEnv = { PATH: ctl.PATH, HOME: "/mnt/w/.home", TMPDIR: "/mnt/w/.tmp", NODE_ENV: "production", CI: "1", NODE_OPTIONS: `--max-old-space-size=${limits.nodeHeapMb}`, LANG: "C.UTF-8", ...(egress?.env || {}), ...env };
  const kv = Object.entries(baseEnv).map(([k, v]) => `${k}=${v}`);
  return new Promise((done) => {
    const t0 = Date.now(); let out = "", killed = false;
    if (signal?.aborted) return done({ code: 130, timedOut: false, cancelled: true, ms: 0, output: "cancelled" });
    const p = spawn(prefix[0], [...prefix.slice(1), ...flags, "bash", "-c", script, "sbx", ...kv, ...argv], { env: ctl, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let cancelled = false; const onAbort = () => { cancelled = true; try { process.kill(-p.pid, "SIGKILL"); } catch { /* */ } };
    signal?.addEventListener("abort", onAbort, { once: true });
    const take = (d) => { if (out.length < limits.maxLogBytes) out += d; else if (!out.endsWith("…[مقتطع]")) out += "…[مقتطع]"; };
    p.stdout.on("data", take); p.stderr.on("data", take);
    const timer = setTimeout(() => { killed = true; try { process.kill(-p.pid, "SIGKILL"); } catch { /* */ } }, timeoutMs);
    p.on("close", (code, sig) => { clearTimeout(timer); signal?.removeEventListener("abort", onAbort); try { process.kill(-p.pid, "SIGKILL"); } catch { /* بقايا */ } done({ code: cancelled ? 130 : killed ? 124 : code ?? 1, cancelled, timedOut: killed && !cancelled, signal: sig, ms: Date.now() - t0, output: redact(out) }); });
    p.on("error", (e) => { clearTimeout(timer); signal?.removeEventListener("abort", onAbort); done({ code: 127, timedOut: false, ms: Date.now() - t0, output: "spawn_error:" + e.code }); });
  });
}

/** يبني المشروع. files: Map، manifest: من importProject. env: متغيرات البناء المسموحة فقط (عامة). */
export async function buildProject({ files, manifest, env = {}, workRoot = tmpdir(), limits = {}, passInstallEnv = {}, caFile = null, sandbox = detectSandbox(), secretValues = [], signal = null, egress = null, onLog = null }) {
  const lim = { ...BUILD_LIMITS, ...limits }, redact = makeRedactor([...secretValues, ...Object.values(env)]);
  const logs = [], t0 = Date.now(); const pushLog = (l) => { logs.push(l); try { onLog?.(l); } catch { /* */ } };
  const finish = (r) => ({ logs, ms: Date.now() - t0, ...r });
  // لا بناء: مشروع ثابت جاهز
  if (!manifest.build?.needed) {
    const out = new Map(); for (const [p, u8] of files) out.set(p, u8);
    return finish({ ok: true, executed: false, outputFiles: out, outputDir: manifest.build?.outputDir || "." });
  }
  if (!sandbox.available) return finish({ ok: false, executed: false, error: { code: "sandbox_unavailable", message: "الصندوق المعزول غير متاح على هذا المضيف؛ لا يُشغَّل بناء بلا عزل" } });
  const base = mkdtempSync(join(workRoot, "sbx-build-")), work = join(base, "w");
  let eg = null;
  try {
    mkdirSync(work, { recursive: true, mode: 0o700 }); writeTree(work, files);
    const hasDeps = Object.keys({ ...(JSON.parse(new TextDecoder().decode(files.get("package.json") || new Uint8Array())).dependencies || {}), ...(JSON.parse(new TextDecoder().decode(files.get("package.json") || new Uint8Array())).devDependencies || {}) }).length > 0;
    if (hasDeps) {
      if (egress) eg = await egress.acquire();
      const cmd = files.has("package-lock.json") ? ["npm", "ci"] : ["npm", "install"];
      const r = await runSandboxed({ cwd: work, argv: [...cmd, "--ignore-scripts", "--include=dev", "--no-audit", "--no-fund", "--loglevel=error"], env: { ...passInstallEnv, ...(caFile ? { npm_config_cafile: "/mnt/x0", NODE_EXTRA_CA_CERTS: "/mnt/x0" } : {}) }, network: true, signal, egress: eg, timeoutMs: lim.installTimeoutMs, limits: lim, expose: caFile ? { ca: caFile } : {}, redact });
      if (eg) { await eg.release().catch(() => {}); eg = null; }
      pushLog({ phase: "install", code: r.code, ms: r.ms, timedOut: r.timedOut, output: r.output.slice(-8000) });
      if (r.cancelled) return finish({ ok: false, executed: true, error: { code: "cancelled", message: "أُلغي البناء" } });
      if (r.code !== 0) return finish({ ok: false, executed: true, error: { code: r.timedOut ? "install_timeout" : "install_failed", message: "فشل تثبيت التبعيات" } });
    }
    const b = await runSandboxed({ cwd: work, argv: ["npm", "run", manifest.build.scriptName || "build", "--silent"], env, network: false, signal, timeoutMs: lim.buildTimeoutMs, limits: lim, redact });
    pushLog({ phase: "build", code: b.code, ms: b.ms, timedOut: b.timedOut, output: b.output.slice(-8000) });
    if (b.cancelled) return finish({ ok: false, executed: true, error: { code: "cancelled", message: "أُلغي البناء" } });
    if (b.code !== 0) return finish({ ok: false, executed: true, error: { code: b.timedOut ? "build_timeout" : "build_failed", message: b.timedOut ? "انتهت مهلة البناء" : "فشل البناء" } });
    if (dirSize(work) > lim.diskMaxBytes) return finish({ ok: false, executed: true, error: { code: "disk_limit", message: "تجاوز البناء سقف القرص" } });
    const od = manifest.build.outputDir || "dist", outDir = join(work, ...od.split("/"));
    if (!resolve(outDir).startsWith(resolve(work) + sep) || !existsSync(outDir)) return finish({ ok: false, executed: true, error: { code: "no_output", message: `لم ينتج البناء المجلد «${od}»` } });
    const out = { files: new Map(), n: 0, bytes: 0 }; walkOut(outDir, "", out, lim);
    if (out.files.size === 0) return finish({ ok: false, executed: true, error: { code: "no_output", message: "مجلد المخرجات فارغ" } });
    return finish({ ok: true, executed: true, outputFiles: out.files, outputDir: od, metrics: { files: out.n, bytes: out.bytes } });
  } catch (e) {
    if (e instanceof CoreError) return finish({ ok: false, executed: true, error: { code: e.code, message: e.message } });
    throw e;
  } finally { if (eg) await eg.release().catch(() => {}); rmSync(base, { recursive: true, force: true }); }
}
