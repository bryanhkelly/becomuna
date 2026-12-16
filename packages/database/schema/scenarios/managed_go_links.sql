-- Managed link tests run using existing disposable scenario runner.
BEGIN;
INSERT INTO organizations(id,name,status) VALUES
  ('f3400000-0000-4000-8000-000000000001','Resource owner','active'),
  ('f3400000-0000-4000-8000-000000000002','Local consumer','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f3400000-0000-4000-8000-000000000003','Resource','Owner','active'),
  ('f3400000-0000-4000-8000-000000000004','Local','Owner','active'),
  ('f3400000-0000-4000-8000-000000000005','Unrelated','Learner','active');
INSERT INTO entity_refs(id,organization_id,kind) VALUES
  ('f3400000-0000-4000-8000-000000000006','f3400000-0000-4000-8000-000000000001','organization'),
  ('f3400000-0000-4000-8000-000000000007','f3400000-0000-4000-8000-000000000002','organization');
INSERT INTO roles(id,code,name) VALUES
  ('f3400000-0000-4000-8000-000000000008','fixture_resource_manager','Resource manager fixture');
INSERT INTO permissions(id,code) VALUES
  ('f3400000-0000-4000-8000-000000000009','manage_organization') ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id)
  SELECT 'f3400000-0000-4000-8000-000000000010','f3400000-0000-4000-8000-000000000008',id FROM permissions WHERE code='manage_organization';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  ('f3400000-0000-4000-8000-000000000011','f3400000-0000-4000-8000-000000000003','f3400000-0000-4000-8000-000000000008','f3400000-0000-4000-8000-000000000006',now()-interval '1 day'),
  ('f3400000-0000-4000-8000-000000000012','f3400000-0000-4000-8000-000000000004','f3400000-0000-4000-8000-000000000008','f3400000-0000-4000-8000-000000000007',now()-interval '1 day');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES
  ('f3400000-0000-4000-8000-000000000013','f3400000-0000-4000-8000-000000000001','Owner operation','community_learning','active'),
  ('f3400000-0000-4000-8000-000000000014','f3400000-0000-4000-8000-000000000002','Local operation','community_learning','active');
INSERT INTO calendars(id,operation_id,name,timezone) VALUES
  ('f3400000-0000-4000-8000-000000000015','f3400000-0000-4000-8000-000000000013','Owner calendar','UTC'),
  ('f3400000-0000-4000-8000-000000000016','f3400000-0000-4000-8000-000000000014','Local calendar','UTC');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
  ('f3400000-0000-4000-8000-000000000017','f3400000-0000-4000-8000-000000000015','National meeting','meeting',now()+interval '1 day',now()+interval '25 hours','scheduled'),
  ('f3400000-0000-4000-8000-000000000018','f3400000-0000-4000-8000-000000000016','Local session','instruction',now()-interval '10 minutes',now()+interval '1 hour','scheduled'),
  ('f3400000-0000-4000-8000-000000000019','f3400000-0000-4000-8000-000000000016','Other local session','instruction',now()+interval '2 days',now()+interval '49 hours','scheduled');

-- Establish the consumer's own noncredit Class and a currently running time window.
INSERT INTO programs(id,publisher_id,title,status) VALUES
  ('f3400000-0000-4000-8000-000000000050','f3400000-0000-4000-8000-000000000002','Local learning program','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state,published_at) VALUES
  ('f3400000-0000-4000-8000-000000000051','f3400000-0000-4000-8000-000000000050',1,'Local program','{}','published',now()-interval '1 day');
INSERT INTO offerings(id,program_id,title,status) VALUES
  ('f3400000-0000-4000-8000-000000000052','f3400000-0000-4000-8000-000000000050','Local workshop','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state,published_at) VALUES
  ('f3400000-0000-4000-8000-000000000053','f3400000-0000-4000-8000-000000000052','f3400000-0000-4000-8000-000000000051',1,'{}','published',now()-interval '1 day');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at,ends_at) VALUES
  ('f3400000-0000-4000-8000-000000000054','f3400000-0000-4000-8000-000000000014','f3400000-0000-4000-8000-000000000053','Local delivery','active',now()-interval '1 day',now()+interval '1 day');
INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id) VALUES
  ('f3400000-0000-4000-8000-000000000055','f3400000-0000-4000-8000-000000000014','f3400000-0000-4000-8000-000000000002','program',now()-interval '1 day','approved','f3400000-0000-4000-8000-000000000054');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at) VALUES
  ('f3400000-0000-4000-8000-000000000056','f3400000-0000-4000-8000-000000000054','Local Class','active','online_live',now()-interval '1 day',now()+interval '1 day');
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name) VALUES
  ('f3400000-0000-4000-8000-000000000057','f3400000-0000-4000-8000-000000000005','f3400000-0000-4000-8000-000000000014','Local learner');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES
  ('f3400000-0000-4000-8000-000000000058','f3400000-0000-4000-8000-000000000005','f3400000-0000-4000-8000-000000000054','active',now()-interval '1 day');
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES
  ('f3400000-0000-4000-8000-000000000059','f3400000-0000-4000-8000-000000000056','f3400000-0000-4000-8000-000000000058','f3400000-0000-4000-8000-000000000005','active','noncredit',now()-interval '1 day','f3400000-0000-4000-8000-000000000054','f3400000-0000-4000-8000-000000000014');
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES
  ('f3400000-0000-4000-8000-000000000060','f3400000-0000-4000-8000-000000000056','online_live','f3400000-0000-4000-8000-000000000018','scheduled');

