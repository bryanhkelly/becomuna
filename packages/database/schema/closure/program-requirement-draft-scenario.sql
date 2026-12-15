-- Executed only inside the local disposable rehearsal transaction.
-- Test-only grants are rolled back together with all candidate DDL and facts.
INSERT INTO public.organizations(id,name,legal_name,status) VALUES
 ('f1500000-0000-4000-8000-000000000001','PAP rehearsal publisher','PAP rehearsal publisher','active'),
 ('f1500000-0000-4000-8000-000000000002','PAP foreign publisher','PAP foreign publisher','active');
INSERT INTO public.persons(id,given_name,family_name,status) VALUES
 ('f1500000-0000-4000-8000-000000000003','PAP','Author','active');
INSERT INTO public.entity_refs(id,organization_id,kind) VALUES
 ('f1500000-0000-4000-8000-000000000004','f1500000-0000-4000-8000-000000000001','organization');
INSERT INTO public.roles(id,code,name) VALUES
 ('f1500000-0000-4000-8000-000000000005','pap_rehearsal_author','PAP rehearsal author');
INSERT INTO public.permissions(id,code) VALUES
 ('f1500000-0000-4000-8000-000000000006','write_catalog') ON CONFLICT(code) DO NOTHING;
INSERT INTO public.role_permissions(id,role_id,permission_id)
 SELECT 'f1500000-0000-4000-8000-000000000007','f1500000-0000-4000-8000-000000000005',id
 FROM public.permissions WHERE code='write_catalog';
INSERT INTO public.role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
 ('f1500000-0000-4000-8000-000000000008','f1500000-0000-4000-8000-000000000003',
  'f1500000-0000-4000-8000-000000000005','f1500000-0000-4000-8000-000000000004',now()-interval '1 day');
INSERT INTO public.accounts(id,status) VALUES
 ('f1500000-0000-4000-8000-000000000009','active');
INSERT INTO public.account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES
 ('f1500000-0000-4000-8000-00000000000a','f1500000-0000-4000-8000-000000000009',
  'f1500000-0000-4000-8000-000000000003','self',now()-interval '1 day');
INSERT INTO public.auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method) VALUES
 ('f1500000-0000-4000-8000-00000000000b','f1500000-0000-4000-8000-000000000009',
  'synthetic-pap-draft',now()+interval '1 hour','f1500000-0000-4000-8000-000000000003',
  'f1500000-0000-4000-8000-00000000000a',now()-interval '1 minute',now(),'password');
INSERT INTO public.auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from) VALUES
 ('f1500000-0000-4000-8000-00000000000c','f1500000-0000-4000-8000-00000000000b',
  'f1500000-0000-4000-8000-000000000009','f1500000-0000-4000-8000-000000000003',
  'f1500000-0000-4000-8000-00000000000a','self','self',now()-interval '1 minute');
INSERT INTO public.programs(id,publisher_id,title,status) VALUES
 ('f1500000-0000-4000-8000-000000000010','f1500000-0000-4000-8000-000000000001','PAP program','active');
INSERT INTO public.program_versions(id,program_id,revision,description,configuration,state) VALUES
 ('f1500000-0000-4000-8000-000000000011','f1500000-0000-4000-8000-000000000010',1,'PAP draft','{}','draft'),
 ('f1500000-0000-4000-8000-000000000012','f1500000-0000-4000-8000-000000000010',2,'PAP later draft','{}','draft');
INSERT INTO public.requirements(id,owner_id,code,title) VALUES
 ('f1500000-0000-4000-8000-000000000020','f1500000-0000-4000-8000-000000000001','readiness','Readiness'),
 ('f1500000-0000-4000-8000-000000000021','f1500000-0000-4000-8000-000000000002','foreign','Foreign');
INSERT INTO public.requirement_versions(id,requirement_id,revision,criteria,state) VALUES
 ('f1500000-0000-4000-8000-000000000030','f1500000-0000-4000-8000-000000000020',1,'{}','published'),
 ('f1500000-0000-4000-8000-000000000031','f1500000-0000-4000-8000-000000000020',2,'{}','published'),
 ('f1500000-0000-4000-8000-000000000032','f1500000-0000-4000-8000-000000000021',1,'{}','published');

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f1500000-0000-4000-8000-000000000003',true),
 set_config('becomuna.workspace_organization_id','f1500000-0000-4000-8000-000000000001',true),
 set_config('becomuna.workspace_organization_wide','true',true);
DO $$ BEGIN
 BEGIN PERFORM 1 FROM public.program_requirement_nodes;
   RAISE EXCEPTION 'raw graph read unexpectedly allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM becomuna_auth.program_requirement_graph('f1500000-0000-4000-8000-000000000011');
   RAISE EXCEPTION 'private projection unexpectedly callable';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM becomuna_auth.read_program_requirement_draft(
   'f1500000-0000-4000-8000-00000000000b','synthetic-pap-draft',
   'f1500000-0000-4000-8000-000000000001','f1500000-0000-4000-8000-000000000011');
   RAISE EXCEPTION 'unactivated command unexpectedly callable';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_program_requirement_draft(uuid,text,uuid,uuid),
 becomuna_auth.save_program_requirement_draft(uuid,text,uuid,uuid,uuid,text,jsonb),
 becomuna_auth.validate_program_requirement_draft(uuid,text,uuid,uuid,text) TO becomuna_app;
