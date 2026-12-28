// تبعيات الاختبار الحقيقية: قاعدة Postgres محلية عبر psql (SQL الفعلي لا محاكاة)، تخزين ملفات على القرص (كتابة وقراءة فعليتان)، ومعالج Pillow.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));

export function pg(envFile) {
  const e = Object.fromEntries(readFileSync(envFile, "utf8").trim().split(/\s+/).map((kv) => kv.split("=")));
  const base = [`-h`, e.D, `-p`, e.PORT, `-U`, `postgres`, `-d`, `t`, `-X`, `-At`, `-q`, `-v`, `ON_ERROR_STOP=1`];
  const run = (sql, vars = {}) => {
    const a = [...base]; for (const [k, v] of Object.entries(vars)) a.push("-v", `${k}=${v}`);
    const r = spawnSync(`${e.PGBIN}/psql`, a, { input: sql, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0) throw Object.assign(new Error((r.stderr || "psql_failed").trim().split("\n")[0]), { psql: true });
    return r.stdout.trim();
  };
  /** مثل PostgREST rpc: معاملات مسمّاة، النتيجة JSON. تُنفَّذ بدور service_role كما تفعل الدالة الطرفية. */
  const rpc = async (name, args) => {
    const keys = Object.keys(args), vars = {}; keys.forEach((k, i) => { if (args[k] !== null && args[k] !== undefined) vars["a" + i] = Array.isArray(args[k]) && args[k].every((x) => typeof x === "string" || typeof x === "number") ? "{" + args[k].map((x) => JSON.stringify(String(x))).join(",") + "}" : typeof args[k] === "object" ? JSON.stringify(args[k]) : String(args[k]); });
    const list = keys.map((k, i) => `${k} => ${args[k] === null || args[k] === undefined ? "NULL" : `:'a${i}'`}`).join(", ");
    const out = run(`set role service_role; select to_jsonb(public.${name}(${list}))::text;`, vars).split("\n").filter(Boolean).pop();
    return out === undefined || out === "null" ? null : JSON.parse(out);
  };
  /** SQL خام بهوية محدّدة (لاختبار RLS والصلاحيات): role = anon | authenticated | service_role | postgres */
  const as = (role, uid, sql) => run(`${role === "postgres" ? "" : `set role ${role};`} ${uid ? `select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', false);` : ""} ${sql}`);
  return { run, rpc, as };
}

export function fsStorage(root, { failPuts = 0, failAlways = false, hits = { put: 0, get: 0, remove: 0 } } = {}) {
  const st = { failPuts, failAlways, hits };
  const full = (p) => { const f = resolve(root, p); if (!f.startsWith(resolve(root) + sep)) throw new Error("path_escape"); return f; };
  return {
    state: st,
    async put(path, bytes) {
      st.hits.put++;
      if (st.failAlways || st.failPuts > 0) { st.failPuts--; throw Object.assign(new Error("storage_503"), { transient: true }); }
      const f = full(path); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, bytes);
    },
    async get(path) { st.hits.get++; const f = full(path); return existsSync(f) ? { bytes: new Uint8Array(readFileSync(f)) } : null; },
    async remove(paths) { st.hits.remove++; for (const p of paths) rmSync(full(p), { force: true }); },
    exists: (p) => existsSync(full(p)),
  };
}

export const pillow = {
  async process(bytes) {
    const r = spawnSync("python3", ["-I", join(HERE, "../../../../tools/media_process.py"), "--stdin"], { input: Buffer.from(bytes), maxBuffer: 128 * 1024 * 1024 });
    const j = JSON.parse(r.stdout.toString() || "{}"); if (j.error || !j.variants) throw Object.assign(new Error(j.error || "process_failed"), { code: "process_failed" });
    return j.variants.map((v) => ({ name: v.name, width: v.width, height: v.height, bytes: new Uint8Array(Buffer.from(v.b64, "base64")) }));
  },
};
