-- Disposable-only acceptance of migration 0067 knowledge production commands.
\set ON_ERROR_STOP on
BEGIN;
-- Organizations: 01 owner, 02 other tenant. Persons: 03 author, 04 other
-- tenant's author, 05 owner-organization reader without author authority.
INSERT INTO organizations(id,name,status) VALUES
  ('f6700000-0000-4000-8000-000000000001','Knowledge owner','active'),
  ('f6700000-0000-4000-8000-000000000002','Other tenant','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f6700000-0000-4000-8000-000000000003','Knowledge','Author','active'),
  ('f6700000-0000-4000-8000-000000000004','Other','Author','active'),
  ('f6700000-0000-4000-8000-000000000005','Knowledge','Reader','active');
INSERT INTO entity_refs(id,organization_id,kind) VALUES
  ('f6700000-0000-4000-8000-000000000006','f6700000-0000-4000-8000-000000000001','organization'),
  ('f6700000-0000-4000-8000-000000000007','f6700000-0000-4000-8000-000000000002','organization');
INSERT INTO roles(id,code,name) VALUES
  ('f6700000-0000-4000-8000-000000000008','fixture_knowledge_author','Knowledge author fixture'),
  ('f6700000-0000-4000-8000-000000000009','fixture_knowledge_reader','Knowledge reader fixture');
INSERT INTO role_permissions(id,role_id,permission_id)
  SELECT gen_random_uuid(),'f6700000-0000-4000-8000-000000000008',id FROM permissions
  WHERE code IN ('author_knowledge_package','read_knowledge_package','evaluate_production_candidate');
INSERT INTO role_permissions(id,role_id,permission_id)
  SELECT gen_random_uuid(),'f6700000-0000-4000-8000-000000000009',id FROM permissions
  WHERE code='read_knowledge_package';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  (gen_random_uuid(),'f6700000-0000-4000-8000-000000000003','f6700000-0000-4000-8000-000000000008','f6700000-0000-4000-8000-000000000006',now()-interval '1 day'),
  (gen_random_uuid(),'f6700000-0000-4000-8000-000000000004','f6700000-0000-4000-8000-000000000008','f6700000-0000-4000-8000-000000000007',now()-interval '1 day'),
  (gen_random_uuid(),'f6700000-0000-4000-8000-000000000005','f6700000-0000-4000-8000-000000000009','f6700000-0000-4000-8000-000000000006',now()-interval '1 day');
DO $$
DECLARE n integer; account uuid; self uuid; session uuid;
BEGIN
  FOR n IN 3..5 LOOP
    account:=('f6700000-0000-4000-8000-00000000001'||n)::uuid;
    self:=('f6700000-0000-4000-8000-00000000002'||n)::uuid;
    session:=('f6700000-0000-4000-8000-00000000003'||n)::uuid;
    INSERT INTO accounts(id,status) VALUES(account,'active');
    INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
      VALUES(self,account,('f6700000-0000-4000-8000-00000000000'||n)::uuid,'self',now()-interval '1 hour');
    INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
      VALUES(session,account,'fixture-knowledge-'||n,now()+interval '1 hour',('f6700000-0000-4000-8000-00000000000'||n)::uuid,self,now()-interval '1 minute',now(),'password');
    INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
      VALUES(gen_random_uuid(),session,account,('f6700000-0000-4000-8000-00000000000'||n)::uuid,self,'self','self',now()-interval '1 minute');
  END LOOP;
END $$;
-- Assets: 40 primary source, 41 supporting source, 42 manifest/spec/findings,
-- 43 artifact, 44 repaired artifact, 45 another tenant's source.
INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES
  ('f6700000-0000-4000-8000-000000000040','f6700000-0000-4000-8000-000000000001','fixture/kp/primary.pdf','application/pdf',repeat('1',64),'restricted'),
  ('f6700000-0000-4000-8000-000000000041','f6700000-0000-4000-8000-000000000001','fixture/kp/support.txt','text/plain',repeat('2',64),'restricted'),
  ('f6700000-0000-4000-8000-000000000042','f6700000-0000-4000-8000-000000000001','fixture/kp/manifest.json','application/json',repeat('3',64),'restricted'),
  ('f6700000-0000-4000-8000-000000000043','f6700000-0000-4000-8000-000000000001','fixture/kp/guide.html','text/html',repeat('4',64),'restricted'),
  ('f6700000-0000-4000-8000-000000000044','f6700000-0000-4000-8000-000000000001','fixture/kp/guide-2.html','text/html',repeat('5',64),'restricted'),
  ('f6700000-0000-4000-8000-000000000045','f6700000-0000-4000-8000-000000000002','fixture/kp/other.pdf','application/pdf',repeat('6',64),'restricted');
