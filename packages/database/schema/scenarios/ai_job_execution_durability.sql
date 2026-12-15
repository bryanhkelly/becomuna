-- Disposable restricted acceptance for migration 0074. No provider network call.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO public.organizations(id,name,legal_name,status) VALUES
  ('74000000-0000-4000-8000-000000000001','AI durability owner','AI durability owner','active'),
  ('74000000-0000-4000-8000-000000000002','AI durability other','AI durability other','active');
INSERT INTO public.persons(id,given_name,family_name,status) VALUES
  ('74000000-0000-4000-8000-000000000003','AI','Author','active'),
  ('74000000-0000-4000-8000-000000000004','Other','Author','active');
INSERT INTO public.entity_refs(id,organization_id,kind) VALUES
  ('74000000-0000-4000-8000-000000000006','74000000-0000-4000-8000-000000000001','organization'),
  ('74000000-0000-4000-8000-000000000007','74000000-0000-4000-8000-000000000002','organization');
INSERT INTO public.permissions(id,code) VALUES
  ('74000000-0000-4000-8000-000000000010','execute_generation_provider')
ON CONFLICT(code) DO NOTHING;
INSERT INTO public.roles(id,code,name) VALUES
  ('74000000-0000-4000-8000-000000000008','fixture_ai_durability','AI durability fixture'),
  ('74000000-0000-4000-8000-000000000009','fixture_ai_durability_other','AI durability other fixture');
INSERT INTO public.role_permissions(id,role_id,permission_id)
SELECT gen_random_uuid(),'74000000-0000-4000-8000-000000000008',id FROM public.permissions
WHERE code IN ('execute_generation_provider','author_knowledge_package','read_knowledge_package','evaluate_production_candidate');
INSERT INTO public.role_permissions(id,role_id,permission_id)
SELECT gen_random_uuid(),'74000000-0000-4000-8000-000000000009',id FROM public.permissions
WHERE code IN ('execute_generation_provider','author_knowledge_package','read_knowledge_package','evaluate_production_candidate');
INSERT INTO public.role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  (gen_random_uuid(),'74000000-0000-4000-8000-000000000003','74000000-0000-4000-8000-000000000008','74000000-0000-4000-8000-000000000006',now()-interval '1 day'),
  (gen_random_uuid(),'74000000-0000-4000-8000-000000000004','74000000-0000-4000-8000-000000000009','74000000-0000-4000-8000-000000000007',now()-interval '1 day');
INSERT INTO public.accounts(id,status) VALUES
  ('74000000-0000-4000-8000-000000000013','active'),
  ('74000000-0000-4000-8000-000000000014','active');
INSERT INTO public.account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES
  ('74000000-0000-4000-8000-000000000023','74000000-0000-4000-8000-000000000013','74000000-0000-4000-8000-000000000003','self',now()-interval '1 hour'),
  ('74000000-0000-4000-8000-000000000024','74000000-0000-4000-8000-000000000014','74000000-0000-4000-8000-000000000004','self',now()-interval '1 hour');
INSERT INTO public.auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method) VALUES
  ('74000000-0000-4000-8000-000000000033','74000000-0000-4000-8000-000000000013','fixture-ai-3',now()+interval '1 hour','74000000-0000-4000-8000-000000000003','74000000-0000-4000-8000-000000000023',now()-interval '1 minute',now(),'password'),
  ('74000000-0000-4000-8000-000000000034','74000000-0000-4000-8000-000000000014','fixture-ai-4',now()+interval '1 hour','74000000-0000-4000-8000-000000000004','74000000-0000-4000-8000-000000000024',now()-interval '1 minute',now(),'password');
INSERT INTO public.auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from) VALUES
  (gen_random_uuid(),'74000000-0000-4000-8000-000000000033','74000000-0000-4000-8000-000000000013','74000000-0000-4000-8000-000000000003','74000000-0000-4000-8000-000000000023','self','self',now()-interval '1 minute'),
  (gen_random_uuid(),'74000000-0000-4000-8000-000000000034','74000000-0000-4000-8000-000000000014','74000000-0000-4000-8000-000000000004','74000000-0000-4000-8000-000000000024','self','self',now()-interval '1 minute');
INSERT INTO public.assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES
  ('74000000-0000-4000-8000-000000000040','74000000-0000-4000-8000-000000000001','fixture/ai/source.txt','text/plain',repeat('a',64),'restricted'),
  ('74000000-0000-4000-8000-000000000041','74000000-0000-4000-8000-000000000001','fixture/ai/manifest.json','application/json',repeat('b',64),'restricted'),
  ('74000000-0000-4000-8000-000000000042','74000000-0000-4000-8000-000000000001','fixture/ai/output.json','application/json',repeat('e',64),'restricted'),
  ('74000000-0000-4000-8000-000000000043','74000000-0000-4000-8000-000000000002','fixture/ai/other.txt','text/plain',repeat('c',64),'restricted');
INSERT INTO public.asset_rights_grants(id,asset_id,grantee_id,purpose,valid_from) VALUES
  ('74000000-0000-4000-8000-000000000050','74000000-0000-4000-8000-000000000040','74000000-0000-4000-8000-000000000001','instruction',now()-interval '1 day'),
  ('74000000-0000-4000-8000-000000000051','74000000-0000-4000-8000-000000000043','74000000-0000-4000-8000-000000000002','instruction',now()-interval '1 day');
INSERT INTO public.provider_connections(id,owner_id,provider,account_key,credential_reference,state,scopes,authorized_by,authorized_at,
  generation_policy_revision,generation_concurrency_limit,generation_interactive_reserved,generation_backlog_limit) VALUES
  ('74000000-0000-4000-8000-000000000060','74000000-0000-4000-8000-000000000001','gloo','gloo-fixture','secret-ref-only','active','["generation:text"]','74000000-0000-4000-8000-000000000003',now()-interval '1 hour','policy-v1',2,0,100),
  ('74000000-0000-4000-8000-000000000061','74000000-0000-4000-8000-000000000001','openai','openai-fixture','secret-ref-only','active','["generation:text"]','74000000-0000-4000-8000-000000000003',now()-interval '1 hour','policy-v1',2,0,100),
  ('74000000-0000-4000-8000-000000000062','74000000-0000-4000-8000-000000000002','openai','other-fixture','secret-ref-only','active','["generation:text"]','74000000-0000-4000-8000-000000000004',now()-interval '1 hour','policy-v1',2,0,100);
