/* بوابة الطلبات: المضيف → المشروع (نطاقات) → /api/* دوال أو ملفات ثابتة. لا حالة خاصة بها. */
export function createGateway({ domains, functions, hosting, siteFor = (p) => p, env = "production" }) {
  const text = (status, msg) => ({ status, headers: { "Content-Type": "text/plain; charset=utf-8" }, body: new TextEncoder().encode(msg) });
  return {
    async handle(host, req) {
      const r = await domains.resolveHost(host); if (!r) return text(404, "unknown host");
      if (/^\/api\//.test(req.path)) { const out = await functions.invoke(r.project, env, req); return out.status === 404 ? text(404, "not found") : out; }
      return hosting.serve(siteFor(r.project), req);
    },
    /** مسار core v1 (يُستدعى بعد التحقق من توقيع الموزّع): المشروع معروف من التوقيع لا من المضيف. ملفات ثابتة فقط؛ الدوال تحتاج v2 (إرسال جسم/حدود/ترويسات). */
    async handleProject(project, req) {
      if (/^\/api(\/|$)/.test(String(req.path).split("?")[0])) return text(404, "not found");
      return hosting.serve(siteFor(project), req);
    },
  };
}