INSERT INTO asset_rights_grants(id,asset_id,grantee_id,purpose,valid_from) VALUES
  ('f6700000-0000-4000-8000-000000000050','f6700000-0000-4000-8000-000000000040','f6700000-0000-4000-8000-000000000001','instruction',now()-interval '1 day'),
  ('f6700000-0000-4000-8000-000000000051','f6700000-0000-4000-8000-000000000041','f6700000-0000-4000-8000-000000000001','instruction',now()-interval '1 day'),
  ('f6700000-0000-4000-8000-000000000052','f6700000-0000-4000-8000-000000000040','f6700000-0000-4000-8000-000000000001','website',now()-interval '1 day'),
  ('f6700000-0000-4000-8000-000000000055','f6700000-0000-4000-8000-000000000045','f6700000-0000-4000-8000-000000000002','instruction',now()-interval '1 day');
-- A settled synthetic execution whose receipt is artifact 43.
INSERT INTO provider_connections(id,owner_id,provider,account_key,credential_reference,state,scopes,authorized_by,authorized_at)
  VALUES('f6700000-0000-4000-8000-000000000060','f6700000-0000-4000-8000-000000000001','native','knowledge-fixture','fixture-only','active','["generation:synthetic"]','f6700000-0000-4000-8000-000000000003',now()-interval '1 hour');
INSERT INTO generation_budgets(id,organization_id,limit_micros)
  VALUES('f6700000-0000-4000-8000-000000000061','f6700000-0000-4000-8000-000000000001',100);
INSERT INTO generation_runs(id,organization_id,actor_id,contract_kind,execution_mode,lane,work_state,output_digest)
  VALUES('f6700000-0000-4000-8000-000000000062','f6700000-0000-4000-8000-000000000001','f6700000-0000-4000-8000-000000000003','legacy_fixture','synchronous','restricted','validating',repeat('4',64));
INSERT INTO generation_executions(id,operation_key,organization_id,budget_id,actor_id,source_asset_id,source_digest,rights_grant_id,connection_id,request_digest,configuration_revision,expires_at,reserved_micros,state,artifact_digest,actual_micros,run_id)
  VALUES('f6700000-0000-4000-8000-000000000062','knowledge-fixture','f6700000-0000-4000-8000-000000000001','f6700000-0000-4000-8000-000000000061','f6700000-0000-4000-8000-000000000003','f6700000-0000-4000-8000-000000000040',repeat('1',64),'f6700000-0000-4000-8000-000000000050','f6700000-0000-4000-8000-000000000060',repeat('a',64),'v1',now()+interval '1 hour',10,'settled',repeat('4',64),10,'f6700000-0000-4000-8000-000000000062');

-- Test helper: the statement must fail with exactly the expected SQLSTATE.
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
CREATE FUNCTION pg_temp.revision_sql(p_id text,p_revision integer,p_digest text,p_sources text,p_complete boolean DEFAULT true,p_actor integer DEFAULT 3)
RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT becomuna_auth.record_knowledge_package_revision(%L,%L,%L,%L,%s,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L)',
    'f6700000-0000-4000-8000-00000000003'||p_actor,'fixture-knowledge-'||p_actor,p_id,
    'f6700000-0000-4000-8000-000000000070',p_revision,p_digest,'f6700000-0000-4000-8000-000000000042','preserve',
    repeat('b',64),repeat('c',64),'poppler-layout-tesseract','pdf-layout-ocr/v1','fixture',p_complete,p_sources)
