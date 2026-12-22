-- Resource grant and launch restricted-command regression. Fixtures only are owner writes.
-- No external provider or production credentials. Roll back this isolated scenario.
BEGIN;
INSERT INTO organizations(id,name,status) VALUES
  ('f3200000-0000-4000-8000-000000000001','Resource owner','active'),
  ('f3200000-0000-4000-8000-000000000002','Local consumer','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f3200000-0000-4000-8000-000000000003','Resource','Owner','active'),
  ('f3200000-0000-4000-8000-000000000004','Local','Owner','active'),
  ('f3200000-0000-4000-8000-000000000005','Unrelated','Learner','active');
INSERT INTO entity_refs(id,organization_id,kind) VALUES
  ('f3200000-0000-4000-8000-000000000006','f3200000-0000-4000-8000-000000000001','organization'),
  ('f3200000-0000-4000-8000-000000000007','f3200000-0000-4000-8000-000000000002','organization');
INSERT INTO roles(id,code,name) VALUES
  ('f3200000-0000-4000-8000-000000000008','fixture_resource_manager','Resource manager fixture');
INSERT INTO permissions(id,code) VALUES
  ('f3200000-0000-4000-8000-000000000009','manage_organization') ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id)
  SELECT 'f3200000-0000-4000-8000-000000000010','f3200000-0000-4000-8000-000000000008',id FROM permissions WHERE code='manage_organization';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  ('f3200000-0000-4000-8000-000000000011','f3200000-0000-4000-8000-000000000003','f3200000-0000-4000-8000-000000000008','f3200000-0000-4000-8000-000000000006',now()-interval '1 day'),
  ('f3200000-0000-4000-8000-000000000012','f3200000-0000-4000-8000-000000000004','f3200000-0000-4000-8000-000000000008','f3200000-0000-4000-8000-000000000007',now()-interval '1 day');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES
  ('f3200000-0000-4000-8000-000000000013','f3200000-0000-4000-8000-000000000001','Owner operation','community_learning','active'),
  ('f3200000-0000-4000-8000-000000000014','f3200000-0000-4000-8000-000000000002','Local operation','community_learning','active');
INSERT INTO calendars(id,operation_id,name,timezone) VALUES
  ('f3200000-0000-4000-8000-000000000015','f3200000-0000-4000-8000-000000000013','Owner calendar','UTC'),
  ('f3200000-0000-4000-8000-000000000016','f3200000-0000-4000-8000-000000000014','Local calendar','UTC');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
  ('f3200000-0000-4000-8000-000000000017','f3200000-0000-4000-8000-000000000015','National meeting','meeting',now()+interval '1 day',now()+interval '25 hours','scheduled'),
  ('f3200000-0000-4000-8000-000000000018','f3200000-0000-4000-8000-000000000016','Local session','instruction',now()-interval '10 minutes',now()+interval '1 hour','scheduled'),
  ('f3200000-0000-4000-8000-000000000019','f3200000-0000-4000-8000-000000000016','Other local session','instruction',now()+interval '2 days',now()+interval '49 hours','scheduled');

-- Establish the consumer's own noncredit Class and a currently running time window.
INSERT INTO programs(id,publisher_id,title,status) VALUES
  ('f3200000-0000-4000-8000-000000000050','f3200000-0000-4000-8000-000000000002','Local learning program','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state,published_at) VALUES
  ('f3200000-0000-4000-8000-000000000051','f3200000-0000-4000-8000-000000000050',1,'Local program','{}','published',now()-interval '1 day');
INSERT INTO offerings(id,program_id,title,status) VALUES
  ('f3200000-0000-4000-8000-000000000052','f3200000-0000-4000-8000-000000000050','Local workshop','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state,published_at) VALUES
  ('f3200000-0000-4000-8000-000000000053','f3200000-0000-4000-8000-000000000052','f3200000-0000-4000-8000-000000000051',1,'{}','published',now()-interval '1 day');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at,ends_at) VALUES
  ('f3200000-0000-4000-8000-000000000054','f3200000-0000-4000-8000-000000000014','f3200000-0000-4000-8000-000000000053','Local delivery','active',now()-interval '1 day',now()+interval '1 day');
INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id) VALUES
  ('f3200000-0000-4000-8000-000000000055','f3200000-0000-4000-8000-000000000014','f3200000-0000-4000-8000-000000000002','program',now()-interval '1 day','approved','f3200000-0000-4000-8000-000000000054');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at) VALUES
  ('f3200000-0000-4000-8000-000000000056','f3200000-0000-4000-8000-000000000054','Local Class','active','online_live',now()-interval '1 day',now()+interval '1 day');
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name) VALUES
  ('f3200000-0000-4000-8000-000000000057','f3200000-0000-4000-8000-000000000005','f3200000-0000-4000-8000-000000000014','Local learner');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES
  ('f3200000-0000-4000-8000-000000000058','f3200000-0000-4000-8000-000000000005','f3200000-0000-4000-8000-000000000054','active',now()-interval '1 day');
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES
  ('f3200000-0000-4000-8000-000000000059','f3200000-0000-4000-8000-000000000056','f3200000-0000-4000-8000-000000000058','f3200000-0000-4000-8000-000000000005','active','noncredit',now()-interval '1 day','f3200000-0000-4000-8000-000000000054','f3200000-0000-4000-8000-000000000014');
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES
  ('f3200000-0000-4000-8000-000000000060','f3200000-0000-4000-8000-000000000056','online_live','f3200000-0000-4000-8000-000000000018','scheduled');

