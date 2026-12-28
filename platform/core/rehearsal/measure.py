# استعمال: python3 platform/core/rehearsal/measure.py <أمر...>  — يقيس المدة وزمن المعالج وذروة الذاكرة (مجموع RSS لشجرة العمليات، حدّ أعلى)
import os,sys,time,subprocess,resource,threading
def tree(root):
    kids={}; 
    for p in os.listdir('/proc'):
        if p.isdigit():
            try:
                st=open(f'/proc/{p}/stat').read(); pp=int(st.rsplit(')',1)[1].split()[1]); kids.setdefault(pp,[]).append(int(p))
            except Exception: pass
    out=[root]; i=0
    while i<len(out): out+=kids.get(out[i],[]); i+=1
    return out
def rss(pid):
    try:
        for l in open(f'/proc/{pid}/status'):
            if l.startswith('VmRSS'): return int(l.split()[1])
    except Exception: return 0
    return 0
peak=[0]; npeak=[0]; stop=[False]
def poll(pid):
    while not stop[0]:
        ps=tree(pid); t=sum(rss(p) for p in ps); peak[0]=max(peak[0],t); npeak[0]=max(npeak[0],len(ps)); time.sleep(0.15)
t0=time.time(); p=subprocess.Popen(sys.argv[1:],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); th=threading.Thread(target=poll,args=(p.pid,),daemon=True); th.start(); rc=p.wait(); stop[0]=True
ru=resource.getrusage(resource.RUSAGE_CHILDREN)
print(f"rc={rc} wall={time.time()-t0:.1f}s cpu_user+sys={ru.ru_utime+ru.ru_stime:.1f}s peak_rss_sum_MB={peak[0]/1024:.0f} (upper bound, shared pages double-counted) peak_procs={npeak[0]}")
