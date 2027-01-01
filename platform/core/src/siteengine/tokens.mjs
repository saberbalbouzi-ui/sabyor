/* رموز التصميم (Design Tokens) المغلقة: مصدر واحد تشترك فيه طبقة المستند (schema) والمُصرِّف (compile) وقوالب الأقسام (blueprint) ومحرّك التصميم (architect/design).
   القاعدة (8B): الرموز تُسجَّل في site.theme.tokens لكنها «تُجسَّد» عند التوليد في خصائص المحرّر الأصلية (fs/rad/pad/gap/shadow/w…) ⇒ تبقى قابلة للتحرير في Builder
   وتنجو من حفظه، لأن Builder لا يقرأ site.theme أصلاً. لا قيم حرة: كل رمز من قائمة مغلقة، وما خرج عنها يُرفَض في V8 (لا يُسقَط بصمت). */
export const TOKEN_ENUMS = Object.freeze({ scale: ["compact", "normal", "large"], radius: ["sharp", "soft", "round"], density: ["tight", "normal", "airy"], shadow: ["none", "soft", "lifted"] });
export const DEFAULT_TOKENS = Object.freeze({ scale: "normal", radius: "soft", density: "normal", shadow: "none" });
/** قيم «normal/soft/normal» مطابقة لما كانت عليه قوالب الأقسام قبل 8C، فلا يتغيّر شكل أي موقع لا يختار اتجاهاً. */
export const TOKEN_VALUES = Object.freeze({
  scale: { compact: { h1: 36, h2: 26, body: 16 }, normal: { h1: 44, h2: 32, body: 18 }, large: { h1: 56, h2: 38, body: 20 } },
  radius: { sharp: 0, soft: 16, round: 28 },
  density: { tight: { pad: 40, padM: 28, gap: 16 }, normal: { pad: 64, padM: 40, gap: 24 }, airy: { pad: 96, padM: 56, gap: 32 } },
  shadow: { none: "", soft: "sm", lifted: "md" },          // مفاتيح SHADOWS في Builder (sm/md/lg)
});
export const SHADOW_CSS = Object.freeze({ sm: "0 2px 8px rgba(0,0,0,.12)", md: "0 8px 24px rgba(0,0,0,.16)", lg: "0 18px 48px rgba(0,0,0,.22)" });
export const cleanTokens = (t) => { const o = {}; for (const k of Object.keys(TOKEN_ENUMS)) o[k] = TOKEN_ENUMS[k].includes(t?.[k]) ? t[k] : DEFAULT_TOKENS[k]; return o; };
/** يُرجع مفاتيح الرموز غير المعروفة أو قيمها الخارجة عن القائمة (للرفض الصريح لا للإسقاط الصامت). */
export const badTokens = (t) => { if (t === undefined || t === null) return []; if (typeof t !== "object" || Array.isArray(t)) return ["tokens"]; const bad = []; for (const k of Object.keys(t)) { if (!(k in TOKEN_ENUMS)) bad.push(k); else if (!TOKEN_ENUMS[k].includes(t[k])) bad.push(k + "=" + String(t[k]).slice(0, 20)); } return bad; };

const hex = (c) => { c = String(c || "").trim(); const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c); if (!m) return null; let h = m[1]; if (h.length === 3) h = [...h].map((x) => x + x).join(""); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const toHex = (a) => "#" + a.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("");
/** خلط لونين سداسيين (t من 0 إلى 1 نحو b)؛ أي مدخل غير سداسي يُرجع a كما هو. */
export const mix = (a, b, t) => { const x = hex(a), y = hex(b); if (!x || !y) return a; return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
export const luminance = (c) => { const x = hex(c); if (!x) return null; const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(x[0]) + 0.7152 * f(x[1]) + 0.0722 * f(x[2]); };
/** نسبة التباين WCAG بين لونين سداسيين؛ null إن تعذّر الحساب (لون غير سداسي). */
export const contrast = (a, b) => { const la = luminance(a), lb = luminance(b); if (la === null || lb === null) return null; const [hi, lo] = la >= lb ? [la, lb] : [lb, la]; return (hi + 0.05) / (lo + 0.05); };

/** متغيّر كل نوع قسم (القيمة الأولى هي الافتراضية). «auto» = الترتيب الطبيعي بلا عرض أعمدة مفروض (سلوك ما قبل 8C). */
export const VARIANTS = Object.freeze({
  hero: ["centered", "split", "band", "light"],
  features: ["auto", "grid3", "grid2", "list"], cards: ["auto", "grid3", "grid2", "list"], testimonials: ["auto", "grid3", "grid2", "list"], team: ["auto", "grid3", "grid2", "list"],
  steps: ["auto", "row", "stack"],
  gallery: ["grid3", "grid2", "wide"],
  cta: ["band", "card"],
});
