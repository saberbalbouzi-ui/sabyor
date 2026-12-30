from keylib import *
m=manifest(); paths=sorted(o["path"] for o in m["scope"]["storage_objects"]); assert len(paths)==20
k=get_key(); h=H(k); print("key obtained in-process: yes (not printed)")
def remaining():
    return sql("select count(*) n from storage.objects where bucket_id='sites' and starts_with(name,'wt-ctest/')")[0]["n"]
def total():
    return sql("select (select count(*) from storage.objects) a, (select count(*) from storage.objects where bucket_id='sites') s, (select count(*) from storage.objects where bucket_id='web-imports') w")[0]
before=total(); print("before",before, "wt-ctest",remaining())
if remaining()!=20: stop("expected 20 remaining before start")
def delete(batch):
    code,out=hcurl("DELETE",f"{BASE}/storage/v1/object/sites",h,{"prefixes":batch})
    if code!=200: stop(f"storage delete http {code}: {out[:200]}")
    try: res=json.loads(out)
    except Exception: res=[]
    return len(res) if isinstance(res,list) else -1
left=list(paths); done=0
# أولاً ملف واحد
n=delete(left[:1]); print("first file: api returned",n,"remaining",remaining())
if remaining()!=19: stop("single-file test did not remove exactly 1")
left=left[1:]; done=1
while left:
    b=left[:5]; delete(b); left=left[5:]; done+=len(b); r=remaining(); print(f"deleted {done}/20 remaining {r}")
    if r!=20-done: stop("remaining mismatch after batch")
after=total(); print("after",after)
if not(remaining()==0 and after["a"]==before["a"]-20 and after["s"]==before["s"]-20 and after["w"]==before["w"]): stop("post totals mismatch")
print("STAGE2 OK")
