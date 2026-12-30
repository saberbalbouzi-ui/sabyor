from lib import *
m=manifest(); sc=m["scope"]; U=sc["auth_users"][0]["id"]; C=sc["saas_customers"][0]["id"]; S=sc["saas_sites"][0]["id"]; P=sc["web_projects"][0]["id"]
b=json.load(open("baseline.json"))
# --- الخطوة 3: unbind
sql("""do $$ declare n int; begin
 select count(*) into n from platform_core.edge_bind where project='wt-dui'; if n<>1 then raise exception 'bind=% expected 1', n; end if;
 select count(*) into n from platform_core.edge_live where project='wt-dui'; if n<>0 then raise exception 'live=%', n; end if;
 perform public.core_edge_unbind('wt-dui','cleanup');
 select count(*) into n from platform_core.edge_bind where project='wt-dui'; if n<>0 then raise exception 'bind after=% expected 0', n; end if;
end $$;""",ro=False)
p=sql("select (select count(*) from platform_core.edge_bind) bind_total,(select count(*) from platform_core.edge_log) log_n")[0]; print("after unbind",p,"expected log_n",b["log_n"]+5)
if not(p["bind_total"]==0 and p["log_n"]==b["log_n"]+5): stop("unbind post-check mismatch")
# --- الخطوة 4: حذف الصفوف بالترتيب web_projects → saas_sites → saas_customers
sql(f"""do $$ declare n int; begin
 delete from public.web_projects where id='{P}' and id='wt-dui' and owner='{U}'; get diagnostics n = row_count; if n<>1 then raise exception 'web_projects deleted % expected 1', n; end if;
 delete from public.saas_sites where id='{S}' and sub='wt-d1' and customer_id='{C}'; get diagnostics n = row_count; if n<>1 then raise exception 'saas_sites deleted % expected 1', n; end if;
 delete from public.saas_customers where id='{C}' and handle='wtd' and owner_uid='{U}'; get diagnostics n = row_count; if n<>1 then raise exception 'saas_customers deleted % expected 1', n; end if;
 select count(*) into n from public.web_projects; if n<>0 then raise exception 'web_projects total % expected 0', n; end if;
 select count(*) into n from public.saas_sites; if n<>2 then raise exception 'saas_sites total % expected 2', n; end if;
 select count(*) into n from public.saas_customers; if n<>1 then raise exception 'saas_customers total % expected 1', n; end if;
end $$;""",ro=False)
q=sql(f"select (select count(*) from public.web_projects) wp,(select count(*) from public.saas_sites) s,(select count(*) from public.saas_customers) c,(select count(*) from auth.users) u,(select count(*) from public.saas_customers where owner_uid='{U}') own,(select count(*) from public.web_projects where owner='{U}') wpo")[0]
print("after deletes",q)
if not(q["wp"]==0 and q["s"]==2 and q["c"]==1 and q["u"]==2 and q["own"]==0 and q["wpo"]==0): stop("post-check mismatch")
print("STAGE3-4 OK")
