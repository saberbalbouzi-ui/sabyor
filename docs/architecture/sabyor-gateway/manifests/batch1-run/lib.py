import json,subprocess,sys,hashlib
REF="qsbhblhzhjbyufnzqhqo"; BASE=f"https://{REF}.supabase.co"
MAN="/tmp/claude-0/s/432743840413/scratchpad/imp/work/docs/architecture/sabyor-gateway/manifests/MANIFEST-BATCH1.json"
EXPECT_HASH="d77a9794601e4774ec2d68867843044aa51185a333b5f63eff23212ab1ed4682"
def stop(msg): print("STOP:",msg); sys.exit(3)
def sql(q,ro=True):
    r=subprocess.run(["curl","-sS","-m","120","-X","POST",f"https://api.supabase.com/v1/projects/{REF}/database/query","-H","Content-Type: application/json","-d",json.dumps({"query":q,"read_only":ro})],capture_output=True,text=True)
    try: j=json.loads(r.stdout)
    except Exception: stop("bad sql response: "+r.stdout[:200])
    if isinstance(j,dict) and (j.get("message") or j.get("error")): stop("sql error: "+str(j)[:400])
    return j
def hcurl(method,url,headers,body=None):
    # الرأس السري يمرّ عبر stdin لـcurl (لا يظهر في argv ولا في أي مخرجات)
    cfg="".join(f'header = "{k}: {v}"\n' for k,v in headers.items())
    args=["curl","-sS","-m","120","-X",method,url,"-K","-","-w","\n%{http_code}"]
    if body is not None: args+=["-H","Content-Type: application/json","-d",json.dumps(body)]
    r=subprocess.run(args,input=cfg,capture_output=True,text=True)
    out,_,code=r.stdout.rpartition("\n"); return int(code or 0),out
def manifest():
    raw=open(MAN,"rb").read()
    if hashlib.sha256(raw).hexdigest()!=EXPECT_HASH: stop("manifest hash mismatch")
    return json.loads(raw)
