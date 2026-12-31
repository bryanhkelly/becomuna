-- Which zone decides a day or a clock time, where an API test cannot stage it:
-- rooms in two regions, both clock changes of a year, a person's own calendar
-- in the program, and a moment that is two different days. The session's zone,
-- closures and the calendar over HTTP are proven in
-- institution-time-zones.test.ts. Rolled back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
 IF current_database() NOT LIKE 'becomuna_test_%' THEN
  RAISE EXCEPTION 'the time zone scenario requires a disposable test database';
 END IF;
END $guard$;
DO $scenario$
DECLARE
 org uuid:=gen_random_uuid(); other_org uuid:=gen_random_uuid(); op uuid:=gen_random_uuid();
 west uuid:=gen_random_uuid(); east uuid:=gen_random_uuid(); guam uuid:=gen_random_uuid();
 west_room uuid:=gen_random_uuid(); east_room uuid:=gen_random_uuid();
 cal uuid:=gen_random_uuid(); own_cal uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid();
 dep uuid:=gen_random_uuid(); role_key uuid:=gen_random_uuid(); perm_key uuid; perm text; scope_ref uuid:=gen_random_uuid();
 acct uuid:=gen_random_uuid(); self_grant uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
 digest text:='institution-time-zones-'||staff::text;
 ev uuid[]:=ARRAY[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 at_night timestamptz:='2027-01-19 04:30:00+00'; found text; days date; made uuid; clocks text; offering uuid;
 starts date; ids uuid[]; events uuid[];
BEGIN
 INSERT INTO organizations(id,name,status,settings_timezone) VALUES
  (org,'Synthetic National','active','America/Chicago'),(other_org,'Synthetic Other','active',NULL);
 INSERT INTO operations(id,operator_id,name,kind,status) VALUES(op,org,'Synthetic national program','community_learning','active');
 INSERT INTO persons(id,given_name,family_name,status) VALUES(staff,'Synthetic','Scheduler','active');
 -- Without a site, the organization's zone decides.
 IF becomuna_auth.operation_local_date(op,at_night)<>'2027-01-18'
  OR becomuna_auth.operation_local_date(op,'2027-01-18 05:30:00+00')<>'2027-01-17' THEN
  RAISE EXCEPTION 'the organization zone does not decide the day'; END IF;
 INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
  (west,'West','physical','America/Los_Angeles','active',org),(east,'East','physical','America/New_York','active',org),
  (guam,'Pacific','physical','Pacific/Guam','active',org);
 INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
  (gen_random_uuid(),op,west,now()-interval '9 days'),(gen_random_uuid(),op,east,now()-interval '8 days');
 -- The same moment before midnight and after it, on either side of the zone.
 IF becomuna_auth.operation_local_date(op,'2027-01-18 07:59:59+00')<>'2027-01-17'
  OR becomuna_auth.operation_local_date(op,'2027-01-18 08:00:00+00')<>'2027-01-18'
  OR becomuna_auth.operation_local_date(op,'2027-07-01 07:00:00+00')<>'2027-07-01' THEN
  RAISE EXCEPTION 'a day does not begin at the site''s midnight'; END IF;
 IF becomuna_auth.operation_latest_date(op)<>(now() AT TIME ZONE 'America/New_York')::date THEN
  RAISE EXCEPTION 'the latest day is not the easternmost site''s'; END IF;
 INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES(gen_random_uuid(),op,guam,now()-interval '1 day');
 IF becomuna_auth.operation_latest_date(op)<>(now() AT TIME ZONE 'Pacific/Guam')::date THEN
  RAISE EXCEPTION 'a day begun at one site is not counted as begun'; END IF;

 -- The room's site decides an event's zone; otherwise its calendar does.
 INSERT INTO calendars(id,operation_id,name,timezone,owner_person_id) VALUES
  (cal,op,'Program calendar','America/Los_Angeles',NULL);
 INSERT INTO spaces(id,site_id,name,kind,status,capacity) VALUES
  (west_room,west,'West room','classroom','active',20),(east_room,east,'East room','classroom','active',20);
 INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
 SELECT ev[n],cal,'Event '||n,CASE WHEN n=5 THEN 'community_event' ELSE 'instruction' END,
  at_night+n*interval '3 hours',at_night+n*interval '3 hours'+interval '1 hour','scheduled' FROM generate_series(1,5) n;
 INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state)
 SELECT gen_random_uuid(),e.id,x.room,e.starts_at,e.ends_at,x.state
 FROM (VALUES (2,east_room,'confirmed'),(3,east_room,'confirmed'),(3,west_room,'confirmed'),
   (4,east_room,'cancelled'),(5,east_room,'confirmed')) x(n,room,state)
 JOIN calendar_events e ON e.id=ev[x.n];
 SELECT string_agg(becomuna_auth.event_time_zone(ev[n]),',' ORDER BY n) INTO found FROM generate_series(1,5) n;
 IF found<>'America/Los_Angeles,America/New_York,America/Los_Angeles,America/Los_Angeles,America/Los_Angeles' THEN
  RAISE EXCEPTION 'event zones are %',found; END IF;

 -- Classes on consecutive days, over both clock changes of a year.
 SELECT id INTO STRICT offering FROM offering_versions ORDER BY id LIMIT 1;
 INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at)
 VALUES(dep,op,offering,'Synthetic evening program','active',now()-interval '9 days');
 INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id)
 VALUES(gen_random_uuid(),op,org,'program',now()-interval '9 days','approved',dep);
 INSERT INTO entity_refs(id,kind,operation_id) VALUES(scope_ref,'operation',op);
 INSERT INTO roles(id,code,name) VALUES(role_key,'time_zone_'||role_key,'Scheduler');
 INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),'write_catalog') ON CONFLICT(code) DO NOTHING;
 SELECT id INTO STRICT perm_key FROM permissions WHERE code='write_catalog';
 INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),role_key,perm_key);
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES(gen_random_uuid(),staff,role_key,scope_ref,now()-interval '1 hour');
 INSERT INTO accounts(id,status) VALUES(acct,'active');
 INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES(self_grant,acct,staff,'self',now()-interval '1 hour');
 INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
 VALUES(sid,acct,digest,now()+interval '1 hour',staff,self_grant,now()-interval '1 minute',now(),'password');
 INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
 VALUES(gen_random_uuid(),sid,acct,staff,self_grant,'self','self',now()-interval '1 minute');
 PERFORM set_config('becomuna.actor_person_id',staff::text,true);
 PERFORM set_config('becomuna.workspace_organization_id',org::text,true);
 PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
 PERFORM set_config('becomuna.workspace_organization_wide','false',true);
 FOREACH starts IN ARRAY ARRAY['2027-03-13','2027-11-06']::date[] LOOP
  made:=gen_random_uuid(); ids:=ARRAY[gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
  events:=ARRAY[gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
  SET LOCAL ROLE becomuna_app;
  -- The class ends when its third session does, by the clock on the wall.
  PERFORM becomuna_auth.place_class(sid,digest,dep,made,'Class from '||starts,'onsite',20,
   (starts+time '18:00') AT TIME ZONE 'America/Los_Angeles',(starts+2+time '19:00') AT TIME ZONE 'America/Los_Angeles',3,ids,events);
  RESET ROLE;
  SELECT string_agg(to_char(e.starts_at AT TIME ZONE 'America/Los_Angeles','MM-DD HH24:MI'),',' ORDER BY e.starts_at),
   min(e.ends_at-e.starts_at)::text INTO clocks,found
  FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id WHERE s.class_id=made;
  IF clocks<>(SELECT string_agg(to_char(starts+n,'MM-DD')||' 18:00',',' ORDER BY n) FROM generate_series(0,2) n)
   OR found<>'01:00:00' THEN RAISE EXCEPTION 'a class from % meets at % for %',starts,clocks,found; END IF;
 END LOOP;

 -- The workspace's zone: the site's, the program's, the organization's.
 SET LOCAL ROLE becomuna_app;
 IF becomuna_auth.workspace_time_zone(org,op,NULL)<>'America/Los_Angeles'
  OR becomuna_auth.workspace_time_zone(org,op,east)<>'America/New_York'
  OR becomuna_auth.workspace_time_zone(org,NULL,NULL)<>'America/Chicago' THEN
  RAISE EXCEPTION 'the workspace zone is wrong'; END IF;
 -- Another organization's is not told, and nor is this one's to a stranger.
 IF becomuna_auth.workspace_time_zone(other_org,NULL,NULL) IS NOT NULL
  OR becomuna_auth.workspace_time_zone(other_org,op,NULL) IS NOT NULL
  OR becomuna_auth.workspace_time_zone(org,gen_random_uuid(),NULL) IS NOT NULL
  OR becomuna_auth.workspace_time_zone(org,op,gen_random_uuid()) IS NOT NULL THEN
  RAISE EXCEPTION 'a workspace of someone else has a zone'; END IF;
 PERFORM set_config('becomuna.actor_person_id',gen_random_uuid()::text,true);
 IF becomuna_auth.workspace_time_zone(org,op,NULL) IS NOT NULL THEN
  RAISE EXCEPTION 'a stranger reads the workspace zone'; END IF;
 BEGIN
  PERFORM becomuna_auth.event_time_zone(ev[1]);
  RAISE EXCEPTION 'event zones are readable directly';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.operation_local_date(op,now());
  RAISE EXCEPTION 'an institution''s day is readable directly';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;

 -- A person's own calendar in the program never receives a class. With no other
 -- calendar, the school gets its own, in its own time zone (0292).
 UPDATE calendars SET owner_person_id=staff WHERE id=cal;
 PERFORM set_config('becomuna.actor_person_id',staff::text,true);
 made:=gen_random_uuid();
 PERFORM becomuna_auth.place_class(sid,digest,dep,made,'With no school calendar','onsite',20,
  now()+interval '1 day',now()+interval '2 days',1,ARRAY[gen_random_uuid()],ARRAY[gen_random_uuid()]);
 IF (SELECT count(*) FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id
   JOIN calendars c ON c.id=e.calendar_id
   WHERE s.class_id=made AND c.operation_id=op AND c.owner_person_id IS NULL AND c.timezone='America/Los_Angeles')<>1 THEN
  RAISE EXCEPTION 'a class was not put on the school''s own calendar'; END IF;
END $scenario$;
ROLLBACK;