INSERT INTO public.generation_budgets(id,organization_id,limit_micros) VALUES
  ('74000000-0000-4000-8000-000000000070','74000000-0000-4000-8000-000000000001',100000),
  ('74000000-0000-4000-8000-000000000071','74000000-0000-4000-8000-000000000002',100000);

CREATE FUNCTION pg_temp.refuses(p_sql text,p_state text,p_label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE observed text;
BEGIN
  BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN observed:=SQLSTATE; END;
  IF observed IS DISTINCT FROM p_state THEN RAISE EXCEPTION '% expected % observed %',p_label,p_state,COALESCE(observed,'success'); END IF;
END $$;
CREATE FUNCTION pg_temp.admit_sql(p_run text,p_execution text,p_key text,p_dependencies text,p_maximum integer DEFAULT 2,
  p_model text DEFAULT '74000000-0000-4000-8000-000000000081',p_ready text DEFAULT '2026-12-14 00:00:00+00',
  p_deadline text DEFAULT '2027-01-01 00:00:00+00',p_backlog integer DEFAULT 100) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT becomuna_auth.admit_generation_run(%L,%L,%L,%L,%L,%L,%L,NULL::uuid,%L,%L,%L,%L,%L,%L,%L,4000,16000,2,%s,%L,%L,0,%L,%L,%s,%L,%L,%L,%L,%L,%L,10,%L,%L::jsonb,%L::jsonb)',
    '74000000-0000-4000-8000-000000000033','fixture-ai-3',p_run,p_execution,p_key,
    '74000000-0000-4000-8000-000000000001','74000000-0000-4000-8000-000000000070',
    'knowledge.enrichment','v1',repeat('1',64),repeat('2',64),repeat('3',64),'policy-v1','knowledge/v1',p_backlog,
    'synchronous','standard',p_ready,p_deadline,p_maximum,
    '74000000-0000-4000-8000-000000000040',repeat('a',64),'74000000-0000-4000-8000-000000000050',p_model,
    repeat('4',64),'2027-01-01 00:00:00+00','route-policy-v1',
    jsonb_build_object('selectedReason','route.selected','configurationIdentity',repeat('5',64),'excludedReasons','[]'::jsonb),p_dependencies)
$$;
CREATE FUNCTION pg_temp.admit_other_sql(p_run text,p_execution text,p_key text) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT becomuna_auth.admit_generation_run(%L,%L,%L,%L,%L,%L,%L,NULL::uuid,%L,%L,%L,%L,%L,%L,%L,4000,16000,2,100,%L,%L,0,%L,%L,2,%L,%L,%L,%L,%L,%L,10,%L,%L::jsonb,%L::jsonb)',
    '74000000-0000-4000-8000-000000000034','fixture-ai-4',p_run,p_execution,p_key,
    '74000000-0000-4000-8000-000000000002','74000000-0000-4000-8000-000000000071',
    'knowledge.enrichment','v1',repeat('1',64),repeat('2',64),repeat('3',64),'policy-v1','knowledge/v1',
    'synchronous','standard','2026-12-14 00:00:00+00','2027-01-01 00:00:00+00',
    '74000000-0000-4000-8000-000000000043',repeat('c',64),'74000000-0000-4000-8000-000000000051',
    '74000000-0000-4000-8000-000000000082',repeat('4',64),'2027-01-01 00:00:00+00','route-policy-v1',
    jsonb_build_object('selectedReason','route.selected','configurationIdentity',repeat('5',64),'excludedReasons','[]'::jsonb),'[]')
$$;

SELECT pg_temp.refuses('SELECT becomuna_auth.configure_generation_provider_model(
  ''74000000-0000-4000-8000-000000000081'',''74000000-0000-4000-8000-000000000061'',''gpt-test'',
  ARRAY[''gpt-test'',''gpt-test''],''openai-responses/v1'',''cfg-v1'',ARRAY[''knowledge/v1''],ARRAY[''synchronous''],
  ''https://api.openai.com'',ARRAY[''us''],true,true,''healthy'',now(),12000,128000,2,0,''price-v1'')',
  '23514','duplicate actual model');
SELECT becomuna_auth.configure_generation_provider_model(
  '74000000-0000-4000-8000-000000000080','74000000-0000-4000-8000-000000000060','gloo-test',ARRAY['gloo-test'],
  'gloo-responses/v1','cfg-v1',ARRAY['knowledge/v1','instruction-spec/v1'],ARRAY['synchronous'],
  'https://platform.ai.gloo.com',ARRAY['us'],true,true,'healthy',now(),12000,128000,2,0,'price-v1');
SELECT becomuna_auth.configure_generation_provider_model(
  '74000000-0000-4000-8000-000000000081','74000000-0000-4000-8000-000000000061','gpt-test',ARRAY['gpt-test'],
  'openai-responses/v1','cfg-v1',ARRAY['knowledge/v1','instruction-spec/v1'],ARRAY['synchronous'],
  'https://api.openai.com',ARRAY['us'],true,true,'healthy',now(),12000,128000,2,0,'price-v1');
SELECT becomuna_auth.configure_generation_provider_model(
  '74000000-0000-4000-8000-000000000082','74000000-0000-4000-8000-000000000062','other-test',ARRAY['other-test'],
  'openai-responses/v1','cfg-v1',ARRAY['knowledge/v1','instruction-spec/v1'],ARRAY['synchronous'],
  'https://api.openai.com',ARRAY['us'],true,true,'healthy',now(),12000,128000,2,0,'price-v1');

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.read_generation_provider_models(
    '74000000-0000-4000-8000-000000000033','fixture-ai-3','74000000-0000-4000-8000-000000000001'))<>2 THEN
    RAISE EXCEPTION 'provider projection readback mismatch';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.read_generation_provider_models(
    '74000000-0000-4000-8000-000000000033','fixture-ai-3','74000000-0000-4000-8000-000000000001')
    WHERE provider_model_id='74000000-0000-4000-8000-000000000080' AND provider_id='gloo'
      AND policy_revision='policy-v1' AND price_revision='price-v1' AND credentials_configured)<>1 THEN
    RAISE EXCEPTION 'provider projection policy mismatch';
  END IF;
