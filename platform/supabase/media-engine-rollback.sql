-- تراجع SABYOR Media Engine: يحذف كل ما أضافه media-engine.sql ولا شيء غيره. آمن لإعادة التشغيل.
-- تنبيه: يحذف سجلّ الأصول (الجداول) نهائياً. انسخ احتياطياً قبل التشغيل إن وُجدت بيانات. ملفات الحاوية sabyor-media تُحذف من لوحة Storage أو واجهته (لا من SQL).
do $$ begin
  if to_regclass('storage.objects') is not null then
    if exists (select 1 from storage.objects where bucket_id = 'sabyor-media') then
      raise exception 'الحاوية sabyor-media ما تزال فيها ملفات: احذفها عبر واجهة Storage أولاً';
    end if;
    execute 'drop policy if exists media_owner_read on storage.objects';
    delete from storage.buckets where id = 'sabyor-media';
  end if;
end $$;
drop table if exists public.media_links, public.media_variants, public.media_log, public.media_assets cascade;
drop function if exists public.media_principal(uuid), public.media_site_customer(uuid), public.media_site_owned(uuid, uuid), public.media_asset_create(jsonb), public.media_asset_get(uuid, uuid),
  public.media_asset_list(uuid, uuid, text, text, uuid, int), public.media_asset_mark(uuid, uuid, text, text, jsonb), public.media_variant_put(uuid, uuid, jsonb),
  public.media_link_add(uuid, uuid, uuid, text, text, text), public.media_link_remove(uuid, uuid, bigint), public.media_asset_delete(uuid, uuid, boolean), public.media_manifest(uuid, uuid),
  public.media_log_add(uuid, text, text, uuid, jsonb), public.media_pending(int), public._media_my_tenants(), public._media_log_immutable();
drop function if exists public._media_asset_json(public.media_assets);
