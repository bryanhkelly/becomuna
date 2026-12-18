-- 0118 Class age policy. Eligibility is enforced on every enrollment path
-- by the class_enrollments trigger; room departure follows the Class
-- designation. Runs after delivery_lifecycle.sql and
-- classroom_adult_departure.sql (class 1a30, learner 000b with enrollment
-- 1502, staff 1300 with write_presence). Rolled back.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002c01','00000000-0000-4000-8000-000000001a30','00000000-0000-4000-8000-000000001503','00000000-0000-4000-8000-000000000014','active','noncredit',now()-interval '30 minutes','00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES ('00000000-0000-4000-8000-000000002c10','00000000-0000-4000-8000-000000000090','Age policy Session','instruction',now()-interval '10 minutes',now()+interval '1 hour','scheduled');
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES ('00000000-0000-4000-8000-000000002c12','00000000-0000-4000-8000-000000001a30','facilitated','00000000-0000-4000-8000-000000002c10','scheduled');
INSERT INTO session_staff(id,session_id,person_id,role) VALUES ('00000000-0000-4000-8000-000000002c13','00000000-0000-4000-8000-000000002c12','00000000-0000-4000-8000-000000001300','facilitator'),('00000000-0000-4000-8000-000000002c14','00000000-0000-4000-8000-000000002c12','00000000-0000-4000-8000-00000000000c','facilitator');
INSERT INTO supervision_blocks(id,operation_id,event_id,space_id) VALUES ('00000000-0000-4000-8000-000000002c16','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000002c10','00000000-0000-4000-8000-000000001301');
INSERT INTO supervision_staff(id,block_id,person_id,role,staff_assignment_id,operation_id,assigned_by,assigned_at) VALUES ('00000000-0000-4000-8000-000000002c17','00000000-0000-4000-8000-000000002c16','00000000-0000-4000-8000-000000001300','primary','00000000-0000-4000-8000-000000001308','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000000c',now()-interval '10 minutes');
INSERT INTO supervision_duty_events(id,block_id,person_id,kind,occurred_at,recorded_by,supervision_staff_id,staff_assignment_id,request_key) VALUES ('00000000-0000-4000-8000-000000002c19','00000000-0000-4000-8000-000000002c16','00000000-0000-4000-8000-000000001300','check_in',now()-interval '5 minutes','00000000-0000-4000-8000-000000001300','00000000-0000-4000-8000-000000002c17','00000000-0000-4000-8000-000000001308','00000000-0000-4000-8000-000000002c19');
-- Fixture: learner 0014 is an adult (born 1990) already present in the room.
UPDATE person_operation_profiles SET birth_date=date '1990-05-01'
WHERE person_id='00000000-0000-4000-8000-000000000014' AND operation_id='00000000-0000-4000-8000-000000000004';
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date)
SELECT '00000000-0000-4000-8000-000000002c02','00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-000000000004','Adult learner',date '1990-05-01'
WHERE NOT EXISTS(SELECT 1 FROM person_operation_profiles WHERE person_id='00000000-0000-4000-8000-000000000014' AND operation_id='00000000-0000-4000-8000-000000000004');
INSERT INTO physical_presence(id,block_id,enrollment_id,person_id,recorded_by,arrived_at) VALUES ('00000000-0000-4000-8000-000000002c27','00000000-0000-4000-8000-000000002c16','00000000-0000-4000-8000-000000001503','00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-000000001300',clock_timestamp()-interval '5 minutes');

SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',false);
SELECT becomuna_auth.instruction_sync_session_activity_plan('00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000002c12');
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001300',false);
SELECT becomuna_auth.open_instructional_session('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000002c12','00000000-0000-4000-8000-000000002c20');
-- Learner 000b is checked in through the canonical command.
SELECT becomuna_auth.record_room_presence('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000002c16','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-000000002c26',false);
RESET ROLE;

-- The constraint refuses an 18+ Class that requires pickup and a half-set
-- designation.
DO $$ BEGIN BEGIN UPDATE classes SET age_classification='adult_only',authorized_pickup_required=true WHERE id='00000000-0000-4000-8000-000000001a30'; RAISE EXCEPTION '18+ Class accepted a pickup requirement'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%classes_age_policy_allowed%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE classes SET age_classification='minor_only' WHERE id='00000000-0000-4000-8000-000000001a30'; RAISE EXCEPTION 'half-set designation accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%classes_age_policy_allowed%' THEN RAISE; END IF; END; END $$;

