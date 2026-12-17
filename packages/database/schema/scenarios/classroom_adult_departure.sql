-- 0103 and 0116: adults may leave voluntarily; an adult's open room presence never
-- prevents instructional closure. Minors, unknown birth dates and an
-- unresolvable session time zone still block closure until staff record
-- departure. Runs after delivery_lifecycle.sql (adopted curriculum, class
-- 1a30, learner 000b with a write_presence grant for staff 1300). Rolled back.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002b01','00000000-0000-4000-8000-000000001a30','00000000-0000-4000-8000-000000001503','00000000-0000-4000-8000-000000000014','active','noncredit',now()-interval '30 minutes','00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES ('00000000-0000-4000-8000-000000002b10','00000000-0000-4000-8000-000000000090','Adult departure Session','instruction',now()-interval '10 minutes',now()+interval '1 hour','scheduled');
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES ('00000000-0000-4000-8000-000000002b12','00000000-0000-4000-8000-000000001a30','facilitated','00000000-0000-4000-8000-000000002b10','scheduled');
INSERT INTO session_staff(id,session_id,person_id,role) VALUES ('00000000-0000-4000-8000-000000002b13','00000000-0000-4000-8000-000000002b12','00000000-0000-4000-8000-000000001300','facilitator'),('00000000-0000-4000-8000-000000002b14','00000000-0000-4000-8000-000000002b12','00000000-0000-4000-8000-00000000000c','facilitator');
INSERT INTO supervision_blocks(id,operation_id,event_id,space_id) VALUES ('00000000-0000-4000-8000-000000002b16','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000002b10','00000000-0000-4000-8000-000000001301');
INSERT INTO supervision_staff(id,block_id,person_id,role,staff_assignment_id,operation_id,assigned_by,assigned_at) VALUES ('00000000-0000-4000-8000-000000002b17','00000000-0000-4000-8000-000000002b16','00000000-0000-4000-8000-000000001300','primary','00000000-0000-4000-8000-000000001308','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000000c',now()-interval '10 minutes');
INSERT INTO supervision_duty_events(id,block_id,person_id,kind,occurred_at,recorded_by,supervision_staff_id,staff_assignment_id,request_key) VALUES ('00000000-0000-4000-8000-000000002b19','00000000-0000-4000-8000-000000002b16','00000000-0000-4000-8000-000000001300','check_in',now()-interval '5 minutes','00000000-0000-4000-8000-000000001300','00000000-0000-4000-8000-000000002b17','00000000-0000-4000-8000-000000001308','00000000-0000-4000-8000-000000002b19');
-- Fixture: learner 0014 is an adult (born 1990) already present in the room.
UPDATE person_operation_profiles SET birth_date=date '1990-05-01'
WHERE person_id='00000000-0000-4000-8000-000000000014' AND operation_id='00000000-0000-4000-8000-000000000004';
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date)
SELECT '00000000-0000-4000-8000-000000002b02','00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-000000000004','Adult learner',date '1990-05-01'
WHERE NOT EXISTS(SELECT 1 FROM person_operation_profiles WHERE person_id='00000000-0000-4000-8000-000000000014' AND operation_id='00000000-0000-4000-8000-000000000004');
INSERT INTO physical_presence(id,block_id,enrollment_id,person_id,recorded_by,arrived_at) VALUES ('00000000-0000-4000-8000-000000002b27','00000000-0000-4000-8000-000000002b16','00000000-0000-4000-8000-000000001503','00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-000000001300',clock_timestamp()-interval '5 minutes');

SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',false);
SELECT becomuna_auth.instruction_sync_session_activity_plan('00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000002b12');
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001300',false);
SELECT becomuna_auth.open_instructional_session('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000002b12','00000000-0000-4000-8000-000000002b20');
-- Learner 000b is checked in through the canonical command.
SELECT becomuna_auth.record_room_presence('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000002b16','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-000000002b26',false);
RESET ROLE;

CREATE TEMP TABLE adult_departure_case(name text PRIMARY KEY, birth date);
GRANT SELECT ON adult_departure_case TO becomuna_app;
INSERT INTO adult_departure_case
SELECT c.name,c.birth FROM calendars cal,
 LATERAL (SELECT (now() AT TIME ZONE cal.timezone)::date AS local_date) l,
 LATERAL (VALUES
  ('unknown',NULL::date),
  ('minor_until_tomorrow',(l.local_date-interval '18 years'+interval '1 day')::date),
  ('eighteenth_birthday',(l.local_date-interval '18 years')::date)
 ) c(name,birth)
WHERE cal.id='00000000-0000-4000-8000-000000000090';

