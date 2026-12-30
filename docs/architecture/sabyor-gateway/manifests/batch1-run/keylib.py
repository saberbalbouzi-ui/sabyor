from lib import *
def get_key():
    r=subprocess.run(["curl","-sS","-m","60",f"https://api.supabase.com/v1/projects/{REF}/api-keys?reveal=true"],capture_output=True,text=True)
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
    if k.count(".")==2: h["Authorization"]="Bearer "+k   # JWT legacy key؛ المفتاح الجديد sb_secret_ لا يُرسَل كـBearer
    return h
