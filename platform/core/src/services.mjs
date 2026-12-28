/* الخدمات الخلفية المُدارة: تحدّد ما يحتاجه المشروع وتُجهّزه عبر المحرّكات الموجودة (القاعدة/الخزنة)، وتبلّغ بصدق عمّا لا تقدّمه.
   لا تكرّر Media Engine (الوسائط تبقى فيه وتُربط بـasset://) ولا نظام الدخول/الفوترة/قاعدة الإدارة. */
export function planServices(manifest) {
  const migs = manifest.supabase?.migrations ?? [], envAll = [...(manifest.env?.required ?? []), ...(manifest.env?.public ?? []), ...(manifest.env?.platform ?? [])];
  const wantsDb = migs.length > 0 || envAll.includes("DATABASE_URL");
  const notes = [];
  if (envAll.some((n) => /^(VITE_|NEXT_PUBLIC_)?SUPABASE_(URL|ANON_KEY)$/.test(n) || n === "SUPABASE_SERVICE_ROLE_KEY")) notes.push({ code: "supabase_api_not_provided", message: "المشروع يتوقّع واجهة Supabase (REST/Auth/Realtime)؛ المنصة تقدّم قاعدة Postgres معزولة (DATABASE_URL) فقط، لا واجهة Supabase للعميل" });
  if ((manifest.supabase?.functions ?? []).length && !wantsDb) notes.push({ code: "functions_without_db", message: "دوال بلا قاعدة: لا تجهيز لقاعدة بيانات" });
  return { database: wantsDb, migrations: migs, notes };
}
export function createBackendServices({ database, mediaUrl = null }) {
  return {
    plan: planServices,
    /** متغيرات تقدّمها المنصة لكل مشروع (غير سرّية). */
    platformEnv(project) { return { SABYOR_PROJECT_ID: project, ...(mediaUrl ? { SABYOR_MEDIA_URL: mediaUrl } : {}) }; },
    async ensure(project, env, manifest, files, { allowDestructive = false } = {}) {
      const p = planServices(manifest), out = { database: null, migrations: null, notes: p.notes };
      if (!p.database) return out;
      out.database = await database.provision(project, env);
      const migs = p.migrations.map((rel) => ({ name: rel.split("/").pop(), sql: new TextDecoder().decode(files.get("supabase/" + rel)) }));
      out.migrations = migs.length ? await database.migrate(project, migs, { allowDestructive }) : { applied: 0, report: [] };
      return out;
    },
  };
}