INSERT INTO accounts(id,status) VALUES ('f3400000-0000-4000-8000-000000000030','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  VALUES ('f3400000-0000-4000-8000-000000000031','f3400000-0000-4000-8000-000000000030','f3400000-0000-4000-8000-000000000003','self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES ('f3400000-0000-4000-8000-000000000032','f3400000-0000-4000-8000-000000000030','fixture-managed-3',now()+interval '1 hour','f3400000-0000-4000-8000-000000000003','f3400000-0000-4000-8000-000000000031',now()-interval '1 minute',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES ('f3400000-0000-4000-8000-000000000033','f3400000-0000-4000-8000-000000000032','f3400000-0000-4000-8000-000000000030','f3400000-0000-4000-8000-000000000003','f3400000-0000-4000-8000-000000000031','self','self',now()-interval '1 minute');
INSERT INTO accounts(id,status) VALUES ('f3400000-0000-4000-8000-000000000034','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  VALUES ('f3400000-0000-4000-8000-000000000035','f3400000-0000-4000-8000-000000000034','f3400000-0000-4000-8000-000000000004','self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES ('f3400000-0000-4000-8000-000000000036','f3400000-0000-4000-8000-000000000034','fixture-managed-4',now()+interval '1 hour','f3400000-0000-4000-8000-000000000004','f3400000-0000-4000-8000-000000000035',now()-interval '1 minute',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES ('f3400000-0000-4000-8000-000000000037','f3400000-0000-4000-8000-000000000036','f3400000-0000-4000-8000-000000000034','f3400000-0000-4000-8000-000000000004','f3400000-0000-4000-8000-000000000035','self','self',now()-interval '1 minute');
INSERT INTO accounts(id,status) VALUES ('f3400000-0000-4000-8000-000000000038','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  VALUES ('f3400000-0000-4000-8000-000000000039','f3400000-0000-4000-8000-000000000038','f3400000-0000-4000-8000-000000000005','self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES ('f3400000-0000-4000-8000-000000000040','f3400000-0000-4000-8000-000000000038','fixture-managed-5',now()+interval '1 hour','f3400000-0000-4000-8000-000000000005','f3400000-0000-4000-8000-000000000039',now()-interval '1 minute',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES ('f3400000-0000-4000-8000-000000000041','f3400000-0000-4000-8000-000000000040','f3400000-0000-4000-8000-000000000038','f3400000-0000-4000-8000-000000000005','f3400000-0000-4000-8000-000000000039','self','self',now()-interval '1 minute');


INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
 ('f3400000-0000-4000-8000-000000000070','Owner hall','physical','UTC','active','f3400000-0000-4000-8000-000000000001'),
 ('f3400000-0000-4000-8000-000000000071','Local hall','physical','UTC','active','f3400000-0000-4000-8000-000000000002');
INSERT INTO websites(id,owner_id,name,status) VALUES
 ('f3400000-0000-4000-8000-000000000090','f3400000-0000-4000-8000-000000000001','Legacy website','active');
INSERT INTO website_go_links(id,website_id,code,destination,state) VALUES
 ('f3400000-0000-4000-8000-000000000091','f3400000-0000-4000-8000-000000000090','legacy-code-1','/learn/legacy','active');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3400000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  PERFORM becomuna_auth.create_managed_go_link('f3400000-0000-4000-8000-000000000032','fixture-managed-3','f3400000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000080','fixture-site-1','National hall','f3400000-0000-4000-8000-000000000070',NULL,now()-interval '1 minute',now()+interval '1 day');
  PERFORM becomuna_auth.create_managed_go_link('f3400000-0000-4000-8000-000000000032','fixture-managed-3','f3400000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000080','fixture-site-1','National hall','f3400000-0000-4000-8000-000000000070',NULL,now()-interval '1 minute',now()+interval '1 day');
  IF (SELECT count(*) FROM becomuna_auth.resolve_managed_go_link('fixture-site-1') r WHERE r.site_id='f3400000-0000-4000-8000-000000000070' AND r.kind='site')<>1 THEN
    RAISE EXCEPTION 'site link did not resolve';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.resolve_go_link_destination('fixture-site-1') r
    WHERE r.kind='site' AND r.site_id='f3400000-0000-4000-8000-000000000070'
      AND r.website_id IS NULL AND r.destination IS NULL AND r.class_id IS NULL) THEN
    RAISE EXCEPTION 'unified site destination projection failed';
  END IF;
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_go_link_destination('legacy-code-1')) THEN
    RAISE EXCEPTION 'unpublished legacy website link resolved';
  END IF;
  BEGIN
    PERFORM becomuna_auth.create_managed_go_link('f3400000-0000-4000-8000-000000000032','fixture-managed-3','f3400000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000092','legacy-code-1','Legacy collision','f3400000-0000-4000-8000-000000000070',NULL,now(),NULL);
    RAISE EXCEPTION 'legacy code collision accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  IF EXISTS(SELECT 1 FROM becomuna_auth.ws06_resolve_go_link('fixture-site-1')) THEN
    RAISE EXCEPTION 'legacy resolver accepted nonwebsite link';
  END IF;
  BEGIN
    PERFORM becomuna_auth.create_managed_go_link('f3400000-0000-4000-8000-000000000032','fixture-managed-3','f3400000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000081','foreign-target','Foreign hall','f3400000-0000-4000-8000-000000000071',NULL,now(),NULL);
    RAISE EXCEPTION 'foreign destination accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM becomuna_auth.transition_managed_go_link('f3400000-0000-4000-8000-000000000032','fixture-managed-3','f3400000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000080','pause');
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_go_link_destination('fixture-site-1')) THEN
    RAISE EXCEPTION 'paused link resolved';
  END IF;
  PERFORM becomuna_auth.transition_managed_go_link('f3400000-0000-4000-8000-000000000032','fixture-managed-3','f3400000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000080','resume');
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.resolve_managed_go_link('fixture-site-1')) THEN
    RAISE EXCEPTION 'resumed link failed';
  END IF;
  PERFORM becomuna_auth.create_managed_go_link('f3400000-0000-4000-8000-000000000032','fixture-managed-3','f3400000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000082','future-site','Scheduled hall','f3400000-0000-4000-8000-000000000070',NULL,now()+interval '1 day',NULL);
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_managed_go_link('future-site')) THEN
    RAISE EXCEPTION 'scheduled link resolved early';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.list_managed_go_links('f3400000-0000-4000-8000-000000000032','fixture-managed-3','f3400000-0000-4000-8000-000000000001',50,NULL,'scheduled') l WHERE l.state='scheduled')<>1 THEN
    RAISE EXCEPTION 'scheduled link discovery failed';
  END IF;
  PERFORM becomuna_auth.transition_managed_go_link('f3400000-0000-4000-8000-000000000032','fixture-managed-3','f3400000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000080','revoke');
  PERFORM becomuna_auth.transition_managed_go_link('f3400000-0000-4000-8000-000000000032','fixture-managed-3','f3400000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000080','revoke');
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_managed_go_link('fixture-site-1')) THEN
    RAISE EXCEPTION 'revoked link resolved';
  END IF;
  BEGIN
    PERFORM becomuna_auth.transition_managed_go_link('f3400000-0000-4000-8000-000000000032','fixture-managed-3','f3400000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000080','resume');
    RAISE EXCEPTION 'revoked link resumed';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
