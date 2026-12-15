-- Disposable-only #149 rehearsal using the canonical 0068 fixture setup.
\set ON_ERROR_STOP on
BEGIN;
-- Organizations: 01 owner, 02 other tenant. Persons: 03 owner administrator,
-- 04 other tenant's administrator, 05 administrator of the owner's second site
-- only. Sites 11 and 12 belong to the owner; 13 to the other tenant.
INSERT INTO organizations(id,name,status) VALUES
  ('f6800000-0000-4000-8000-000000000001','Launch owner','active'),
  ('f6800000-0000-4000-8000-000000000002','Other tenant','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f6800000-0000-4000-8000-000000000003','Launch','Leader','active'),
  ('f6800000-0000-4000-8000-000000000004','Other','Leader','active'),
  ('f6800000-0000-4000-8000-000000000005','Second','Site','active');
INSERT INTO sites(id,owner_id,name,kind,timezone,status) VALUES
  ('f6800000-0000-4000-8000-000000000011','f6800000-0000-4000-8000-000000000001','First site','physical','UTC','active'),
  ('f6800000-0000-4000-8000-000000000012','f6800000-0000-4000-8000-000000000001','Second site','physical','UTC','active'),
  ('f6800000-0000-4000-8000-000000000013','f6800000-0000-4000-8000-000000000002','Other site','physical','UTC','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES
  ('f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000001','Owner operation','adult_learning','active'),
  ('f6800000-0000-4000-8000-000000000022','f6800000-0000-4000-8000-000000000002','Other operation','adult_learning','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
  (gen_random_uuid(),'f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000011',now()-interval '1 day'),
  (gen_random_uuid(),'f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000012',now()-interval '1 day'),
  (gen_random_uuid(),'f6800000-0000-4000-8000-000000000022','f6800000-0000-4000-8000-000000000013',now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,kind) VALUES
  ('f6800000-0000-4000-8000-000000000031','f6800000-0000-4000-8000-000000000001','organization'),
  ('f6800000-0000-4000-8000-000000000032','f6800000-0000-4000-8000-000000000002','organization');
INSERT INTO entity_refs(id,site_id,kind) VALUES
  ('f6800000-0000-4000-8000-000000000033','f6800000-0000-4000-8000-000000000011','site'),
  ('f6800000-0000-4000-8000-000000000034','f6800000-0000-4000-8000-000000000012','site'),
  ('f6800000-0000-4000-8000-000000000035','f6800000-0000-4000-8000-000000000013','site');
SELECT becomuna_auth.ensure_permission('manage_organization');
INSERT INTO roles(id,code,name) VALUES
  ('f6800000-0000-4000-8000-000000000008','fixture_launch_leader','Launch leader fixture');
INSERT INTO role_permissions(id,role_id,permission_id)
  SELECT gen_random_uuid(),'f6800000-0000-4000-8000-000000000008',id FROM permissions WHERE code='manage_organization';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  ('f6800000-0000-4000-8000-000000000041','f6800000-0000-4000-8000-000000000003','f6800000-0000-4000-8000-000000000008','f6800000-0000-4000-8000-000000000031',now()-interval '1 day'),
  ('f6800000-0000-4000-8000-000000000042','f6800000-0000-4000-8000-000000000004','f6800000-0000-4000-8000-000000000008','f6800000-0000-4000-8000-000000000032',now()-interval '1 day'),
  ('f6800000-0000-4000-8000-000000000043','f6800000-0000-4000-8000-000000000005','f6800000-0000-4000-8000-000000000008','f6800000-0000-4000-8000-000000000034',now()-interval '1 day');
DO $$
DECLARE n integer; account uuid; self uuid; session uuid;
BEGIN
  FOR n IN 3..5 LOOP
    account:=('f6800000-0000-4000-8000-00000000005'||n)::uuid;
    self:=('f6800000-0000-4000-8000-00000000006'||n)::uuid;
    session:=('f6800000-0000-4000-8000-00000000007'||n)::uuid;
    INSERT INTO accounts(id,status) VALUES(account,'active');
    INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
      VALUES(self,account,('f6800000-0000-4000-8000-00000000000'||n)::uuid,'self',now()-interval '1 hour');
    INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
      VALUES(session,account,'fixture-launch-'||n,now()+interval '1 hour',('f6800000-0000-4000-8000-00000000000'||n)::uuid,self,now()-interval '1 minute',now(),'password');
    INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
      VALUES(gen_random_uuid(),session,account,('f6800000-0000-4000-8000-00000000000'||n)::uuid,self,'self','self',now()-interval '1 minute');
  END LOOP;
END $$;
INSERT INTO launch_workflows(id,owner_id,operation_id,site_id,state) VALUES
  ('f6800000-0000-4000-8000-000000000081','f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000011','draft'),
  ('f6800000-0000-4000-8000-000000000082','f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000012','draft'),
  ('f6800000-0000-4000-8000-000000000083','f6800000-0000-4000-8000-000000000002','f6800000-0000-4000-8000-000000000022','f6800000-0000-4000-8000-000000000013','draft');
INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES
  ('f6800000-0000-4000-8000-000000000091','f6800000-0000-4000-8000-000000000001','fixture/launch/flyer.pdf','application/pdf',repeat('1',64),'owned'),
  ('f6800000-0000-4000-8000-000000000092','f6800000-0000-4000-8000-000000000002','fixture/launch/other.pdf','application/pdf',repeat('2',64),'owned');
INSERT INTO documents(id,owner_id,title,classification) VALUES
  ('f6800000-0000-4000-8000-000000000093','f6800000-0000-4000-8000-000000000001','Flyer','internal'),
  ('f6800000-0000-4000-8000-000000000094','f6800000-0000-4000-8000-000000000002','Other flyer','internal');
INSERT INTO document_versions(id,document_id,revision,asset_id,digest) VALUES
  ('f6800000-0000-4000-8000-000000000095','f6800000-0000-4000-8000-000000000093',1,'f6800000-0000-4000-8000-000000000091',repeat('1',64)),
  ('f6800000-0000-4000-8000-000000000096','f6800000-0000-4000-8000-000000000094',1,'f6800000-0000-4000-8000-000000000092',repeat('2',64));

-- Test helpers. Each command runs as becomuna_app with one actor's session.
CREATE FUNCTION pg_temp.refuses(p_sql text,p_state text,p_label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE observed text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN observed:=SQLSTATE;
  END;
  IF observed IS DISTINCT FROM p_state THEN
    RAISE EXCEPTION '% expected % observed %',p_label,p_state,COALESCE(observed,'success');
  END IF;
END $$;
CREATE FUNCTION pg_temp.expect(p_actual text,p_expected text,p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION '% expected % observed %',p_label,p_expected,p_actual;
  END IF;
END $$;
-- Scope arguments for launch 81, 82 or 83, as actor p_actor.
CREATE FUNCTION pg_temp.command(p_name text,p_launch integer,p_args text,p_actor integer DEFAULT 3)
RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT becomuna_auth.%s(%L,%L,%L,%L,%L,%L%s)',p_name,
    'f6800000-0000-4000-8000-00000000007'||p_actor,'fixture-launch-'||p_actor,
    'f6800000-0000-4000-8000-00000000000'||CASE p_launch WHEN 83 THEN 2 ELSE 1 END,
    'f6800000-0000-4000-8000-00000000002'||CASE p_launch WHEN 83 THEN 2 ELSE 1 END,
    'f6800000-0000-4000-8000-00000000001'||(p_launch-80),
    'f6800000-0000-4000-8000-0000000000'||p_launch,CASE WHEN p_args='' THEN '' ELSE ','||p_args END)
$$;
CREATE FUNCTION pg_temp.revise(p_stream text,p_id integer,p_expected integer,p_changes text)
RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.command('launch_revise_brief',81,format('%L,%L,%s,%L',p_stream,
    'f6800000-0000-4000-8000-000000000'||p_id,p_expected,p_changes))
$$;
CREATE FUNCTION pg_temp.transition(p_stream text,p_expected integer,p_state text,p_blocker text DEFAULT NULL)
RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.command('launch_transition_workstream',81,format('%L,%s,%L,%L',p_stream,p_expected,p_state,p_blocker))
$$;
CREATE FUNCTION pg_temp.stream(p_key text) RETURNS text LANGUAGE sql AS $$
  SELECT w.state||':'||w.revision||':'||w.brief_revision FROM becomuna_auth.launch_read_workspace(
    'f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021',
    'f6800000-0000-4000-8000-000000000011','f6800000-0000-4000-8000-000000000081') w WHERE w.key=p_key
$$;

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f6800000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  EXECUTE pg_temp.command('launch_open_workspace',81,'');
  EXECUTE pg_temp.command('launch_append_input',81,$q$'f6800000-0000-4000-8000-000000000101','website_brand','text','Private historical label','Original text',NULL,NULL,NULL,'owned'$q$);
  EXECUTE pg_temp.command('launch_redact_input',81,$q$'f6800000-0000-4000-8000-000000000101','Deletion request'$q$);
END $$;
RESET ROLE;
CREATE TEMP TABLE original_redaction AS SELECT to_jsonb(i)-'label' AS evidence FROM public.launch_inputs i
WHERE id='f6800000-0000-4000-8000-000000000101';
SELECT pg_temp.expect((SELECT label FROM public.launch_inputs WHERE id='f6800000-0000-4000-8000-000000000101'),'Private historical label','historical privacy flaw reproduced');

\ir launch-source-redaction-candidate.sql

SELECT pg_temp.expect((SELECT label FROM public.launch_inputs WHERE id='f6800000-0000-4000-8000-000000000101'),'Redacted source','historical stored label repaired');
SELECT pg_temp.expect((SELECT (to_jsonb(i)-'label'=(SELECT evidence FROM original_redaction))::text FROM public.launch_inputs i WHERE id='f6800000-0000-4000-8000-000000000101'),'true','all historical metadata unchanged');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f6800000-0000-4000-8000-000000000003',true);
DO $$
DECLARE args text:=$q$'f6800000-0000-4000-8000-000000000102','website_brand','url','Private new label',NULL,'https://example.invalid/private',NULL,NULL,'owned'$q$;
BEGIN
  EXECUTE pg_temp.command('launch_append_input',81,args);
  EXECUTE pg_temp.command('launch_append_input',81,args);
  PERFORM pg_temp.refuses(pg_temp.command('launch_append_input',81,replace(args,'Private new label','Different label')),'23505','live replay mismatch');
  EXECUTE pg_temp.command('launch_redact_input',81,$q$'f6800000-0000-4000-8000-000000000102','Deletion request'$q$);
  EXECUTE pg_temp.command('launch_redact_input',81,$q$'f6800000-0000-4000-8000-000000000102','Deletion request'$q$);
  PERFORM pg_temp.refuses(pg_temp.command('launch_append_input',81,args),'23505','redacted append cannot resurrect');
  PERFORM pg_temp.refuses(pg_temp.command('launch_append_input',81,replace(args,'Private new label','Different label')),'23505','redacted label cannot be probed');
  PERFORM pg_temp.refuses(pg_temp.command('launch_redact_input',81,$q$'f6800000-0000-4000-8000-000000000102','Other reason'$q$),'23505','changed redaction replay');
  PERFORM pg_temp.expect((SELECT count(*)::text FROM becomuna_auth.launch_list_inputs(
    'f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021',
    'f6800000-0000-4000-8000-000000000011','f6800000-0000-4000-8000-000000000081',NULL,10,NULL)
    WHERE label='Redacted source' AND content IS NULL AND source_uri IS NULL AND redacted_at IS NOT NULL),
    '2','restricted readback hides both labels');
  PERFORM pg_temp.refuses('UPDATE public.launch_inputs SET label=''Restored'' WHERE id=''f6800000-0000-4000-8000-000000000102''','42501','direct write denied');
  PERFORM set_config('becomuna.actor_person_id','f6800000-0000-4000-8000-000000000004',true);
  PERFORM pg_temp.refuses(pg_temp.command('launch_redact_input',81,$q$'f6800000-0000-4000-8000-000000000102','Deletion request'$q$,4),'42501','foreign actor denied');
END $$;
RESET ROLE;
SELECT pg_temp.expect((SELECT label FROM public.launch_inputs WHERE id='f6800000-0000-4000-8000-000000000102'),'Redacted source','new label cleared at rest');
SELECT pg_temp.expect((SELECT digest FROM public.launch_inputs WHERE id='f6800000-0000-4000-8000-000000000102'),encode(sha256(convert_to('https://example.invalid/private','UTF8')),'hex'),'source digest retained');
SELECT pg_temp.refuses('UPDATE public.launch_inputs SET label=''Restored'' WHERE id=''f6800000-0000-4000-8000-000000000102''','23514','append-only trigger still enforced');
SELECT pg_temp.expect((SELECT count(*)::text FROM public.audit_events WHERE details::text ~ 'Private historical label|Private new label|Original text|example.invalid/private'),'0','private fixture values absent from audit payload');
ROLLBACK;