$$;
CREATE FUNCTION pg_temp.candidate_sql(p_id text,p_requirement text,p_execution text,p_asset text,p_digest text,p_blocking boolean,p_repair text,p_actor integer DEFAULT 3)
RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT becomuna_auth.record_production_candidate(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L)',
    'f6700000-0000-4000-8000-00000000003'||p_actor,'fixture-knowledge-'||p_actor,p_id,p_requirement,p_execution,p_asset,
    p_digest,repeat('e',64),'f6700000-0000-4000-8000-000000000042','{"words":20}',p_blocking,p_repair)
$$;
CREATE FUNCTION pg_temp.decide_sql(p_candidate text,p_revision integer,p_decision text,p_actor integer DEFAULT 3)
RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT becomuna_auth.decide_production_candidate(%L,%L,%L,%s,%L)',
    'f6700000-0000-4000-8000-00000000003'||p_actor,'fixture-knowledge-'||p_actor,p_candidate,p_revision,p_decision)
$$;
CREATE TEMP TABLE fixture_sources(name text PRIMARY KEY,value text) ON COMMIT DROP;
INSERT INTO fixture_sources VALUES
  ('valid','[{"assetId":"f6700000-0000-4000-8000-000000000040","sourceDigest":"'||repeat('1',64)||'","role":"primary","rightsGrantId":"f6700000-0000-4000-8000-000000000050"},{"assetId":"f6700000-0000-4000-8000-000000000041","sourceDigest":"'||repeat('2',64)||'","role":"supporting","rightsGrantId":"f6700000-0000-4000-8000-000000000051"}]'),
  ('no_primary','[{"assetId":"f6700000-0000-4000-8000-000000000041","sourceDigest":"'||repeat('2',64)||'","role":"supporting","rightsGrantId":"f6700000-0000-4000-8000-000000000051"}]'),
  ('wrong_digest','[{"assetId":"f6700000-0000-4000-8000-000000000040","sourceDigest":"'||repeat('9',64)||'","role":"primary","rightsGrantId":"f6700000-0000-4000-8000-000000000050"}]'),
  ('wrong_purpose','[{"assetId":"f6700000-0000-4000-8000-000000000040","sourceDigest":"'||repeat('1',64)||'","role":"primary","rightsGrantId":"f6700000-0000-4000-8000-000000000052"}]'),
  ('other_tenant','[{"assetId":"f6700000-0000-4000-8000-000000000045","sourceDigest":"'||repeat('6',64)||'","role":"primary","rightsGrantId":"f6700000-0000-4000-8000-000000000055"}]'),
  ('wrong_asset_grant','[{"assetId":"f6700000-0000-4000-8000-000000000040","sourceDigest":"'||repeat('1',64)||'","role":"primary","rightsGrantId":"f6700000-0000-4000-8000-000000000051"}]');
