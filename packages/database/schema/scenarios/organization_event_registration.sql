-- 0186: a signed-in person registers for a published public event, sees it
-- on their calendar, and cancels. Members of the operation see a members
-- event before registering. Invited events, drafts, outsiders and another
-- tenant are refused. Rolled back.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO organizations(id,name,status) VALUES
  ('f8600000-0000-4000-8000-000000000001','Registration owner','active'),
  ('f8600000-0000-4000-8000-000000000002','Registration outsider','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f8600000-0000-4000-8000-000000000011','Event','Organizer','active'),
  ('f8600000-0000-4000-8000-000000000012','Event','Member','active'),
  ('f8600000-0000-4000-8000-000000000013','Event','Guest','active'),
  ('f8600000-0000-4000-8000-000000000014','Other','Person','active');
INSERT INTO sites(id,owner_id,name,kind,timezone,status) VALUES
  ('f8600000-0000-4000-8000-000000000021','f8600000-0000-4000-8000-000000000001','Registration hall','physical','UTC','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES
  ('f8600000-0000-4000-8000-000000000022','f8600000-0000-4000-8000-000000000001','Registration operation','community_learning','active'),
  ('f8600000-0000-4000-8000-000000000023','f8600000-0000-4000-8000-000000000002','Outsider operation','community_learning','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
  (gen_random_uuid(),'f8600000-0000-4000-8000-000000000022','f8600000-0000-4000-8000-000000000021',now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,kind) VALUES
  ('f8600000-0000-4000-8000-000000000031','f8600000-0000-4000-8000-000000000001','organization'),
  ('f8600000-0000-4000-8000-000000000032','f8600000-0000-4000-8000-000000000002','organization');
INSERT INTO entity_refs(id,operation_id,kind) VALUES
  ('f8600000-0000-4000-8000-000000000033','f8600000-0000-4000-8000-000000000022','operation');
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name)
  VALUES (gen_random_uuid(),'f8600000-0000-4000-8000-000000000012','f8600000-0000-4000-8000-000000000022','Event Member');
SELECT becomuna_auth.ensure_permission('manage_organization');
INSERT INTO roles(id,code,name) VALUES
  ('f8600000-0000-4000-8000-000000000041','fixture_event_organizer','Event organizer fixture');
INSERT INTO role_permissions(id,role_id,permission_id)
  SELECT gen_random_uuid(),'f8600000-0000-4000-8000-000000000041',id FROM permissions WHERE code='manage_organization';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  ('f8600000-0000-4000-8000-000000000051','f8600000-0000-4000-8000-000000000011','f8600000-0000-4000-8000-000000000041','f8600000-0000-4000-8000-000000000031',now()-interval '1 day');
INSERT INTO calendars(id,operation_id,name,timezone,owner_person_id) VALUES
  ('f8600000-0000-4000-8000-000000000061','f8600000-0000-4000-8000-000000000022','Operation calendar','UTC',NULL);

-- Events: 71 public, 72 members, 73 invited, 74 draft public.
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
SELECT ('f8600000-0000-4000-8000-0000000000'||n)::uuid,
  'f8600000-0000-4000-8000-000000000061',
  'Event '||n,'community_event',now()+interval '2 days',now()+interval '2 days 1 hour','scheduled'
FROM generate_series(71,74) n;
INSERT INTO interest_events(id,event_id,title,purpose,visibility,publication_state,site_id)
SELECT ('f8600000-0000-4000-8000-0000000001'||n)::uuid,
  ('f8600000-0000-4000-8000-0000000000'||n)::uuid,
  'Event '||n,'community',
  CASE n WHEN 72 THEN 'members' WHEN 73 THEN 'invited' ELSE 'public' END,
  CASE n WHEN 74 THEN 'draft' ELSE 'published' END,
  'f8600000-0000-4000-8000-000000000021'
FROM generate_series(71,74) n;
INSERT INTO calendar_participants(id,event_id,person_id,role,response_state)
  VALUES ('f8600000-0000-4000-8000-000000000081','f8600000-0000-4000-8000-000000000073',
    'f8600000-0000-4000-8000-000000000013','invitee','invited');

DO $$
DECLARE n integer; account uuid; self uuid; session uuid;
BEGIN
  FOR n IN 1..4 LOOP
    account:=('f8600000-0000-4000-8000-00000000009'||n)::uuid;
    self:=('f8600000-0000-4000-8000-0000000000a'||n)::uuid;
    session:=('f8600000-0000-4000-8000-0000000000b'||n)::uuid;
    INSERT INTO accounts(id,status) VALUES (account,'active');
    INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
      VALUES (self,account,('f8600000-0000-4000-8000-00000000001'||n)::uuid,'self',now()-interval '1 hour');
    INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
      VALUES (session,account,'fixture-registration-'||n,now()+interval '1 hour',
        ('f8600000-0000-4000-8000-00000000001'||n)::uuid,self,now()-interval '1 minute',now(),'password');
    INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
      VALUES (gen_random_uuid(),session,account,('f8600000-0000-4000-8000-00000000001'||n)::uuid,self,'self','self',now()-interval '1 minute');
  END LOOP;
END $$;

CREATE FUNCTION pg_temp.refuses(p_sql text,p_state text,p_label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE observed text;
BEGIN
  BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN observed:=SQLSTATE; END;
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
CREATE FUNCTION pg_temp.act(p_person integer) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('becomuna.actor_person_id','f8600000-0000-4000-8000-00000000001'||p_person,true);
END $$;
CREATE FUNCTION pg_temp.registration(p_event text) RETURNS text LANGUAGE sql AS $$
  SELECT state FROM becomuna_auth.my_organization_event_registration(p_event::uuid)
$$;
CREATE FUNCTION pg_temp.register(p_person integer,p_event text) RETURNS text LANGUAGE sql AS $$
  SELECT format(
    'SELECT state FROM becomuna_auth.register_organization_event(%L,%L,%L)',
    'f8600000-0000-4000-8000-0000000000b'||p_person,
    'fixture-registration-'||p_person,
    p_event)
$$;

SET LOCAL ROLE becomuna_app;
SELECT pg_temp.act(3);
SELECT pg_temp.expect(pg_temp.registration('f8600000-0000-4000-8000-000000000171'),'none','guest starts unregistered');
DO $$ BEGIN EXECUTE pg_temp.register(3,'f8600000-0000-4000-8000-000000000171'); END $$;
SELECT pg_temp.expect(pg_temp.registration('f8600000-0000-4000-8000-000000000171'),'registered','guest registered');
DO $$ BEGIN EXECUTE pg_temp.register(3,'f8600000-0000-4000-8000-000000000171'); END $$;
SELECT pg_temp.expect(pg_temp.registration('f8600000-0000-4000-8000-000000000171'),'registered','repeat registration');
SELECT pg_temp.expect(
  (SELECT count(*)::text FROM becomuna_auth.my_calendar_range(now(), now()+interval '7 days', 50)
    WHERE source_id='f8600000-0000-4000-8000-000000000171'),
  '1','registered event is on the calendar');
SELECT pg_temp.refuses(pg_temp.register(3,'f8600000-0000-4000-8000-000000000173'),'23514','guest cannot register for an invited event');
SELECT pg_temp.refuses(
  $$SELECT becomuna_auth.my_organization_event_registration('f8600000-0000-4000-8000-000000000174')$$,
  '42501','draft event is not found');
SELECT pg_temp.refuses(
  $$SELECT becomuna_auth.my_organization_event_registration('f8600000-0000-4000-8000-000000000172')$$,
  '42501','outsider cannot read a members event');

SELECT pg_temp.act(2);
SELECT pg_temp.expect(
  (SELECT count(*)::text FROM becomuna_auth.my_calendar_range(now(), now()+interval '7 days', 50)
    WHERE source_id='f8600000-0000-4000-8000-000000000172'),
  '1','member sees the members event before registering');
DO $$ BEGIN EXECUTE pg_temp.register(2,'f8600000-0000-4000-8000-000000000172'); END $$;
SELECT pg_temp.expect(pg_temp.registration('f8600000-0000-4000-8000-000000000172'),'registered','member registered');

SELECT pg_temp.act(3);
SELECT becomuna_auth.cancel_organization_event_registration(
  'f8600000-0000-4000-8000-0000000000b3','fixture-registration-3',
  'f8600000-0000-4000-8000-000000000171');
SELECT pg_temp.expect(pg_temp.registration('f8600000-0000-4000-8000-000000000171'),'cancelled','guest cancelled');
SELECT pg_temp.expect(
  (SELECT count(*)::text FROM becomuna_auth.my_calendar_range(now(), now()+interval '7 days', 50)
    WHERE source_id='f8600000-0000-4000-8000-000000000171'),
  '0','cancelled registration leaves the calendar');

SELECT pg_temp.act(1);
SELECT set_config('becomuna.workspace_organization_id','f8600000-0000-4000-8000-000000000001',true);
SELECT set_config('becomuna.workspace_operation_ids','f8600000-0000-4000-8000-000000000022',true);
SELECT set_config('becomuna.workspace_organization_wide','true',true);
SELECT pg_temp.expect(
  (SELECT count(*)::text FROM becomuna_auth.organization_event_registrations('f8600000-0000-4000-8000-000000000172')),
  '1','organizer lists the member registration');
SELECT pg_temp.expect(
  (SELECT count(*)::text FROM becomuna_auth.organization_event_registrations('f8600000-0000-4000-8000-000000000171')),
  '0','cancelled registration is not listed');

SELECT pg_temp.act(4);
SELECT pg_temp.expect(
  (SELECT count(*)::text FROM becomuna_auth.organization_event_registrations('f8600000-0000-4000-8000-000000000172')),
  '0','another tenant lists no registrants');
RESET ROLE;

SELECT pg_temp.expect(
  (SELECT state FROM interest_event_registrations
    WHERE id=md5('organization-event-registration:f8600000-0000-4000-8000-000000000171:f8600000-0000-4000-8000-000000000013')::uuid),
  'cancelled','interest registration cancelled');
SELECT pg_temp.expect(
  (SELECT state FROM interest_event_registrations
    WHERE id=md5('organization-event-registration:f8600000-0000-4000-8000-000000000172:f8600000-0000-4000-8000-000000000012')::uuid),
  'registered','member interest registration stored');

DO $$ BEGIN
  IF has_function_privilege('public','becomuna_auth.register_organization_event(uuid,text,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.organization_event_registration_allowed(uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'registration helper exposed';
  END IF;
END $$;

ROLLBACK;
