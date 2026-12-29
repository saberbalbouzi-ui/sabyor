/* طبقة الخروج المشتركة: isBlockedIp مصدر وحيد لوكيل الخروج والقارئ واستيراد WordPress — كل أشكال التحايل عبر IPv6/IPv4 المضمَّن. */
import test from "node:test";
import assert from "node:assert/strict";
import { isBlockedIp } from "../src/egress.mjs";
import { validateTarget } from "../src/wordpress/url.mjs";
import { readSite } from "../src/siteengine/index.mjs";

const BLOCKED = ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.0.9", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "240.0.0.1", "198.18.0.1",
  "::1", "::", "fe80::1", "fc00::1", "fd12::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a00:1", "::ffff:169.254.169.254",
  "64:ff9b::7f00:1", "64:ff9b::a00:1", "64:ff9b::a9fe:a9fe", "64:ff9b:1::1", "2002:7f00:1::1", "2002:a9fe:a9fe::1", "2001:0:4136:e378:8000:63bf:3fff:fdd2", "::7f00:1", "2001:db8::1", "not-an-ip"];
const ALLOWED = ["93.184.216.34", "8.8.8.8", "1.1.1.1", "2606:4700::1111", "2a00:1450:4001:81b::200e", "64:ff9b::808:808", "::ffff:808:808", "2002:808:808::1"];

test("isBlockedIp: كل الأشكال الداخلية محجوبة والعامة مسموحة", () => {
  for (const a of BLOCKED) assert.equal(isBlockedIp(a), true, "يجب حجب " + a);
  for (const a of ALLOWED) assert.equal(isBlockedIp(a), false, "يجب السماح " + a);
});

test("طبقات المستهلكين تستعمل المصدر الموحَّد (WordPress validateTarget + قارئ AI)", async () => {
  const mk = (address) => async () => [{ address, family: address.includes(":") ? 6 : 4 }];
  for (const a of ["::ffff:7f00:1", "64:ff9b::7f00:1", "2002:7f00:1::1", "::7f00:1", "10.0.0.5"]) {
    await assert.rejects(validateTarget("https://evil.example.com/", { resolve: mk(a) }), (e) => e.code === "ssrf_blocked", "WP " + a);
    await assert.rejects(readSite("https://evil.example.com/", { resolveHost: async () => [a], fetcher: async () => { throw new Error("لا يجب الوصول إلى الجالب"); } }), (e) => e.code === "blocked_host", "Reader " + a);
  }
  assert.ok((await validateTarget("https://ok.example.com/", { resolve: mk("93.184.216.34") })).address);
});
