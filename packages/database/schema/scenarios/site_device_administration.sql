-- Site device administration (migration 0133). Fixtures are owner writes;
-- every command runs as becomuna_app. Rolls back.
BEGIN;
INSERT INTO organizations(id,name,status) VALUES
  ('f3300000-0000-4000-8000-000000000001','Device organization','active'),
  ('f3300000-0000-4000-8000-000000000002','Other organization','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f3300000-0000-4000-8000-000000000003','Site','Leader','active'),
  ('f3300000-0000-4000-8000-000000000004','Org','Administrator','active'),
  ('f3300000-0000-4000-8000-000000000005','Unrelated','Teacher','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES
  ('f3300000-0000-4000-8000-000000000010','f3300000-0000-4000-8000-000000000001','Device operation','community_learning','active');
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
  ('f3300000-0000-4000-8000-000000000011','Led campus','physical','UTC','active','f3300000-0000-4000-8000-000000000001'),
  ('f3300000-0000-4000-8000-000000000012','Other campus','physical','UTC','active','f3300000-0000-4000-8000-000000000001');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
  ('f3300000-0000-4000-8000-000000000013','f3300000-0000-4000-8000-000000000010','f3300000-0000-4000-8000-000000000011',now()-interval '1 day'),
  ('f3300000-0000-4000-8000-000000000014','f3300000-0000-4000-8000-000000000010','f3300000-0000-4000-8000-000000000012',now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,kind) VALUES
  ('f3300000-0000-4000-8000-000000000015','f3300000-0000-4000-8000-000000000001','organization');
INSERT INTO entity_refs(id,site_id,kind) VALUES
  ('f3300000-0000-4000-8000-000000000016','f3300000-0000-4000-8000-000000000011','site'),
  ('f3300000-0000-4000-8000-000000000017','f3300000-0000-4000-8000-000000000012','site');
INSERT INTO entity_refs(id,operation_id,kind) VALUES
  ('f3300000-0000-4000-8000-000000000018','f3300000-0000-4000-8000-000000000010','operation');
-- The canonical roles; 0133 gives both manage_devices.
SELECT becomuna_auth.ensure_role('site_leader','Site leader');
SELECT becomuna_auth.ensure_role('organization_administrator','Organization administrator');
INSERT INTO public.role_permissions(id,role_id,permission_id)
SELECT gen_random_uuid(),r.id,p.id FROM roles r JOIN permissions p ON p.code='manage_devices'
WHERE r.code IN ('site_leader','organization_administrator')
  AND NOT EXISTS(SELECT 1 FROM role_permissions x WHERE x.role_id=r.id AND x.permission_id=p.id);
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
SELECT 'f3300000-0000-4000-8000-000000000019','f3300000-0000-4000-8000-000000000003',id,'f3300000-0000-4000-8000-000000000016',now()-interval '1 day'
FROM roles WHERE code='site_leader';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
SELECT 'f3300000-0000-4000-8000-000000000020','f3300000-0000-4000-8000-000000000004',id,'f3300000-0000-4000-8000-000000000015',now()-interval '1 day'
FROM roles WHERE code='organization_administrator';

DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT * FROM (VALUES
    ('f3300000-0000-4000-8000-000000000003'::uuid,'31','fixture-device-3'),
    ('f3300000-0000-4000-8000-000000000004'::uuid,'41','fixture-device-4'),
    ('f3300000-0000-4000-8000-000000000005'::uuid,'51','fixture-device-5')) v(person,n,digest)
  LOOP
    INSERT INTO accounts(id,status) VALUES (('f3300000-0000-4000-8000-0000000000'||p.n)::uuid,'active');
    INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
      VALUES (('f3300000-0000-4000-8000-0000000001'||p.n)::uuid,('f3300000-0000-4000-8000-0000000000'||p.n)::uuid,p.person,'self',now()-interval '1 hour');
    INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
      VALUES (('f3300000-0000-4000-8000-0000000002'||p.n)::uuid,('f3300000-0000-4000-8000-0000000000'||p.n)::uuid,p.digest,now()+interval '1 hour',p.person,
        ('f3300000-0000-4000-8000-0000000001'||p.n)::uuid,now()-interval '1 minute',now(),'password');
    INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
      VALUES (('f3300000-0000-4000-8000-0000000003'||p.n)::uuid,('f3300000-0000-4000-8000-0000000002'||p.n)::uuid,('f3300000-0000-4000-8000-0000000000'||p.n)::uuid,
        p.person,('f3300000-0000-4000-8000-0000000001'||p.n)::uuid,'self','self',now()-interval '1 minute');
  END LOOP;
END $$;

SET LOCAL ROLE becomuna_app;
-- The site leader registers, lists and sets policy for the site it leads.
SELECT set_config('becomuna.actor_person_id','f3300000-0000-4000-8000-000000000003',true);
DO $$
DECLARE
  s uuid:='f3300000-0000-4000-8000-000000000231'; d text:='fixture-device-3';
  op uuid:='f3300000-0000-4000-8000-000000000010'; org uuid:='f3300000-0000-4000-8000-000000000001';
  led uuid:='f3300000-0000-4000-8000-000000000011'; other uuid:='f3300000-0000-4000-8000-000000000012';
  dev uuid:='f3300000-0000-4000-8000-000000000060';
BEGIN
  IF becomuna_auth.instruction_register_device(s,d,dev,led,op,org,repeat('a',64),'Room 4 display','display',true)<>dev
    OR becomuna_auth.instruction_register_device(s,d,dev,led,op,org,repeat('a',64),'Room 4 display','display',true)<>dev THEN
    RAISE EXCEPTION 'registration is not idempotent';
  END IF;
  BEGIN
    PERFORM becomuna_auth.instruction_register_device(s,d,dev,led,op,org,repeat('b',64),'Room 4 display','display',true);
    RAISE EXCEPTION 'changed device key accepted as a replay';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.instruction_register_device(s,d,'f3300000-0000-4000-8000-000000000061',other,op,org,repeat('c',64),'Elsewhere','display',true);
    RAISE EXCEPTION 'site leader registered a device at another site';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM * FROM becomuna_auth.list_site_devices(s,d,other,op,org);
    RAISE EXCEPTION 'site leader listed another site';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF (SELECT count(*) FROM becomuna_auth.list_site_devices(s,d,led,op,org) x
      WHERE x.device_id=dev AND x.state='active' AND x.managed AND x.open_connections=0)<>1 THEN
    RAISE EXCEPTION 'device list mismatch';
  END IF;
  IF EXISTS(SELECT 1 FROM becomuna_auth.read_site_device_policy(s,d,led,op,org)) THEN
    RAISE EXCEPTION 'a site without a policy reported one';
  END IF;
  IF becomuna_auth.set_site_device_policy(s,d,'f3300000-0000-4000-8000-000000000070',led,op,org,0,false,true,30,'["display","tablet"]')<>1
    OR becomuna_auth.set_site_device_policy(s,d,'f3300000-0000-4000-8000-000000000070',led,op,org,0,false,true,30,'["display","tablet"]')<>1 THEN
    RAISE EXCEPTION 'first policy revision is not idempotent';
  END IF;
  BEGIN
    PERFORM becomuna_auth.set_site_device_policy(s,d,'f3300000-0000-4000-8000-000000000071',led,op,org,0,false,true,30,'["display"]');
    RAISE EXCEPTION 'stale policy revision accepted';
  EXCEPTION WHEN serialization_failure THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.set_site_device_policy(s,d,'f3300000-0000-4000-8000-000000000071',led,op,org,1,false,true,30,'["display","display"]');
    RAISE EXCEPTION 'duplicate categories accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.set_site_device_policy(s,d,'f3300000-0000-4000-8000-000000000071',led,op,org,1,false,true,0,'["display"]');
    RAISE EXCEPTION 'zero idle timeout accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF becomuna_auth.set_site_device_policy(s,d,'f3300000-0000-4000-8000-000000000071',led,op,org,1,true,false,15,'["display"]')<>2 THEN
    RAISE EXCEPTION 'second policy revision mismatch';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.read_site_device_policy(s,d,led,op,org) x
      WHERE x.policy_id='f3300000-0000-4000-8000-000000000071' AND x.revision=2 AND x.shared_device_required
        AND NOT x.managed_assessments_required AND x.idle_timeout_minutes=15
        AND x.allowed_categories='["display"]' AND x.approved_by='f3300000-0000-4000-8000-000000000003')<>1 THEN
    RAISE EXCEPTION 'current policy readback mismatch';
  END IF;
  -- Suspension and reactivation, then retirement is final.
  IF becomuna_auth.set_site_device_state(s,d,dev,led,op,org,'suspended')<>'suspended'
    OR becomuna_auth.set_site_device_state(s,d,dev,led,op,org,'suspended')<>'suspended'
    OR becomuna_auth.set_site_device_state(s,d,dev,led,op,org,'active')<>'active' THEN
    RAISE EXCEPTION 'suspension round trip failed';
  END IF;
  BEGIN
    PERFORM becomuna_auth.set_site_device_state(s,d,dev,led,op,org,'lost');
    RAISE EXCEPTION 'unknown device state accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;