GRANT SELECT ON fixture_sources TO becomuna_app;

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f6700000-0000-4000-8000-000000000003',true);
DO $$
DECLARE
  valid text:=(SELECT value FROM fixture_sources WHERE name='valid');
  create_sql text:='SELECT becomuna_auth.create_knowledge_package(''f6700000-0000-4000-8000-000000000033'',''fixture-knowledge-3'',''f6700000-0000-4000-8000-000000000070'',''f6700000-0000-4000-8000-000000000001'',''quiet-time'',%L)';
  requirement_sql text:='SELECT becomuna_auth.record_production_requirement(''f6700000-0000-4000-8000-000000000033'',''fixture-knowledge-3'',''f6700000-0000-4000-8000-000000000080'',''f6700000-0000-4000-8000-000000000071'','''||repeat('d',64)||''',%L,''production-requirements/v1'','''||repeat('f',64)||''',''f6700000-0000-4000-8000-000000000042'',''native-lesson-review/v1'')';
  bad record;
  view jsonb;
BEGIN
  -- Package identity: idempotent replay, conflicting replay, invalid session.
  EXECUTE format(create_sql,'Quiet time');
  EXECUTE format(create_sql,'Quiet time');
  PERFORM pg_temp.refuses(format(create_sql,'Changed title'),'40001','conflicting package replay');
  PERFORM pg_temp.refuses(replace(format(create_sql,'Quiet time'),'fixture-knowledge-3','wrong-token'),'42501','invalid session');
  PERFORM pg_temp.refuses(replace(format(create_sql,'Quiet time'),'000000000001''','000000000002'''),'42501','author in another organization');

  -- Source collection: every invalid source is refused before anything persists.
  FOR bad IN SELECT name,value FROM fixture_sources WHERE name<>'valid' LOOP
    PERFORM pg_temp.refuses(pg_temp.revision_sql('f6700000-0000-4000-8000-000000000071',1,repeat('7',64),bad.value),'23514',bad.name);
  END LOOP;
  PERFORM pg_temp.refuses(pg_temp.revision_sql('f6700000-0000-4000-8000-000000000071',1,repeat('7',64),'[]'),'23514','empty sources');
  PERFORM pg_temp.refuses(pg_temp.revision_sql('f6700000-0000-4000-8000-000000000071',2,repeat('7',64),valid),'40001','skipped revision number');
  EXECUTE pg_temp.revision_sql('f6700000-0000-4000-8000-000000000071',1,repeat('7',64),valid);
  EXECUTE pg_temp.revision_sql('f6700000-0000-4000-8000-000000000071',1,repeat('7',64),valid);
  PERFORM pg_temp.refuses(pg_temp.revision_sql('f6700000-0000-4000-8000-000000000071',1,repeat('8',64),valid),'40001','conflicting revision replay');

  -- Typed requirement pinned to the package revision.
  PERFORM pg_temp.refuses(format(requirement_sql,'video'),'23514','unsupported requirement kind');
  EXECUTE format(requirement_sql,'study_guide');
  EXECUTE format(requirement_sql,'study_guide');
  PERFORM pg_temp.refuses(format(requirement_sql,'assessment'),'40001','conflicting requirement replay');

  -- Candidate: artifact bytes, execution receipt and repair lineage.
  PERFORM pg_temp.refuses(pg_temp.candidate_sql('f6700000-0000-4000-8000-000000000090','f6700000-0000-4000-8000-000000000080',NULL,'f6700000-0000-4000-8000-000000000043',repeat('9',64),false,NULL),'23514','artifact digest mismatch');
  PERFORM pg_temp.refuses(pg_temp.candidate_sql('f6700000-0000-4000-8000-000000000090','f6700000-0000-4000-8000-000000000080','f6700000-0000-4000-8000-000000000062','f6700000-0000-4000-8000-000000000044',repeat('5',64),false,NULL),'23514','artifact is not the execution receipt');
  EXECUTE pg_temp.candidate_sql('f6700000-0000-4000-8000-000000000090','f6700000-0000-4000-8000-000000000080','f6700000-0000-4000-8000-000000000062','f6700000-0000-4000-8000-000000000043',repeat('4',64),true,NULL);
  EXECUTE pg_temp.candidate_sql('f6700000-0000-4000-8000-000000000090','f6700000-0000-4000-8000-000000000080','f6700000-0000-4000-8000-000000000062','f6700000-0000-4000-8000-000000000043',repeat('4',64),true,NULL);
  PERFORM pg_temp.refuses(pg_temp.candidate_sql('f6700000-0000-4000-8000-000000000091','f6700000-0000-4000-8000-000000000080',NULL,'f6700000-0000-4000-8000-000000000044',repeat('5',64),false,'f6700000-0000-4000-8000-000000000099'),'23514','unknown repair predecessor');
  EXECUTE pg_temp.candidate_sql('f6700000-0000-4000-8000-000000000091','f6700000-0000-4000-8000-000000000080',NULL,'f6700000-0000-4000-8000-000000000044',repeat('5',64),false,'f6700000-0000-4000-8000-000000000090');

  -- Decisions: blocking findings, stale revision, replay, decided once.
  PERFORM pg_temp.refuses(pg_temp.decide_sql('f6700000-0000-4000-8000-000000000090',0,'accepted_for_draft'),'23514','blocking candidate accepted');
  PERFORM pg_temp.refuses(pg_temp.decide_sql('f6700000-0000-4000-8000-000000000090',0,'released'),'23514','unsupported decision');
  EXECUTE pg_temp.decide_sql('f6700000-0000-4000-8000-000000000090',0,'rejected');
  PERFORM pg_temp.refuses(pg_temp.decide_sql('f6700000-0000-4000-8000-000000000091',5,'accepted_for_draft'),'40001','stale candidate revision');

  -- No direct table access, and internal helpers are not callable.
  PERFORM pg_temp.refuses('SELECT 1 FROM public.production_candidates','42501','direct candidate read');
  PERFORM pg_temp.refuses('UPDATE public.production_candidates SET blocking=false','42501','direct candidate write');
  PERFORM pg_temp.refuses('INSERT INTO public.knowledge_packages DEFAULT VALUES','42501','direct package write');
  PERFORM pg_temp.refuses('SELECT becomuna_auth.knowledge_source_rights_valid(NULL,NULL,NULL,NULL)','42501','internal helper');

  view:=becomuna_auth.read_knowledge_package_revision('f6700000-0000-4000-8000-000000000033','fixture-knowledge-3','f6700000-0000-4000-8000-000000000071');
  IF view->>'digest'<>repeat('7',64) OR jsonb_array_length(view->'sources')<>2
    OR view->'sources'->0->>'role'<>'primary' OR jsonb_array_length(view->'candidates')<>2 THEN
    RAISE EXCEPTION 'package readback mismatch %',view;
  END IF;