END $$;
DO $$
BEGIN
  PERFORM becomuna_auth.create_knowledge_package('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000091','74000000-0000-4000-8000-000000000001','ai-durability','AI durability');
  PERFORM becomuna_auth.record_knowledge_package_revision('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000092','74000000-0000-4000-8000-000000000091',1,repeat('6',64),
    '74000000-0000-4000-8000-000000000041','preserve',NULL,NULL,NULL,NULL,NULL,true,
    jsonb_build_array(jsonb_build_object('assetId','74000000-0000-4000-8000-000000000040','sourceDigest',repeat('a',64),
      'role','primary','rightsGrantId','74000000-0000-4000-8000-000000000050')));
  PERFORM becomuna_auth.record_production_requirement('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000093','74000000-0000-4000-8000-000000000092',repeat('d',64),'study_guide',
    'production-requirements/v1',repeat('f',64),'74000000-0000-4000-8000-000000000041','native-lesson-review/v1');
  EXECUTE pg_temp.admit_sql('74000000-0000-4000-8000-000000000101','74000000-0000-4000-8000-000000000201','typed-main','[]');
  EXECUTE pg_temp.admit_sql('74000000-0000-4000-8000-000000000101','74000000-0000-4000-8000-000000000201','typed-main','[]');
  PERFORM pg_temp.refuses(pg_temp.admit_sql('74000000-0000-4000-8000-000000000102','74000000-0000-4000-8000-000000000202','typed-main','[]'),
    '40001','conflicting admission replay');
  PERFORM pg_temp.refuses('SELECT 1 FROM public.generation_runs','42501','direct application run read');
  PERFORM pg_temp.refuses('SELECT count(*) FROM becomuna_auth.claim_generation_run(''app'',1,30)','42501','application claim');
END $$;
RESET ROLE;

SET LOCAL ROLE becomuna_generation_worker;
CREATE TEMP TABLE generation_claim AS SELECT * FROM becomuna_auth.claim_generation_run('worker-main',1,60);
GRANT SELECT ON TABLE generation_claim TO becomuna_app;
DO $$
DECLARE c record; receipt record;
BEGIN
  SELECT * INTO c FROM generation_claim;
  IF c.run_id<>'74000000-0000-4000-8000-000000000101' OR c.run_revision<>1 OR c.execution_id<>'74000000-0000-4000-8000-000000000201'
    OR c.account_key<>'openai-fixture' OR c.destination<>'https://api.openai.com' THEN RAISE EXCEPTION 'claim readback mismatch'; END IF;
  IF becomuna_auth.begin_generation_attempt(c.run_id,c.attempt_id,'worker-main',c.lease_generation,c.run_revision)<>1 THEN
    RAISE EXCEPTION 'begin failed'; END IF;
  PERFORM pg_temp.refuses(format('SELECT * FROM becomuna_auth.record_generation_attempt_receipt(%L,%L,%L,%s,%s,%L,%L,%L,%L,%L,%L,%L,10,5,15,%L)',
    c.run_id,c.attempt_id,'worker-main',c.lease_generation,c.run_revision+1,c.operation_key,c.request_digest,c.configuration_revision,
    'provider-main','wrong-model','price-v1','actual',repeat('e',64)),'40001','actual model mismatch');
  SELECT * INTO receipt FROM becomuna_auth.record_generation_attempt_receipt(c.run_id,c.attempt_id,'worker-main',c.lease_generation,
    c.run_revision+1,c.operation_key,c.request_digest,c.configuration_revision,'provider-main','gpt-test','price-v1','actual',10,5,15,repeat('e',64));
  IF receipt.run_revision<>3 OR receipt.execution_revision<>2 THEN RAISE EXCEPTION 'receipt revision mismatch'; END IF;
  SELECT * INTO receipt FROM becomuna_auth.record_generation_attempt_receipt(c.run_id,c.attempt_id,'worker-main',c.lease_generation,
    c.run_revision+1,c.operation_key,c.request_digest,c.configuration_revision,'provider-main','gpt-test','price-v1','actual',10,5,15,repeat('e',64));
  IF receipt.run_revision<>3 OR receipt.execution_revision<>2 THEN RAISE EXCEPTION 'receipt replay mismatch'; END IF;
  PERFORM pg_temp.refuses(format('SELECT * FROM becomuna_auth.record_generation_attempt_receipt(%L,%L,%L,%s,%s,%L,%L,%L,%L,%L,%L,%L,10,5,15,%L)',
    c.run_id,c.attempt_id,'worker-main',c.lease_generation,c.run_revision+1,c.operation_key,c.request_digest,c.configuration_revision,
    'provider-conflict','gpt-test','price-v1','actual',repeat('e',64)),'40001','conflicting provider reference replay');
  PERFORM pg_temp.refuses(format('SELECT * FROM becomuna_auth.record_generation_attempt_receipt(%L,%L,%L,%s,%s,%L,%L,%L,%L,%L,%L,%L,11,5,16,%L)',
    c.run_id,c.attempt_id,'worker-main',c.lease_generation,c.run_revision+1,c.operation_key,c.request_digest,c.configuration_revision,
    'provider-main','gpt-test','price-v1','actual',repeat('e',64)),'40001','conflicting usage replay');
  PERFORM pg_temp.refuses(format('SELECT * FROM becomuna_auth.record_generation_attempt_receipt(%L,%L,%L,%s,%s,%L,%L,%L,%L,%L,%L,%L,10,5,15,%L)',
    c.run_id,c.attempt_id,'worker-main',c.lease_generation,c.run_revision+1,c.operation_key,repeat('f',64),c.configuration_revision,
    'provider-main','gpt-test','price-v1','actual',repeat('e',64)),'40001','conflicting request digest replay');
  IF becomuna_auth.accept_generation_run_output(c.run_id,c.attempt_id,'worker-main',c.lease_generation,receipt.run_revision,
    repeat('e',64),repeat('7',64))<>4 THEN RAISE EXCEPTION 'acceptance failed'; END IF;