SELECT set_config('becomuna.actor_person_id','f3400000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  BEGIN
    PERFORM becomuna_auth.create_managed_go_link('f3400000-0000-4000-8000-000000000036','fixture-managed-4','f3400000-0000-4000-8000-000000000002','f3400000-0000-4000-8000-000000000083','fixture-site-1','Duplicate code','f3400000-0000-4000-8000-000000000071',NULL,now(),NULL);
    RAISE EXCEPTION 'revoked global code reused';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  PERFORM becomuna_auth.create_managed_go_link('f3400000-0000-4000-8000-000000000036','fixture-managed-4','f3400000-0000-4000-8000-000000000002','f3400000-0000-4000-8000-000000000084','fixture-class-1','Local class',NULL,'f3400000-0000-4000-8000-000000000056',now(),NULL);
  IF (SELECT count(*) FROM becomuna_auth.resolve_managed_go_link('fixture-class-1') r WHERE r.class_id='f3400000-0000-4000-8000-000000000056' AND r.kind='class')<>1 THEN
    RAISE EXCEPTION 'Class link did not resolve';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.resolve_go_link_destination('fixture-class-1') r
    WHERE r.kind='class' AND r.class_id='f3400000-0000-4000-8000-000000000056'
      AND r.site_id IS NULL AND r.website_id IS NULL AND r.destination IS NULL) THEN
    RAISE EXCEPTION 'unified Class destination projection failed';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.list_managed_go_links('f3400000-0000-4000-8000-000000000036','fixture-managed-4','f3400000-0000-4000-8000-000000000002',50,NULL,NULL))<>1 THEN
    RAISE EXCEPTION 'owner listing leaked foreign links';
  END IF;
  -- Exercise the actual typed Class destination through its full lifecycle.
  PERFORM becomuna_auth.transition_managed_go_link('f3400000-0000-4000-8000-000000000036','fixture-managed-4','f3400000-0000-4000-8000-000000000002','f3400000-0000-4000-8000-000000000084','pause');
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_go_link_destination('fixture-class-1')) THEN
    RAISE EXCEPTION 'paused Class link resolved';
  END IF;
  PERFORM becomuna_auth.transition_managed_go_link('f3400000-0000-4000-8000-000000000036','fixture-managed-4','f3400000-0000-4000-8000-000000000002','f3400000-0000-4000-8000-000000000084','resume');
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.resolve_go_link_destination('fixture-class-1') r
    WHERE r.kind='class' AND r.class_id='f3400000-0000-4000-8000-000000000056') THEN
    RAISE EXCEPTION 'resumed Class link lost its destination';
  END IF;
  PERFORM becomuna_auth.create_managed_go_link('f3400000-0000-4000-8000-000000000036','fixture-managed-4','f3400000-0000-4000-8000-000000000002','f3400000-0000-4000-8000-000000000085','fixture-class-future','Future class',NULL,'f3400000-0000-4000-8000-000000000056',now()+interval '1 hour',now()+interval '2 hours');
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_go_link_destination('fixture-class-future')) THEN
    RAISE EXCEPTION 'scheduled Class link resolved early';
  END IF;
  PERFORM becomuna_auth.create_managed_go_link('f3400000-0000-4000-8000-000000000036','fixture-managed-4','f3400000-0000-4000-8000-000000000002','f3400000-0000-4000-8000-000000000086','fixture-class-revoked','Revoked class',NULL,'f3400000-0000-4000-8000-000000000056',now(),NULL);
  PERFORM becomuna_auth.transition_managed_go_link('f3400000-0000-4000-8000-000000000036','fixture-managed-4','f3400000-0000-4000-8000-000000000002','f3400000-0000-4000-8000-000000000086','revoke');
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_go_link_destination('fixture-class-revoked')) THEN
    RAISE EXCEPTION 'revoked Class link resolved';
  END IF;