END $$;

-- A fully authorized author in another organization sees and changes nothing.
SELECT set_config('becomuna.actor_person_id','f6700000-0000-4000-8000-000000000004',true);
DO $$
DECLARE valid text:=(SELECT value FROM fixture_sources WHERE name='valid');
BEGIN
  PERFORM pg_temp.refuses(pg_temp.revision_sql('f6700000-0000-4000-8000-000000000072',2,repeat('8',64),valid,true,4),'42501','cross-tenant revision');
  PERFORM pg_temp.refuses(pg_temp.candidate_sql('f6700000-0000-4000-8000-000000000092','f6700000-0000-4000-8000-000000000080',NULL,'f6700000-0000-4000-8000-000000000044',repeat('5',64),false,NULL,4),'42501','cross-tenant candidate');
  PERFORM pg_temp.refuses(pg_temp.decide_sql('f6700000-0000-4000-8000-000000000091',0,'accepted_for_draft',4),'42501','cross-tenant decision');
  PERFORM pg_temp.refuses('SELECT becomuna_auth.read_knowledge_package_revision(''f6700000-0000-4000-8000-000000000034'',''fixture-knowledge-4'',''f6700000-0000-4000-8000-000000000071'')','42501','cross-tenant read');
  -- Unknown records return the same refusal as records in another tenant.
  PERFORM pg_temp.refuses('SELECT becomuna_auth.read_knowledge_package_revision(''f6700000-0000-4000-8000-000000000034'',''fixture-knowledge-4'',''f6700000-0000-4000-8000-0000000000ff'')','42501','unknown read');
END $$;

-- A reader in the owning organization can read but cannot author or decide.
SELECT set_config('becomuna.actor_person_id','f6700000-0000-4000-8000-000000000005',true);
DO $$
DECLARE valid text:=(SELECT value FROM fixture_sources WHERE name='valid');
BEGIN
  IF becomuna_auth.read_knowledge_package_revision('f6700000-0000-4000-8000-000000000035','fixture-knowledge-5','f6700000-0000-4000-8000-000000000071') IS NULL THEN
    RAISE EXCEPTION 'authorized reader denied'; END IF;
  PERFORM pg_temp.refuses(pg_temp.revision_sql('f6700000-0000-4000-8000-000000000072',2,repeat('8',64),valid,true,5),'42501','reader authored');
  PERFORM pg_temp.refuses(pg_temp.decide_sql('f6700000-0000-4000-8000-000000000091',0,'accepted_for_draft',5),'42501','reader decided');
END $$;
RESET ROLE;

