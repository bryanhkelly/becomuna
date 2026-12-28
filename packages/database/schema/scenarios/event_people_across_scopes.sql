-- 0231: a current role at a site the operation uses, or on the organization
-- that runs it, makes a person part of the operation for events: they are
-- found, invited, made the host and shown members events. A site no longer
-- used, an ended role and another organization do not. Rolled back.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO organizations(id,name,status) VALUES
  ('f8610000-0000-4000-8000-000000000001','Registration owner','active'),
  ('f8610000-0000-4000-8000-000000000002','Registration outsider','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f8610000-0000-4000-8000-000000000011','Event','Organizer','active'),
  ('f8610000-0000-4000-8000-000000000012','Event','Member','active'),
  ('f8610000-0000-4000-8000-000000000013','Event','Guest','active'),
  ('f8610000-0000-4000-8000-000000000014','Other','Person','active');
INSERT INTO sites(id,owner_id,name,kind,timezone,status) VALUES
  ('f8610000-0000-4000-8000-000000000021','f8610000-0000-4000-8000-000000000001','Registration hall','physical','UTC','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES
  ('f8610000-0000-4000-8000-000000000022','f8610000-0000-4000-8000-000000000001','Registration operation','community_learning','active'),
  ('f8610000-0000-4000-8000-000000000023','f8610000-0000-4000-8000-000000000002','Outsider operation','community_learning','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
  (gen_random_uuid(),'f8610000-0000-4000-8000-000000000022','f8610000-0000-4000-8000-000000000021',now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,kind) VALUES
  ('f8610000-0000-4000-8000-000000000031','f8610000-0000-4000-8000-000000000001','organization'),
  ('f8610000-0000-4000-8000-000000000032','f8610000-0000-4000-8000-000000000002','organization');
INSERT INTO entity_refs(id,operation_id,kind) VALUES
  ('f8610000-0000-4000-8000-000000000033','f8610000-0000-4000-8000-000000000022','operation');
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name)
  VALUES (gen_random_uuid(),'f8610000-0000-4000-8000-000000000012','f8610000-0000-4000-8000-000000000022','Event Member');
SELECT becomuna_auth.ensure_permission('manage_organization');
INSERT INTO roles(id,code,name) VALUES
  ('f8610000-0000-4000-8000-000000000041','fixture_event_people_organizer','Event organizer fixture');
INSERT INTO role_permissions(id,role_id,permission_id)
  SELECT gen_random_uuid(),'f8610000-0000-4000-8000-000000000041',id FROM permissions WHERE code='manage_organization';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  ('f8610000-0000-4000-8000-000000000051','f8610000-0000-4000-8000-000000000011','f8610000-0000-4000-8000-000000000041','f8610000-0000-4000-8000-000000000031',now()-interval '1 day');
INSERT INTO calendars(id,operation_id,name,timezone,owner_person_id) VALUES
  ('f8610000-0000-4000-8000-000000000061','f8610000-0000-4000-8000-000000000022','Operation calendar','UTC',NULL);

-- Events: 71 public, 72 members, 73 invited, 74 draft public.
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
SELECT ('f8610000-0000-4000-8000-0000000000'||n)::uuid,
  'f8610000-0000-4000-8000-000000000061',
  'Event '||n,'community_event',now()+interval '2 days',now()+interval '2 days 1 hour','scheduled'
FROM generate_series(71,74) n;
INSERT INTO interest_events(id,event_id,title,purpose,visibility,publication_state,site_id)
SELECT ('f8610000-0000-4000-8000-0000000001'||n)::uuid,
  ('f8610000-0000-4000-8000-0000000000'||n)::uuid,
  'Event '||n,'community',
  CASE n WHEN 72 THEN 'members' WHEN 73 THEN 'invited' ELSE 'public' END,
  CASE n WHEN 74 THEN 'draft' ELSE 'published' END,
  'f8610000-0000-4000-8000-000000000021'
FROM generate_series(71,74) n;
INSERT INTO calendar_participants(id,event_id,person_id,role,response_state)
  VALUES ('f8610000-0000-4000-8000-000000000081','f8610000-0000-4000-8000-000000000073',
    'f8610000-0000-4000-8000-000000000013','invitee','invited');

DO $$
DECLARE n integer; account uuid; self uuid; session uuid;
BEGIN
  FOR n IN 1..4 LOOP
    account:=('f8610000-0000-4000-8000-00000000009'||n)::uuid;
    self:=('f8610000-0000-4000-8000-0000000000a'||n)::uuid;
    session:=('f8610000-0000-4000-8000-0000000000b'||n)::uuid;
    INSERT INTO accounts(id,status) VALUES (account,'active');
    INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
      VALUES (self,account,('f8610000-0000-4000-8000-00000000001'||n)::uuid,'self',now()-interval '1 hour');
    INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
      VALUES (session,account,'fixture-event-people-'||n,now()+interval '1 hour',
        ('f8610000-0000-4000-8000-00000000001'||n)::uuid,self,now()-interval '1 minute',now(),'password');
    INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
      VALUES (gen_random_uuid(),session,account,('f8610000-0000-4000-8000-00000000001'||n)::uuid,self,'self','self',now()-interval '1 minute');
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
  PERFORM set_config('becomuna.actor_person_id','f8610000-0000-4000-8000-00000000001'||p_person,true);
END $$;
CREATE FUNCTION pg_temp.registration(p_event text) RETURNS text LANGUAGE sql AS $$
  SELECT state FROM becomuna_auth.my_organization_event_registration(p_event::uuid)
$$;
CREATE FUNCTION pg_temp.register(p_person integer,p_event text) RETURNS text LANGUAGE sql AS $$
  SELECT format(
    'SELECT state FROM becomuna_auth.register_organization_event(%L,%L,%L)',
    'f8610000-0000-4000-8000-0000000000b'||p_person,
    'fixture-event-people-'||p_person,
    p_event)
$$;

-- People: 15 teaches at the operation's site, 16 at a site the operation has
-- stopped using, 17 held a site role that has ended, 18 administers another
-- organization.
INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f8610000-0000-4000-8000-000000000015','Scoped','Siteteacher','active'),
  ('f8610000-0000-4000-8000-000000000016','Scoped','Formersite','active'),
  ('f8610000-0000-4000-8000-000000000017','Scoped','Endedrole','active'),
  ('f8610000-0000-4000-8000-000000000018','Scoped','Outsider','active');
INSERT INTO sites(id,owner_id,name,kind,timezone,status) VALUES
  ('f8610000-0000-4000-8000-000000000024','f8610000-0000-4000-8000-000000000001','Former hall','physical','UTC','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from,valid_to) VALUES
  (gen_random_uuid(),'f8610000-0000-4000-8000-000000000022','f8610000-0000-4000-8000-000000000024',now()-interval '9 days',now()-interval '1 day');
INSERT INTO entity_refs(id,site_id,kind) VALUES
  ('f8610000-0000-4000-8000-000000000034','f8610000-0000-4000-8000-000000000021','site'),('f8610000-0000-4000-8000-000000000035','f8610000-0000-4000-8000-000000000024','site');
INSERT INTO roles(id,code,name) VALUES
  ('f8610000-0000-4000-8000-000000000042','fixture_event_people_staff','Event people staff fixture');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from,valid_to) VALUES
  (gen_random_uuid(),'f8610000-0000-4000-8000-000000000015','f8610000-0000-4000-8000-000000000042','f8610000-0000-4000-8000-000000000034',now()-interval '1 day',NULL),
  (gen_random_uuid(),'f8610000-0000-4000-8000-000000000016','f8610000-0000-4000-8000-000000000042','f8610000-0000-4000-8000-000000000035',now()-interval '1 day',NULL),
  (gen_random_uuid(),'f8610000-0000-4000-8000-000000000017','f8610000-0000-4000-8000-000000000042','f8610000-0000-4000-8000-000000000034',now()-interval '9 days',now()-interval '1 day'),
  (gen_random_uuid(),'f8610000-0000-4000-8000-000000000018','f8610000-0000-4000-8000-000000000042','f8610000-0000-4000-8000-000000000032',now()-interval '1 day',NULL);

CREATE FUNCTION pg_temp.found(p_query text) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(display_name,',' ORDER BY display_name),'')
  FROM becomuna_auth.organization_event_invitee_search('f8610000-0000-4000-8000-000000000022',p_query)