END $$;
SELECT set_config('becomuna.actor_person_id','f3400000-0000-4000-8000-000000000003',true);
DO $$
BEGIN
  BEGIN
    PERFORM becomuna_auth.create_managed_go_link('f3400000-0000-4000-8000-000000000032','fixture-managed-3','f3400000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000087','fixture-class-foreign','Foreign class',NULL,'f3400000-0000-4000-8000-000000000056',now(),NULL);
    RAISE EXCEPTION 'foreign Class target accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.transition_managed_go_link('f3400000-0000-4000-8000-000000000032','fixture-managed-3','f3400000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000084','pause');
    RAISE EXCEPTION 'foreign Class link transition accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
-- Simulate elapsed time in the isolated fixture, not a public command or production write.
UPDATE website_go_links SET starts_at=now()-interval '2 hours',expires_at=now()-interval '1 hour'
  WHERE id='f3400000-0000-4000-8000-000000000085';
SET LOCAL ROLE becomuna_app;
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_go_link_destination('fixture-class-future')) THEN
    RAISE EXCEPTION 'expired Class link resolved';
  END IF;
END $$;
RESET ROLE;
UPDATE classes SET state='cancelled' WHERE id='f3400000-0000-4000-8000-000000000056';
SET LOCAL ROLE becomuna_app;
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM becomuna_auth.resolve_managed_go_link('fixture-class-1')) THEN
    RAISE EXCEPTION 'cancelled Class resolved';
  END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM audit_events WHERE object_id='f3400000-0000-4000-8000-000000000080' AND action='go_link.created')<>1
    OR (SELECT count(*) FROM audit_events WHERE object_id='f3400000-0000-4000-8000-000000000080' AND action='go_link.revoke')<>1 THEN
    RAISE EXCEPTION 'link audit replay mismatch';
  END IF;
END $$;
ROLLBACK;
SELECT 'Managed Go Link lifecycle and scoped targets passed' AS evidence;