INSERT INTO accounts(id,status) VALUES ('f3200000-0000-4000-8000-000000000030','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  VALUES ('f3200000-0000-4000-8000-000000000031','f3200000-0000-4000-8000-000000000030','f3200000-0000-4000-8000-000000000003','self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES ('f3200000-0000-4000-8000-000000000032','f3200000-0000-4000-8000-000000000030','fixture-resource-3',now()+interval '1 hour','f3200000-0000-4000-8000-000000000003','f3200000-0000-4000-8000-000000000031',now()-interval '1 minute',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES ('f3200000-0000-4000-8000-000000000033','f3200000-0000-4000-8000-000000000032','f3200000-0000-4000-8000-000000000030','f3200000-0000-4000-8000-000000000003','f3200000-0000-4000-8000-000000000031','self','self',now()-interval '1 minute');
INSERT INTO accounts(id,status) VALUES ('f3200000-0000-4000-8000-000000000034','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  VALUES ('f3200000-0000-4000-8000-000000000035','f3200000-0000-4000-8000-000000000034','f3200000-0000-4000-8000-000000000004','self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES ('f3200000-0000-4000-8000-000000000036','f3200000-0000-4000-8000-000000000034','fixture-resource-4',now()+interval '1 hour','f3200000-0000-4000-8000-000000000004','f3200000-0000-4000-8000-000000000035',now()-interval '1 minute',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES ('f3200000-0000-4000-8000-000000000037','f3200000-0000-4000-8000-000000000036','f3200000-0000-4000-8000-000000000034','f3200000-0000-4000-8000-000000000004','f3200000-0000-4000-8000-000000000035','self','self',now()-interval '1 minute');
INSERT INTO accounts(id,status) VALUES ('f3200000-0000-4000-8000-000000000038','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  VALUES ('f3200000-0000-4000-8000-000000000039','f3200000-0000-4000-8000-000000000038','f3200000-0000-4000-8000-000000000005','self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES ('f3200000-0000-4000-8000-000000000040','f3200000-0000-4000-8000-000000000038','fixture-resource-5',now()+interval '1 hour','f3200000-0000-4000-8000-000000000005','f3200000-0000-4000-8000-000000000039',now()-interval '1 minute',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES ('f3200000-0000-4000-8000-000000000041','f3200000-0000-4000-8000-000000000040','f3200000-0000-4000-8000-000000000038','f3200000-0000-4000-8000-000000000005','f3200000-0000-4000-8000-000000000039','self','self',now()-interval '1 minute');

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000003',true);
DO $$
DECLARE
  owner_id uuid := 'f3200000-0000-4000-8000-000000000001';
  resource_id uuid := 'f3200000-0000-4000-8000-000000000020';
  v_version_id uuid := 'f3200000-0000-4000-8000-000000000021';
  meeting_id uuid := 'f3200000-0000-4000-8000-000000000022';
  envelope text := 'v1.' || repeat('a',64);
BEGIN
  BEGIN
    PERFORM becomuna_auth.register_external_resource('f3200000-0000-4000-8000-000000000032','wrong-digest',owner_id,resource_id,v_version_id,
      'zoom','meeting','zoom.us:12345678901','https://zoom.us/j/12345678901',envelope,'recognized',repeat('b',64));
    RAISE EXCEPTION 'actor context alone accepted for resource registration';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM becomuna_auth.register_external_resource('f3200000-0000-4000-8000-000000000032','fixture-resource-3',owner_id,resource_id,v_version_id,
    'zoom','meeting','zoom.us:12345678901','https://zoom.us/j/12345678901','v1.' || repeat('c',64),'recognized',repeat('b',64));
  PERFORM becomuna_auth.register_external_resource('f3200000-0000-4000-8000-000000000032','fixture-resource-3',owner_id,resource_id,v_version_id,
    'zoom','meeting','zoom.us:12345678901','https://zoom.us/j/12345678901',envelope,'recognized',repeat('b',64));
  BEGIN
    PERFORM becomuna_auth.register_external_resource('f3200000-0000-4000-8000-000000000032','fixture-resource-3',owner_id,resource_id,v_version_id,
      'zoom','meeting','zoom.us:12345678901','https://zoom.us/j/12345678901',envelope,'recognized',repeat('d',64));
    RAISE EXCEPTION 'changed protected access accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  IF (SELECT count(*) FROM becomuna_auth.read_external_resource('f3200000-0000-4000-8000-000000000032','fixture-resource-3',owner_id,resource_id) r
      WHERE r.version_id=v_version_id AND r.access_kind='unknown'
        AND r.resolution_state='recognized' AND NOT (to_jsonb(r) ? 'access_envelope') AND NOT (to_jsonb(r) ? 'access_fingerprint'))<>1 THEN
    RAISE EXCEPTION 'safe resource projection missing';
  END IF;
  BEGIN
    PERFORM becomuna_auth.register_external_resource('f3200000-0000-4000-8000-000000000032','fixture-resource-3',owner_id,resource_id,v_version_id,
      'zoom','meeting','zoom.us:12345678901','https://zoom.us/j/12345678902',envelope,'recognized',repeat('b',64));
    RAISE EXCEPTION 'changed resource replay accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.read_external_resource('f3200000-0000-4000-8000-000000000036','fixture-resource-4',owner_id,resource_id);
    RAISE EXCEPTION 'mismatched authenticated actor accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM becomuna_auth.register_virtual_meeting('f3200000-0000-4000-8000-000000000032','fixture-resource-3',owner_id,resource_id,meeting_id);
  PERFORM becomuna_auth.register_virtual_meeting('f3200000-0000-4000-8000-000000000032','fixture-resource-3',owner_id,resource_id,meeting_id);
  PERFORM becomuna_auth.attach_event_virtual_meeting('f3200000-0000-4000-8000-000000000032','fixture-resource-3',owner_id,'f3200000-0000-4000-8000-000000000017',meeting_id,v_version_id,'f3200000-0000-4000-8000-000000000023');
  PERFORM becomuna_auth.attach_event_virtual_meeting('f3200000-0000-4000-8000-000000000032','fixture-resource-3',owner_id,'f3200000-0000-4000-8000-000000000017',meeting_id,v_version_id,'f3200000-0000-4000-8000-000000000023');
  BEGIN
    PERFORM * FROM public.external_resource_versions;
    RAISE EXCEPTION 'restricted access material exposed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  BEGIN
    PERFORM becomuna_auth.read_external_resource('f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000001','f3200000-0000-4000-8000-000000000020');
    RAISE EXCEPTION 'unrelated actor read owner resource';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  BEGIN
    PERFORM becomuna_auth.attach_event_virtual_meeting('f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000018','f3200000-0000-4000-8000-000000000022','f3200000-0000-4000-8000-000000000021','f3200000-0000-4000-8000-000000000024');
    RAISE EXCEPTION 'cross-organization meeting attachment without grant';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- Owner issues grant via restricted command; local manager cannot grant it.
DO $$
BEGIN
  BEGIN
    PERFORM becomuna_auth.issue_external_resource_grant('f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000001','f3200000-0000-4000-8000-000000000020','f3200000-0000-4000-8000-000000000025','f3200000-0000-4000-8000-000000000002','meeting',now(),NULL);
    RAISE EXCEPTION 'consumer issued owner grant';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000003',true);
SELECT becomuna_auth.issue_external_resource_grant('f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000001','f3200000-0000-4000-8000-000000000020','f3200000-0000-4000-8000-000000000025','f3200000-0000-4000-8000-000000000002','meeting',now(),NULL);
SELECT becomuna_auth.issue_external_resource_grant('f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000001','f3200000-0000-4000-8000-000000000020','f3200000-0000-4000-8000-000000000025','f3200000-0000-4000-8000-000000000002','meeting',now(),NULL);
DO $$
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.list_external_resource_grants('f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000001','issued',50,NULL) g
    WHERE g.state='active' AND g.meeting_id='f3200000-0000-4000-8000-000000000022')<>1 THEN
    RAISE EXCEPTION 'owner grant discovery missing';
  END IF;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.list_external_resource_grants('f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000002','received',50,NULL) g
    WHERE g.state='active' AND g.meeting_id='f3200000-0000-4000-8000-000000000022'
      AND g.version_id='f3200000-0000-4000-8000-000000000021'
      AND NOT (to_jsonb(g) ? 'access_envelope') AND NOT (to_jsonb(g) ? 'access_fingerprint'))<>1 THEN
    RAISE EXCEPTION 'recipient grant discovery missing or exposes restricted material';
  END IF;
END $$;
SELECT becomuna_auth.attach_event_virtual_meeting('f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000018','f3200000-0000-4000-8000-000000000022','f3200000-0000-4000-8000-000000000021','f3200000-0000-4000-8000-000000000024','f3200000-0000-4000-8000-000000000025');
-- Organization management alone is not instructional launch authority.
DO $$
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_class_session_meeting_launch('f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000060','f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL);
    RAISE EXCEPTION 'unassigned local manager launched meeting';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.authorize_class_session_meeting_launch('f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000060','f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL) x
    WHERE x.association_id='f3200000-0000-4000-8000-000000000024' AND x.meeting_id='f3200000-0000-4000-8000-000000000022'
      AND x.owner_id='f3200000-0000-4000-8000-000000000001' AND x.version_id='f3200000-0000-4000-8000-000000000021'
      AND x.access_envelope='v1.' || repeat('c',64))<>1 THEN
    RAISE EXCEPTION 'active enrolled learner could not launch granted meeting';
  END IF;
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_class_session_meeting_launch('f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000060','f3200000-0000-4000-8000-000000000001','f3200000-0000-4000-8000-000000000013',NULL);
    RAISE EXCEPTION 'wrong organization or operation accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000003',true);
SELECT becomuna_auth.revoke_external_resource_grant('f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000001','f3200000-0000-4000-8000-000000000020','f3200000-0000-4000-8000-000000000025');
SELECT becomuna_auth.revoke_external_resource_grant('f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000001','f3200000-0000-4000-8000-000000000020','f3200000-0000-4000-8000-000000000025');
DO $$
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.list_external_resource_grants('f3200000-0000-4000-8000-000000000032','fixture-resource-3','f3200000-0000-4000-8000-000000000001','issued',50,NULL) g
    WHERE g.state='revoked' AND g.revoked_at IS NOT NULL)<>1 THEN
    RAISE EXCEPTION 'owner revocation history missing';
  END IF;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM becomuna_auth.list_external_resource_grants('f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000002','received',50,NULL)) THEN
    RAISE EXCEPTION 'revoked grant visible to recipient';
  END IF;
  BEGIN
    PERFORM becomuna_auth.attach_event_virtual_meeting('f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000019','f3200000-0000-4000-8000-000000000022','f3200000-0000-4000-8000-000000000021','f3200000-0000-4000-8000-000000000026','f3200000-0000-4000-8000-000000000025');
    RAISE EXCEPTION 'revoked grant accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.authorize_class_session_meeting_launch('f3200000-0000-4000-8000-000000000040','fixture-resource-5','f3200000-0000-4000-8000-000000000060','f3200000-0000-4000-8000-000000000002','f3200000-0000-4000-8000-000000000014',NULL);
    RAISE EXCEPTION 'revoked grant allowed an already associated meeting launch';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM external_resource_versions WHERE resource_id='f3200000-0000-4000-8000-000000000020')<>1
     OR (SELECT count(*) FROM virtual_meetings WHERE resource_id='f3200000-0000-4000-8000-000000000020')<>1
     OR (SELECT count(*) FROM event_virtual_meetings WHERE meeting_id='f3200000-0000-4000-8000-000000000022'
          AND resource_version_id='f3200000-0000-4000-8000-000000000021')<>2
     OR (SELECT count(*) FROM external_resource_grants WHERE id='f3200000-0000-4000-8000-000000000025' AND revoked_at IS NOT NULL AND revoked_by='f3200000-0000-4000-8000-000000000003')<>1
     OR (SELECT count(*) FROM audit_events WHERE object_id='f3200000-0000-4000-8000-000000000025' AND action='resource.grant.issued')<>1
     OR (SELECT count(*) FROM audit_events WHERE object_id='f3200000-0000-4000-8000-000000000025' AND action='resource.grant.revoked')<>1
     OR (SELECT count(*) FROM audit_events WHERE object_id='f3200000-0000-4000-8000-000000000060' AND action='meeting.launch.authorized' AND actor_id='f3200000-0000-4000-8000-000000000005')<>1
     OR EXISTS(SELECT 1 FROM event_virtual_meetings WHERE id='f3200000-0000-4000-8000-000000000026')
     OR (SELECT count(*) FROM audit_events WHERE object_id='f3200000-0000-4000-8000-000000000020' AND action='resource.registered' AND auth_session_id='f3200000-0000-4000-8000-000000000032')<>1 THEN
    RAISE EXCEPTION 'persisted resource, meeting, association or replay evidence mismatch';
  END IF;
END $$;
-- Native media (0132) executes after the installed resource assertions.
\ir native_meeting_join.sql
\ir organization_event_video.sql
\ir native_media_enforcement.sql
\ir organization_event_meeting_participation.sql
\ir native_media_usage.sql
\ir appointment_video.sql
\ir native_meeting_recording.sql
ROLLBACK;
SELECT 'Resource grant lifecycle and Class Session launch scenarios passed' AS evidence;