-- Revoking one supporting source blocks acceptance; restoring it permits it.
UPDATE asset_rights_grants SET revoked_at=now(),revoked_by='f6700000-0000-4000-8000-000000000003'
  WHERE id='f6700000-0000-4000-8000-000000000051';
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f6700000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  PERFORM pg_temp.refuses(pg_temp.decide_sql('f6700000-0000-4000-8000-000000000091',0,'accepted_for_draft'),'23514','revoked source accepted');
END $$;
RESET ROLE;
UPDATE asset_rights_grants SET revoked_at=NULL,revoked_by=NULL WHERE id='f6700000-0000-4000-8000-000000000051';
SET LOCAL ROLE becomuna_app;
DO $$
DECLARE valid text:=(SELECT value FROM fixture_sources WHERE name='valid');
BEGIN
  EXECUTE pg_temp.decide_sql('f6700000-0000-4000-8000-000000000091',0,'accepted_for_draft');
  EXECUTE pg_temp.decide_sql('f6700000-0000-4000-8000-000000000091',0,'accepted_for_draft');
  PERFORM pg_temp.refuses(pg_temp.decide_sql('f6700000-0000-4000-8000-000000000091',1,'rejected'),'40001','second decision');
  PERFORM pg_temp.refuses(pg_temp.candidate_sql('f6700000-0000-4000-8000-000000000093','f6700000-0000-4000-8000-000000000080',NULL,'f6700000-0000-4000-8000-000000000044',repeat('5',64),false,'f6700000-0000-4000-8000-000000000091'),'23514','repair of accepted candidate');

  -- Incomplete coverage can be recorded honestly but never accepted.
  EXECUTE pg_temp.revision_sql('f6700000-0000-4000-8000-000000000072',2,repeat('8',64),valid,false);
  PERFORM becomuna_auth.record_production_requirement('f6700000-0000-4000-8000-000000000033','fixture-knowledge-3','f6700000-0000-4000-8000-000000000081','f6700000-0000-4000-8000-000000000072',repeat('d',64),'study_guide','production-requirements/v1',repeat('f',64),'f6700000-0000-4000-8000-000000000042','native-lesson-review/v1');
  EXECUTE pg_temp.candidate_sql('f6700000-0000-4000-8000-000000000094','f6700000-0000-4000-8000-000000000081',NULL,'f6700000-0000-4000-8000-000000000044',repeat('5',64),false,NULL);
  PERFORM pg_temp.refuses(pg_temp.decide_sql('f6700000-0000-4000-8000-000000000094',0,'accepted_for_draft'),'23514','incomplete coverage accepted');
END $$;
RESET ROLE;

-- Evidence is immutable even to the owner, and replays emitted no extra events.
DO $$
BEGIN
  PERFORM pg_temp.refuses('UPDATE knowledge_package_revisions SET digest=repeat(''0'',64)','23514','revision mutated');
  PERFORM pg_temp.refuses('DELETE FROM knowledge_package_revision_sources','23514','sources deleted');
  PERFORM pg_temp.refuses('UPDATE production_requirement_revisions SET quality_policy=''weaker''','23514','requirement mutated');
  PERFORM pg_temp.refuses('UPDATE production_candidates SET blocking=false WHERE id=''f6700000-0000-4000-8000-000000000090''','23514','finding erased');
  PERFORM pg_temp.refuses('DELETE FROM production_candidates','23514','candidate deleted');
  IF (SELECT count(*) FROM domain_events WHERE aggregate_id='f6700000-0000-4000-8000-000000000070')<>1
    OR (SELECT count(*) FROM domain_events WHERE aggregate_id='f6700000-0000-4000-8000-000000000071')<>1
    OR (SELECT count(*) FROM domain_events WHERE aggregate_id='f6700000-0000-4000-8000-000000000080')<>1
    OR (SELECT count(*) FROM domain_events WHERE aggregate_id='f6700000-0000-4000-8000-000000000091')<>2 THEN
    RAISE EXCEPTION 'knowledge production audit mismatch';
  END IF;
  IF EXISTS(SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id JOIN roles r ON r.id=rp.role_id
    WHERE p.code IN ('author_knowledge_package','read_knowledge_package','evaluate_production_candidate')
      AND r.code NOT LIKE 'fixture_knowledge_%') THEN
    RAISE EXCEPTION 'migration granted knowledge production authority';
  END IF;
END $$;
ROLLBACK;
SELECT 'Knowledge production isolation, lineage, rights and immutability passed' AS evidence;
