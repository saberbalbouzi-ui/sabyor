/* أدوات اختبارات القبول: يرفع منظومة كاملة (حالة دائمة على القرص + تخزين قرصي + KMS محلي + JWT حقيقي + خادم HTTP حقيقي على منفذ محلي)،
   وعميل HTTP يرسل رأس Host صريحاً (API أو موقع مشروع). لا خدمة حيّة. */
import http from "node:http";
import { join } from "node:path";
import { createHmac } from "node:crypto";
import { createPlatformCore } from "../../src/core.mjs";
import { fileState } from "../../src/state.mjs";
import { fsStorage } from "../../src/storage.mjs";
import { localKms } from "../../src/kms.mjs";
import { jwtVerifier, memoryAccounts } from "../../src/auth.mjs";
import { localSslProvider, zoneResolver } from "../../src/adapters/ssl-local.mjs";

export const JWT_SECRET = "acceptance-jwt-secret-0123456789abcdef", API_HOST = "api.sabyor.test", KMS_PASS = "acceptance-test-passphrase-123456";
export const U = { A: "11111111-1111-4111-8111-111111111111", B: "22222222-2222-4222-8222-222222222222", C: "33333333-3333-4333-8333-333333333333" };
const b64u = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
export function mintToken(sub, { secret = JWT_SECRET, alg = "HS256", expIn = 31536000, now = Date.now(), aud = "authenticated" } = {}) {
  const h = b64u({ alg, typ: "JWT" }), p = b64u({ sub, aud, exp: Math.floor(now / 1000) + expIn, email: sub.slice(0, 4) + "@test.invalid", role: "authenticated" });
  return `${h}.${p}.${alg === "none" ? "" : createHmac("sha256", secret).update(h + "." + p).digest("base64url")}`;
}
export function hreq(port, { host, method = "GET", path = "/", headers = {}, body = null }) {
  return new Promise((ok, bad) => {
    const b = body == null ? null : Buffer.isBuffer(body) || body instanceof Uint8Array ? Buffer.from(body) : Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
    const r = http.request({ host: "127.0.0.1", port, method, path, headers: { Host: host, ...(b ? { "Content-Length": b.length } : {}), ...headers } }, (res) => { const ch = []; res.on("data", (d) => ch.push(d)); res.on("end", () => ok({ status: res.statusCode, headers: res.headers, body: Buffer.concat(ch) })); });
    r.on("error", bad); if (b) r.write(b); r.end();
  });
}
export async function boot(dir, { accounts = {}, clock = null, buildOpts = {}, jobOpts = {}, storageWrap = null, database = null, media = null, apiLimits = {}, kmsPass = KMS_PASS, ssl = {}, projectLimits, state: stateOverride = null, routerAuth = null, port: wantPort = 0, edge = null, siteOpts = {}, corsOrigins = [] } = {}) {
  const now = clock ? () => clock.t : () => Date.now();
  const state = stateOverride || fileState(join(dir, "state")); let storage = fsStorage(join(dir, "storage")); if (storageWrap) storage = storageWrap(storage);
  const sslp = localSslProvider({ dir: join(dir, "certs"), now, ...ssl }), dns = zoneResolver();
  const core = await createPlatformCore({ state, storage, kms: localKms({ passphrase: kmsPass }), auth: jwtVerifier({ hs256Secret: JWT_SECRET, now }), accounts: memoryAccounts(accounts), resolver: dns, sslProvider: sslp,
    domainSecret: "acceptance-domain-secret-0123456789", apiHosts: [API_HOST], buildOpts, jobOpts, database, media, apiLimits, now, routerAuth, edge, siteOpts, corsOrigins, ...(projectLimits ? {} : {}) });
  const port = await core.server.listen(wantPort);
  const api = (token, method, path, body, extra = {}) => hreq(port, { host: API_HOST, method, path, headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(body && !Buffer.isBuffer(body) && !(body instanceof Uint8Array) ? { "Content-Type": "application/json" } : {}), ...extra }, body });
  const site = (host, path = "/", o = {}) => hreq(port, { host, path, ...o });
  const J = (r) => JSON.parse(r.body.toString("utf8"));
  return { ...core, port, api, site, J, ssl: sslp, dns, state, storage, close: () => core.server.close() };
}
