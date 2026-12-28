-- تراجع كامل: يشغّل التراجع الناعم ثم يحذف جداول الحافة (بما فيها edge_log). خذ نسخة قبل التشغيل. لا يمسّ saas_sites ولا الحاوية.
\ir edge-activation-rollback.sql
drop table if exists platform_core.edge_live, platform_core.edge_bind, platform_core.edge_versions, platform_core.edge_config;
drop table if exists platform_core.edge_log;
drop function if exists platform_core._edge_log_guard();
