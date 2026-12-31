-- Rooms of a class session that requests cannot stage: how long whoever runs a
-- room sees its learners, what an ended approval or place takes away, and that
-- nobody reads the tables directly. Running a session over HTTP is proven in
-- classroom-connect-rooms.test.ts. Rolled back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
 IF current_database() NOT LIKE 'becomuna_test_%' THEN
  RAISE EXCEPTION 'the classroom connect scenario requires a disposable test database';
 END IF;
END $guard$;
DO $scenario$
DECLARE
 org uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); site uuid:=gen_random_uuid(); cal uuid:=gen_random_uuid(); dep uuid:=gen_random_uuid();
 room uuid:=gen_random_uuid(); other_room uuid:=gen_random_uuid(); cls uuid:=gen_random_uuid(); offering uuid;
 teacher uuid:=gen_random_uuid(); helper uuid:=gen_random_uuid(); boss uuid:=gen_random_uuid();
 adult uuid:=gen_random_uuid(); child uuid:=gen_random_uuid(); adult_seat uuid:=gen_random_uuid(); child_seat uuid:=gen_random_uuid();
 place uuid:=gen_random_uuid(); approval uuid:=gen_random_uuid();
 soon uuid:=gen_random_uuid(); week uuid:=gen_random_uuid(); past uuid:=gen_random_uuid();
 role_key uuid:=gen_random_uuid(); perm_key uuid; scope_ref uuid:=gen_random_uuid(); x jsonb; t text;
