/* تقييد شبكة مرحلة التثبيت: التثبيت يجري داخل netns خاص ليس فيه مسار للإنترنت إلا وكيل CONNECT مرشَّح بالمضيف (قائمة سماح)،
   يرفض: غير 443، عناوين IP صريحة، مضيفات خارج القائمة، وأي عنوان داخلي/loopback/link-local (metadata 169.254.169.254 وأخواته) عند الاتصال المباشر.
   إن وُجد وكيل صادر في بيئة المضيف (upstream) يُمرَّر عبره بعد التحقق من الاسم. يتطلب CAP_NET_ADMIN لإنشاء veth/netns؛ وإلا يفشل acquire() صراحةً (لا رجوع لشبكة المضيف). */
import http from "node:http";
import net from "node:net";
import dns from "node:dns/promises";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { CoreError } from "./errors.mjs";

export const DEFAULT_ALLOW = Object.freeze(["registry.npmjs.org"]);
const inCidr4 = (ip, base, bits) => { const n = (a) => a.split(".").reduce((x, y) => (x * 256 + (+y)) >>> 0, 0), m = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0; return (n(ip) & m) === (n(base) & m); };
/** هل العنوان داخلي/محجوز (يُرفض الاتصال به من الصندوق)؟ */
const blockedBase = (ip) => {
  if (net.isIPv4(ip)) return [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4]].some(([b, n]) => inCidr4(ip, b, n));
  if (net.isIPv6(ip)) { const l = ip.toLowerCase(); if (l === "::1" || l === "::" || /^f[cd]/.test(l) || /^fe[89ab]/.test(l) || /^ff/.test(l)) return true; const m = l.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/); return m ? blockedBase(m[1]) : false; }
  return true;
};
/** هل العنوان داخلي/محجوز؟ يشمل IPv6 الحامل لـIPv4 داخلي: mapped السداسي، NAT64 (64:ff9b::/96)، 6to4، Teredo، متوافق-IPv4، ونطاق التوثيق. مصدر وحيد لكل المستهلكين (وكيل الخروج، القارئ، استيراد WordPress). */
function v6Bytes(ip) {
  let s = String(ip).toLowerCase().split("%")[0], tail = null; const m4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(s); if (m4) { const o = m4[1].split(".").map(Number); s = s.slice(0, -m4[1].length) + ((o[0] << 8) | o[1]).toString(16) + ":" + ((o[2] << 8) | o[3]).toString(16); }
  const [a, b] = s.split("::"); if (s.split("::").length > 2) return null; const ha = a ? a.split(":") : [], hb = b !== undefined && b ? b.split(":") : []; if (b === undefined && ha.length !== 8) return null; const fill = b === undefined ? [] : Array(8 - ha.length - hb.length).fill("0"); const g = [...ha, ...fill, ...hb]; if (g.length !== 8) return null;
  const out = []; for (const x of g) { if (!/^[0-9a-f]{1,4}$/.test(x)) return null; const n = parseInt(x, 16); out.push(n >> 8, n & 255); } return out;
}
const dotted = (b, i) => `${b[i]}.${b[i + 1]}.${b[i + 2]}.${b[i + 3]}`;
export function isBlockedIp(ip) {
  if (blockedBase(ip)) return true; if (!net.isIPv6(ip)) return false; const b = v6Bytes(ip); if (!b) return true;
  const z = (from, to) => b.slice(from, to).every((x) => x === 0);
  if (z(0, 10) && b[10] === 255 && b[11] === 255) return blockedBase(dotted(b, 12));          // ::ffff:a.b.c.d (بالشكل السداسي أيضاً)
  if (z(0, 12)) return true;                                                                    // ::/96 متوافق-IPv4 و::
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && z(4, 12)) return blockedBase(dotted(b, 12)); // NAT64 64:ff9b::/96
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b) return true;           // 64:ff9b:1::/48 محلي
  if (b[0] === 0x20 && b[1] === 0x02) return blockedBase(dotted(b, 2));                          // 6to4
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0 && b[3] === 0) return true;                 // Teredo
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return true;          // توثيق 2001:db8::/32
  return false;
}

const hostAllowed = (h, allow) => allow.some((a) => h === a || h.endsWith("." + a));
const ip = (args) => { const r = spawnSync("ip", args, { encoding: "utf8", timeout: 8000 }); if (r.status !== 0) throw new CoreError("egress_setup_failed", "تعذّر إعداد شبكة العزل: " + String(r.stderr || r.error?.code || "").trim().slice(0, 140)); return r.stdout; };

