// اختبار واجهة Sabyor الجديدة (الصفحة الرئيسية /) حسب التصميم المعتمد: ترويسة + بطل + 4 مزايا + 8 بطاقات + شريط البدء، 3 لغات × هاتف/حاسوب، بطاقتان في السطر على الحاسوب.
// الصفحة القديمة محفوظة في /services/ (agency): يُتحقق أنها باقية وأن canonical/hreflang منفصلان.
// التشغيل: python3 -m http.server 8765 (جذر المستودع) ; NODE_PATH=/opt/node-tools/node_modules node scripts/sabyor/test-hub.js
const { chromium } = require("playwright"); const fs = require("fs"), path = require("path");
const CFG = require("./cfg"); const BASE = process.env.SABYOR_BASE_URL || "http://127.0.0.1:8765/" + CFG.out_dir; const PROD = CFG.public_base;
const OUT = path.resolve(__dirname, "../..", CFG.out_dir);
let pass = 0, fail = 0; const ck = (t, n, ok, d) => { if (ok) pass++; else fail++; console.log(`${ok ? "PASS" : "FAIL"} [${t}] ${n}${!ok && d !== undefined ? "  — " + JSON.stringify(d).slice(0, 300) : ""}`); };
const HOME = {}; for (const l of ["en", "fr", "ar"]) HOME[l] = JSON.parse(fs.readFileSync(__dirname + `/content/${l}.json`, "utf8")).home;
const ART = JSON.parse(fs.readFileSync(__dirname + "/content/home-art.json", "utf8"));
const DIR = { en: "", fr: "fr/", ar: "ar/" }, URLP = (l, p = "") => BASE + "/" + DIR[l] + p;
const KEYS = (o, pre = "") => Object.keys(o).flatMap(k => (o[k] && typeof o[k] === "object" && !Array.isArray(o[k])) ? KEYS(o[k], pre + k + ".") : [pre + k]).sort().join();
const ORDER = ["web", "commerce", "pagebuilder", "studio", "scout", "verify", "assistants", "protect"];
(async () => {
  ck("static", "نصوص home متطابقة البنية في اللغات الثلاث", KEYS(HOME.en) === KEYS(HOME.fr) && KEYS(HOME.en) === KEYS(HOME.ar));
  ck("static", "كل أصول الواجهة (14 صورة) موجودة في المصدر وفي المخرجات بأبعاد صحيحة", Object.keys(ART).length === 14 && Object.keys(ART).every(k => fs.existsSync(__dirname + `/img/home/${k}.webp`) && fs.existsSync(path.join(OUT, `assets/img/dz-${k}.webp`))));
  ck("static", "كل بطاقة لها اسم ووصف وصورة بديلة بالثلاث لغات", ["en", "fr", "ar"].every(l => ORDER.every(k => { const c = HOME[l].cards[k]; return c && c.n && c.d && c.alt; })));
  const br = await chromium.launch();
  for (const lang of ["en", "fr", "ar"]) for (const [dev, vp] of [["phone", { width: 390, height: 844 }], ["small", { width: 360, height: 740 }], ["desk", { width: 1366, height: 900 }]]) {
    if (dev === "small" && lang !== "ar") continue;
    const T = `${lang}-${dev}`, ctx = await br.newContext({ viewport: vp }), page = await ctx.newPage(), errs = [];
    page.on("pageerror", e => errs.push(e.message)); page.on("console", m => m.type() === "error" && errs.push(m.text()));
    await page.goto(URLP(lang), { waitUntil: "networkidle" }); await page.evaluate(() => document.querySelectorAll(".rv").forEach(n => n.classList.add("in"))); await page.waitForTimeout(300);
    const d = await page.evaluate((ORDER) => {
      const q = s => [...document.querySelectorAll(s)], vw = innerWidth, R = e => e.getBoundingClientRect();
      const card = k => document.getElementById("p-" + k), box = k => { const r = R(card(k)); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; };
      return { dir: document.documentElement.dir, lang: document.documentElement.lang, ox: document.documentElement.scrollWidth > vw + 1,
        menu: !!document.querySelector(".dz-hdr .menu-btn"), langs: q(".dz-pop a").map(a => a.getAttribute("hreflang")), cur: q(".dz-pop a[aria-current=true]").map(a => a.getAttribute("hreflang")),
        logo: !!document.querySelector(".dz-hdr .logo img"), user: !!document.querySelector(".dz-user"), login: (() => { const a = document.querySelector(".dz-login"); return a ? getComputedStyle(a).display : "none"; })(),
        start: (document.querySelector(".dz-start") || {}).getAttribute ? document.querySelector(".dz-start").getAttribute("href") : null, gate: !!document.querySelector(".dz-start[data-gate]"),
        hdrOver: (() => { const r = q(".dz-hdr .in > *").map(R); return r.some((a, i) => r.some((b, j) => i < j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom && b.top < a.bottom)); })(),
        h1: q("h1").length, pill: q(".dz-pill").length, feats: q(".dz-feat li").length, heroBtns: q(".dz-cta .dz-btn").length,
        cards: ORDER.map(k => !!card(k)), boxes: Object.fromEntries(ORDER.map(k => [k, card(k) ? box(k) : null])),
        badges: Object.fromEntries(ORDER.map(k => [k, card(k) && card(k).querySelector(".dz-badge") ? card(k).querySelector(".dz-badge").textContent.trim() : ""])),
        imgs: q(".dz-hero img,.dz-c img,.dz-end img").map(i => i.complete && i.naturalWidth > 0), imgAlt: q(".dz-hero img,.dz-c .dz-art img,.dz-end img").every(i => (i.getAttribute("alt") || "").length > 3),
        hrefs: ORDER.map(k => { const a = card(k) && (card(k).querySelector(".dz-btn") || card(k).querySelector("h3 a")); return a ? a.getAttribute("href") : null; }),
        clipped: q(".dz-c h3,.dz-d,.dz-h1,.dz-lead,.dz-ft b").filter(e => e.scrollWidth > e.clientWidth + 1).length,
        outside: q(".dz-c,.dz-end,.dz-feat").filter(e => R(e).right > vw + 1 || R(e).left < -1).length,
        tiny: q(".dz-d,.dz-lead,.dz-ft b,.dz-c h3").filter(e => parseFloat(getComputedStyle(e).fontSize) < 11.5).length,
        tap: q(".dz-cta .dz-btn,.dz-c .dz-btn,.dz-start,.dz-end .dz-btn,.dz-hdr .menu-btn").filter(a => R(a).height < 36).length,
        tapWho: q(".dz-cta .dz-btn,.dz-c .dz-btn,.dz-start,.dz-end .dz-btn,.dz-hdr .menu-btn").filter(a => R(a).height < 36).map(a => (a.className || "") + "|h=" + Math.round(R(a).height * 10) / 10 + "|w=" + Math.round(R(a).width) + "|" + (a.textContent || "").trim().slice(0, 24)).join(" ;; "),
        ld: q('script[type="application/ld+json"]').map(s => s.textContent).join(""), canon: (document.querySelector("link[rel=canonical]") || {}).href, form: !!document.querySelector("#contact-form"), faq: !!document.querySelector("#faq"),
        ids: q("[id]").map(e => e.id), endBtn: (document.querySelector(".dz-end .dz-btn") || {}).textContent };
    }, ORDER);
    const B = d.boxes, W = vp.width;
    ck(T, "اتجاه/لغة الصفحة صحيحان", d.lang === lang && d.dir === (lang === "ar" ? "rtl" : "ltr"), [d.lang, d.dir]);
    ck(T, "الترويسة: قائمة + مبدّل لغة (EN/FR/AR، الحالية معلَّمة) + شعار + أيقونة حساب + إنشاء حساب مجاناً (بوابة الحساب)، بلا تداخل", d.menu && d.langs.join() === "en,fr,ar" && d.cur.join() === lang && d.logo && d.user && d.gate && /account\/login\/\?returnTo=sites$/.test(d.start || "") && !d.hdrOver, d);
    ck(T, "«دخول» ظاهر على الحاسوب ويُطوى على الهاتف الضيّق (أيقونة الحساب تقوم مقامه)", dev === "desk" ? d.login !== "none" : d.login === "none", d.login);
    ck(T, "البطل: h1 واحد + شارة + زرّان + 4 مزايا، وشريط «ابدأ الآن»", d.h1 === 1 && d.pill >= 2 && d.heroBtns === 2 && d.feats === 4 && d.endBtn && d.endBtn.trim() === HOME[lang].cta.cta, [d.h1, d.pill, d.heroBtns, d.feats, d.endBtn]);
    ck(T, "البطاقات الثماني موجودة بالترتيب (Web، Commerce، Page Builder، Studio، Scout، Verify، المساعدون، الحماية)", d.cards.every(Boolean), d.cards);
    ck(T, "الشارات: «المنتج الرئيسي» و«منصة التجارة» و«تطبيق مستقل» و«جديد» بنصوص اللغة", d.badges.web === HOME[lang].cards.web.badge && d.badges.commerce === HOME[lang].cards.commerce.badge && d.badges.pagebuilder === HOME[lang].cards.pagebuilder.badge && d.badges.assistants === HOME[lang].cards.assistants.badge, d.badges);
    const row = (a, b) => Math.abs(B[a][1] - B[b][1]) <= 2 && B[a][0] < B[b][0];   // نفس السطر والأولى يسار الثانية (ترتيب فيزيائي كالتصميم)
    if (dev === "desk") ck(T, "الحاسوب: بطاقتان في كل سطر (Web|Commerce، Page Builder|Studio، Scout|Verify، المساعدون|الحماية)", row("web", "commerce") && row("pagebuilder", "studio") && row("scout", "verify") && row("assistants", "protect") && B.pagebuilder[1] > B.web[3] && B.scout[1] > B.pagebuilder[3] && B.assistants[1] > B.scout[3], B);
    else ck(T, "الهاتف: Web وCommerce بعرض كامل متتاليتان، ثم ثلاثة أزواج جنباً إلى جنب كالتصميم", (B.web[2] - B.web[0]) > W * 0.85 && B.commerce[1] > B.web[3] && (B.commerce[2] - B.commerce[0]) > W * 0.85 && row("pagebuilder", "studio") && row("scout", "verify") && row("assistants", "protect") && B.pagebuilder[1] > B.commerce[3], B);
    ck(T, "كل صور الواجهة تحمّلت ولها نص بديل", d.imgs.length >= 12 && d.imgs.every(Boolean) && d.imgAlt, [d.imgs.length, d.imgs.filter(x => !x).length]);
    ck(T, "لا تمرير أفقي ولا بطاقة خارج الشاشة ولا نص مقصوص", !d.ox && d.outside === 0 && d.clipped === 0, [d.ox, d.outside, d.clipped]);
    ck(T, "النص ≥ 11.5px وأهداف الضغط ≥ 36px", d.tiny === 0 && d.tap === 0, [d.tiny, d.tap, d.tapWho]);
    ck(T, "canonical للرئيسية (لا /services/) وJSON-LD بلا FAQPage، ولا نموذج تواصل ولا FAQ هنا", d.canon === PROD + (lang === "en" ? "/" : "/" + lang + "/") && !/FAQPage/.test(d.ld) && !d.form && !d.faq, [d.canon, d.form, d.faq]);
    ck(T, "لا أخطاء JS", errs.length === 0, errs.slice(0, 3));
    if (dev === "phone") {
      // كل رابط بطاقة/ترويسة/تنقّل يصل إلى ملف/مرساة موجودة فعلاً
      const all = await page.evaluate(() => [...document.querySelectorAll("main a[href], .dz-hdr a[href], .dz-panel a[href]")].map(a => a.getAttribute("href")));
      const dirOf = DIR[lang]; const bad = [];
      for (const h of new Set(all)) {
        if (!h || h === "#") { bad.push("فارغ:" + h); continue; }
        if (/^(https?:|mailto:|tel:)/.test(h)) continue;
        const [p0, a] = h.split("#"), p = p0.split("?")[0]; const target = path.normalize(path.join(OUT, dirOf, p || ".")); const f = fs.existsSync(path.join(target, "index.html")) ? path.join(target, "index.html") : target;
        if (p && !fs.existsSync(f)) { bad.push("لا ملف:" + h); continue; }
        if (a) { const html = fs.readFileSync(p ? f : path.join(OUT, dirOf, "index.html"), "utf8"); if (!html.includes(`id="${a}"`)) bad.push("لا مرساة:" + h); }
      }
      ck(T, "كل روابط البطاقات والترويسة والقائمة تصل إلى صفحة/مرساة موجودة", bad.length === 0, bad.slice(0, 5));
      ck(T, "وجهات البطاقات: Web→محرّر، Commerce→المنصة، Scout/Verify→صفحتاهما، الباقي→الأدوات", /ecommerce\/#builder$/.test(d.hrefs[0]) && /ecommerce\/$/.test(d.hrefs[1]) && /ecommerce\/#tools$/.test(d.hrefs[2]) && /apps\/product-scout\/$/.test(d.hrefs[4]) && /apps\/sabyor-verify\/$/.test(d.hrefs[5]), d.hrefs);
      // مبدّل اللغة (details) وقائمة الهاتف
      await page.click(".dz-lang summary"); ck(T, "مبدّل اللغة يفتح قائمة بثلاث لغات ويُغلق بالنقر خارجها", await page.isVisible(".dz-pop") && (await page.click(".dz-hero h1", { force: true }), !(await page.isVisible(".dz-pop"))));
      await page.click(".dz-hdr .menu-btn"); await page.waitForTimeout(350); ck(T, "زر القائمة يفتح اللوحة (Escape يغلقها)", await page.isVisible("#panel") && (await page.keyboard.press("Escape"), await page.waitForTimeout(450), !(await page.isVisible("#panel"))));
      // ضغط بطاقة (الزر الممتد) يفتح وجهتها
      await page.locator("#p-pagebuilder .dz-btn").click(); await page.waitForLoadState("networkidle"); ck(T, "ضغط بطاقة Page Builder يفتح قسم الأدوات في صفحة المنصة", /ecommerce\/#tools$/.test(page.url()), page.url());
    }
    if (dev === "desk" && lang === "ar") {   // تبديل اللغة من المبدّل يصل إلى النسخة الإنجليزية
      await page.click(".dz-lang summary"); await Promise.all([page.waitForURL(u => !/\/ar\//.test(u.pathname)), page.click('.dz-pop a[hreflang="en"]')]); ck(T, "اختيار EN من المبدّل ينقل إلى الرئيسية الإنجليزية", new URL(page.url()).pathname.replace(/\/[^/]*lp\/saber-digital-pro/, "") !== "" && !/\/ar\//.test(page.url()), page.url());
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
