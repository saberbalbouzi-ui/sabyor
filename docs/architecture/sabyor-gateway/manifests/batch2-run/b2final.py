from b2lib import *
b=json.load(open("baseline2.json")); b1=json.load(open("baseline.json"))
f=snapshot(); new=sql(f"select project,action,actor from platform_core.edge_log where id>{b['log_max']} order by id")
oldmd5=sql(f"select md5(string_agg(id::text||'|'||project||'|'||action||'|'||at::text, ',' order by id)) m from platform_core.edge_log where id<={b['log_max']}")[0]["m"]
st=sql("select status,count(*) n from platform_core.edge_versions group by 1 order by 1"); res=[]
def chk(n,c,i=""): res.append(bool(c)); print(("PASS" if c else "FAIL"),n,i)
chk("storage.objects total 0 (133→0): sites 0, web-imports 0, nothing else",f["objs"]==0 and f["objs_by"] in (None,{}),f["objs_by"])
chk("edge_versions rows still 57 (none deleted)",f["ev_total"]==57==b["ev_total"])
chk("all 57 versions purged now (49→57)",f["ev_status"]=={"purged":57},f["ev_status"])
chk("edge_log old rows unchanged (md5 up to id %d)"%b["log_max"],oldmd5==b["log_md5"])
chk("edge_log +8 rows only: purge×8, actor cleanup",f["log_n"]==b["log_n"]+8 and len(new)==8 and all(r["action"]=="purge" and r["actor"]=="cleanup" for r in new),[r["project"] for r in new])
chk("2 non-test saas_sites unchanged (md5 == batch-1 baseline == pre-batch-2)",f["real_sites_md5"]==b["real_sites_md5"]==b1["real_sites_md5"])
chk("saas_sites 2, customers 1, users 1, web_projects 0, bind 0, live 0",(f["sites"],f["cust"],f["users"],f["wproj"],f["bind"],f["live"])==(2,1,1,0,0,0))
print("RESULT:",sum(res),"/",len(res)); json.dump({"final":f,"newlog":new,"baseline":b},open("final2.json","w"),ensure_ascii=False,indent=1,default=str)
sys.exit(0 if all(res) else 3)
