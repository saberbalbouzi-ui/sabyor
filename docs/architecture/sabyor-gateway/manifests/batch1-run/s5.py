from keylib import *
m=manifest(); U=m["scope"]["auth_users"][0]; uid=U["id"]
dep=sql(f"select (select count(*) from auth.users where id='{uid}' and email='{U['email']}') u,(select count(*) from public.web_projects where owner='{uid}') wp,(select count(*) from public.web_domains where owner='{uid}') dom,(select count(*) from public.web_wp_imports where owner='{uid}') wpi,(select count(*) from public.saas_customers where owner_uid='{uid}') cust,(select count(*) from public.saas_tickets where opened_by='{uid}') tk,(select count(*) from auth.identities where user_id='{uid}') ident,(select count(*) from auth.sessions where user_id='{uid}') sess,(select count(*) from auth.users) total")[0]
print("dependents before:",dep)
if not(dep["u"]==1 and dep["wp"]==0 and dep["dom"]==0 and dep["wpi"]==0 and dep["cust"]==0 and dep["tk"]==0 and dep["ident"]==1 and dep["total"]==2): stop("dependents not as expected")
k=get_key(); print("key obtained in-process: yes (not printed)")
code,out=hcurl("DELETE",f"{BASE}/auth/v1/admin/users/{uid}",H(k)); print("auth admin delete http",code)
if code not in (200,204): stop("auth admin delete failed: "+out[:200])
post=sql(f"select (select count(*) from auth.users where id='{uid}') u,(select count(*) from auth.identities where user_id='{uid}') ident,(select count(*) from auth.sessions where user_id='{uid}') sess,(select count(*) from auth.users) total")[0]
print("after:",post)
if not(post["u"]==0 and post["ident"]==0 and post["sess"]==0 and post["total"]==1): stop("post-check mismatch")
print("STAGE5 OK")
