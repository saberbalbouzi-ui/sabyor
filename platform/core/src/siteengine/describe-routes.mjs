/* مسارات From Description للعميل: /v1/architect/{profiles|step|analyze|assist|brief}. الحالة بلا تخزين خادمي (state عند العميل وتُنقّى هنا).
   القائمة البيضاء: لا يخرج من هنا نص البرومبت ولا محتوى الطبقات؛ التوليد نفسه عبر POST /v1/projects/:id/site (source=architect) لأن المشروع/الباقة/الحصة هناك. */
import { CoreError } from "../errors.mjs";
const j = (status, json) => ({ status, json });
export function createArchitectRoutes({ architect, limits = {} }) {
  const L = { stepPerMin: 240, analyzePerMin: 40, briefPerMin: 40, ...limits };
  return async function architectRoutes({ req, who, seg, rate }) {
    const m = req.method, a = seg[2], b = () => { if (!req.body?.length) return {}; let o; try { o = JSON.parse(Buffer.from(req.body).toString("utf8")); } catch { throw new CoreError("bad_json", "جسم الطلب غير صالح"); } if (!o || typeof o !== "object" || Array.isArray(o)) throw new CoreError("bad_json", "جسم الطلب يجب أن يكون كائناً"); return o; };
    if (seg.length !== 3) throw new CoreError("not_found", "غير موجود");
    if (a === "profiles" && m === "GET") { rate?.(who.sub, "arch-step", L.stepPerMin); return j(200, architect.profiles(req.query?.lang || "ar")); }
    if (m !== "POST") throw new CoreError("not_found", "غير موجود");
    if (a === "step") { rate?.(who.sub, "arch-step", L.stepPerMin); const o = b(); return j(200, architect.step({ state: o.state, lang: o.lang, action: o.action, id: o.id, value: o.value, ids: o.ids })); }
    if (a === "analyze") { rate?.(who.sub, "arch-analyze", L.analyzePerMin); const o = b(); return j(200, architect.analyze({ state: o.state, text: o.text, lang: o.lang })); }
    if (a === "assist") { rate?.(who.sub, "arch-analyze", L.analyzePerMin); const o = b(); return j(200, architect.assist(o)); }
    if (a === "brief") { rate?.(who.sub, "arch-brief", L.briefPerMin); const o = b(); return j(200, architect.brief({ state: o.state })); }
    throw new CoreError("not_found", "غير موجود");
  };
}
