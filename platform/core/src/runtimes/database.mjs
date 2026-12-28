/* بيئة القاعدة المُدارة بعقد Runtime: تجهيز مخطّط معزول + تطبيق الهجرات. لا مسار طلبات (handle) لها. */
export function databaseRuntime({ services, database }) {
  return {
    id: "database", version: 1, handles: ["database"],
    plan(manifest) { const p = services.plan(manifest); return { ok: true, migrations: p.migrations.length, notes: p.notes }; },
    async deploy(ctx) { const r = await services.ensure(ctx.project, ctx.env, ctx.manifest, ctx.files, { allowDestructive: !!ctx.allowDestructive }); return { ok: true, schema: r.database?.schema, applied: r.migrations?.applied ?? 0, notes: r.notes }; },
    handle() { return { status: 404, headers: {}, body: new Uint8Array(0) }; },
    async health(ctx) { const i = await database.schemaInfo(ctx.project); return { ok: !!i.schema, schema: i.schema, migrations: i.migrations, bytes: Number(i.bytes) || 0 }; },
  };
}
