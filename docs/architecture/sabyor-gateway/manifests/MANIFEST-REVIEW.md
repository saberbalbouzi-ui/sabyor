> **⚠ استُبدلت هذه الصفحة بـ `CLEANUP-PLAN-V2.md` (تصحيح: صفوف الإصدارات لا تُحذف بل تُنظَّف بـpurge). لا تعتمد البصمات المذكورة هنا.**

# Manifest التنظيف — للمراجعة فقط (لم يُحذف شيء)

أُنشئ: 2026-12-30T20:15:02Z · مشروع Supabase: `qsbhblhzhjbyufnzqhqo` · **الحالة: مقترح، غير معتمد.**

الموافقة ترتبط بهذه الملفات بالبصمة التالية؛ أي تغيير في الملف يُبطل الموافقة:

| الملف | SHA-256 |
|---|---|
| `MANIFEST-BATCH1.json` | `4a1c64a8ddc617feee777ada9d24181e441e89962ca782de114d25ecedbc4696` |
| `MANIFEST-BATCH2.json` | `dbdebe91e0e4ce9e77805ff1cb2222ed7a0e73fc7454446415c70e1b9aa9beb1` |

## الدفعة 1 (تجريبية مؤكدة: D وC)

| الفئة | العدد | المعرّف |
|---|---|---|
| مستخدم Auth | 1 | `596c3ec6-4897-4aba-b669-cae988ac94ff` · `webtest-d@sabyor-test.invalid` |
| عميل | 1 | `b09ed2e8-06ab-4505-a04c-f18267310d56` · handle `wtd` |
| موقع | 1 | `8f91cce6-f403-438b-b0aa-8d3c7e89a5d4` · sub `wt-d1` |
| مشروع ويب | 1 | `wt-dui` (wt-dui) |
| ربط الحافة `edge_bind` | 1 | `wt-dui` |
| ملفات Storage | 20 | القائمة أدناه (حاوية `sites`، مشروع `wt-ctest`) |
| صفوف `edge_versions` | 4 | مشروع `wt-ctest`، الحالة `staged`، لا نسخة حيّة |

**دليل أنها تجريبية:** أُنشئت اليوم بحساب `@sabyor-test.invalid` ومقبض `wt-*` عبر سكربتات اختبارية؛ لا `edge_live` ولا مسار نشط لها.

### ملفات الدفعة 1 (المسار الكامل)

- `sites/wt-ctest/v/vmya6cwb0-060825f8/.deploy.json` (770 B)
- `sites/wt-ctest/v/vmya6cwb0-060825f8/404.html` (450 B)
- `sites/wt-ctest/v/vmya6cwb0-060825f8/assets/site.css` (2696 B)
- `sites/wt-ctest/v/vmya6cwb0-060825f8/index.html` (2525 B)
- `sites/wt-ctest/v/vmya6cwb0-060825f8/robots.txt` (23 B)
- `sites/wt-ctest/v/vmya8t212-6d743a11/.deploy.json` (770 B)
- `sites/wt-ctest/v/vmya8t212-6d743a11/404.html` (450 B)
- `sites/wt-ctest/v/vmya8t212-6d743a11/assets/site.css` (2696 B)
- `sites/wt-ctest/v/vmya8t212-6d743a11/index.html` (2525 B)
- `sites/wt-ctest/v/vmya8t212-6d743a11/robots.txt` (23 B)
- `sites/wt-ctest/v/vmya8v480-6d743a11/.deploy.json` (770 B)
- `sites/wt-ctest/v/vmya8v480-6d743a11/404.html` (450 B)
- `sites/wt-ctest/v/vmya8v480-6d743a11/assets/site.css` (2696 B)
- `sites/wt-ctest/v/vmya8v480-6d743a11/index.html` (2525 B)
- `sites/wt-ctest/v/vmya8v480-6d743a11/robots.txt` (23 B)
- `sites/wt-ctest/v/vmya92ygr-6d743a11/.deploy.json` (770 B)
- `sites/wt-ctest/v/vmya92ygr-6d743a11/404.html` (450 B)
- `sites/wt-ctest/v/vmya92ygr-6d743a11/assets/site.css` (2696 B)
- `sites/wt-ctest/v/vmya92ygr-6d743a11/index.html` (2525 B)
- `sites/wt-ctest/v/vmya92ygr-6d743a11/robots.txt` (23 B)

