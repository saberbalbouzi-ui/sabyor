/* تجريد بيئات التشغيل (Runtime Abstraction): واجهة موحّدة تُضاف خلفها بيئات جديدة دون إعادة بناء الاستيراد أو لوحة التحكم.
   الحالي: static + serverless. العقد يسمح لاحقاً بـ Node Container Runtime (لم يُنفَّذ ولا يُدّعى). */
import { CoreError } from "./errors.mjs";

/** عقد بيئة التشغيل. كل دالة غير ازدرائية تُرجع كائناً بسيطاً قابلاً للتسجيل. */
export const RUNTIME_CONTRACT = Object.freeze(["id", "handles", "plan", "deploy", "handle", "health"]);
export function assertRuntime(rt) {
  for (const k of RUNTIME_CONTRACT) if (rt?.[k] == null) throw new CoreError("bad_runtime", `بيئة التشغيل ناقصة العضو «${k}»`);
  if (!Array.isArray(rt.handles) || !rt.handles.length) throw new CoreError("bad_runtime", "handles فارغة");
  for (const k of ["plan", "deploy", "handle", "health"]) if (typeof rt[k] !== "function") throw new CoreError("bad_runtime", `«${k}» ليست دالة`);
  return rt;
}
export function createRuntimeRegistry() {
  const byId = new Map(), byNeed = new Map();
  const api = {
    register(rt) { assertRuntime(rt); if (byId.has(rt.id)) throw new CoreError("runtime_exists", "بيئة بنفس المعرّف مسجّلة"); byId.set(rt.id, rt); for (const h of rt.handles) { if (byNeed.has(h)) throw new CoreError("runtime_conflict", `الحاجة «${h}» تغطيها بيئة أخرى`); byNeed.set(h, rt); } return api; },
    get: (id) => byId.get(id) || null,
    list: () => [...byId.values()].map((r) => ({ id: r.id, handles: [...r.handles] })),
    /** يختار البيئات اللازمة للبيان. إن نقصت حاجة ← unsupported_runtime صريح (لا بيئة وهمية). */
    select(manifest) {
      const need = [...new Set(manifest.runtimeNeeds || [])], missing = need.filter((n) => !byNeed.has(n));
      if (missing.length) throw new CoreError("unsupported_runtime", `لا توجد بيئة تشغيل لـ: ${missing.join(", ")}`, { missing });
      return [...new Set(need.map((n) => byNeed.get(n)))];
    },
  };
  return api;
}
