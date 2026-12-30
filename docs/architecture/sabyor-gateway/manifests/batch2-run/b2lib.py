from keylib import *
import hashlib
MAN2="/tmp/claude-0/s/432743840413/scratchpad/imp/work/docs/architecture/sabyor-gateway/manifests/MANIFEST-BATCH2.json"
HASH2="d255c85b4caf24e4a1c216388767e0457668450191c257d848104ae662f25418"
STAGING=("wt-wp-a1","vmy9arzrv-d772c59f")
def manifest2():
    raw=open(MAN2,"rb").read()
    if hashlib.sha256(raw).hexdigest()!=HASH2: stop("batch2 manifest hash mismatch")
    m=json.loads(raw); sc=m["scope"]
    ev=sc["platform_core.edge_versions_TO_PURGE_not_delete"]; so=sc["storage_objects"]
    if len(ev)!=8 or len(so)!=133: stop("manifest counts changed")
    sites={}; 
    for o in so:
        if o["bucket"]=="sites": sites.setdefault(o["path"].split("/v/")[0]+"|"+o["path"].split("/v/")[1].split("/")[0],[]).append(o["path"])
    imp=sorted(o["path"] for o in so if o["bucket"]=="web-imports")
    if sum(len(v) for v in sites.values())!=123 or len(imp)!=10: stop("manifest split mismatch")
    return ev,{k:sorted(v) for k,v in sites.items()},imp
def live_paths(bucket,pref):
    return [r["name"] for r in sql(f"select name from storage.objects where bucket_id='{bucket}' and starts_with(name,'{pref}') order by name")]
def snapshot():
    return sql("""select
 (select count(*) from platform_core.edge_log) log_n,
 (select md5(string_agg(id::text||'|'||project||'|'||action||'|'||at::text, ',' order by id)) from platform_core.edge_log) log_md5,
 (select max(id) from platform_core.edge_log) log_max,
 (select md5(string_agg(row_to_json(s)::text, ',' order by id)) from public.saas_sites s where id in ('17c05ee4-ffa2-49b5-8c0f-17c41184731f','5d7d8586-9616-44ed-b564-5e07e962043a')) real_sites_md5,
 (select count(*) from public.saas_sites) sites,(select count(*) from public.saas_customers) cust,(select count(*) from auth.users) users,(select count(*) from public.web_projects) wproj,
 (select count(*) from platform_core.edge_versions) ev_total,
 (select jsonb_object_agg(status,n) from (select status,count(*) n from platform_core.edge_versions group by 1) x) ev_status,
 (select count(*) from platform_core.edge_bind) bind,(select count(*) from platform_core.edge_live) live,
 (select count(*) from storage.objects) objs,
 (select jsonb_object_agg(bucket_id,n) from (select bucket_id,count(*) n from storage.objects group by 1) x) objs_by""")[0]