### صفوف `edge_versions` للدفعة 1

| المشروع | الإصدار | الحالة | ملفات | بايت |
|---|---|---|---|---|
| wt-ctest | `vmya6cwb0-060825f8` | staged | 4 | 5694 |
| wt-ctest | `vmya8t212-6d743a11` | staged | 4 | 5694 |
| wt-ctest | `vmya8v480-6d743a11` | staged | 4 | 5694 |
| wt-ctest | `vmya92ygr-6d743a11` | staged | 4 | 5694 |

## الدفعة 2 (بقايا المراحل السابقة — تحتاج تأكيدك أنها كلها تجريبية)

- ملفات Storage: **133** (`wt-hub-1` 15 · `wt-wp-a1` 60 · `wt-wp-ui` 48 · `web-imports/wp-imports` 10)
- صفوف `edge_versions`: **53** في **27** مشروعاً؛ منها **45** صفاً «purged» (ملفاتها حُذفت سابقاً، المتبقي بيانات وصفية فقط) و**8** صفوف ما زالت لها ملفات في Storage.

### التحقق المتقاطع (قبل أي حذف)
لا يوجد أي مرجع لهذه المشاريع الـ27 في: `web_projects`، `saas_sites.sub`، `edge_bind`، `edge_live`، `web_domains`، `web_wp_imports`؛ ولا موقع في `saas_sites` يشير إلى `core:` أو `ed:`. أي لا عميل ولا موقع يعتمد عليها.

### المشاريع (عدد صفوف الإصدارات والملفات والأثر)

| المشروع | صفوف | منها purged | ملفات Storage | أول أثر | آخر أثر | الفاعلون |
|---|---|---|---|---|---|---|
| `bk-09e499` | 2 | 2 | 0 | 2026-12-29 06:15 | 2026-12-29 06:18 | host,restore |
| `bk-7cf185` | 2 | 2 | 0 | 2026-12-29 06:11 | 2026-12-29 06:14 | host,restore |
| `bk-8b928d` | 2 | 2 | 0 | 2026-12-29 06:04 | 2026-12-29 06:07 | host,restore |
| `bk-a5bafb` | 2 | 2 | 0 | 2026-12-29 06:08 | 2026-12-29 06:10 | host,restore |
| `dom-0cd3c2` | 2 | 2 | 0 | 2026-12-29 11:39 | 2026-12-29 11:41 | host |
| `e2e-50ba11` | 2 | 2 | 0 | 2026-12-29 06:07 | 2026-12-29 06:10 | host |
| `e2e-966dfd` | 2 | 2 | 0 | 2026-12-29 09:26 | 2026-12-29 09:28 | host |
| `e2e-a5d7e0` | 2 | 2 | 0 | 2026-12-29 09:30 | 2026-12-29 09:31 | host |
| `eg4-1fcab1` | 2 | 2 | 0 | 2026-12-29 09:34 | 2026-12-29 09:39 | host |
| `eg4-2400b9` | 2 | 2 | 0 | 2026-12-29 00:32 | 2026-12-29 00:38 | host |
| `eg4-6f4e08` | 2 | 2 | 0 | 2026-12-29 00:18 | 2026-12-29 00:23 | host |
| `eg4-7a467f` | 2 | 2 | 0 | 2026-12-29 00:06 | 2026-12-29 00:12 | host |
| `eg4-ed5873` | 2 | 2 | 0 | 2026-12-29 00:24 | 2026-12-29 00:29 | host |
| `eg4b-1fcab1` | 1 | 1 | 0 | 2026-12-29 09:34 | 2026-12-29 09:39 | host |
| `eg4b-2400b9` | 1 | 1 | 0 | 2026-12-29 00:32 | 2026-12-29 00:38 | host |
| `eg4b-6f4e08` | 1 | 1 | 0 | 2026-12-29 00:18 | 2026-12-29 00:23 | host |
| `eg4b-7a467f` | 1 | 1 | 0 | 2026-12-29 00:06 | 2026-12-29 00:12 | host |
| `eg4b-ed5873` | 1 | 1 | 0 | 2026-12-29 00:24 | 2026-12-29 00:29 | host |
| `eg4d-c11d4c` | 1 | 1 | 0 | 2026-12-29 00:13 | 2026-12-29 00:13 | host |
| `it-315a16b8` | 3 | 3 | 0 | 2026-12-28 21:37 | 2026-12-28 21:37 | host |
| `wt-hub-1` | 3 | 0 | 15 | 2026-12-29 23:26 | 2026-12-29 23:33 | cleanup,host,web |
| `wt-proj-a1` | 2 | 2 | 0 | 2026-12-29 21:42 | 2026-12-29 22:01 | cleanup,host,web |
| `wt-proj-a2` | 2 | 2 | 0 | 2026-12-29 21:42 | 2026-12-29 22:01 | cleanup,host,web |
| `wt-proj-b1` | 4 | 4 | 0 | 2026-12-29 21:42 | 2026-12-29 22:01 | cleanup,host,web |
| `wt-proj-c1` | 2 | 2 | 0 | 2026-12-29 21:42 | 2026-12-29 22:01 | cleanup,host,web |
| `wt-wp-a1` | 3 | 0 | 60 | 2026-12-29 22:47 | 2026-12-29 22:58 | cleanup,host,web |
| `wt-wp-ui` | 2 | 0 | 48 | 2026-12-29 22:58 | 2026-12-29 23:02 | cleanup,host,web |

