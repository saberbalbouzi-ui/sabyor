# template-releases — قناة حزمة القالب الموقَّعة

يستهلك `publish-site` حزمة القالب من هنا **فقط** (لا سحب مباشر من ALYSSUMDZ).

| ملف | من يضعه | الغرض |
|---|---|---|
| `pubkey.pem` | **مثبَّت بإيداع مراجَع** (لا يأتي من المصدر؛ صدر 2026-12-26 بتفويض المالك) | المفتاح العام المثبَّت للتحقق من التوقيع |
| `pin.json` | **المالك بإيداع مراجَع** | `{"version": المعتمد, "trusted": {إصدار: sha256}}` — ما لا يُدرج هنا لا يُستعمل حتى لو كان موقَّعاً |
| `<x.y.z>/{template.zip, manifest.json, signed.json}` | `mirror-templates` بعد التحقق | الإصدارات (غير قابلة للتعديل) |
| `latest.json` | `mirror-templates` | آخر إصدار موقَّع (للعلم فقط؛ لا يُستعمل في النشر) |

- **التحقق عند الاستهلاك** (`scripts/sabyor/templates/fetch-template.py`): مفتاح مثبَّت ← `pin.json` ← توقيع ECDSA P-256 لـmanifest (مع `channel=sabyor-template`) ← sha256/size للـzip ← استخراج آمن ← بصمة الشجرة. أي فشل = لا بناء ولا نشر.
- **التراجع**: شغّل `publish-site` بمدخل `template_version` لإصدار سابق موجود في `trusted`، أو غيّر `pin.version` بإيداع.
- **اعتماد إصدار جديد**: بعد وصوله بالمرآة، أضف `{الإصدار: sha256}` إلى `trusted` وغيّر `version` بإيداع مراجَع.
