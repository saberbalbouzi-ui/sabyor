// اختبار واجهة Sabyor الجديدة (الصفحة الرئيسية /): كل تطبيقات لوحة الإدارة معروضة، الروابط تعمل، 3 لغات × هاتف/حاسوب، RTL، بلا تمرير أفقي ولا أخطاء JS.
// الصفحة القديمة محفوظة في /services/ (agency): يُتحقق أنها باقية وأن canonical/hreflang منفصلان.
// التشغيل: python3 -m http.server 8765 (جذر المستودع) ; NODE_PATH=/opt/node-tools/node_modules node scripts/sabyor/test-hub.js
const { chromium } = require("playwright"); const fs = require("fs"), path = require("path");
const CFG = require("./cfg"); const BASE = process.env.SABYOR_BASE_URL || "http://127.0.0.1:8765/" + CFG.out_dir; const PROD = CFG.public_base;
const OUT = path.resolve(__dirname, "../..", CFG.out_dir);
let pass = 0, fail = 0; const ck = (t, n, ok, d) => { if (ok) pass++; else fail++; console.log(`${ok ? "PASS" : "FAIL"} [${t}] ${n}${!ok && d !== undefined ? "  — " + JSON.stringify(d).slice(0, 300) : ""}`); };
const CAT = JSON.parse(fs.readFileSync(__dirname + "/content/hub-catalog.json", "utf8")), TOOLS = JSON.parse(fs.readFileSync(__dirname + "/content/tools.json", "utf8"));
const DIR = { en: "", fr: "fr/", ar: "ar/" }, URLP = (l, p = "") => BASE + "/" + DIR[l] + p;
const OWNER_NAMES = { en: ["SABYOR WEB", "SABYOR COMMERCE", "Sabyor Builder", "Sabyor Page Builder", "Sabyor Studio", "Sabyor Form", "Verify", "Product Scout", "Brand name generator"],
  fr: ["SABYOR WEB", "SABYOR COMMERCE", "Sabyor Builder", "Sabyor Page Builder", "Sabyor Studio", "Sabyor Form", "Verify", "Product Scout", "Générateur de noms de marque"],
  ar: ["SABYOR WEB", "SABYOR COMMERCE", "Sabyor Builder", "Sabyor Page Builder", "Sabyor Studio", "Sabyor Form", "Verify", "Product Scout", "مولّد أسماء العلامات"] };