$$;

SET LOCAL ROLE becomuna_app;
SELECT pg_temp.act(1);
SELECT set_config('becomuna.workspace_organization_id','f8610000-0000-4000-8000-000000000001',true);
SELECT set_config('becomuna.workspace_operation_ids','f8610000-0000-4000-8000-000000000022',true);
SELECT set_config('becomuna.workspace_organization_wide','true',true);
SELECT pg_temp.expect(pg_temp.found('scoped'),'Scoped Siteteacher',
  'only the current teacher at a current site is found');
SELECT pg_temp.expect(pg_temp.found('Organizer'),'Event Organizer','the organization administrator is found');
SELECT pg_temp.expect(pg_temp.found('Member'),'Event Member','an operation profile is still found');
SELECT pg_temp.expect(
  (SELECT display_name FROM becomuna_auth.invite_organization_event_person(
    'f8610000-0000-4000-8000-0000000000b1','fixture-event-people-1','f8610000-0000-4000-8000-000000000173','f8610000-0000-4000-8000-000000000015')
    WHERE person_id='f8610000-0000-4000-8000-000000000015'),
  'Scoped Siteteacher','the site teacher is invited');
SELECT pg_temp.expect(
  (SELECT person_id::text FROM becomuna_auth.set_organization_event_meeting_host(
    'f8610000-0000-4000-8000-0000000000b1','fixture-event-people-1','f8610000-0000-4000-8000-000000000172','f8610000-0000-4000-8000-000000000015')),
  'f8610000-0000-4000-8000-000000000015','the site teacher hosts the meeting');
