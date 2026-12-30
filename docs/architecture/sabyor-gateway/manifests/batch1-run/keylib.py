"""جلب مفتاح الخدمة داخل العملية فقط.

المصادقة على واجهة الإدارة (GET /v1/projects/<ref>/api-keys?reveal=true) تأتي من lib.mgmt: حقن الـproxy لرمز
SUPABASE_ACCESS_TOKEN في جلسة Claude Code، أو متغير البيئة نفسه خارجها. لا ترويسة صريحة هنا عمداً.
المفتاح المُرجَع يبقى في متغير محلي ويمرّ إلى curl عبر stdin (hcurl في lib.py)؛ لا يُطبع ولا يُسجَّل ولا يُكتب في ملف.
إن تعذّر جلبه بأمان يتوقف السكربت (stop) دون محاولة بديلة.
"""
from lib import *
def get_key():
    r=mgmt("GET",f"/v1/projects/{REF}/api-keys?reveal=true")
    try: arr=json.loads(r.stdout)
    except Exception: stop("could not fetch key safely (bad response)")
    if not isinstance(arr,list): stop("could not fetch key safely")
    k=None
    for a in arr:
        if a.get("name")=="service_role" and a.get("api_key"): k=a["api_key"]
    if not k:
        for a in arr:
            if a.get("type")=="secret" and a.get("api_key"): k=a["api_key"]
    if not k: stop("service key not available")
    return k
def H(k):
    h={"apikey":k}
    if k.count(".")==2: h["Authorization"]="Bearer "+k   # JWT legacy key؛ المفاتيح الجديدة (بادئة sb_secret) لا تُرسَل كـBearer
    return h