-- Eligibility on placement, in a second Class of the same offering.
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at) VALUES ('00000000-0000-4000-8000-000000002c60','00000000-0000-4000-8000-000000001500','Age policy cohort','active','facilitated',now()-interval '1 hour',now()+interval '1 day');
UPDATE person_operation_profiles SET birth_date=NULL WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
SAVEPOINT legacy;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002c61','00000000-0000-4000-8000-000000002c60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004');
ROLLBACK TO SAVEPOINT legacy;
UPDATE classes SET age_classification='all_ages',authorized_pickup_required=true WHERE id='00000000-0000-4000-8000-000000002c60';
SAVEPOINT all_ages;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002c62','00000000-0000-4000-8000-000000002c60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004');
ROLLBACK TO SAVEPOINT all_ages;
UPDATE classes SET age_classification='adult_only',authorized_pickup_required=false WHERE id='00000000-0000-4000-8000-000000002c60';
DO $$ BEGIN BEGIN INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002c63','00000000-0000-4000-8000-000000002c60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004'); RAISE EXCEPTION 'unknown age placed in an 18+ Class'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%requires a recorded birth date%' THEN RAISE; END IF; END; END $$;
UPDATE person_operation_profiles SET birth_date=date '2015-06-01' WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
DO $$ BEGIN BEGIN INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002c64','00000000-0000-4000-8000-000000002c60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004'); RAISE EXCEPTION 'minor placed in an 18+ Class'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%not eligible%' THEN RAISE; END IF; END; END $$;
UPDATE person_operation_profiles SET birth_date=date '1990-06-01' WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
SAVEPOINT adult_ok;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002c65','00000000-0000-4000-8000-000000002c60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004');
ROLLBACK TO SAVEPOINT adult_ok;
UPDATE classes SET age_classification='minor_only',authorized_pickup_required=true WHERE id='00000000-0000-4000-8000-000000002c60';
DO $$ BEGIN BEGIN INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002c66','00000000-0000-4000-8000-000000002c60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004'); RAISE EXCEPTION 'adult placed in an under-18 Class'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%not eligible%' THEN RAISE; END IF; END; END $$;
UPDATE person_operation_profiles SET birth_date=date '2015-06-01' WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002c67','00000000-0000-4000-8000-000000002c60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004');
-- An existing active placement is not re-evaluated by unrelated updates,
-- but moving it into a Class it does not satisfy is refused.
UPDATE classes SET age_classification='adult_only',authorized_pickup_required=false WHERE id='00000000-0000-4000-8000-000000002c60';
UPDATE class_enrollments SET state='active' WHERE id='00000000-0000-4000-8000-000000002c67';
DO $$ BEGIN BEGIN UPDATE class_enrollments SET class_id='00000000-0000-4000-8000-000000002c60' WHERE id=(SELECT id FROM class_enrollments WHERE class_id='00000000-0000-4000-8000-000000001a30' AND person_id='00000000-0000-4000-8000-00000000000b' AND state='active' LIMIT 1); RAISE EXCEPTION 'minor moved into an 18+ Class'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%not eligible%' THEN RAISE; END IF; END; END $$;

-- Room departure follows the Class: an unset Class keeps the adult rule, an
-- under-18 Class that does not require pickup lets the minor leave on their
-- own, and one that requires pickup routes them to release.
UPDATE person_operation_profiles SET birth_date=date '2015-06-01' WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
UPDATE classes SET age_classification=NULL,authorized_pickup_required=NULL WHERE id='00000000-0000-4000-8000-000000001a30';
SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001300',false);
DO $$ BEGIN
 IF (SELECT departure FROM becomuna_auth.instruction_supervision_block_roster('00000000-0000-4000-8000-000000002c16',100,NULL) WHERE person_id='00000000-0000-4000-8000-00000000000b') IS DISTINCT FROM 'release_required'
 THEN RAISE EXCEPTION 'unset Class let a minor leave alone'; END IF;
