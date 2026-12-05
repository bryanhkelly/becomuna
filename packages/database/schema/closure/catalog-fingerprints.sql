-- Read-only catalog comparison. Run against each dedicated disposable database before reporting views.
-- Same sorted definition fingerprints as ninth execution pass. Compare rows by kind.
WITH objects AS (
 SELECT 'columns' AS kind,n.nspname||'.'||c.relname||'.'||a.attname AS key,concat_ws('|',a.attnum,format_type(a.atttypid,a.atttypmod),a.attnotnull,pg_get_expr(d.adbin,d.adrelid)) AS def
 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
 WHERE n.nspname IN ('public','becomuna_auth') AND c.relkind IN ('r','p','v') AND a.attnum>0 AND NOT a.attisdropped
 UNION ALL SELECT 'constraints',n.nspname||'.'||c.relname||'.'||k.conname,pg_get_constraintdef(k.oid) FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','becomuna_auth')
 UNION ALL SELECT 'indexes',schemaname||'.'||indexname,indexdef FROM pg_indexes WHERE schemaname IN ('public','becomuna_auth')
 UNION ALL SELECT 'functions',n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',pg_get_functiondef(p.oid)||coalesce(p.proacl::text,'') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','becomuna_auth') AND p.prokind='f'
 UNION ALL SELECT 'triggers',n.nspname||'.'||c.relname||'.'||t.tgname,pg_get_triggerdef(t.oid) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE NOT t.tgisinternal AND n.nspname IN ('public','becomuna_auth')
 UNION ALL SELECT 'views',schemaname||'.'||viewname,definition FROM pg_views WHERE schemaname IN ('public','becomuna_auth')
 UNION ALL SELECT 'relations',n.nspname||'.'||c.relname,concat_ws('|',c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.relacl::text) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','becomuna_auth') AND c.relkind IN ('r','p','v')
 UNION ALL SELECT 'policies',schemaname||'.'||tablename||'.'||policyname,concat_ws('|',permissive,roles::text,cmd,qual,with_check) FROM pg_policies WHERE schemaname IN ('public','becomuna_auth')
) SELECT kind,count(*) AS count,md5(string_agg(key||'='||def,E'\n' ORDER BY key)) AS fingerprint FROM objects GROUP BY kind ORDER BY kind;
