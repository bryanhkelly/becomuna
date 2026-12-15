-- Shared synthetic seed. Caller must use an isolated disposable database.
\if :{?generation_source_digest}
\else
\set generation_source_digest dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd
\endif
SELECT set_config('becomuna.generation_fixture_source_digest', :'generation_source_digest', false);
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
  INSERT INTO public.assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES(asset,org,'fixture/knowledge-generation.txt','text/plain',current_setting('becomuna.generation_fixture_source_digest'),'restricted');
  INSERT INTO public.asset_rights_grants(id,asset_id,grantee_id,purpose,valid_from) VALUES(grant_id,asset,org,'instruction',now()-interval '1 hour');
  INSERT INTO public.provider_connections(id,owner_id,provider,account_key,credential_reference,state,scopes,authorized_by,authorized_at)
  VALUES(connection,org,'native','generation-fixture','fixture-only','active','["generation:synthetic"]',actor,now()-interval '1 hour');
  INSERT INTO public.generation_budgets(id,organization_id,limit_micros) VALUES(budget,org,100);
END $$;
