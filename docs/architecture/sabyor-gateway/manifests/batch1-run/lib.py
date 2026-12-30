"""مكتبة تنفيذ التنظيف (قراءة/كتابة على مشروع SABYOR).

مصدر الاعتماد (لا سر في هذا الملف):
  - واجهة الإدارة api.supabase.com: في جلسة Claude Code السحابية تحقن شبكة الخروج (egress proxy) ترويسة
    Authorization بالرمز SUPABASE_ACCESS_TOKEN المربوط بالمشروع، لذلك تُرسَل الطلبات هنا دون أي ترويسة صريحة.
  - خارج تلك الجلسة: عرِّف SUPABASE_ACCESS_TOKEN في البيئة وسيُرسَل عبر stdin لـcurl (لا يظهر في argv ولا في المخرجات).
  - مفتاح الخدمة لا يُقرأ من أي ملف: يُجلَب وقت التشغيل في الذاكرة فقط (انظر keylib.py) ولا يُطبع ولا يُحفظ.
"""
import json,subprocess,sys,hashlib,os
REF="qsbhblhzhjbyufnzqhqo"; BASE=f"https://{REF}.supabase.co"
MAN="/tmp/claude-0/s/432743840413/scratchpad/imp/work/docs/architecture/sabyor-gateway/manifests/MANIFEST-BATCH1.json"
EXPECT_HASH="d77a9794601e4774ec2d68867843044aa51185a333b5f63eff23212ab1ed4682"
def stop(msg): print("STOP:",msg); sys.exit(3)
def mgmt(method,path,body=None):
    """طلب لواجهة الإدارة. الاعتماد: SUPABASE_ACCESS_TOKEN من البيئة إن وُجد (عبر stdin)، وإلا الحقن عبر proxy الجلسة."""
    args=["curl","-sS","-m","120","-X",method,f"https://api.supabase.com{path}"]; cfg=None
    tok=os.environ.get("SUPABASE_ACCESS_TOKEN")
    if tok: args+=["-K","-"]; cfg=f'header = "Authorization: Bearer {tok}"\n'
    if body is not None: args+=["-H","Content-Type: application/json","-d",json.dumps(body)]
    return subprocess.run(args,input=cfg,capture_output=True,text=True)
def sql(q,ro=True):
    r=mgmt("POST",f"/v1/projects/{REF}/database/query",{"query":q,"read_only":ro})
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