END $$;
RESET ROLE;
UPDATE classes SET age_classification='minor_only',authorized_pickup_required=true WHERE id='00000000-0000-4000-8000-000000001a30';
SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001300',false);
DO $$ BEGIN
 IF (SELECT departure FROM becomuna_auth.instruction_supervision_block_roster('00000000-0000-4000-8000-000000002c16',100,NULL) WHERE person_id='00000000-0000-4000-8000-00000000000b') IS DISTINCT FROM 'release_required'
 THEN RAISE EXCEPTION 'pickup-required Class let a minor leave alone'; END IF;
END $$;
DO $$ BEGIN BEGIN PERFORM becomuna_auth.record_room_presence('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000002c16','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-000000002c26',true); RAISE EXCEPTION 'pickup-required minor checked out'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%requires release%' THEN RAISE; END IF; END; END $$;
RESET ROLE;
UPDATE classes SET age_classification='minor_only',authorized_pickup_required=false WHERE id='00000000-0000-4000-8000-000000001a30';
SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001300',false);
DO $$ BEGIN
 IF (SELECT departure FROM becomuna_auth.instruction_supervision_block_roster('00000000-0000-4000-8000-000000002c16',100,NULL) WHERE person_id='00000000-0000-4000-8000-00000000000b') IS DISTINCT FROM 'self'
 THEN RAISE EXCEPTION 'no-pickup Class still required release'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_auth.instruction_presence_release_collectors('00000000-0000-4000-8000-000000002c26'))
 THEN RAISE EXCEPTION 'a learner leaving alone listed release collectors'; END IF;
END $$;
SELECT becomuna_auth.record_room_presence('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000002c16','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-000000002c26',true);
-- 0130: the roster keeps the learner's latest presence after departure, so a
-- departure is visible; a new check-in becomes the latest, open presence.
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.instruction_supervision_block_roster('00000000-0000-4000-8000-000000002c16',100,NULL)
   WHERE person_id='00000000-0000-4000-8000-00000000000b' AND presence_id='00000000-0000-4000-8000-000000002c26' AND NOT on_site AND arrived_at IS NOT NULL)
 THEN RAISE EXCEPTION 'roster lost the departed presence'; END IF;
END $$;
SELECT becomuna_auth.record_room_presence('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000002c16','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-000000002c28',false);
DO $$ BEGIN
 IF (SELECT count(*) FROM becomuna_auth.instruction_supervision_block_roster('00000000-0000-4000-8000-000000002c16',100,NULL) WHERE person_id='00000000-0000-4000-8000-00000000000b')<>1
  OR NOT EXISTS(SELECT 1 FROM becomuna_auth.instruction_supervision_block_roster('00000000-0000-4000-8000-000000002c16',100,NULL)
   WHERE person_id='00000000-0000-4000-8000-00000000000b' AND presence_id='00000000-0000-4000-8000-000000002c28' AND on_site)
 THEN RAISE EXCEPTION 'roster did not return the latest open presence once'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM physical_presence WHERE id='00000000-0000-4000-8000-000000002c26' AND departed_at IS NOT NULL)
  OR EXISTS(SELECT 1 FROM pickup_events WHERE presence_id='00000000-0000-4000-8000-000000002c26')
 THEN RAISE EXCEPTION 'no-pickup departure evidence incomplete'; END IF;
 IF has_function_privilege('becomuna_app','becomuna_auth.class_age_eligibility(text,uuid,uuid,timestamptz)','EXECUTE')
  OR has_function_privilege('becomuna_app','becomuna_auth.instruction_learner_departs_alone(uuid,uuid,timestamptz)','EXECUTE')
  OR has_function_privilege('becomuna_app','becomuna_auth.enforce_class_age_policy()','EXECUTE')
  OR has_function_privilege('public','becomuna_auth.set_class_age_policy(uuid,text,uuid,text,boolean,uuid)','EXECUTE')
  OR NOT has_function_privilege('becomuna_app','becomuna_auth.set_class_age_policy(uuid,text,uuid,text,boolean,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'class age policy function privileges are wrong'; END IF;
END $$;
ROLLBACK;
\echo 'class age policy passed (rolled back)'