END $$;
RESET ROLE;

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE claim record; view jsonb;
BEGIN
  SELECT * INTO claim FROM generation_claim;
  PERFORM pg_temp.refuses(format('SELECT becomuna_auth.record_production_candidate(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,false,NULL)',
    '74000000-0000-4000-8000-000000000033','fixture-ai-3','74000000-0000-4000-8000-000000000094',
    '74000000-0000-4000-8000-000000000093','74000000-0000-4000-8000-000000000201','74000000-0000-4000-8000-000000000042',
    repeat('e',64),repeat('8',64),'74000000-0000-4000-8000-000000000041','{}'),'23514','candidate before canonical attachment');
  IF becomuna_auth.attach_generation_run_artifact('74000000-0000-4000-8000-000000000033','fixture-ai-3',claim.run_id,
    claim.attempt_id,claim.lease_generation,4,repeat('e',64),'74000000-0000-4000-8000-000000000042')<>5 THEN
    RAISE EXCEPTION 'artifact attachment failed'; END IF;
  PERFORM becomuna_auth.record_production_candidate('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000094','74000000-0000-4000-8000-000000000093','74000000-0000-4000-8000-000000000201',
    '74000000-0000-4000-8000-000000000042',repeat('e',64),repeat('8',64),'74000000-0000-4000-8000-000000000041','{}',false,NULL);
  PERFORM becomuna_auth.record_production_candidate('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000094','74000000-0000-4000-8000-000000000093','74000000-0000-4000-8000-000000000201',
    '74000000-0000-4000-8000-000000000042',repeat('e',64),repeat('8',64),'74000000-0000-4000-8000-000000000041','{}',false,NULL);
  view:=becomuna_auth.read_generation_run('74000000-0000-4000-8000-000000000033','fixture-ai-3',claim.run_id);
  IF view->>'workState'<>'accepted' OR view->>'outputDigest'<>repeat('e',64)
    OR view->>'artifactAssetId'<>'74000000-0000-4000-8000-000000000042'
    OR view->>'approved'<>'false' OR view->>'readyForRelease'<>'false' OR jsonb_array_length(view->'attempts')<>1 THEN
    RAISE EXCEPTION 'native generation readback mismatch %',view; END IF;
END $$;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000004',true);
SELECT pg_temp.refuses('SELECT becomuna_auth.read_generation_run(''74000000-0000-4000-8000-000000000034'',''fixture-ai-4'',''74000000-0000-4000-8000-000000000101'')',
  '42501','cross-tenant generation read');
RESET ROLE;

SET LOCAL ROLE becomuna_generation_worker;
DO $$
DECLARE claim record;
BEGIN
  SELECT * INTO claim FROM generation_claim;
  IF becomuna_auth.settle_generation_execution(claim.run_id,claim.attempt_id,claim.lease_generation,2,110,'price-v1','actual',10,5,15)<>3 THEN
    RAISE EXCEPTION 'typed settlement failed'; END IF;
  IF becomuna_auth.settle_generation_execution(claim.run_id,claim.attempt_id,claim.lease_generation,2,110,'price-v1','actual',10,5,15)<>3 THEN
    RAISE EXCEPTION 'typed settlement replay failed'; END IF;
  PERFORM pg_temp.refuses(format('SELECT becomuna_auth.settle_generation_execution(%L,%L,%s,2,111,%L,%L,10,5,15)',
    claim.run_id,claim.attempt_id,claim.lease_generation,'price-v1','actual'),'40001','conflicting settlement replay');
END $$;
RESET ROLE;
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.generation_budgets WHERE id='74000000-0000-4000-8000-000000000070'
    AND reserved_micros=0 AND committed_micros=110) THEN RAISE EXCEPTION 'settlement budget mismatch'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.production_candidates WHERE id='74000000-0000-4000-8000-000000000094'
    AND attempt_id=(SELECT attempt_id FROM generation_claim) AND execution_id='74000000-0000-4000-8000-000000000201'
    AND state='candidate') THEN RAISE EXCEPTION 'candidate attempt lineage mismatch'; END IF;
  IF (SELECT count(*) FROM public.generation_execution_attempts WHERE run_id='74000000-0000-4000-8000-000000000101')<>1 THEN
    RAISE EXCEPTION 'duplicate attempt'; END IF;
END $$;
-- Pre-begin expiry requeues safely; post-begin expiry requires reconciliation.
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  EXECUTE pg_temp.admit_sql('74000000-0000-4000-8000-000000000103','74000000-0000-4000-8000-000000000203','crash-main','[]');
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_generation_worker;
CREATE TEMP TABLE pre_begin_claim AS SELECT * FROM becomuna_auth.claim_generation_run('worker-pre',1,1);
DO $$
DECLARE c record;
BEGIN
  SELECT * INTO c FROM pre_begin_claim;
  IF c.run_id<>'74000000-0000-4000-8000-000000000103' OR c.attempt_number<>1 THEN RAISE EXCEPTION 'pre-begin claim mismatch'; END IF;
END $$;
SELECT pg_sleep(1.1);
DO $$
DECLARE c record;
BEGIN
  SELECT * INTO c FROM pre_begin_claim;
  IF becomuna_auth.expire_or_recover_generation_run(c.run_id,c.attempt_id,'worker-pre',c.lease_generation,c.run_revision)<>2 THEN
    RAISE EXCEPTION 'pre-begin recovery failed'; END IF;
  PERFORM pg_temp.refuses(format('SELECT becomuna_auth.expire_or_recover_generation_run(%L,%L,%L,%s,%s)',
    c.run_id,c.attempt_id,'worker-pre',c.lease_generation,c.run_revision),'40001','stale recovery fence');
  PERFORM pg_temp.refuses(format('SELECT becomuna_auth.begin_generation_attempt(%L,%L,%L,%s,%s)',
    c.run_id,c.attempt_id,'worker-pre',c.lease_generation,c.run_revision),'40001','stale begin fence');
END $$;
CREATE TEMP TABLE post_begin_claim AS SELECT * FROM becomuna_auth.claim_generation_run('worker-post',1,1);
DO $$
DECLARE c record;
BEGIN
  SELECT * INTO c FROM post_begin_claim;
  IF c.run_id<>'74000000-0000-4000-8000-000000000103' OR c.attempt_number<>2 OR c.run_revision<>3 THEN
    RAISE EXCEPTION 'post-begin claim mismatch'; END IF;
  IF becomuna_auth.begin_generation_attempt(c.run_id,c.attempt_id,'worker-post',c.lease_generation,c.run_revision)<>1 THEN
    RAISE EXCEPTION 'post-begin dispatch failed'; END IF;
