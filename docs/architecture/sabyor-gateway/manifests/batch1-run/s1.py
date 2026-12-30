from lib import *
m=manifest(); vers=sorted(e["version"] for e in m["scope"]["platform_core.edge_versions_TO_PURGE_not_delete"]); paths=sorted(o["path"] for o in m["scope"]["storage_objects"])
vl=",".join("'%s'"%v for v in vers)
q=f"""do $$ declare n int; v text; tot int := 0; r jsonb; begin
 select count(*) into n from platform_core.edge_versions where project='wt-ctest' and status='staged' and version in ({vl}); if n<>4 then raise exception 'precheck staged=% expected 4', n; end if;
 select count(*) into n from platform_core.edge_versions where project='wt-ctest'; if n<>4 then raise exception 'precheck rows=% expected 4', n; end if;
 select count(*) into n from platform_core.edge_live where project='wt-ctest'; if n<>0 then raise exception 'live rows=%', n; end if;
 for v in select version from platform_core.edge_versions where project='wt-ctest' and version in ({vl}) order by version loop
   r := public.core_edge_purge('wt-ctest', v, 'cleanup'); tot := tot + jsonb_array_length(r->'objects');
 end loop;
 if tot<>20 then raise exception 'purge returned % objects, expected 20', tot; end if;
 select count(*) into n from platform_core.edge_versions where project='wt-ctest' and status='purged'; if n<>4 then raise exception 'postcheck purged=% expected 4', n; end if;
end $$;"""
print(sql(q,ro=False))
b=json.load(open("baseline.json"))
post=sql("select (select count(*) from platform_core.edge_versions where project='wt-ctest' and status='purged') purged,(select count(*) from platform_core.edge_versions where project='wt-ctest') rows,(select count(*) from platform_core.edge_log) log_n,(select count(*) from storage.objects where bucket_id='sites' and starts_with(name,'wt-ctest/')) objs")[0]
print(post, "expected log_n", b["log_n"]+4)
if not(post["purged"]==4 and post["rows"]==4 and post["log_n"]==b["log_n"]+4 and post["objs"]==20): stop("post-check mismatch")
print("STAGE1 OK")