### مصدر كل بادئة (من سكربتات الاختبار التي شغّلتُها)
- `it-*`: اختبار تكامل الحافة · `eg4*`: مقبض EG4 الحي · `e2e-*`: اختبارات e2e للحافة · `bk-*`: تمرين النسخ الاحتياطي/الاستعادة · `dom-*`: e2e النطاقات · `wt-proj-*`: تعدد المشاريع · `wt-wp-*`: استيراد ووردبريس · `wt-hub-1`: اختبار hub الحي.
- هذه مطابقة تسمية وتوقيت (2026-12-28 إلى 12-29) وسجل `edge_log`؛ **ليست إقراراً منك**. الإقرار شرط الحذف.

### ملفات الدفعة 2 (المسار الكامل)

- `sites/wt-hub-1/v/vmy9c5jv7-2c2337d1/.deploy.json` (770 B)
- `sites/wt-hub-1/v/vmy9c5jv7-2c2337d1/404.html` (451 B)
- `sites/wt-hub-1/v/vmy9c5jv7-2c2337d1/assets/site.css` (2696 B)
- `sites/wt-hub-1/v/vmy9c5jv7-2c2337d1/index.html` (2533 B)
- `sites/wt-hub-1/v/vmy9c5jv7-2c2337d1/robots.txt` (23 B)
- `sites/wt-hub-1/v/vmy9c9t6h-2c2337d1/.deploy.json` (770 B)
- `sites/wt-hub-1/v/vmy9c9t6h-2c2337d1/404.html` (451 B)
- `sites/wt-hub-1/v/vmy9c9t6h-2c2337d1/assets/site.css` (2696 B)
- `sites/wt-hub-1/v/vmy9c9t6h-2c2337d1/index.html` (2533 B)
- `sites/wt-hub-1/v/vmy9c9t6h-2c2337d1/robots.txt` (23 B)
- `sites/wt-hub-1/v/vmy9caeqj-77ca7fd3/.deploy.json` (770 B)
- `sites/wt-hub-1/v/vmy9caeqj-77ca7fd3/404.html` (451 B)
- `sites/wt-hub-1/v/vmy9caeqj-77ca7fd3/assets/site.css` (2696 B)
- `sites/wt-hub-1/v/vmy9caeqj-77ca7fd3/index.html` (2533 B)
- `sites/wt-hub-1/v/vmy9caeqj-77ca7fd3/robots.txt` (23 B)
- `sites/wt-wp-a1/v/vmy9arzrv-d772c59f/2024/03/first/index.html` (2003 B)
- `sites/wt-wp-a1/v/vmy9arzrv-d772c59f/2024/03/second/index.html` (1963 B)
- `sites/wt-wp-a1/v/vmy9arzrv-d772c59f/404.html` (1302 B)
- `sites/wt-wp-a1/v/vmy9arzrv-d772c59f/blog/index.html` (2083 B)
- `sites/wt-wp-a1/v/vmy9arzrv-d772c59f/category/news/index.html` (1964 B)
- `sites/wt-wp-a1/v/vmy9arzrv-d772c59f/contact/index.html` (1482 B)
- `sites/wt-wp-a1/v/vmy9arzrv-d772c59f/home/index.html` (380 B)
- `sites/wt-wp-a1/v/vmy9arzrv-d772c59f/index.html` (2610 B)
- `sites/wt-wp-a1/v/vmy9arzrv-d772c59f/robots.txt` (23 B)
- `sites/wt-wp-a1/v/vmy9arzrv-d772c59f/sb-assets/style.css` (4643 B)
- `sites/wt-wp-a1/v/vmy9arzrv-d772c59f/tag/offers/index.html` (1612 B)
- `sites/wt-wp-a1/v/vmy9arzrv-d772c59f/with-comment/index.html` (1402 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/.deploy.json` (3764 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/2024/01/post-1/index.html` (1319 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/2024/01/post-10/index.html` (1328 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/2024/02/post-11/index.html` (1328 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/2024/02/post-2/index.html` (1319 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/2024/03/post-12/index.html` (1328 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/2024/03/post-3/index.html` (1319 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/2024/04/post-4/index.html` (1319 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/2024/05/post-5/index.html` (1319 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/2024/06/post-6/index.html` (1319 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/2024/07/post-7/index.html` (1319 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/2024/08/post-8/index.html` (1319 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/2024/09/post-9/index.html` (1319 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/404.html` (1037 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/about-2/index.html` (1200 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/about/index.html` (1239 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/category/life/index.html` (2114 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/category/tech/index.html` (2118 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/index.html` (2851 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/p/wp-content/index.html` (1125 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/page/2/index.html` (1509 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/robots.txt` (23 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/sb-assets/style.css` (4643 B)
- `sites/wt-wp-a1/v/vmy9avi84-3568e3b2/welcome/index.html` (1182 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/.deploy.json` (3764 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/2024/01/post-1/index.html` (1319 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/2024/01/post-10/index.html` (1328 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/2024/02/post-11/index.html` (1328 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/2024/02/post-2/index.html` (1319 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/2024/03/post-12/index.html` (1328 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/2024/03/post-3/index.html` (1319 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/2024/04/post-4/index.html` (1319 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/2024/05/post-5/index.html` (1319 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/2024/06/post-6/index.html` (1319 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/2024/07/post-7/index.html` (1319 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/2024/08/post-8/index.html` (1319 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/2024/09/post-9/index.html` (1319 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/404.html` (1037 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/about-2/index.html` (1200 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/about/index.html` (1239 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/category/life/index.html` (2114 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/category/tech/index.html` (2118 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/index.html` (2851 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/p/wp-content/index.html` (1125 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/page/2/index.html` (1509 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/robots.txt` (23 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/sb-assets/style.css` (4643 B)
- `sites/wt-wp-a1/v/vmy9b2vax-3568e3b2/welcome/index.html` (1182 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/.deploy.json` (3764 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/2024/01/post-1/index.html` (1319 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/2024/01/post-10/index.html` (1328 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/2024/02/post-11/index.html` (1328 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/2024/02/post-2/index.html` (1319 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/2024/03/post-12/index.html` (1328 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/2024/03/post-3/index.html` (1319 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/2024/04/post-4/index.html` (1319 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/2024/05/post-5/index.html` (1319 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/2024/06/post-6/index.html` (1319 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/2024/07/post-7/index.html` (1319 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/2024/08/post-8/index.html` (1319 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/2024/09/post-9/index.html` (1319 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/404.html` (1037 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/about-2/index.html` (1200 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/about/index.html` (1239 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/category/life/index.html` (2114 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/category/tech/index.html` (2118 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/index.html` (2851 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/p/wp-content/index.html` (1125 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/page/2/index.html` (1509 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/robots.txt` (23 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/sb-assets/style.css` (4643 B)
- `sites/wt-wp-ui/v/vmy9b5j9s-3568e3b2/welcome/index.html` (1182 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/.deploy.json` (3764 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/2024/01/post-1/index.html` (1319 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/2024/01/post-10/index.html` (1328 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/2024/02/post-11/index.html` (1328 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/2024/02/post-2/index.html` (1319 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/2024/03/post-12/index.html` (1328 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/2024/03/post-3/index.html` (1319 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/2024/04/post-4/index.html` (1319 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/2024/05/post-5/index.html` (1319 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/2024/06/post-6/index.html` (1319 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/2024/07/post-7/index.html` (1319 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/2024/08/post-8/index.html` (1319 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/2024/09/post-9/index.html` (1319 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/404.html` (1037 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/about-2/index.html` (1200 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/about/index.html` (1239 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/category/life/index.html` (2114 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/category/tech/index.html` (2118 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/index.html` (2851 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/p/wp-content/index.html` (1125 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/page/2/index.html` (1509 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/robots.txt` (23 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/sb-assets/style.css` (4643 B)
- `sites/wt-wp-ui/v/vmy9b7k8k-3568e3b2/welcome/index.html` (1182 B)
- `web-imports/wp-imports/wt-wp-a1/wp3a292cde175b/report.json` (5725 B)
- `web-imports/wp-imports/wt-wp-a1/wp3a292cde175b/site.zip` (16101 B)
- `web-imports/wp-imports/wt-wp-a1/wp88856bb1c644/report.json` (5725 B)
- `web-imports/wp-imports/wt-wp-a1/wp88856bb1c644/site.zip` (16101 B)
- `web-imports/wp-imports/wt-wp-a2/wp581a584a842d/report.json` (6299 B)
- `web-imports/wp-imports/wt-wp-a2/wp581a584a842d/site.zip` (11803 B)
- `web-imports/wp-imports/wt-wp-ui/wp1dc2c196b61f/report.json` (5725 B)
- `web-imports/wp-imports/wt-wp-ui/wp1dc2c196b61f/site.zip` (16101 B)
- `web-imports/wp-imports/wt-wp-ui/wpff322deaa0d3/report.json` (5725 B)
- `web-imports/wp-imports/wt-wp-ui/wpff322deaa0d3/site.zip` (16101 B)

## خارج الحذف دائماً
صفوف `edge_log` (سجل التدقيق)، الحاويات نفسها، الصفّان غير الاختباريين في `saas_sites` (`17c05ee4…` أليسوم و`5d7d8586…` demo)، وأي مورد غير مدرج، وسجلا Namecheap.

## طريقة التنفيذ المقترحة (بعد الموافقة فقط)
1. معاملة SQL واحدة للصفوف (Auth/عميل/موقع/مشروع/ربط/إصدارات) مع تأكيد العدد المتوقع قبل `COMMIT` وإلا `ROLLBACK`.
2. ملفات Storage عبر واجهة التخزين بمسارات كاملة صريحة من الـManifest فقط (دفعات ≤ 50) وليس عبر SQL على `storage.objects` ولا بنمط wildcard؛ وتُجرَّب أولاً على ملف واحد.
3. بعد الحذف: إعادة الجرد وإثبات أن العدّ صفر للمحذوف وأن غير المدرج لم يتغير (بصمة `saas_sites` للصفّين الآخرين وعدّ `edge_log`).

