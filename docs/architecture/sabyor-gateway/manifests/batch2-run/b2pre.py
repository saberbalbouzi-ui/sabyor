from b2lib import *
ev,sites,imp=manifest2(); print("manifest2 hash OK; 8 versions; 123 sites paths; 10 imports")
bad=[]
def chk(n,c,i=""):
    print(("OK  " if c else "BAD "),n,i); 
    if not c: bad.append(n)
for e in ev:
    k=f'{e["project"]}|{e["version"]}'; exp=sites[k]; pref=f'{e["project"]}/v/{e["version"]}/'
    row=sql(f"select status,files from platform_core.edge_versions where project='{e['project']}' and version='{e['version']}'")[0]
    live=live_paths("sites",pref)
    chk(f"{k} status={e['status']}", row["status"]==e["status"])
    chk(f"{k} live==manifest paths ({len(live)})", live==exp)
    if (e["project"],e["version"])==STAGING:
        chk(f"{k} staging rule: 12 live (recorded {row['files']}), no .deploy.json, literal match", len(live)==12 and row["files"]==14 and not any(p.endswith('.deploy.json') for p in live))
    else:
        chk(f"{k} files+1 rule ({row['files']}+1)", len(live)==row["files"]+1 and any(p.endswith('.deploy.json') for p in live))
chk("web-imports live == manifest 10", live_paths("web-imports","wp-imports/")==imp)
snap=snapshot(); print(snap)
chk("storage total 133 (sites 123 + web-imports 10), nothing else", snap["objs"]==133 and snap["objs_by"]=={"sites":123,"web-imports":10})
chk("no bind/live rows", snap["bind"]==0 and snap["live"]==0)
chk("batch1 state intact: users 1, cust 1, sites 2, web_projects 0", snap["users"]==1 and snap["cust"]==1 and snap["sites"]==2 and snap["wproj"]==0)
proj=sorted({e["project"] for e in ev})
refs=sql(f"select (select count(*) from public.web_projects where id in ({','.join(repr(p) for p in proj)})) a,(select count(*) from public.saas_sites where sub in ({','.join(repr(p) for p in proj)}) or source like 'core:%' or source like 'ed:%') b")[0]
chk("no site/project references", refs["a"]==0 and refs["b"]==0, refs)
json.dump(snap,open("baseline2.json","w"),ensure_ascii=False,indent=1)
print("RESULT:","ALL MATCH" if not bad else "MISMATCH "+str(bad)); sys.exit(0 if not bad else 3)