END $$;
SELECT pg_sleep(1.1);
DO $$
DECLARE c record; r record;
BEGIN
  SELECT * INTO c FROM post_begin_claim;
  IF becomuna_auth.expire_or_recover_generation_run(c.run_id,c.attempt_id,'worker-post',c.lease_generation,c.run_revision+1)<>5 THEN
    RAISE EXCEPTION 'post-begin recovery failed'; END IF;
  SELECT * INTO r FROM becomuna_auth.reconcile_generation_attempt(c.run_id,c.attempt_id,c.lease_generation,5,2,
    'unknown',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
  IF r.run_revision<>5 OR r.execution_revision<>2 THEN RAISE EXCEPTION 'unknown reconciliation changed revisions'; END IF;
  SELECT * INTO r FROM becomuna_auth.reconcile_generation_attempt(c.run_id,c.attempt_id,c.lease_generation,5,2,
    'receipted','provider-recovered','gpt-test','price-v1','actual',20,10,30,repeat('9',64),NULL);
  IF r.run_revision<>6 OR r.execution_revision<>3 THEN RAISE EXCEPTION 'receipt reconciliation mismatch'; END IF;
  IF becomuna_auth.accept_generation_run_output(c.run_id,c.attempt_id,'worker-post',c.lease_generation,r.run_revision,
    repeat('9',64),repeat('a',64))<>7 THEN RAISE EXCEPTION 'reconciled acceptance failed'; END IF;
  IF becomuna_auth.settle_generation_execution(c.run_id,c.attempt_id,c.lease_generation,3,30,'price-v1','actual',20,10,30)<>4 THEN
    RAISE EXCEPTION 'reconciled settlement failed'; END IF;
END $$;
RESET ROLE;

-- Uncertainty retains the reservation and cannot be retried or rerouted blindly.
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  EXECUTE pg_temp.admit_sql('74000000-0000-4000-8000-000000000104','74000000-0000-4000-8000-000000000204','uncertain-main','[]');
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_generation_worker;
CREATE TEMP TABLE uncertain_claim AS SELECT * FROM becomuna_auth.claim_generation_run('worker-uncertain',1,60);
DO $$
DECLARE c record; r record;
BEGIN
  SELECT * INTO c FROM uncertain_claim;
  IF becomuna_auth.begin_generation_attempt(c.run_id,c.attempt_id,'worker-uncertain',c.lease_generation,c.run_revision)<>1 THEN
    RAISE EXCEPTION 'uncertain begin failed'; END IF;
  SELECT * INTO r FROM becomuna_auth.record_generation_attempt_uncertainty(c.run_id,c.attempt_id,'worker-uncertain',
    c.lease_generation,c.run_revision+1,'provider-uncertain','transport_unknown');
  IF r.run_revision<>3 OR r.execution_revision<>2 THEN RAISE EXCEPTION 'uncertainty revision mismatch'; END IF;
  IF EXISTS(SELECT 1 FROM becomuna_auth.claim_generation_run('worker-blind',1,30)) THEN
    RAISE EXCEPTION 'uncertain run was blindly retried'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  PERFORM pg_temp.refuses('SELECT becomuna_auth.reroute_generation_run(
    ''74000000-0000-4000-8000-000000000033'',''fixture-ai-3'',''74000000-0000-4000-8000-000000000104'',3,
    ''74000000-0000-4000-8000-000000000234'',''uncertain-reroute'',''74000000-0000-4000-8000-000000000070'',
    ''74000000-0000-4000-8000-000000000080'',repeat(''6'',64),''2027-01-01 00:00:00+00'',10,''route-policy-v1'',
    jsonb_build_object(''selectedReason'',''route.selected'',''configurationIdentity'',repeat(''5'',64),''excludedReasons'',''[]''::jsonb),
    ''definitive_failure'')','40001','blind uncertain reroute');
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_generation_worker;
DO $$
DECLARE c record; r record;
BEGIN
  SELECT * INTO c FROM uncertain_claim;
  SELECT * INTO r FROM becomuna_auth.reconcile_generation_attempt(c.run_id,c.attempt_id,c.lease_generation,3,2,
    'failed','provider-uncertain',NULL,NULL,NULL,NULL,NULL,NULL,NULL,'provider_definitive_failure');
  IF r.run_revision<>4 OR r.execution_revision<>2 THEN RAISE EXCEPTION 'failure reconciliation mismatch'; END IF;
  IF becomuna_auth.settle_generation_execution(c.run_id,c.attempt_id,c.lease_generation,2,40,'price-v1','actual',20,20,40)<>3 THEN
    RAISE EXCEPTION 'uncertain settlement failed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE r record;
BEGIN
  IF becomuna_auth.reroute_generation_run('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000104',4,'74000000-0000-4000-8000-000000000234','uncertain-reroute',
    '74000000-0000-4000-8000-000000000070','74000000-0000-4000-8000-000000000080',repeat('6',64),
    '2027-01-01 00:00:00+00',10,'route-policy-v1',jsonb_build_object('selectedReason','route.selected',
    'configurationIdentity',repeat('5',64),'excludedReasons','[]'::jsonb),'definitive_failure')
    <>'74000000-0000-4000-8000-000000000234' THEN RAISE EXCEPTION 'settled failure reroute failed'; END IF;
  IF becomuna_auth.request_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000104',5,'test_complete')<>6 THEN RAISE EXCEPTION 'reroute cancellation request failed'; END IF;
  SELECT * INTO r FROM becomuna_auth.complete_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000104',6,NULL,NULL);
  IF r.run_revision<>7 OR r.execution_revision<>1 THEN RAISE EXCEPTION 'reroute cancellation completion failed'; END IF;
END $$;
RESET ROLE;

-- Queued cancellation releases a reservation; post-begin cancellation settles it.
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE r record;
BEGIN
  EXECUTE pg_temp.admit_sql('74000000-0000-4000-8000-000000000105','74000000-0000-4000-8000-000000000205','cancel-queued','[]');
  IF becomuna_auth.request_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000105',0,'test_complete')<>1 THEN RAISE EXCEPTION 'queued cancellation request failed'; END IF;
  SELECT * INTO r FROM becomuna_auth.complete_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000105',1,NULL,NULL);
  IF r.run_revision<>2 OR r.execution_revision<>1 THEN RAISE EXCEPTION 'queued cancellation failed'; END IF;
  IF becomuna_auth.request_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000105',1,'test_complete')<>2 THEN RAISE EXCEPTION 'cancellation request replay failed'; END IF;
  SELECT * INTO r FROM becomuna_auth.complete_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000105',2,NULL,NULL);
  IF r.run_revision<>2 OR r.execution_revision<>1 THEN RAISE EXCEPTION 'cancellation completion replay failed'; END IF;
  EXECUTE pg_temp.admit_sql('74000000-0000-4000-8000-000000000106','74000000-0000-4000-8000-000000000206','cancel-submitted','[]');
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_generation_worker;
CREATE TEMP TABLE submitted_cancel_claim AS SELECT * FROM becomuna_auth.claim_generation_run('worker-cancel',1,60);
GRANT SELECT ON TABLE submitted_cancel_claim TO becomuna_app;
DO $$
DECLARE c record;
BEGIN
  SELECT * INTO c FROM submitted_cancel_claim;
  IF c.run_id<>'74000000-0000-4000-8000-000000000106'
    OR becomuna_auth.begin_generation_attempt(c.run_id,c.attempt_id,'worker-cancel',c.lease_generation,c.run_revision)<>1 THEN
    RAISE EXCEPTION 'cancellation begin failed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE c record; r record;
BEGIN
  SELECT * INTO c FROM submitted_cancel_claim;
  IF becomuna_auth.request_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',c.run_id,2,'test_complete')<>3 THEN
    RAISE EXCEPTION 'submitted cancellation request failed'; END IF;
  SELECT * INTO r FROM becomuna_auth.complete_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    c.run_id,3,c.attempt_id,c.lease_generation);
  IF r.run_revision<>4 OR r.execution_revision<>1 THEN RAISE EXCEPTION 'submitted cancellation failed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_generation_worker;