-- Minor or unknown age with an adult also present: closure stays blocked.
UPDATE person_operation_profiles SET birth_date=(SELECT birth FROM adult_departure_case WHERE name='unknown')
WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
SET ROLE becomuna_app;
DO $$ BEGIN BEGIN PERFORM becomuna_auth.finish_instructional_session('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000002b20','00000000-0000-4000-8000-000000002b21','00000000-0000-4000-8000-000000002b22'); RAISE EXCEPTION 'unknown-age learner did not block closure'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%learners still checked in%' THEN RAISE; END IF; END; END $$;
RESET ROLE;
UPDATE person_operation_profiles SET birth_date=(SELECT birth FROM adult_departure_case WHERE name='minor_until_tomorrow')
WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
SET ROLE becomuna_app;
DO $$ BEGIN BEGIN PERFORM becomuna_auth.finish_instructional_session('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000002b20','00000000-0000-4000-8000-000000002b21','00000000-0000-4000-8000-000000002b22'); RAISE EXCEPTION 'learner one day short of eighteen did not block closure'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%learners still checked in%' THEN RAISE; END IF; END; END $$;
RESET ROLE;

-- Both adults, but the session time zone cannot be resolved: no learner is
-- treated as an adult, so closure stays blocked.
UPDATE person_operation_profiles SET birth_date=(SELECT birth FROM adult_departure_case WHERE name='eighteenth_birthday')
WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
SAVEPOINT unresolved_zone;
UPDATE calendars SET timezone='Not/A_Zone' WHERE id='00000000-0000-4000-8000-000000000090';
SET ROLE becomuna_app;
DO $$ BEGIN BEGIN PERFORM becomuna_auth.finish_instructional_session('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000002b20','00000000-0000-4000-8000-000000002b21','00000000-0000-4000-8000-000000002b22'); RAISE EXCEPTION 'unresolved time zone allowed adult inference'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%learners still checked in%' THEN RAISE; END IF; END; END $$;
RESET ROLE;
ROLLBACK TO SAVEPOINT unresolved_zone;

-- Mixed room: the minor cannot be checked out directly (0116) and leaves
-- through release to a verified collector; the adult never checks out, and
-- the run closes.
SAVEPOINT mixed_room;
UPDATE person_operation_profiles SET birth_date=(SELECT birth FROM adult_departure_case WHERE name='minor_until_tomorrow')
WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES ('00000000-0000-4000-8000-000000002b40','00000000-0000-4000-8000-00000000000e','00000000-0000-4000-8000-00000000000b','{"kind":"care","instruction":true}','00000000-0000-4000-8000-00000000000c',now()-interval '1 day');
INSERT INTO pickup_authorizations(id,dependent_id,collector_id,guardian_authority_id,valid_from) VALUES ('00000000-0000-4000-8000-000000002b41','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000e','00000000-0000-4000-8000-000000002b40',now()-interval '1 day');
SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001300',false);
DO $$ BEGIN BEGIN PERFORM becomuna_auth.record_room_presence('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000002b16','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-000000002b26',true); RAISE EXCEPTION 'minor was checked out without release'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%requires release%' THEN RAISE; END IF; END; END $$;
SELECT becomuna_auth.instruction_checkout_presence('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000002b26','00000000-0000-4000-8000-00000000000e','00000000-0000-4000-8000-000000002b41','00000000-0000-4000-8000-000000002b42');
SELECT becomuna_auth.instruction_record_supervision_duty('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000002b17','00000000-0000-4000-8000-000000002b32','00000000-0000-4000-8000-000000002b33','check_out');
SELECT becomuna_auth.finish_instructional_session('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000002b20','00000000-0000-4000-8000-000000002b21','00000000-0000-4000-8000-000000002b22');
SELECT becomuna_auth.finish_instructional_session('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000002b20','00000000-0000-4000-8000-000000002b21','00000000-0000-4000-8000-000000002b22');
RESET ROLE;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM session_delivery_runs r JOIN class_sessions s ON s.id=r.session_id
  JOIN physical_presence adult ON adult.id='00000000-0000-4000-8000-000000002b27'
  JOIN physical_presence minor ON minor.id='00000000-0000-4000-8000-000000002b26'
  WHERE r.id='00000000-0000-4000-8000-000000002b20' AND r.state='ended' AND s.state='completed'
   AND adult.departed_at=r.ended_at AND minor.departed_at<r.ended_at)
 THEN RAISE EXCEPTION 'mixed room closure evidence incomplete'; END IF;
 IF (SELECT count(*) FROM session_control_events WHERE run_id='00000000-0000-4000-8000-000000002b20' AND command='end')<>1
 THEN RAISE EXCEPTION 'closure replay was not idempotent'; END IF;
 IF EXISTS(SELECT 1 FROM pickup_events pe WHERE pe.presence_id='00000000-0000-4000-8000-000000002b27')
 THEN RAISE EXCEPTION 'adult departure required a pickup release'; END IF;
 IF (SELECT count(*) FROM pickup_events pe WHERE pe.presence_id='00000000-0000-4000-8000-000000002b26' AND pe.decision='released')<>1
 THEN RAISE EXCEPTION 'minor release was not recorded'; END IF;
END $$;
ROLLBACK TO SAVEPOINT mixed_room;

