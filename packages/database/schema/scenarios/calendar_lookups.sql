-- Requires migration 0109-calendar-lookups.
-- Room choice lists the operation's active rooms with availability, ignoring
-- the event's own reservation. Invitee search finds only active people who take
-- part in the operation and never the actor. The membership and grant helpers
-- are replaced inside this rolled-back transaction so the lookup rules are
-- tested in isolation; their own rules have separate scenarios.
\set ON_ERROR_STOP on
BEGIN;

CREATE OR REPLACE FUNCTION becomuna_auth.require_workspace_operation(p_operation uuid)
RETURNS uuid LANGUAGE sql AS $$ SELECT p_operation $$;
CREATE OR REPLACE FUNCTION becomuna_auth.organization_event_authorized(p_operation uuid)
RETURNS boolean LANGUAGE sql AS $$
  SELECT CASE current_setting('scenario.authorized', true)
    WHEN 'yes' THEN true WHEN 'no' THEN false ELSE NULL END $$;
CREATE OR REPLACE FUNCTION becomuna_auth.personal_calendar_operation_person(p_operation uuid, p_person uuid)
RETURNS boolean LANGUAGE sql AS $$
  SELECT CASE WHEN p_person IN ('f9900000-0000-4000-8000-000000000011','f9900000-0000-4000-8000-000000000012','f9900000-0000-4000-8000-000000000014')
    THEN true ELSE NULL END $$;

INSERT INTO organizations(id,name,status) VALUES ('f9900000-0000-4000-8000-000000000001','Lookup fixture','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES
  ('f9900000-0000-4000-8000-000000000002','f9900000-0000-4000-8000-000000000001','Lookup operation','community_learning','active'),
  ('f9900000-0000-4000-8000-000000000003','f9900000-0000-4000-8000-000000000001','Other operation','community_learning','active');
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
  ('f9900000-0000-4000-8000-000000000004','Lookup hall','physical','UTC','active','f9900000-0000-4000-8000-000000000001'),
  ('f9900000-0000-4000-8000-000000000005','Other hall','physical','UTC','active','f9900000-0000-4000-8000-000000000001');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
  ('f9900000-0000-4000-8000-000000000006','f9900000-0000-4000-8000-000000000002','f9900000-0000-4000-8000-000000000004',now()-interval '1 day'),
  ('f9900000-0000-4000-8000-000000000007','f9900000-0000-4000-8000-000000000003','f9900000-0000-4000-8000-000000000005',now()-interval '1 day');
INSERT INTO spaces(id,site_id,name,capacity,kind,status) VALUES
  ('f9900000-0000-4000-8000-000000000101','f9900000-0000-4000-8000-000000000004','Hall A',50,'hall','active'),
  ('f9900000-0000-4000-8000-000000000102','f9900000-0000-4000-8000-000000000004','Hall B',50,'hall','active'),
  ('f9900000-0000-4000-8000-000000000103','f9900000-0000-4000-8000-000000000004','Closed room',5,'classroom','retired'),
  ('f9900000-0000-4000-8000-000000000104','f9900000-0000-4000-8000-000000000005','Other operation room',5,'classroom','active');
INSERT INTO calendars(id,operation_id,name,timezone) VALUES
  ('f9900000-0000-4000-8000-000000000008','f9900000-0000-4000-8000-000000000002','Lookup calendar','UTC');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
  ('f9900000-0000-4000-8000-000000000201','f9900000-0000-4000-8000-000000000008','Booked','community_event','2027-03-01 10:00+00','2027-03-01 12:00+00','scheduled');
INSERT INTO interest_events(id,event_id,title,purpose,visibility,publication_state,site_id) VALUES
  ('f9900000-0000-4000-8000-000000000202','f9900000-0000-4000-8000-000000000201','Booked','community','members','published','f9900000-0000-4000-8000-000000000004');
INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state) VALUES
  ('f9900000-0000-4000-8000-000000000203','f9900000-0000-4000-8000-000000000201','f9900000-0000-4000-8000-000000000101','2027-03-01 10:00+00','2027-03-01 12:00+00','confirmed');

INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f9900000-0000-4000-8000-000000000011','Actor','Lookup','active'),
  ('f9900000-0000-4000-8000-000000000012','Milo','Lookup','active'),
  ('f9900000-0000-4000-8000-000000000013','Mina','Outsider','active'),
  ('f9900000-0000-4000-8000-000000000014','Mia','Inactive','inactive');
DO $$ BEGIN PERFORM set_config('becomuna.actor_person_id','f9900000-0000-4000-8000-000000000011',true); END $$;

DO $$
DECLARE rooms text; n integer;
BEGIN
  -- Undecided and denied authorization both list nothing.
  FOREACH rooms IN ARRAY ARRAY['', 'no'] LOOP
    PERFORM set_config('scenario.authorized', rooms, true);
    SELECT count(*) INTO n FROM becomuna_auth.organization_event_rooms(
      'f9900000-0000-4000-8000-000000000002','2027-03-01 11:00+00','2027-03-01 13:00+00');
    IF n <> 0 THEN RAISE EXCEPTION 'unauthorized room lookup returned % rooms', n; END IF;
  END LOOP;
  PERFORM set_config('scenario.authorized', 'yes', true);

  SELECT string_agg(space_name || ':' || available, ',' ORDER BY space_name) INTO rooms
  FROM becomuna_auth.organization_event_rooms(
    'f9900000-0000-4000-8000-000000000002','2027-03-01 11:00+00','2027-03-01 13:00+00');
  IF rooms IS DISTINCT FROM 'Hall A:false,Hall B:true' THEN
    RAISE EXCEPTION 'overlapping room lookup returned %', rooms;
  END IF;
  SELECT string_agg(space_name || ':' || available, ',' ORDER BY space_name) INTO rooms
  FROM becomuna_auth.organization_event_rooms(
    'f9900000-0000-4000-8000-000000000002','2027-03-01 11:00+00','2027-03-01 13:00+00',
    'f9900000-0000-4000-8000-000000000202');
  IF rooms IS DISTINCT FROM 'Hall A:true,Hall B:true' THEN
    RAISE EXCEPTION 'the event''s own reservation blocked its room: %', rooms;
  END IF;
  SELECT count(*) INTO n FROM becomuna_auth.organization_event_rooms(
    'f9900000-0000-4000-8000-000000000002','2027-03-01 13:00+00','2027-03-01 12:00+00');
  IF n <> 0 THEN RAISE EXCEPTION 'an inverted interval listed rooms'; END IF;

  SELECT string_agg(display_name, ',') INTO rooms
  FROM becomuna_auth.personal_calendar_invitee_search('f9900000-0000-4000-8000-000000000002','mi');
  IF rooms IS DISTINCT FROM 'Milo Lookup' THEN
    RAISE EXCEPTION 'invitee search returned %', rooms;
  END IF;
  SELECT count(*) INTO n FROM becomuna_auth.personal_calendar_invitee_search('f9900000-0000-4000-8000-000000000002','actor');
  IF n <> 0 THEN RAISE EXCEPTION 'invitee search returned the actor'; END IF;
  SELECT count(*) INTO n FROM becomuna_auth.personal_calendar_invitee_search('f9900000-0000-4000-8000-000000000002','m');
  IF n <> 0 THEN RAISE EXCEPTION 'a one-character invitee search ran'; END IF;
  SELECT count(*) INTO n FROM becomuna_auth.personal_calendar_invitee_search('f9900000-0000-4000-8000-000000000002','%%');
  IF n <> 0 THEN RAISE EXCEPTION 'invitee search treated %% as a wildcard'; END IF;

  PERFORM set_config('becomuna.actor_person_id','f9900000-0000-4000-8000-000000000013',true);
  SELECT count(*) INTO n FROM becomuna_auth.personal_calendar_invitee_search('f9900000-0000-4000-8000-000000000002','milo');
  IF n <> 0 THEN RAISE EXCEPTION 'a person outside the operation searched its members'; END IF;
END $$;

ROLLBACK;