DO $$
DECLARE c record;
BEGIN
  SELECT * INTO c FROM submitted_cancel_claim;
  IF becomuna_auth.settle_generation_execution(c.run_id,c.attempt_id,c.lease_generation,1,50,'price-v1','actual',30,20,50)<>2 THEN
    RAISE EXCEPTION 'submitted cancellation settlement failed'; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.generation_budgets WHERE id='74000000-0000-4000-8000-000000000070'
    AND reserved_micros=0 AND committed_micros=230) THEN RAISE EXCEPTION 'crash and cancellation accounting mismatch'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.generation_runs WHERE id='74000000-0000-4000-8000-000000000103'
    AND work_state='accepted' AND revision=7) THEN RAISE EXCEPTION 'crash recovery readback mismatch'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.generation_executions WHERE id='74000000-0000-4000-8000-000000000204'
    AND state='settled' AND actual_micros=40) THEN RAISE EXCEPTION 'uncertain accounting readback mismatch'; END IF;
END $$;
-- Dependency identity, tenant scope and accepted-output digest gate execution.
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  PERFORM pg_temp.refuses(pg_temp.admit_sql('74000000-0000-4000-8000-000000000107','74000000-0000-4000-8000-000000000207','self-dependency',
    jsonb_build_array(jsonb_build_object('runId','74000000-0000-4000-8000-000000000107','requiredOutputDigest',repeat('e',64)))::text),
    '23514','self dependency');
  PERFORM pg_temp.refuses(pg_temp.admit_sql('74000000-0000-4000-8000-000000000108','74000000-0000-4000-8000-000000000208','missing-dependency',
    jsonb_build_array(jsonb_build_object('runId','74000000-0000-4000-8000-000000000999','requiredOutputDigest',repeat('e',64)))::text),
    '42501','missing dependency');
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  EXECUTE pg_temp.admit_other_sql('74000000-0000-4000-8000-000000000109','74000000-0000-4000-8000-000000000209','other-main');
  PERFORM pg_temp.refuses('SELECT becomuna_auth.request_generation_run_cancellation(''74000000-0000-4000-8000-000000000034'',
    ''fixture-ai-4'',''74000000-0000-4000-8000-000000000101'',5,''foreign_cancel'')','42501','foreign organization cancellation');
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  PERFORM pg_temp.refuses(pg_temp.admit_sql('74000000-0000-4000-8000-000000000110','74000000-0000-4000-8000-000000000210','cross-dependency',
    jsonb_build_array(jsonb_build_object('runId','74000000-0000-4000-8000-000000000109','requiredOutputDigest',repeat('e',64)))::text),
    '42501','cross-tenant dependency');
  EXECUTE pg_temp.admit_sql('74000000-0000-4000-8000-000000000111','74000000-0000-4000-8000-000000000211','digest-dependency',
    jsonb_build_array(jsonb_build_object('runId','74000000-0000-4000-8000-000000000101','requiredOutputDigest',repeat('f',64)))::text);
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000004',true);
DO $$
DECLARE r record;
BEGIN
  IF becomuna_auth.request_generation_run_cancellation('74000000-0000-4000-8000-000000000034','fixture-ai-4',
    '74000000-0000-4000-8000-000000000109',0,'test_complete')<>1 THEN RAISE EXCEPTION 'other tenant cancellation request failed'; END IF;
  SELECT * INTO r FROM becomuna_auth.complete_generation_run_cancellation('74000000-0000-4000-8000-000000000034','fixture-ai-4',
    '74000000-0000-4000-8000-000000000109',1,NULL,NULL);
  IF r.run_revision<>2 OR r.execution_revision<>1 THEN RAISE EXCEPTION 'other tenant cancellation failed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_generation_worker;
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM becomuna_auth.claim_generation_run('worker-digest',20,60)) THEN
    RAISE EXCEPTION 'digest-mismatched dependency was claimed'; END IF;
  PERFORM pg_temp.refuses('SELECT 1 FROM public.generation_execution_attempts','42501','direct worker attempt read');
  PERFORM pg_temp.refuses(pg_temp.admit_sql('74000000-0000-4000-8000-000000000190','74000000-0000-4000-8000-000000000290','worker-admission','[]'),
    '42501','worker admission ACL');
END $$;
RESET ROLE;
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.generation_runs WHERE id='74000000-0000-4000-8000-000000000111'
    AND work_state='blocked' AND disposition_code='dependency_unavailable' AND revision=1) THEN
    RAISE EXCEPTION 'dependency digest readback mismatch'; END IF;