BEGIN
 INSERT INTO organizations(id,name,status,settings_timezone) VALUES(org,'Synthetic Rooms School','active','America/Los_Angeles');
 INSERT INTO operations(id,operator_id,name,kind,status) VALUES(op,org,'Synthetic program','community_learning','active');
 INSERT INTO persons(id,given_name,family_name,status) VALUES(teacher,'Tess','Teacher','active'),(helper,'Hal','Helper','active'),
  (boss,'Bea','Boss','active'),(adult,'Ann','Adult','active'),(child,'Cy','Child','active');
 INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date)
 VALUES(gen_random_uuid(),adult,op,'Ann Adult','1980-01-01');
 INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES(site,'West','physical','America/Los_Angeles','active',org);
 INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES(gen_random_uuid(),op,site,now()-interval '30 days');
 INSERT INTO spaces(id,site_id,name,kind,capacity,status) VALUES(room,site,'Room 1','classroom',5,'active'),(other_room,site,'Room 2','classroom',5,'active');
 INSERT INTO calendars(id,operation_id,name,timezone) VALUES(cal,op,'Program calendar','America/Los_Angeles');
 SELECT id INTO STRICT offering FROM offering_versions ORDER BY id LIMIT 1;
 INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at) VALUES(dep,op,offering,'Program','active',now()-interval '30 days');
 INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at)
 VALUES(cls,dep,'Algebra','active','blended',now()-interval '20 days',now()+interval '60 days');
 INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
  (soon,cal,'Soon','instruction',now()+interval '2 hours',now()+interval '3 hours','scheduled'),
  (week,cal,'Next week','instruction',now()+interval '7 days',now()+interval '7 days 1 hour','scheduled'),
  (past,cal,'Last week','instruction',now()-interval '7 days',now()-interval '6 days 23 hours','completed');
 INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES
  (soon,cls,'blended',soon,'scheduled'),(week,cls,'blended',week,'scheduled'),(past,cls,'blended',past,'completed');
 INSERT INTO resource_reservations(id,space_id,event_id,starts_at,ends_at,state)
 SELECT gen_random_uuid(),r,e.id,e.starts_at,e.ends_at,CASE WHEN e.id=past THEN 'released' ELSE 'confirmed' END
 FROM calendar_events e CROSS JOIN unnest(ARRAY[room,other_room]) r WHERE e.id IN (soon,week,past);
 PERFORM set_config('session_replication_role','replica',true);
 INSERT INTO class_enrollments(id,enrollment_id,person_id,operation_id,deployment_id,class_id,state,credit_mode,starts_at)
 VALUES(adult_seat,gen_random_uuid(),adult,op,dep,cls,'active','noncredit',now()-interval '10 days');
 PERFORM set_config('session_replication_role','origin',true);
 INSERT INTO session_room_learners(id,session_id,class_enrollment_id,space_id,placed_by,placed_at) VALUES
  (gen_random_uuid(),past,adult_seat,room,teacher,now());
 INSERT INTO session_room_staff(id,session_id,space_id,person_id,assigned_by) VALUES
  (gen_random_uuid(),soon,room,helper,boss),(gen_random_uuid(),week,room,helper,boss),(gen_random_uuid(),past,room,helper,boss);
 INSERT INTO entity_refs(id,kind,operation_id) VALUES(scope_ref,'operation',op);
 INSERT INTO roles(id,code,name) VALUES(role_key,'rooms_'||role_key,'Room facilitator');
 INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),'facilitate_room') ON CONFLICT(code) DO NOTHING;
 SELECT id INTO STRICT perm_key FROM permissions WHERE code='facilitate_room';
 INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),role_key,perm_key);
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES(gen_random_uuid(),helper,role_key,scope_ref,now()-interval '9 days');
 INSERT INTO staff_assignments(id,operation_id,person_id,role,valid_from) VALUES(place,op,helper,'facilitator',now()-interval '20 days');
 PERFORM set_config('becomuna.actor_person_id',helper::text,true);
 PERFORM set_config('becomuna.workspace_organization_id',org::text,true);
 PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
 PERFORM set_config('becomuna.workspace_organization_wide','false',true);

 SET LOCAL ROLE becomuna_app;
 -- The room of an earlier session is remembered; Room 2 is not theirs.
 x:=becomuna_auth.session_room_overview(soon);
 IF x->>'role'<>'room' OR jsonb_array_length(x->'rooms')<>1 OR x->'learners'->0->>'name' IS DISTINCT FROM 'Ann Adult' THEN
  RAISE EXCEPTION 'the room reads %',x; END IF;
 -- A week before and a week after there is a room, and no names.
 FOREACH t IN ARRAY ARRAY[week::text,past::text] LOOP
  x:=becomuna_auth.session_room_overview(t::uuid);
  IF (x->>'learnersShown')::boolean OR jsonb_array_length(x->'learners')<>0 OR (x->'rooms'->0->>'expected')::integer<>0 THEN
   RAISE EXCEPTION 'learners are shown outside the session: %',x; END IF;
 END LOOP;
 BEGIN
  PERFORM 1 FROM session_room_staff;
  RAISE EXCEPTION 'room staff are readable directly';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM 1 FROM session_room_learners;
  RAISE EXCEPTION 'learner rooms are readable directly';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.session_room_staff_blocker(soon,helper);
  RAISE EXCEPTION 'approvals are readable directly';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;

 -- A learner of unknown age joins: only an approved person keeps the names.
 PERFORM set_config('session_replication_role','replica',true);
 INSERT INTO class_enrollments(id,enrollment_id,person_id,operation_id,deployment_id,class_id,state,credit_mode,starts_at)
 VALUES(child_seat,gen_random_uuid(),child,op,dep,cls,'active','noncredit',now()-interval '1 day');
 PERFORM set_config('session_replication_role','origin',true);
 SET LOCAL ROLE becomuna_app;
 IF jsonb_array_length(becomuna_auth.session_room_overview(soon)->'learners')<>0 THEN
  RAISE EXCEPTION 'an unapproved person still sees learners'; END IF;
 RESET ROLE;
 PERFORM set_config('session_replication_role','replica',true);
 INSERT INTO staffing_eligibility_decisions(id,staff_assignment_id,requirement_version_id,evidence_id,decision,evaluated_by,evaluated_at)
 VALUES(approval,place,gen_random_uuid(),gen_random_uuid(),'eligible',boss,now());
 PERFORM set_config('session_replication_role','origin',true);
 SET LOCAL ROLE becomuna_app;
 IF jsonb_array_length(becomuna_auth.session_room_overview(soon)->'learners')<>1 THEN
  RAISE EXCEPTION 'an approved person sees no learners'; END IF;
 RESET ROLE;
 -- The place on the staff ends: the names go at once, and the role ending
 -- takes the whole session away.
 PERFORM set_config('session_replication_role','replica',true);
 UPDATE staff_assignments SET valid_to=now() WHERE id=place;
 PERFORM set_config('session_replication_role','origin',true);
 SET LOCAL ROLE becomuna_app;
 IF jsonb_array_length(becomuna_auth.session_room_overview(soon)->'learners')<>0 THEN
  RAISE EXCEPTION 'someone who left the staff still sees learners'; END IF;
 RESET ROLE;
 UPDATE role_assignments SET revoked_at=now() WHERE person_id=helper;
 SET LOCAL ROLE becomuna_app;
 IF becomuna_auth.session_room_overview(soon) IS NOT NULL THEN RAISE EXCEPTION 'an ended role still opens the session'; END IF;
 PERFORM set_config('becomuna.actor_person_id',gen_random_uuid()::text,true);
 IF becomuna_auth.session_room_overview(soon) IS NOT NULL THEN RAISE EXCEPTION 'a stranger reads the rooms'; END IF;
 RESET ROLE;

 -- Whoever teaches in place of a colleague is booked then, and the colleague
 -- is free. Running a room counts as booked too, until it ends.
 INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES(gen_random_uuid(),cls,teacher,'teacher',now()-interval '20 days');
 INSERT INTO session_staff(id,session_id,person_id,role) VALUES(gen_random_uuid(),soon,teacher,'teacher'),(gen_random_uuid(),week,teacher,'teacher');
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.calendar_person_bookings(teacher,now(),now()+interval '1 day') b WHERE b.event_id=soon)
  OR NOT EXISTS(SELECT 1 FROM becomuna_auth.calendar_person_bookings(helper,now(),now()+interval '1 day') b WHERE b.event_id=soon) THEN
  RAISE EXCEPTION 'a teacher or room facilitator is not booked'; END IF;
 INSERT INTO session_staff_substitutions(id,session_id,outgoing_id,incoming_id,reason,arranged_by)
 VALUES(gen_random_uuid(),soon,teacher,boss,'Away',boss);
 UPDATE session_staff SET person_id=boss WHERE session_id=soon;
 UPDATE session_room_staff SET ended_at=now(),ended_by=boss,end_reason='Away' WHERE session_id=soon;
 IF EXISTS(SELECT 1 FROM becomuna_auth.calendar_person_bookings(teacher,now(),now()+interval '1 day') b WHERE b.event_id=soon)
  OR EXISTS(SELECT 1 FROM becomuna_auth.calendar_person_bookings(helper,now(),now()+interval '1 day') b WHERE b.event_id=soon)
  OR NOT EXISTS(SELECT 1 FROM becomuna_auth.calendar_person_bookings(boss,now(),now()+interval '1 day') b WHERE b.event_id=soon)
  OR NOT EXISTS(SELECT 1 FROM becomuna_auth.calendar_person_bookings(teacher,now()+interval '6 days',now()+interval '8 days') b WHERE b.event_id=week)
  OR EXISTS(SELECT 1 FROM becomuna_auth.calendar_person_bookings(boss,now()+interval '6 days',now()+interval '8 days') b WHERE b.event_id=week) THEN
  RAISE EXCEPTION 'a substitution books the wrong person'; END IF;
END $scenario$;
ROLLBACK;
