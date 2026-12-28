/* محوّل Postgres عبر psql/pg_dump (للاختبار المحلي والأدوات). الإنتاج يحتاج محوّلاً بنفس الواجهة (Management API أو اتصال مباشر). */
import { spawnSync } from "node:child_process";
import { CoreError } from "../errors.mjs";

export function psqlAdmin({ bin, host, port, db, user = "postgres", runAs = null, env = {} }) {
  const base = ["-h", host, "-p", String(port), "-U", user, "-d", db, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"];
  const exec = (cmd, args, input) => {
    const full = runAs ? ["runuser", ["-u", runAs, "--", `${bin}/${cmd}`, ...args]] : [`${bin}/${cmd}`, args];
    const r = spawnSync(full[0], full[1], { input, encoding: cmd === "pg_dump" ? "buffer" : "utf8", maxBuffer: 256 * 1024 * 1024, env: { PATH: process.env.PATH, ...env } });
    if (r.status !== 0) throw new CoreError("db_error", String(r.stderr || "psql_failed").trim().split("\n").find((l) => /ERROR|FATAL|error/.test(l)) || "db_error", { stderr: String(r.stderr).slice(0, 500) });
    return r.stdout;
  };
  return {
    kind: "psql",
    run: (sql) => { exec("psql", base, sql); },
    /** نص غير موثوق (هجرات العملاء): يُمرَّر بـ -c فيُرسَل كاملاً للخادم ولا تُفسَّر أوامر psql (\\!, \\copy, \\i …) إطلاقاً. */
    runUntrusted: (sql) => { exec("psql", [...base, "-c", sql]); },
    /** اتصال حقيقي بهوية دور المشروع (لا SET ROLE من جلسة مدير): لا مجال للعودة إلى صلاحيات أعلى مهما كان النص. */
    connectAs: (role, password) => ({ runUntrusted: (sql) => { const a = ["-h", host, "-p", String(port), "-U", role, "-d", db, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql]; const r = runAs ? spawnSync("runuser", ["-u", runAs, "--", `${bin}/psql`, ...a], { encoding: "utf8", env: { PATH: process.env.PATH, ...(password ? { PGPASSWORD: password } : {}) } }) : spawnSync(`${bin}/psql`, a, { encoding: "utf8", env: { PATH: process.env.PATH, ...(password ? { PGPASSWORD: password } : {}) } }); if (r.status !== 0) throw new CoreError("db_error", String(r.stderr || "psql_failed").trim().split("\n").find((l) => /ERROR|FATAL|error/.test(l)) || "db_error", { stderr: String(r.stderr).slice(0, 500) }); } }),
    /** استعلام يعيد صفوفاً: يُلفّ JSON. */
    query: (sql) => { const out = exec("psql", base, `select coalesce(json_agg(t), '[]'::json)::text from (${sql.replace(/;\s*$/, "")}) t;`).trim(); return JSON.parse(out || "[]"); },
    /** جملة معدِّلة مع RETURNING: تُلفّ كـCTE في أعلى المستوى (لا داخل استعلام فرعي). */
    mutate: (sql) => JSON.parse(exec("psql", base, `with r as (${sql.replace(/;\s*$/, "")}) select coalesce(json_agg(r), '[]'::json)::text from r;`).trim() || "[]"),
    dump: (schema) => { const a = ["-h", host, "-p", String(port), "-U", user, "-d", db, "--schema=" + schema, "--no-owner", "--no-privileges", "--no-comments"]; const o = exec("pg_dump", a); return new Uint8Array(o); },
  };
}