END $$;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE r record;
BEGIN
  IF becomuna_auth.request_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000111',1,'test_complete')<>2 THEN RAISE EXCEPTION 'digest dependency cancellation request failed'; END IF;
  SELECT * INTO r FROM becomuna_auth.complete_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000111',2,NULL,NULL);
  IF r.run_revision<>3 THEN RAISE EXCEPTION 'digest dependency cancellation failed'; END IF;
  EXECUTE pg_temp.admit_sql('74000000-0000-4000-8000-000000000112','74000000-0000-4000-8000-000000000212','ready-dependency',
    jsonb_build_array(jsonb_build_object('runId','74000000-0000-4000-8000-000000000101','requiredOutputDigest',repeat('e',64)))::text);
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_generation_worker;
CREATE TEMP TABLE ready_dependency_claim AS SELECT * FROM becomuna_auth.claim_generation_run('worker-ready',1,60);
GRANT SELECT ON TABLE ready_dependency_claim TO becomuna_app;
DO $$
DECLARE c record;
BEGIN
  SELECT * INTO c FROM ready_dependency_claim;
  IF c.run_id<>'74000000-0000-4000-8000-000000000112'
    OR becomuna_auth.renew_generation_run_lease(c.run_id,c.attempt_id,'worker-ready',c.lease_generation,c.run_revision,60)<>2 THEN
    RAISE EXCEPTION 'ready dependency or lease renewal failed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE c record; r record;
BEGIN
  SELECT * INTO c FROM ready_dependency_claim;
  IF becomuna_auth.request_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',c.run_id,2,'test_complete')<>3 THEN
    RAISE EXCEPTION 'ready dependency cancellation request failed'; END IF;
  SELECT * INTO r FROM becomuna_auth.complete_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    c.run_id,3,c.attempt_id,c.lease_generation);
  IF r.run_revision<>4 THEN RAISE EXCEPTION 'ready dependency cancellation failed'; END IF;
  EXECUTE pg_temp.admit_sql('74000000-0000-4000-8000-000000000113','74000000-0000-4000-8000-000000000213','queued-target','[]');
  EXECUTE pg_temp.admit_sql('74000000-0000-4000-8000-000000000114','74000000-0000-4000-8000-000000000214','queued-dependent',
    jsonb_build_array(jsonb_build_object('runId','74000000-0000-4000-8000-000000000113','requiredOutputDigest',repeat('e',64)))::text);
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_generation_worker;
CREATE TEMP TABLE queued_target_claim AS SELECT * FROM becomuna_auth.claim_generation_run('worker-dependency',20,60);
GRANT SELECT ON TABLE queued_target_claim TO becomuna_app;
DO $$
BEGIN
  IF (SELECT count(*) FROM queued_target_claim)<>1 OR NOT EXISTS(SELECT 1 FROM queued_target_claim
    WHERE run_id='74000000-0000-4000-8000-000000000113') THEN RAISE EXCEPTION 'queued dependency gate failed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE c record; r record;
BEGIN
  SELECT * INTO c FROM queued_target_claim;
  IF becomuna_auth.request_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',c.run_id,1,'test_complete')<>2 THEN
    RAISE EXCEPTION 'queued target cancellation request failed'; END IF;
  SELECT * INTO r FROM becomuna_auth.complete_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    c.run_id,2,c.attempt_id,c.lease_generation);
  IF r.run_revision<>3 THEN RAISE EXCEPTION 'queued target cancellation failed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_generation_worker;
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM becomuna_auth.claim_generation_run('worker-dependent',20,60)) THEN
    RAISE EXCEPTION 'dependent with cancelled target was claimed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE r record;
BEGIN
  IF becomuna_auth.request_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000114',1,'test_complete')<>2 THEN RAISE EXCEPTION 'blocked dependent cancellation request failed'; END IF;
  SELECT * INTO r FROM becomuna_auth.complete_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000114',2,NULL,NULL);
  IF r.run_revision<>3 THEN RAISE EXCEPTION 'blocked dependent cancellation failed'; END IF;
END $$;
RESET ROLE;

-- Organization/model capacity and organization backlog are enforced durably.
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  EXECUTE pg_temp.admit_sql('74000000-0000-4000-8000-000000000115','74000000-0000-4000-8000-000000000215','capacity-one','[]');
  EXECUTE pg_temp.admit_sql('74000000-0000-4000-8000-000000000116','74000000-0000-4000-8000-000000000216','capacity-two','[]');
  EXECUTE pg_temp.admit_sql('74000000-0000-4000-8000-000000000117','74000000-0000-4000-8000-000000000217','capacity-three','[]');
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_generation_worker;
CREATE TEMP TABLE capacity_claims AS SELECT * FROM becomuna_auth.claim_generation_run('worker-capacity',20,60);
GRANT SELECT ON TABLE capacity_claims TO becomuna_app;
DO $$
BEGIN
  IF (SELECT count(*) FROM capacity_claims)<>2 THEN RAISE EXCEPTION 'durable concurrency limit failed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE c record; r record;
BEGIN
  FOR c IN SELECT * FROM capacity_claims LOOP
    IF becomuna_auth.request_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',c.run_id,1,'test_complete')<>2 THEN
      RAISE EXCEPTION 'capacity cancellation request failed'; END IF;
    SELECT * INTO r FROM becomuna_auth.complete_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
      c.run_id,2,c.attempt_id,c.lease_generation);
    IF r.run_revision<>3 THEN RAISE EXCEPTION 'capacity cancellation failed'; END IF;
  END LOOP;
  IF becomuna_auth.request_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000117',0,'test_complete')<>1 THEN RAISE EXCEPTION 'queued capacity cancellation request failed'; END IF;
  SELECT * INTO r FROM becomuna_auth.complete_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000117',1,NULL,NULL);
  IF r.run_revision<>2 THEN RAISE EXCEPTION 'queued capacity cancellation failed'; END IF;
END $$;
RESET ROLE;

-- Deadline and post-admission rights/health failures cannot dispatch work.
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  EXECUTE pg_temp.admit_sql('74000000-0000-4000-8000-000000000118','74000000-0000-4000-8000-000000000218','deadline-main','[]',
    2,'74000000-0000-4000-8000-000000000081','2026-12-13 00:00:00+00','2026-12-13 01:00:00+00');
  EXECUTE pg_temp.admit_sql('74000000-0000-4000-8000-000000000119','74000000-0000-4000-8000-000000000219','rights-main','[]');
END $$;
RESET ROLE;
UPDATE public.asset_rights_grants SET valid_to=statement_timestamp()-interval '1 second'
WHERE id='74000000-0000-4000-8000-000000000050';
SET LOCAL ROLE becomuna_generation_worker;
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM becomuna_auth.claim_generation_run('worker-unavailable',20,60)) THEN
    RAISE EXCEPTION 'deadline or expired-rights run was claimed'; END IF;
