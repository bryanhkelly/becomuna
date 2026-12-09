-- Disposable-only real table and restricted-role acceptance. No external calls.
\set ON_ERROR_STOP on
BEGIN;
\ir ../candidates/knowledge-generation-execution.sql

DO $$
DECLARE
  org uuid:='00000000-0000-4000-8000-000000000001';
  actor uuid:='00000000-0000-4000-8000-00000000000c';
  budget uuid:='dc000000-0000-4000-8000-000000000001';
  asset uuid:='dc000000-0000-4000-8000-000000000002';
  grant_id uuid:='dc000000-0000-4000-8000-000000000003';
  connection uuid:='dc000000-0000-4000-8000-000000000004';
  role_id uuid:=gen_random_uuid();
  permission_id uuid;
  scope_id uuid;
BEGIN
  SELECT id INTO scope_id FROM public.entity_refs WHERE kind='organization' AND organization_id=org LIMIT 1;
  IF scope_id IS NULL THEN
    scope_id:=gen_random_uuid();
    INSERT INTO public.entity_refs(id,kind,organization_id) VALUES(scope_id,'organization',org);
  END IF;
  INSERT INTO public.permissions(id,code) VALUES(gen_random_uuid(),'execute_generation_provider') ON CONFLICT(code) DO NOTHING;
  SELECT id INTO permission_id FROM public.permissions WHERE code='execute_generation_provider';
  INSERT INTO public.roles(id,code,name) VALUES(role_id,'generation_fixture_operator','Generation fixture operator');
  INSERT INTO public.role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),role_id,permission_id);
  INSERT INTO public.role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES(gen_random_uuid(),actor,role_id,scope_id,now()-interval '1 hour');
  INSERT INTO public.assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES(asset,org,'fixture/knowledge-generation.txt','text/plain',repeat('d',64),'restricted');
  INSERT INTO public.asset_rights_grants(id,asset_id,grantee_id,purpose,valid_from) VALUES(grant_id,asset,org,'instruction',now()-interval '1 hour');
  INSERT INTO public.provider_connections(id,owner_id,provider,account_key,credential_reference,state,scopes,authorized_by,authorized_at)
  VALUES(connection,org,'native','generation-fixture','fixture-only','active','["generation:synthetic"]',actor,now()-interval '1 hour');
  INSERT INTO public.generation_budgets(id,organization_id,limit_micros) VALUES(budget,org,100);
  IF NOT becomuna_auth.reserve_generation_fixture(gen_random_uuid(),'generation-one',org,budget,actor,asset,repeat('d',64),grant_id,connection,repeat('a',64),'v1',now()+interval '1 hour',80)
    THEN RAISE EXCEPTION 'reservation failed'; END IF;
  IF becomuna_auth.reserve_generation_fixture(gen_random_uuid(),'generation-over',org,budget,actor,asset,repeat('d',64),grant_id,connection,repeat('b',64),'v1',now()+interval '1 hour',21)
    THEN RAISE EXCEPTION 'budget exceeded'; END IF;
  IF NOT becomuna_auth.reserve_generation_fixture(gen_random_uuid(),'generation-revoked',org,budget,actor,asset,repeat('d',64),grant_id,connection,repeat('c',64),'v1',now()+interval '1 hour',20)
    THEN RAISE EXCEPTION 'second reservation failed'; END IF;
  UPDATE public.generation_executions SET revoked_at=now() WHERE operation_key='generation-revoked';
END $$;

SET LOCAL ROLE becomuna_app;
DO $$
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.claim_generation_execution('generation-one',repeat('a',64));
    RAISE EXCEPTION 'ordinary application claimed generation';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM * FROM public.generation_executions;
    RAISE EXCEPTION 'ordinary application accessed generation records';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
SET LOCAL ROLE becomuna_generation_worker;
DO $$
BEGIN
  BEGIN
    PERFORM * FROM public.generation_budgets;
    RAISE EXCEPTION 'worker accessed budget directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF (SELECT count(*) FROM becomuna_auth.claim_generation_execution('generation-one',repeat('b',64)))<>0 THEN RAISE EXCEPTION 'wrong digest'; END IF;
  IF (SELECT count(*) FROM becomuna_auth.claim_generation_execution('generation-revoked',repeat('c',64)))<>0 THEN RAISE EXCEPTION 'revoked intent claimed'; END IF;
  IF (SELECT count(*) FROM becomuna_auth.claim_generation_execution('generation-one',repeat('a',64)))<>1 THEN RAISE EXCEPTION 'claim failed'; END IF;
  IF (SELECT count(*) FROM becomuna_auth.claim_generation_execution('generation-one',repeat('a',64)))<>0 THEN RAISE EXCEPTION 'duplicate claim'; END IF;
  IF becomuna_auth.record_generation_execution_receipt('generation-one',repeat('a',64),'wrong',1,NULL) THEN RAISE EXCEPTION 'wrong configuration'; END IF;
  IF NOT becomuna_auth.record_generation_execution_receipt('generation-one',repeat('a',64),'v1',1,NULL) THEN RAISE EXCEPTION 'uncertainty failed'; END IF;
  BEGIN
    PERFORM becomuna_auth.settle_generation_fixture('generation-one',2,0);
    RAISE EXCEPTION 'worker settled charge';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT reserved_micros FROM public.generation_budgets WHERE id='dc000000-0000-4000-8000-000000000001')<>100 THEN RAISE EXCEPTION 'reservation lost'; END IF;
  IF NOT becomuna_auth.settle_generation_fixture('generation-one',2,110) THEN RAISE EXCEPTION 'settlement failed'; END IF;
  IF becomuna_auth.settle_generation_fixture('generation-one',2,110) THEN RAISE EXCEPTION 'duplicate charge'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.generation_budgets WHERE id='dc000000-0000-4000-8000-000000000001' AND committed_micros=110 AND reserved_micros=20) THEN RAISE EXCEPTION 'actual charge lost'; END IF;
  IF (SELECT count(*) FROM public.domain_events e JOIN public.generation_executions x ON x.id=e.aggregate_id WHERE e.aggregate_type='generation_execution' AND x.operation_key='generation-one')<>4 THEN RAISE EXCEPTION 'audit lineage incomplete'; END IF;
END $$;
ROLLBACK;