(async () => {
  // ثوابت ساكنة: كل تطبيق مصدره «addons» موجود في tools.json (المولَّد من لوحة الإدارة) والعدّاد من الكتالوج
  ck("catalog", "كل تطبيقات addons في الكتالوج موجودة في tools.json (مولَّد من اللوحة)", CAT.apps.filter(a => a.src === "addons").every(a => TOOLS.addons.some(x => x.id === a.id)));
  ck("catalog", "15 تطبيقاً + نسختان، كلها في مجموعات معرَّفة، بلا تكرار", CAT.apps.length === 15 && CAT.editions.length === 2 && new Set(CAT.apps.map(a => a.id)).size === 15 && CAT.apps.every(a => CAT.groups.includes(a.g)));
  const br = await chromium.launch();
  for (const lang of ["en", "fr", "ar"]) for (const [dev, vp] of [["phone", { width: 390, height: 844 }], ["desk", { width: 1366, height: 900 }]]) {
    const T = `${lang}-${dev}`, ctx = await br.newContext({ viewport: vp }), page = await ctx.newPage(), errs = [];
    page.on("pageerror", e => errs.push(e.message)); page.on("console", m => m.type() === "error" && errs.push(m.text()));
    await page.goto(URLP(lang), { waitUntil: "networkidle" }); await page.evaluate(() => document.querySelectorAll(".rv").forEach(n => n.classList.add("in"))); await page.waitForTimeout(300);
    const d = await page.evaluate(() => {
      const q = s => [...document.querySelectorAll(s)], vw = innerWidth;
      return { dir: document.documentElement.dir, lang: document.documentElement.lang, ox: document.documentElement.scrollWidth > vw + 1, cards: q(".hub-card").length, eds: q(".hub-ed").length,
        names: q(".hub-card h4, .hub-ed h3").map(e => e.textContent.trim()), groups: q(".hub-card").map(c => c.closest(".grp").id),
        wide: q(".hub-card,.hub-ed,.hub-steps li,.hub-svc").filter(e => e.getBoundingClientRect().right > vw + 1 || e.getBoundingClientRect().left < -1).length,
        clipped: q(".hub-card h4,.hc-d,.hub-ed h3,.hub-hero .h1,.hub-hero .lead").filter(e => e.scrollWidth > e.clientWidth + 1).length,
        small: q(".hub-card .hc-d,.hub-ed .ed-d,.hub-steps p").filter(e => parseFloat(getComputedStyle(e).fontSize) < 14).length,
        hrefs: q(".hub-card .hc-more,.hub-ed .btn,.hub-svc a,.hub-gn a,.tags a,.nav a,.hub-all a").map(a => a.getAttribute("href")),
        navIds: q(".nav a[data-spy]").map(a => a.dataset.spy), ids: q("[id]").map(e => e.id), hasForm: !!document.querySelector("#contact-form"), faq: !!document.querySelector("#faq"),
        ld: [...document.querySelectorAll('script[type="application/ld+json"]')].map(s => s.textContent).join(""), h1: q("h1").length, canon: (document.querySelector('link[rel=canonical]') || {}).href,
        tap: q(".hub-card .hc-more,.hub-ed .btn,.hub-hero .btn").filter(a => { const r = a.getBoundingClientRect(); return r.height < 40; }).length };
    });
    ck(T, "اتجاه/لغة الصفحة صحيحان", d.lang === lang && d.dir === (lang === "ar" ? "rtl" : "ltr"), [d.lang, d.dir]);
    ck(T, "15 بطاقة تطبيق + بطاقتا نسخة المنتج", d.cards === 15 && d.eds === 2, [d.cards, d.eds]);
    ck(T, "كل بطاقة في مجموعتها الصحيحة (5 مجموعات)", JSON.stringify(d.groups) === JSON.stringify(CAT.groups.flatMap(g => CAT.apps.filter(a => a.g === g).map(() => "apps-" + g))), d.groups);
    ck(T, "أسماء المالك التسعة (WEB/COMMERCE/Builder/Page Builder/Studio/Form/Verify/Scout/اسم العلامة) ظاهرة", OWNER_NAMES[lang].every(n => d.names.some(x => x.includes(n))), OWNER_NAMES[lang].filter(n => !d.names.some(x => x.includes(n))));
    ck(T, "إضافات اللوحة الباقية ظاهرة بأسماء اللوحة (Smart/Cloner/Floaters/Speed/Protect/Agent/Voice/Ask)", ["smart", "cloner", "floaters", "speed", "protect", "agent", "voice", "ask"].every(id => d.names.includes(TOOLS.addons.find(x => x.id === id)[lang].n)));
    ck(T, "لا تمرير أفقي، لا بطاقة تخرج من الشاشة، لا نص مقصوص", !d.ox && d.wide === 0 && d.clipped === 0, [d.ox, d.wide, d.clipped]);
    ck(T, "نص البطاقات ≥ 14px وأهداف الضغط ≥ 40px", d.small === 0 && d.tap === 0, [d.small, d.tap]);
    ck(T, "h1 واحد، والمراسي (data-spy) كلها موجودة في الصفحة، ونموذج التواصل باقٍ، ولا FAQ هنا", d.h1 === 1 && d.navIds.every(i => d.ids.includes(i)) && d.hasForm && !d.faq, [d.h1, d.navIds, d.hasForm, d.faq]);
    ck(T, "canonical للرئيسية (لا /services/) وJSON-LD بلا FAQPage", d.canon === PROD + (lang === "en" ? "/" : "/" + lang + "/") && !/FAQPage/.test(d.ld), d.canon);
    ck(T, "لا أخطاء JS", errs.length === 0, errs.slice(0, 3));
    if (dev === "phone") {   // كل رابط داخلي يصل إلى ملف/مرساة موجودة فعلاً في المخرجات
      const dirOf = DIR[lang]; const bad = [];
      for (const h of d.hrefs) {
        if (!h || h === "#") { bad.push("فارغ:" + h); continue; }
        if (/^(https?:|mailto:|tel:)/.test(h)) continue;
        const [p0, a] = h.split("#"), p = p0.split("?")[0]; const target = path.normalize(path.join(OUT, dirOf, p || ".")); const f = fs.existsSync(path.join(target, "index.html")) ? path.join(target, "index.html") : target;
        if (p && !fs.existsSync(f)) { bad.push("لا ملف:" + h); continue; }
        if (a) { const html = fs.readFileSync(p ? f : path.join(OUT, dirOf, "index.html"), "utf8"); if (!html.includes(`id="${a}"`)) bad.push("لا مرساة:" + h); }
      }
      ck(T, "كل روابط البطاقات والتنقل تصل إلى صفحة/مرساة موجودة", bad.length === 0, bad.slice(0, 5));
      // ضغط بطاقة يفتح وجهتها
      const first = page.locator(".hub-card .hc-more").first(); const want = await first.getAttribute("href");
      await first.click(); await page.waitForLoadState("networkidle"); ck(T, "ضغط بطاقة Builder يفتح صفحة منصة التجارة عند قسم المحرّر", /ecommerce\/?#builder$/.test(page.url()) || /ecommerce\/#builder/.test(page.url()), [page.url(), want]);
    }
    await ctx.close();
  }
  // الصفحة القديمة محفوظة وقابلة للرجوع
  const sc = await br.newContext({ viewport: { width: 1366, height: 900 } }), sp = await sc.newPage();
  for (const lang of ["en", "fr", "ar"]) {
    await sp.goto(URLP(lang, "services/"), { waitUntil: "networkidle" });
    const s = await sp.evaluate(() => ({ svc: document.querySelectorAll("#services .card").length, faq: !!document.querySelector("#faq"), canon: (document.querySelector("link[rel=canonical]") || {}).href, ld: [...document.querySelectorAll('script[type="application/ld+json"]')].map(x => x.textContent).join(""), spy: [...document.querySelectorAll(".nav a[data-spy]")].map(a => a.dataset.spy), ids: [...document.querySelectorAll("[id]")].map(e => e.id), wa: document.querySelectorAll("a[data-wa]").length }));
    ck("services-" + lang, "الصفحة القديمة باقية كاملة: 9 خدمات + FAQ + 9 روابط واتساب + canonical مستقل + FAQPage", s.svc === 9 && s.faq && s.wa === 9 && s.canon === PROD + (lang === "en" ? "/" : "/" + lang + "/") + "services/" && /FAQPage/.test(s.ld), s);
    ck("services-" + lang, "تنقّل صفحة الخدمات داخلي (كل مراسيها موجودة فيها)", s.spy.length >= 5 && s.spy.every(i => s.ids.includes(i)), s.spy);
  }
  await sc.close(); await br.close();
  console.log(`\nPASS=${pass} FAIL=${fail}`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