END $$;
RESET ROLE;
UPDATE public.asset_rights_grants SET valid_to=NULL WHERE id='74000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.generation_runs r JOIN public.generation_executions e ON e.run_id=r.id
    WHERE r.id='74000000-0000-4000-8000-000000000118' AND r.work_state='failed' AND r.disposition_code='deadline_exceeded'
      AND e.state='cancelled' AND e.actual_micros=0) THEN RAISE EXCEPTION 'deadline reservation release mismatch'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.generation_runs WHERE id='74000000-0000-4000-8000-000000000119'
    AND work_state='blocked' AND disposition_code='rights_unavailable') THEN RAISE EXCEPTION 'expired rights readback mismatch'; END IF;
END $$;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE r record;
BEGIN
  IF becomuna_auth.request_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000119',1,'test_complete')<>2 THEN RAISE EXCEPTION 'rights cancellation request failed'; END IF;
  SELECT * INTO r FROM becomuna_auth.complete_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000119',2,NULL,NULL);
  IF r.run_revision<>3 THEN RAISE EXCEPTION 'rights cancellation failed'; END IF;
  EXECUTE pg_temp.admit_sql('74000000-0000-4000-8000-000000000120','74000000-0000-4000-8000-000000000220','health-main','[]');
END $$;
RESET ROLE;
UPDATE public.generation_provider_models SET active=false,health_state='unavailable',health_checked_at=NULL
WHERE id='74000000-0000-4000-8000-000000000081';
SET LOCAL ROLE becomuna_generation_worker;
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM becomuna_auth.claim_generation_run('worker-health',20,60)) THEN
    RAISE EXCEPTION 'unhealthy route was claimed'; END IF;
END $$;
RESET ROLE;
UPDATE public.generation_provider_models SET active=true,health_state='healthy',health_checked_at=clock_timestamp()
WHERE id='74000000-0000-4000-8000-000000000081';
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE r record;
BEGIN
  IF becomuna_auth.request_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000120',1,'test_complete')<>2 THEN RAISE EXCEPTION 'health cancellation request failed'; END IF;
  SELECT * INTO r FROM becomuna_auth.complete_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000120',2,NULL,NULL);
  IF r.run_revision<>3 THEN RAISE EXCEPTION 'health cancellation failed'; END IF;
END $$;
RESET ROLE;

-- Inactive and unapproved routes cannot admit; active unapproved configuration is denied.
SELECT becomuna_auth.configure_generation_provider_model(
  '74000000-0000-4000-8000-000000000083','74000000-0000-4000-8000-000000000061','gpt-inactive',ARRAY['gpt-inactive'],
  'openai-responses/v1','cfg-v1',ARRAY['knowledge/v1'],ARRAY['synchronous'],'https://api.openai.com',ARRAY['us'],
  true,false,'healthy',now(),12000,128000,2,0,'price-v1');
SELECT becomuna_auth.configure_generation_provider_model(
  '74000000-0000-4000-8000-000000000084','74000000-0000-4000-8000-000000000061','gpt-unapproved',ARRAY['gpt-unapproved'],
  'openai-responses/v1','cfg-v1',ARRAY['knowledge/v1'],ARRAY['synchronous'],'https://api.openai.com',ARRAY['us'],
  false,false,'unknown',NULL,12000,128000,2,0,'price-v1');
SELECT pg_temp.refuses('SELECT becomuna_auth.configure_generation_provider_model(
  ''74000000-0000-4000-8000-000000000085'',''74000000-0000-4000-8000-000000000061'',''gpt-activation'',ARRAY[''gpt-activation''],
  ''openai-responses/v1'',''cfg-v1'',ARRAY[''knowledge/v1''],ARRAY[''synchronous''],''https://api.openai.com'',ARRAY[''us''],
  false,true,''healthy'',now(),12000,128000,2,0,''price-v1'')','42501','unapproved activation');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','74000000-0000-4000-8000-000000000003',true);
DO $$
DECLARE r record;
BEGIN
  PERFORM pg_temp.refuses(pg_temp.admit_sql('74000000-0000-4000-8000-000000000121','74000000-0000-4000-8000-000000000221','inactive-route','[]',
    2,'74000000-0000-4000-8000-000000000083'),'42501','inactive route admission');
  PERFORM pg_temp.refuses(pg_temp.admit_sql('74000000-0000-4000-8000-000000000122','74000000-0000-4000-8000-000000000222','unapproved-route','[]',
    2,'74000000-0000-4000-8000-000000000084'),'42501','unapproved route admission');
  PERFORM pg_temp.refuses('SELECT becomuna_auth.configure_generation_provider_model(
    ''74000000-0000-4000-8000-000000000086'',''74000000-0000-4000-8000-000000000061'',''gpt-app'',ARRAY[''gpt-app''],
    ''openai-responses/v1'',''cfg-v1'',ARRAY[''knowledge/v1''],ARRAY[''synchronous''],''https://api.openai.com'',ARRAY[''us''],
    true,true,''healthy'',now(),12000,128000,2,0,''price-v1'')','42501','application provider configuration ACL');
  EXECUTE pg_temp.admit_sql('74000000-0000-4000-8000-000000000123','74000000-0000-4000-8000-000000000223','backlog-target','[]');
  PERFORM pg_temp.refuses(pg_temp.admit_sql('74000000-0000-4000-8000-000000000124','74000000-0000-4000-8000-000000000224','backlog-rejected','[]',
    2,'74000000-0000-4000-8000-000000000081','2026-12-14 00:00:00+00','2027-01-01 00:00:00+00',1),
    '42501','organization backlog limit');
  IF becomuna_auth.request_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000123',0,'test_complete')<>1 THEN RAISE EXCEPTION 'backlog cancellation request failed'; END IF;
  SELECT * INTO r FROM becomuna_auth.complete_generation_run_cancellation('74000000-0000-4000-8000-000000000033','fixture-ai-3',
    '74000000-0000-4000-8000-000000000123',1,NULL,NULL);
  IF r.run_revision<>2 THEN RAISE EXCEPTION 'backlog cancellation failed'; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.generation_budgets WHERE id='74000000-0000-4000-8000-000000000070'
    AND reserved_micros=0 AND committed_micros=230) THEN RAISE EXCEPTION 'final reservation accounting mismatch'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.generation_budgets WHERE id='74000000-0000-4000-8000-000000000071'
    AND reserved_micros=0 AND committed_micros=0) THEN RAISE EXCEPTION 'other tenant reservation accounting mismatch'; END IF;
END $$;
ROLLBACK;
