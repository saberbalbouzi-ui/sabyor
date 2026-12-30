from lib import *
b=json.load(open("baseline.json")); m2=json.load(open("/tmp/claude-0/s/432743840413/scratchpad/imp/work/docs/architecture/sabyor-gateway/manifests/MANIFEST-BATCH2.json"))
f=sql(f"""select
 (select count(*) from auth.users where email like 'webtest%') d_user,
 (select count(*) from auth.users) users_total,
 (select count(*) from public.saas_customers where handle='wtd') d_cust, (select count(*) from public.saas_customers) cust_total,
 (select count(*) from public.saas_sites where sub='wt-d1') d_site, (select count(*) from public.saas_sites) sites_total,
 (select count(*) from public.web_projects) proj_total,
 (select count(*) from platform_core.edge_bind) bind_total,
 (select count(*) from platform_core.edge_live) live_total,
 (select count(*) from storage.objects where bucket_id='sites' and starts_with(name,'wt-ctest/')) ctest_objs,
 (select count(*) from storage.objects) all_objs,
 (select jsonb_object_agg(k,n) from (select bucket_id||'/'||split_part(name,'/',1) k,count(*) n from storage.objects where bucket_id in ('sites','web-imports') group by 1) x) objs_by,
 (select count(*) from platform_core.edge_versions) ev_total,
 (select jsonb_object_agg(status,n) from (select status,count(*) n from platform_core.edge_versions group by 1) x) ev_status,
 (select jsonb_agg(status order by version) from platform_core.edge_versions where project='wt-ctest') ctest_status,
 (select count(*) from platform_core.edge_log) log_n,
 (select md5(string_agg(id::text||'|'||project||'|'||action||'|'||at::text, ',' order by id)) from platform_core.edge_log where id<={b['log_max']}) log_old_md5,
 (select jsonb_agg(jsonb_build_object('project',project,'action',action,'actor',actor) order by id) from platform_core.edge_log where id>{b['log_max']}) log_new,
 (select md5(string_agg(row_to_json(s)::text, ',' order by id)) from public.saas_sites s where id in ('17c05ee4-ffa2-49b5-8c0f-17c41184731f','5d7d8586-9616-44ed-b564-5e07e962043a')) real_sites_md5,
 (select count(*) from platform_core.edge_versions e where e.project in ('wt-hub-1','wt-wp-a1','wt-wp-ui') and e.status<>'purged') b2_unpurged""")[0]
res=[]
def chk(n,c,info=""): res.append((n,bool(c),info)); print(("PASS" if c else "FAIL"),n,info)
chk("D user gone; users total 1 (non-test remains)",f["d_user"]==0 and f["users_total"]==1)
chk("D customer gone; customers 2→1",f["d_cust"]==0 and f["cust_total"]==1)
chk("D site gone; saas_sites 3→2",f["d_site"]==0 and f["sites_total"]==2)
chk("web_projects 0, edge_bind 0, edge_live 0",f["proj_total"]==0 and f["bind_total"]==0 and f["live_total"]==0)
chk("wt-ctest storage objects = 0",f["ctest_objs"]==0)
chk("storage total 153→133 (batch 2 untouched)",f["all_objs"]==133 and f["objs_by"]=={"sites/wt-hub-1":15,"sites/wt-wp-a1":60,"sites/wt-wp-ui":48,"web-imports/wp-imports":10},f["objs_by"])
chk("edge_versions rows still 57 (none deleted)",f["ev_total"]==57==b["ev_total"])
chk("wt-ctest 4 rows now purged",f["ctest_status"]==["purged"]*4)
chk("batch-2 non-purged rows still 8 (untouched)",f["b2_unpurged"]==8,f["ev_status"])
chk("2 non-test saas_sites unchanged (md5)",f["real_sites_md5"]==b["real_sites_md5"])
chk("edge_log old rows unchanged (md5)",f["log_old_md5"]==b["log_md5"])
chk("edge_log +5 rows only: purge×4 + unbind×1",f["log_n"]==b["log_n"]+5 and [x["action"] for x in f["log_new"]]==["purge"]*4+["unbind"],f["log_new"])
print("RESULT:",sum(1 for r in res if r[1]),"/",len(res)); json.dump({"results":res,"final":f,"baseline_log_n":b["log_n"]},open("final.json","w"),ensure_ascii=False,indent=1,default=str)
sys.exit(0 if all(r[1] for r in res) else 3)
