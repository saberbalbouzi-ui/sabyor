/* مخزن حالة بسيط للمحرّكات: مساحات أسماء ns، مفاتيح، قيم JSON. تنفيذان: ذاكرة (اختبار) وPostgres (platform-core.sql). */
import { CoreError } from "./errors.mjs";
const NS_RE = /^[a-z][a-z0-9_:.-]{0,80}$/, KEY_RE = /^[A-Za-z0-9_:.@/+=-]{1,300}$/;
const chk = (ns, key) => { if (!NS_RE.test(ns) || (key != null && !KEY_RE.test(key))) throw new CoreError("bad_state_key", "مفتاح حالة غير صالح"); };
export function memoryState() {
  const m = new Map(); let seq = 0;
  return { kind: "memory",
    async get(ns, key) { chk(ns, key); const v = m.get(ns + "\0" + key); return v === undefined ? null : structuredClone(v); },
    async put(ns, key, value) { chk(ns, key); m.set(ns + "\0" + key, structuredClone(value)); },
    async delete(ns, key) { chk(ns, key); m.delete(ns + "\0" + key); },
    async list(ns, prefix = "") { chk(ns); return [...m].filter(([k]) => k.startsWith(ns + "\0" + prefix)).map(([k, v]) => ({ key: k.slice(ns.length + 1), value: structuredClone(v) })).sort((a, b) => (a.key < b.key ? -1 : 1)); },
    async append(ns, value) { chk(ns); const key = String(Date.now()).padStart(14, "0") + "-" + String(++seq).padStart(8, "0"); m.set(ns + "\0" + key, structuredClone(value)); return key; },
  };
}
/** exec(sql, params[]) → rows[] (كائنات). تُحقن: psql محلياً، أو Management API/اتصال مباشر في الإنتاج. */
export function pgState(exec) {
  return { kind: "pg",
    async get(ns, key) { chk(ns, key); const r = await exec("select value from platform_core.state where ns=$1 and key=$2", [ns, key]); return r[0] ? r[0].value : null; },
    async put(ns, key, value) { chk(ns, key); await exec("insert into platform_core.state(ns,key,value) values ($1,$2,$3::jsonb) on conflict (ns,key) do update set value=excluded.value, updated_at=now()", [ns, key, JSON.stringify(value)]); },
    async delete(ns, key) { chk(ns, key); await exec("delete from platform_core.state where ns=$1 and key=$2", [ns, key]); },
    async list(ns, prefix = "") { chk(ns); return (await exec("select key, value from platform_core.state where ns=$1 and key like $2 escape '\\' order by key", [ns, prefix.replace(/[\\%_]/g, "\\$&") + "%"])).map((r) => ({ key: r.key, value: r.value })); },
    async append(ns, value) { chk(ns); const r = await exec("insert into platform_core.state(ns,key,value) values ($1, lpad(extract(epoch from clock_timestamp())::bigint::text,14,'0') || '-' || lpad(nextval('platform_core.seq')::text,8,'0'), $2::jsonb) returning key", [ns, JSON.stringify(value)]); return r[0].key; },
  };
}
