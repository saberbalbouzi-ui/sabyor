/* Postgres محلي مؤقت لاختبار محرّك القاعدة (لا اتصال بأي قاعدة حيّة). يُرجع null إن لم تتوفر الأدوات. */
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, readdirSync, existsSync } from "node:fs";
import { psqlAdmin } from "../../src/adapters/psql.mjs";

export function startPg({ dir, port, dbs = ["customers"] }) {
  const root = "/usr/lib/postgresql"; if (!existsSync(root)) return null;
  const ver = readdirSync(root).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop(); if (!ver) return null;
  const bin = `${root}/${ver}/bin`, isRoot = process.getuid?.() === 0, runAs = isRoot ? "postgres" : null;
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true, mode: 0o700 }); if (isRoot) spawnSync("chown", ["postgres:postgres", dir]);
  const sh = (cmd, args, o = {}) => (runAs ? spawnSync("runuser", ["-u", runAs, "--", cmd, ...args], { encoding: "utf8", ...o }) : spawnSync(cmd, args, { encoding: "utf8", ...o }));
  let r = sh(`${bin}/initdb`, ["-D", `${dir}/data`, "-A", "trust", "-U", "postgres", "-E", "UTF8", "--locale=C.UTF-8"]); if (r.status !== 0) return null;
  r = sh(`${bin}/pg_ctl`, ["-D", `${dir}/data`, "-o", `-p ${port} -k ${dir} -c listen_addresses='' -c fsync=off -c max_connections=60`, "-l", `${dir}/log`, "-w", "start"]); if (r.status !== 0) return null;
  const admin = (db) => psqlAdmin({ bin, host: dir, port, db, runAs });
  for (const d of dbs) admin("postgres").run(`create database ${d};`);
  return { bin, dir, port, runAs, admin, stop() { sh(`${bin}/pg_ctl`, ["-D", `${dir}/data`, "stop", "-m", "fast"]); rmSync(dir, { recursive: true, force: true }); } };
}
