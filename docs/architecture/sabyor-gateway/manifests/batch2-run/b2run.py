from b2lib import *
ev,sites,imp=manifest2(); base=json.load(open("baseline2.json")); b1=json.load(open("baseline.json"))
if snapshot()["objs"]!=133 or snapshot()["log_n"]!=base["log_n"]: stop("state drifted since pre-flight")
k=get_key(); h=H(k); print("key obtained in-process (not printed)")
def delete(bucket,batch):
    code,out=hcurl("DELETE",f"{BASE}/storage/v1/object/{bucket}",h,{"prefixes":batch})
    if code!=200: stop(f"storage delete http {code}: {out[:200]}")
def total(): return sql("select count(*) n from storage.objects")[0]["n"]
def delete_exact(bucket,paths,pref):
    left=list(paths); before=len(live_paths(bucket,pref)); done=0
    delete(bucket,left[:1]); done=1; left=left[1:]
    r=live_paths(bucket,pref)
    if r!=sorted(set(paths)-set(paths[:1])): stop(f"single-file check failed in {pref}")
    while left:
        b=left[:5]; delete(bucket,b); left=left[5:]; done+=len(b)
        exp=sorted(set(paths)-set(paths[:done])); 
        if live_paths(bucket,pref)!=exp: stop(f"batch mismatch in {pref} after {done}")
    if live_paths(bucket,pref)!=[]: stop(f"not empty {pref}")
ntot=133; n_purge=0
for e in ev:
    kk=f'{e["project"]}|{e["version"]}'; exp=sites[kk]; pref=f'{e["project"]}/v/{e["version"]}/'
    # قبل: مطابقة حية ↔ manifest (القاعدة الخاصة لـstaging تغطيها المطابقة الحرفية والعدد 12)
    if live_paths("sites",pref)!=exp: stop(f"{kk}: live != manifest before purge")
    if (e["project"],e["version"])==STAGING and len(exp)!=12: stop("staging rule violated")
    expj=json.dumps(exp).replace("'","''")
    # purge + مطابقة قائمة core_edge_purge حرفياً مع الـManifest داخل المعاملة (تتراجع عند الاختلاف)
    sql(f"""do $$ declare r jsonb; exp jsonb := '{expj}'::jsonb; n int; begin
      select count(*) into n from platform_core.edge_versions where project='{e['project']}' and version='{e['version']}' and status='{e['status']}'; if n<>1 then raise exception 'status precheck %', n; end if;
      r := public.core_edge_purge('{e['project']}','{e['version']}','cleanup');
      if r->'objects' is distinct from exp then raise exception 'purge objects <> manifest for {kk}'; end if;
      select count(*) into n from platform_core.edge_versions where project='{e['project']}' and version='{e['version']}' and status='purged'; if n<>1 then raise exception 'postcheck purged %', n; end if;
    end $$;""",ro=False)
    n_purge+=1; print(kk,"purged; objects list == manifest",len(exp))
    delete_exact("sites",exp,pref); ntot-=len(exp)
    if total()!=ntot: stop(f"{kk}: storage total {total()} expected {ntot}")
    print(kk,"files deleted; storage total",ntot)
# web-imports
if live_paths("web-imports","wp-imports/")!=imp: stop("web-imports changed")
delete_exact("web-imports",imp,"wp-imports/"); ntot-=10
if total()!=ntot: stop("final storage total mismatch")
print("BATCH2 EXEC OK; storage total",ntot,"purged",n_purge)