SET LOCAL ROLE becomuna_app;
DO $commands$
DECLARE
 session_id constant uuid:='f1500000-0000-4000-8000-00000000000b';
 organization constant uuid:='f1500000-0000-4000-8000-000000000001';
 version_id constant uuid:='f1500000-0000-4000-8000-000000000011';
 request_id constant uuid:='f1500000-0000-4000-8000-000000000040';
 token constant text:='synthetic-pap-draft';
 empty_digest text;
 saved_digest text;
 graph jsonb:='{"nodes":[{"key":"readiness","kind":"requirement","stage":"submission","participation":"required","requirementVersionId":"f1500000-0000-4000-8000-000000000030","groupMode":null,"minimumCount":null}],"edges":[]}';
 foreign_graph jsonb;
 receipt record;
BEGIN
 SELECT d.graph_digest INTO empty_digest FROM becomuna_auth.read_program_requirement_draft(
  session_id,token,organization,version_id) d;
 SELECT * INTO receipt FROM becomuna_auth.save_program_requirement_draft(
  session_id,token,organization,version_id,request_id,empty_digest,graph);
 saved_digest:=receipt.graph_digest;
 IF receipt.replayed OR receipt.node_count<>1 OR saved_digest=empty_digest THEN
  RAISE EXCEPTION 'initial save did not return new durable digest';
 END IF;
 SELECT * INTO receipt FROM becomuna_auth.save_program_requirement_draft(
  session_id,token,organization,version_id,request_id,empty_digest,graph);
 IF NOT receipt.replayed OR receipt.graph_digest<>saved_digest THEN
  RAISE EXCEPTION 'exact retry did not replay receipt';
 END IF;
 BEGIN
  PERFORM becomuna_auth.save_program_requirement_draft(session_id,token,organization,version_id,
   request_id,empty_digest,'{"nodes":[],"edges":[]}'::jsonb);
  RAISE EXCEPTION 'changed payload replay accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.save_program_requirement_draft(session_id,token,organization,version_id,
   'f1500000-0000-4000-8000-000000000041',empty_digest,graph);
  RAISE EXCEPTION 'stale draft overwrite accepted';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 foreign_graph:=jsonb_set(graph,'{nodes,0,requirementVersionId}',
  '"f1500000-0000-4000-8000-000000000032"'::jsonb);
 BEGIN
  PERFORM becomuna_auth.save_program_requirement_draft(session_id,token,organization,version_id,
   'f1500000-0000-4000-8000-000000000042',saved_digest,foreign_graph);
  RAISE EXCEPTION 'foreign definition accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.save_program_requirement_draft(session_id,token,organization,version_id,
   'f1500000-0000-4000-8000-000000000043',saved_digest,
   graph||'{"unknown":true}'::jsonb);
  RAISE EXCEPTION 'unknown payload silently dropped';
 EXCEPTION WHEN check_violation THEN NULL; END;
 IF (SELECT d.graph FROM becomuna_auth.read_program_requirement_draft(
   session_id,token,organization,version_id) d) IS DISTINCT FROM graph THEN
  RAISE EXCEPTION 'failed commands modified draft';
 END IF;
 IF becomuna_auth.validate_program_requirement_draft(
   session_id,token,organization,version_id,saved_digest) IS DISTINCT FROM saved_digest THEN
  RAISE EXCEPTION 'validation receipt mismatch';
 END IF;
 PERFORM set_config('becomuna.workspace_organization_wide','false',true);
 BEGIN
  PERFORM becomuna_auth.read_program_requirement_draft(session_id,token,organization,version_id);
  RAISE EXCEPTION 'narrow workspace read program-wide draft';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('becomuna.workspace_organization_wide','true',true);
END $commands$;
RESET ROLE;

-- Owner-only publication simulation: no application publication grant.
UPDATE public.program_versions SET state='published',published_at=now()
 WHERE id='f1500000-0000-4000-8000-000000000011';
DO $$ BEGIN
 IF (SELECT count(*) FROM public.audit_events WHERE object_id='f1500000-0000-4000-8000-000000000011'
   AND action='program.requirements_draft_saved')<>1 THEN
   RAISE EXCEPTION 'draft replay or rejection duplicated audit';
 END IF;
 BEGIN
  DELETE FROM public.program_requirement_nodes WHERE program_version_id='f1500000-0000-4000-8000-000000000011';
  RAISE EXCEPTION 'published graph mutation accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  UPDATE public.program_versions SET state='draft' WHERE id='f1500000-0000-4000-8000-000000000011';
  RAISE EXCEPTION 'published requirement graph reopened';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