-- 0116 safe pickup reads: the roster states each learner's departure rule,
-- and supervising staff read only currently verified collectors for a
-- learner who requires release. A custody hold, an adult, a revoked
-- authorization or an actor outside the block's staff yields none.
SAVEPOINT safe_pickup_reads;
UPDATE person_operation_profiles SET birth_date=(SELECT birth FROM adult_departure_case WHERE name='minor_until_tomorrow')
WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES ('00000000-0000-4000-8000-000000002b50','00000000-0000-4000-8000-00000000000e','00000000-0000-4000-8000-00000000000b','{"kind":"care","instruction":true}','00000000-0000-4000-8000-00000000000c',now()-interval '1 day');
INSERT INTO pickup_authorizations(id,dependent_id,collector_id,guardian_authority_id,valid_from,revoked_at) VALUES
 ('00000000-0000-4000-8000-000000002b51','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000e','00000000-0000-4000-8000-000000002b50',now()-interval '1 day',NULL),
 ('00000000-0000-4000-8000-000000002b52','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000c','00000000-0000-4000-8000-000000002b50',now()-interval '1 day',now()-interval '1 hour');
SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001300',false);
DO $$ BEGIN
 IF (SELECT departure FROM becomuna_auth.instruction_supervision_block_roster('00000000-0000-4000-8000-000000002b16',100,NULL)
     WHERE person_id='00000000-0000-4000-8000-00000000000b') IS DISTINCT FROM 'release_required'
 THEN RAISE EXCEPTION 'minor roster row does not require release'; END IF;
 IF (SELECT string_agg(authorization_id::text||'/'||collector_id::text,',')
     FROM becomuna_auth.instruction_presence_release_collectors('00000000-0000-4000-8000-000000002b26'))
    IS DISTINCT FROM '00000000-0000-4000-8000-000000002b51/00000000-0000-4000-8000-00000000000e'
 THEN RAISE EXCEPTION 'release collectors are not exactly the verified collector'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_auth.instruction_presence_release_collectors('00000000-0000-4000-8000-000000002b27'))
 THEN RAISE EXCEPTION 'an adult presence listed release collectors'; END IF;
END $$;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',false);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM becomuna_auth.instruction_presence_release_collectors('00000000-0000-4000-8000-000000002b26'))
 THEN RAISE EXCEPTION 'an actor outside the block staff read release collectors'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_auth.instruction_supervision_block_roster('00000000-0000-4000-8000-000000002b16',100,NULL))
 THEN RAISE EXCEPTION 'an actor outside the block staff read the roster'; END IF;
END $$;
RESET ROLE;
-- On the eighteenth birthday (session local date) the same learner leaves on
-- their own and has no release collectors.
UPDATE person_operation_profiles SET birth_date=(SELECT birth FROM adult_departure_case WHERE name='eighteenth_birthday')
WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001300',false);
DO $$ BEGIN
 IF (SELECT departure FROM becomuna_auth.instruction_supervision_block_roster('00000000-0000-4000-8000-000000002b16',100,NULL)
     WHERE person_id='00000000-0000-4000-8000-00000000000b') IS DISTINCT FROM 'self'
 THEN RAISE EXCEPTION 'adult roster row is not self departure'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_auth.instruction_presence_release_collectors('00000000-0000-4000-8000-000000002b26'))
 THEN RAISE EXCEPTION 'an adult listed release collectors'; END IF;
END $$;
RESET ROLE;
UPDATE person_operation_profiles SET birth_date=(SELECT birth FROM adult_departure_case WHERE name='minor_until_tomorrow')
WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
INSERT INTO custody_holds(id,dependent_id,recorded_by,reason,valid_from) VALUES ('00000000-0000-4000-8000-000000002b53','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000c','Court order',now()-interval '1 hour');
SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001300',false);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM becomuna_auth.instruction_presence_release_collectors('00000000-0000-4000-8000-000000002b26'))
 THEN RAISE EXCEPTION 'a custody hold still listed release collectors'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF has_function_privilege('becomuna_app','becomuna_auth.instruction_learner_is_adult(uuid,uuid,timestamptz)','EXECUTE')
  OR has_function_privilege('public','becomuna_auth.instruction_presence_release_collectors(uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'safe pickup function privileges are too broad'; END IF;
END $$;
ROLLBACK TO SAVEPOINT safe_pickup_reads;

-- Learner 000b turns eighteen today (session local date): both adults stay
-- in the room and the run still closes.
SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001300',false);
SELECT becomuna_auth.instruction_record_supervision_duty('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000002b17','00000000-0000-4000-8000-000000002b32','00000000-0000-4000-8000-000000002b33','check_out');
SELECT becomuna_auth.finish_instructional_session('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000002b20','00000000-0000-4000-8000-000000002b21','00000000-0000-4000-8000-000000002b22');
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM physical_presence pp JOIN session_delivery_runs r ON r.id='00000000-0000-4000-8000-000000002b20'
  WHERE pp.block_id='00000000-0000-4000-8000-000000002b16' AND pp.departed_at=r.ended_at AND r.state='ended')<>2
 THEN RAISE EXCEPTION 'adult presences were not closed at closure'; END IF;
END $$;
ROLLBACK;
\echo 'classroom adult departure passed (rolled back)'