export function createEgress({ allow = DEFAULT_ALLOW, upstream = process.env.HTTPS_PROXY || process.env.https_proxy || null, idleMs = 60000 } = {}) {
  const stats = { allowed: 0, denied: [] }; let slot = 0;
  const up = upstream ? new URL(upstream) : null;
  const deny = (sock, why, target) => { stats.denied.push({ target: String(target).slice(0, 80), why }); sock.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"); };
  const handler = async (req, sock, head) => {
    sock.setTimeout(idleMs, () => sock.destroy()); sock.on("error", () => {});
    const m = /^([A-Za-z0-9.-]+|\[[0-9a-fA-F:]+\]):(\d+)$/.exec(req.url || "");
    if (req.method !== "CONNECT" || !m) return deny(sock, "bad_request", req.url);
    const host = m[1].toLowerCase(), port = +m[2];
    if (port !== 443) return deny(sock, "port_not_allowed", req.url);
    if (net.isIP(host.replace(/^\[|\]$/g, "")) || /^\d+(\.\d+)*$/.test(host)) return deny(sock, "ip_literal", req.url);
    if (!hostAllowed(host, allow)) return deny(sock, "host_not_allowed", req.url);
    let target;
    if (up) target = net.connect(+up.port || 80, up.hostname);
    else { let addr; try { addr = (await dns.lookup(host, { all: true })).map((x) => x.address); } catch { return deny(sock, "dns_failed", req.url); } if (!addr.length || addr.some(isBlockedIp)) return deny(sock, "blocked_address", req.url); target = net.connect(443, addr[0]); }
    target.setTimeout(idleMs, () => target.destroy()); target.on("error", () => sock.destroy()); sock.on("close", () => target.destroy());
    if (up) {
      target.once("connect", () => { const auth = up.username ? `Proxy-Authorization: Basic ${Buffer.from(decodeURIComponent(up.username) + ":" + decodeURIComponent(up.password)).toString("base64")}\r\n` : ""; target.write(`CONNECT ${host}:443 HTTP/1.1\r\nHost: ${host}:443\r\n${auth}\r\n`); });
      let buf = Buffer.alloc(0);
      const onData = (d) => { buf = Buffer.concat([buf, d]); const i = buf.indexOf("\r\n\r\n"); if (i < 0) return; target.off("data", onData); if (!/^HTTP\/1\.[01] 200/.test(buf.toString("latin1", 0, 20))) return deny(sock, "upstream_refused", req.url); stats.allowed++; sock.write("HTTP/1.1 200 Connection Established\r\n\r\n"); const rest = buf.subarray(i + 4); if (rest.length) sock.write(rest); if (head?.length) target.write(head); sock.pipe(target); target.pipe(sock); };
      target.on("data", onData);
    } else target.once("connect", () => { stats.allowed++; sock.write("HTTP/1.1 200 Connection Established\r\n\r\n"); if (head?.length) target.write(head); sock.pipe(target); target.pipe(sock); });
  };
  return {
    stats, allow,
    /** يهيّئ netns + veth + وكيلاً مرشَّحاً. release() يفكّك كل شيء. */
    async acquire() {
      const id = randomBytes(3).toString("hex"), n = (++slot % 200) + 20, ns = "sbx" + id, hv = "sh" + id, cv = "sc" + id, hostIp = `10.77.${n}.1`, cliIp = `10.77.${n}.2`;
      const undo = [];
      try {
        ip(["netns", "add", ns]); undo.push(() => spawnSync("ip", ["netns", "del", ns]));
        ip(["link", "add", hv, "type", "veth", "peer", "name", cv]); undo.push(() => spawnSync("ip", ["link", "del", hv]));
        ip(["link", "set", cv, "netns", ns]);
        ip(["addr", "add", `${hostIp}/30`, "dev", hv]); ip(["link", "set", hv, "up"]);
        ip(["netns", "exec", ns, "ip", "addr", "add", `${cliIp}/30`, "dev", cv]); ip(["netns", "exec", ns, "ip", "link", "set", cv, "up"]); ip(["netns", "exec", ns, "ip", "link", "set", "lo", "up"]);
      } catch (e) { for (const u of undo.reverse()) u(); throw e; }
      const srv = http.createServer((q, r) => { r.writeHead(405).end(); }); srv.on("connect", handler);
      await new Promise((ok, bad) => { srv.once("error", bad); srv.listen(0, hostIp, ok); });
      const url = `http://${hostIp}:${srv.address().port}`;
      return { netns: ns, proxyUrl: url, env: { HTTPS_PROXY: url, https_proxy: url, npm_config_https_proxy: url, npm_config_proxy: url, NO_PROXY: "", no_proxy: "" },
        async release() { await new Promise((r) => srv.close(r)); srv.closeAllConnections?.(); for (const u of undo.reverse()) u(); } };
    },
  };
}
export function egressAvailable() { const n = "sbxprobe" + randomBytes(2).toString("hex"), r = spawnSync("ip", ["netns", "add", n], { encoding: "utf8" }); if (r.status !== 0) return false; spawnSync("ip", ["netns", "del", n]); return true; }
