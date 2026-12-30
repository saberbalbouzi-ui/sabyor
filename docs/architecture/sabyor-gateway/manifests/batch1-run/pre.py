from lib import *
m=manifest(); print("manifest hash OK",EXPECT_HASH[:16]+"…")
sc=m["scope"]; U=sc["auth_users"][0]; C=sc["saas_customers"][0]; S=sc["saas_sites"][0]; P=sc["web_projects"][0]
paths=sorted(o["path"] for o in sc["storage_objects"]); vers=sorted(e["version"] for e in sc["platform_core.edge_versions_TO_PURGE_not_delete"])
assert len(paths)==20 and len(vers)==4
cur=sql(f"""select
 (select jsonb_agg(jsonb_build_object('id',id,'email',email)) from auth.users where email like 'webtest%') users,
 (select count(*) from auth.users) users_total,
 (select jsonb_agg(jsonb_build_object('id',id,'handle',handle,'owner',owner_uid)) from public.saas_customers where handle='wtd') cust,
 (select jsonb_agg(jsonb_build_object('id',id,'sub',sub,'customer',customer_id)) from public.saas_sites where sub='wt-d1') site,
 (select jsonb_agg(jsonb_build_object('id',id,'owner',owner,'site',site_id)) from public.web_projects where id='wt-dui') proj,
 (select count(*) from public.web_projects) proj_total,
 (select count(*) from platform_core.edge_bind where project='wt-dui') bind,
 (select count(*) from platform_core.edge_bind) bind_total,
 (select count(*) from platform_core.edge_live where project in ('wt-ctest','wt-dui')) live,
 (select jsonb_agg(version order by version) from platform_core.edge_versions where project='wt-ctest' and status='staged') vers,
 (select count(*) from platform_core.edge_versions where project='wt-ctest') vers_all,
 (select jsonb_agg(name order by name) from storage.objects where bucket_id='sites' and starts_with(name,'wt-ctest/')) paths,
 (select count(*) from storage.objects where bucket_id='sites') sites_objs,
 (select count(*) from storage.objects) all_objs,
 (select count(*) from platform_core.edge_versions) ev_total,
 (select count(*) from platform_core.edge_log) log_n,
 (select max(id) from platform_core.edge_log) log_max,
 (select md5(string_agg(id::text||'|'||project||'|'||action||'|'||at::text, ',' order by id)) from platform_core.edge_log) log_md5,
 (select md5(string_agg(row_to_json(s)::text, ',' order by id)) from public.saas_sites s where id in ('17c05ee4-ffa2-49b5-8c0f-17c41184731f','5d7d8586-9616-44ed-b564-5e07e962043a')) real_sites_md5,
 (select count(*) from public.saas_sites) sites_total,
 (select count(*) from public.saas_customers) cust_total""")[0]
bad=[]
def chk(n,c): 
    print(("OK  " if c else "BAD "),n); 
    if not c: bad.append(n)
chk("user id/email match", cur["users"]==[{"id":U["id"],"email":U["email"]}])
chk("customer match", cur["cust"] and cur["cust"][0]["id"]==C["id"] and cur["cust"][0]["owner"]==U["id"] and len(cur["cust"])==1)
chk("site match", cur["site"] and len(cur["site"])==1 and cur["site"][0]["id"]==S["id"] and cur["site"][0]["customer"]==C["id"])
chk("project match", cur["proj"] and len(cur["proj"])==1 and cur["proj"][0]["id"]=="wt-dui" and cur["proj"][0]["owner"]==U["id"] and cur["proj_total"]==1)
chk("edge_bind wt-dui =1 (total 1)", cur["bind"]==1 and cur["bind_total"]==1)
chk("edge_live for wt-ctest/wt-dui = 0", cur["live"]==0)
chk("4 staged versions == manifest, no other wt-ctest rows", cur["vers"]==vers and cur["vers_all"]==4)
chk("20 storage paths == manifest exactly", cur["paths"]==paths)
chk("counts users=2 customers=2 sites=3", cur["users_total"]==2 and cur["cust_total"]==2 and cur["sites_total"]==3)
# صفوف مرتبطة بمعرّفات الدفعة 1 في جداول أخرى (خارج الـManifest)
cols=sql("select table_schema,table_name,column_name from information_schema.columns where table_schema in ('public','platform_core') and column_name in ('site_id','customer_id','owner_uid','owner','user_id','opened_by','project') and table_name not in ('saas_sites','saas_customers','web_projects','edge_versions','edge_bind','edge_live','edge_log') order by 1,2,3")
extra={}
vals={"site_id":S["id"],"customer_id":C["id"],"owner_uid":U["id"],"owner":U["id"],"user_id":U["id"],"opened_by":U["id"],"project":"wt-dui"}
for c in cols:
    v=vals[c["column_name"]]; n=sql(f"select count(*) n from {c['table_schema']}.\"{c['table_name']}\" where \"{c['column_name']}\"::text='{v}'")[0]["n"]
    if n: extra[f"{c['table_schema']}.{c['table_name']}.{c['column_name']}"]=n
print("related rows outside manifest:",extra or "none"); chk("no related rows outside manifest (except Auth-owned cascades)", not extra)
aut=sql(f"select (select count(*) from auth.identities where user_id='{U['id']}') ident,(select count(*) from auth.sessions where user_id='{U['id']}') sess,(select count(*) from auth.one_time_tokens where user_id='{U['id']}') ott,(select count(*) from auth.mfa_factors where user_id='{U['id']}') mfa,(select count(*) from public.web_domains where owner='{U['id']}') dom,(select count(*) from public.web_wp_imports where owner='{U['id']}') wp,(select count(*) from public.saas_tickets where opened_by='{U['id']}') tk")[0]
print("auth dependents:",aut)
chk("auth dependents as expected (identity 1, sessions ≥0, others 0)", aut["ident"]==1 and aut["ott"]==0 and aut["mfa"]==0 and aut["dom"]==0 and aut["wp"]==0 and aut["tk"]==0)
json.dump(cur|{"auth":aut},open("baseline.json","w"),ensure_ascii=False,indent=1)
print("BASELINE saved; log_n",cur["log_n"],"log_max",cur["log_max"],"sessions",aut["sess"])
print("RESULT:", "ALL MATCH" if not bad else "MISMATCH "+str(bad)); sys.exit(0 if not bad else 3)