SELECT pg_temp.refuses($$SELECT * FROM becomuna_auth.invite_organization_event_person(
  'f8610000-0000-4000-8000-0000000000b1','fixture-event-people-1','f8610000-0000-4000-8000-000000000173','f8610000-0000-4000-8000-000000000016')$$,'23514','a site no longer used gives no invitation');
SELECT pg_temp.refuses($$SELECT * FROM becomuna_auth.invite_organization_event_person(
  'f8610000-0000-4000-8000-0000000000b1','fixture-event-people-1','f8610000-0000-4000-8000-000000000173','f8610000-0000-4000-8000-000000000017')$$,'23514','an ended role gives no invitation');
SELECT pg_temp.refuses($$SELECT * FROM becomuna_auth.invite_organization_event_person(
  'f8610000-0000-4000-8000-0000000000b1','fixture-event-people-1','f8610000-0000-4000-8000-000000000173','f8610000-0000-4000-8000-000000000018')$$,'23514','another organization gives no invitation');

-- A members event reaches the site teacher and nobody outside.
SELECT pg_temp.act(5);
SELECT pg_temp.expect(
  (SELECT count(*)::text FROM becomuna_auth.my_calendar_range(now(),now()+interval '7 days',50)
    WHERE source_id='f8610000-0000-4000-8000-000000000172'),
  '1','the site teacher sees the members event');
SELECT pg_temp.expect(
  (SELECT can_register::text FROM becomuna_auth.my_organization_event_registration('f8610000-0000-4000-8000-000000000172')),
  'true','the site teacher may register');
SELECT pg_temp.act(8);
SELECT pg_temp.refuses(
  $$SELECT becomuna_auth.my_organization_event_registration('f8610000-0000-4000-8000-000000000172')$$,
  '42501','another organization cannot read a members event');
RESET ROLE;

DO $$ BEGIN
  IF has_function_privilege('becomuna_app','becomuna_auth.personal_calendar_operation_person(uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'operation person helper exposed';
  END IF;
END $$;

ROLLBACK;