-- The organization administrator manages every site; the unrelated teacher none.
SELECT set_config('becomuna.actor_person_id','f3300000-0000-4000-8000-000000000004',true);
DO $$
DECLARE
  s uuid:='f3300000-0000-4000-8000-000000000241'; d text:='fixture-device-4';
  op uuid:='f3300000-0000-4000-8000-000000000010'; org uuid:='f3300000-0000-4000-8000-000000000001';
BEGIN
  PERFORM becomuna_auth.instruction_register_device(s,d,'f3300000-0000-4000-8000-000000000062',
    'f3300000-0000-4000-8000-000000000012',op,org,repeat('d',64),'Cart tablet 1','tablet',false);
  IF becomuna_auth.set_site_device_state(s,d,'f3300000-0000-4000-8000-000000000060',
      'f3300000-0000-4000-8000-000000000011',op,org,'retired')<>'retired' THEN
    RAISE EXCEPTION 'administrator could not retire a device';
  END IF;
  BEGIN
    PERFORM becomuna_auth.set_site_device_state(s,d,'f3300000-0000-4000-8000-000000000060',
      'f3300000-0000-4000-8000-000000000011',op,org,'active');
    RAISE EXCEPTION 'retired device reactivated';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  -- A device id is only addressed at its own site.
  BEGIN
    PERFORM becomuna_auth.set_site_device_state(s,d,'f3300000-0000-4000-8000-000000000062',
      'f3300000-0000-4000-8000-000000000011',op,org,'suspended');
    RAISE EXCEPTION 'device addressed through another site';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM * FROM becomuna_auth.list_site_devices(s,d,'f3300000-0000-4000-8000-000000000011',op,
      'f3300000-0000-4000-8000-000000000002');
    RAISE EXCEPTION 'wrong organization accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  -- Pairing requires the device key: a known id with a wrong key is refused
  -- before any run is consulted.
  BEGIN
    PERFORM becomuna_auth.instruction_pair_registered_device(s,d,gen_random_uuid(),gen_random_uuid(),
      gen_random_uuid(),gen_random_uuid(),'f3300000-0000-4000-8000-000000000062',repeat('e',64),repeat('0',64));
    RAISE EXCEPTION 'device paired without its key';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT set_config('becomuna.actor_person_id','f3300000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.list_site_devices('f3300000-0000-4000-8000-000000000251','fixture-device-5',
      'f3300000-0000-4000-8000-000000000011','f3300000-0000-4000-8000-000000000010','f3300000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'unrelated teacher listed site devices';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM 1 FROM public.site_device_registrations;
    RAISE EXCEPTION 'device storage directly readable';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM audit_events WHERE action='device.registered')<>2
    OR (SELECT count(*) FROM audit_events WHERE action='device.state.changed'
        AND object_id='f3300000-0000-4000-8000-000000000060')<>3
    OR (SELECT count(*) FROM audit_events WHERE action='device.policy.revised')<>2
    OR (SELECT valid_to FROM site_device_policies WHERE id='f3300000-0000-4000-8000-000000000070') IS NULL
    OR (SELECT state FROM site_device_registrations WHERE id='f3300000-0000-4000-8000-000000000060')<>'retired' THEN
    RAISE EXCEPTION 'device administration evidence mismatch';
  END IF;
END $$;
ROLLBACK;
SELECT 'Site device administration scenario passed' AS evidence;
