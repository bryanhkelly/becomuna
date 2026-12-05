-- Read-only reporting catalog fingerprints, including private schema ACL and metadata.
-- Compare exact fresh, upgraded and compiled database installations after the reporting migration.
WITH objects AS (
 SELECT 'schema' AS kind,nspname AS key,concat_ws('|',nspowner::regrole::text,nspacl::text) AS def FROM pg_namespace WHERE nspname='becomuna_reporting'
 UNION ALL
 SELECT 'columns' AS kind,n.nspname||'.'||c.relname||'.'||a.attname AS key,concat_ws('|',a.attnum,format_type(a.atttypid,a.atttypmod),a.attnotnull,pg_get_expr(d.adbin,d.adrelid)) AS def
 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
 WHERE n.nspname = 'becomuna_reporting' AND c.relkind IN ('r','p','v') AND a.attnum>0 AND NOT a.attisdropped
 UNION ALL SELECT 'constraints',n.nspname||'.'||c.relname||'.'||k.conname,pg_get_constraintdef(k.oid) FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname = 'becomuna_reporting'
 UNION ALL SELECT 'indexes',schemaname||'.'||indexname,indexdef FROM pg_indexes WHERE schemaname = 'becomuna_reporting'
 UNION ALL SELECT 'functions',n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',pg_get_functiondef(p.oid)||coalesce(p.proacl::text,'') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname = 'becomuna_reporting' AND p.prokind='f'
 UNION ALL SELECT 'triggers',n.nspname||'.'||c.relname||'.'||t.tgname,pg_get_triggerdef(t.oid) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE NOT t.tgisinternal AND n.nspname = 'becomuna_reporting'
 UNION ALL SELECT 'views',schemaname||'.'||viewname,definition FROM pg_views WHERE schemaname = 'becomuna_reporting'
 UNION ALL SELECT 'relations',n.nspname||'.'||c.relname,concat_ws('|',c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.relacl::text) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname = 'becomuna_reporting' AND c.relkind IN ('r','p','v')
 UNION ALL SELECT 'policies',schemaname||'.'||tablename||'.'||policyname,concat_ws('|',permissive,roles::text,cmd,qual,with_check) FROM pg_policies WHERE schemaname = 'becomuna_reporting'
) SELECT kind,count(*) AS count,md5(jsonb_agg(jsonb_build_array(key,def) ORDER BY key COLLATE "C",def COLLATE "C")::text) AS fingerprint FROM objects GROUP BY kind ORDER BY kind;

-- Explicit privileges are a separate gate, not inferred solely from catalog parity.
SELECT r.role_name,
       COALESCE(has_schema_privilege(to_regrole(r.role_name)::oid,n.oid,'USAGE'),false) AS schema_usage,
       (SELECT count(*) FROM pg_class c WHERE c.relnamespace=n.oid AND c.relkind IN ('r','p','v','m') AND COALESCE(has_table_privilege(to_regrole(r.role_name)::oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),false)) AS accessible_relations,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace=n.oid AND COALESCE(has_function_privilege(to_regrole(r.role_name)::oid,p.oid,'EXECUTE'),false)) AS executable_functions
FROM (VALUES ('becomuna_app'),('becomuna_api_runtime')) AS r(role_name)
CROSS JOIN pg_namespace n WHERE n.nspname='becomuna_reporting' ORDER BY r.role_name;
