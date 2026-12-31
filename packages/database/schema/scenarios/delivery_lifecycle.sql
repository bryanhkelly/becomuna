-- Execute a current facilitated Session, accepted handoff and closure with historical evidence.
BEGIN;
-- Use the current cohort, not the historical June deployment.
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at) VALUES ('00000000-0000-4000-8000-000000001a30','00000000-0000-4000-8000-000000001500','Current facilitated cohort','active','facilitated',now()-interval '1 hour',now()+interval '1 day');
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000001a31','00000000-0000-4000-8000-000000001a30','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now()-interval '30 minutes','00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004');
INSERT INTO permissions(id,code) VALUES ('00000000-0000-4000-8000-000000001a00','manage_delivery'),('00000000-0000-4000-8000-000000001a01','manage_supervision'),('00000000-0000-4000-8000-000000001a2d','write_catalog') ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id) SELECT v.id::uuid,v.role_id::uuid,p.id FROM (VALUES ('00000000-0000-4000-8000-000000001a02','00000000-0000-4000-8000-0000000000a5'),('00000000-0000-4000-8000-000000001a04','00000000-0000-4000-8000-000000001806')) v(id,role_id) CROSS JOIN permissions p WHERE p.code='manage_delivery';
INSERT INTO role_permissions(id,role_id,permission_id) VALUES ('00000000-0000-4000-8000-000000001a05','00000000-0000-4000-8000-0000000000a5','00000000-0000-4000-8000-000000001808');
INSERT INTO role_permissions(id,role_id,permission_id) SELECT '00000000-0000-4000-8000-000000001a03','00000000-0000-4000-8000-0000000000a5',id FROM permissions WHERE code='manage_supervision';
INSERT INTO role_permissions(id,role_id,permission_id) SELECT '00000000-0000-4000-8000-000000001a2e','00000000-0000-4000-8000-0000000000a5',id FROM permissions WHERE code='write_catalog';
INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,purpose,basis,consent_id,valid_from,valid_to) VALUES ('00000000-0000-4000-8000-000000001a06','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000c','00000000-0000-4000-8000-0000000000a4','00000000-0000-4000-8000-0000000000a7','00000000-0000-4000-8000-000000001808','00000000-0000-4000-8000-00000000000b','instruction','consent','00000000-0000-4000-8000-0000000000a9',now()-interval '1 hour',now()+interval '1 day');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES ('00000000-0000-4000-8000-000000001a10','00000000-0000-4000-8000-000000000090','Current facilitated Session','instruction',now()-interval '10 minutes',now()+interval '1 hour','scheduled');
INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state) VALUES ('00000000-0000-4000-8000-000000001a11','00000000-0000-4000-8000-000000001a10','00000000-0000-4000-8000-000000001301',now()-interval '10 minutes',now()+interval '1 hour','confirmed');
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES ('00000000-0000-4000-8000-000000001a12','00000000-0000-4000-8000-000000001a30','facilitated','00000000-0000-4000-8000-000000001a10','scheduled');
INSERT INTO session_staff(id,session_id,person_id,role) VALUES ('00000000-0000-4000-8000-000000001a13','00000000-0000-4000-8000-000000001a12','00000000-0000-4000-8000-000000001300','facilitator'),('00000000-0000-4000-8000-000000001a14','00000000-0000-4000-8000-000000001a12','00000000-0000-4000-8000-00000000000c','facilitator');
INSERT INTO session_participants(id,session_id,class_enrollment_id) VALUES ('00000000-0000-4000-8000-000000001a15','00000000-0000-4000-8000-000000001a12','00000000-0000-4000-8000-000000001a31');
INSERT INTO supervision_blocks(id,operation_id,event_id,space_id) VALUES ('00000000-0000-4000-8000-000000001a16','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000001a10','00000000-0000-4000-8000-000000001301');
INSERT INTO supervision_staff(id,block_id,person_id,role,staff_assignment_id,operation_id,assigned_by,assigned_at) VALUES ('00000000-0000-4000-8000-000000001a17','00000000-0000-4000-8000-000000001a16','00000000-0000-4000-8000-000000001300','primary','00000000-0000-4000-8000-000000001308','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000000c',now()-interval '10 minutes'),('00000000-0000-4000-8000-000000001a18','00000000-0000-4000-8000-000000001a16','00000000-0000-4000-8000-00000000000c','backup','00000000-0000-4000-8000-000000001307','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000000c',now()-interval '10 minutes');
INSERT INTO supervision_duty_events(id,block_id,person_id,kind,occurred_at,recorded_by,supervision_staff_id,staff_assignment_id,request_key) VALUES ('00000000-0000-4000-8000-000000001a19','00000000-0000-4000-8000-000000001a16','00000000-0000-4000-8000-000000001300','check_in',now()-interval '5 minutes','00000000-0000-4000-8000-000000001300','00000000-0000-4000-8000-000000001a17','00000000-0000-4000-8000-000000001308','00000000-0000-4000-8000-000000001a19');
SET ROLE becomuna_app;
-- 0089: staff author, review, publish and adopt the Class curriculum, then
-- sync the Session plan, all through the canonical functions.
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',false);
SELECT becomuna_auth.author_curriculum('00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000001a50','00000000-0000-4000-8000-000000001a51','Facilitated practice','FAC-PRACTICE',1,
 '[{"id":"00000000-0000-4000-8000-000000001a52","title":"Practice","lessons":[{"id":"00000000-0000-4000-8000-000000001a53","title":"Practice together","activities":[{"id":"00000000-0000-4000-8000-000000001a54","title":"Practice prompt","kind":"reading","assetId":null,"linkId":null}]}]}]'::jsonb);
SELECT becomuna_auth.review_curriculum('00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000001a51','00000000-0000-4000-8000-000000001a55','approved','facilitated-practice-review');
SELECT becomuna_auth.publish_curriculum('00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000001a51','00000000-0000-4000-8000-000000001a56');
SELECT becomuna_auth.adopt_curriculum('00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000001a30','00000000-0000-4000-8000-000000001a51','00000000-0000-4000-8000-000000001a2b','00000000-0000-4000-8000-000000001a2c');
SELECT becomuna_auth.instruction_sync_session_activity_plan('00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000001a12');
DO $$ BEGIN IF (SELECT count(*) FROM becomuna_auth.instruction_read_session_activity_plan('00000000-0000-4000-8000-000000001a12'))<>1 THEN RAISE EXCEPTION 'session plan not synced from adopted curriculum'; END IF; END $$;
-- 0097: assigned session staff with delivery authority plan the occurrence
-- without catalog authority; a learner cannot.
RESET ROLE;
DELETE FROM role_permissions WHERE id='00000000-0000-4000-8000-000000001a2e';
SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001300',false);
SELECT becomuna_auth.instruction_sync_session_activity_plan('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000001a12');
SELECT becomuna_auth.instruction_set_session_activity_plan('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000001a12',ARRAY['00000000-0000-4000-8000-000000001a54']::uuid[]);
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',false);
DO $$ BEGIN BEGIN PERFORM becomuna_auth.instruction_sync_session_activity_plan('00000000-0000-4000-8000-000000001702','synthetic-command-0','00000000-0000-4000-8000-000000001a12'); RAISE EXCEPTION 'learner synced a session plan'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $$;
RESET ROLE;
INSERT INTO role_permissions(id,role_id,permission_id) SELECT '00000000-0000-4000-8000-000000001a2e','00000000-0000-4000-8000-0000000000a5',id FROM permissions WHERE code='write_catalog';
SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',false);
DO $$ BEGIN BEGIN PERFORM becomuna_auth.open_instructional_session('00000000-0000-4000-8000-000000001702','synthetic-command-0','00000000-0000-4000-8000-000000001a12','00000000-0000-4000-8000-000000001a20'); RAISE EXCEPTION 'learner opened delivery'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $$;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',false);
DO $$ BEGIN BEGIN PERFORM becomuna_auth.accept_room_handoff('00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000001a16','00000000-0000-4000-8000-000000001a17','00000000-0000-4000-8000-000000001a18','00000000-0000-4000-8000-000000001a23','00000000-0000-4000-8000-000000001a24','00000000-0000-4000-8000-000000001a25','Accepted staff handoff'); RAISE EXCEPTION 'unchecked backup accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%handoff requires%' THEN RAISE; END IF; END; END $$;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001300',false);
SELECT becomuna_auth.open_instructional_session('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000001a12','00000000-0000-4000-8000-000000001a20');
SELECT becomuna_auth.open_instructional_session('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000001a12','00000000-0000-4000-8000-000000001a20');
SELECT becomuna_auth.record_room_presence('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000001a16','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-000000001a26',false);
DO $$ BEGIN BEGIN PERFORM becomuna_auth.finish_instructional_session('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000001a20','00000000-0000-4000-8000-000000001a21','00000000-0000-4000-8000-000000001a22'); RAISE EXCEPTION 'session closed with learners in room'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%learners still checked in%' THEN RAISE; END IF; END; END $$;
RESET ROLE;
INSERT INTO session_device_connections(id,run_id,participant_id,client_id,connected_at,registered_device_id,device_policy_id) VALUES ('00000000-0000-4000-8000-000000001a27','00000000-0000-4000-8000-000000001a20','00000000-0000-4000-8000-000000001a15','00000000-0000-4000-8000-000000001a28',clock_timestamp(),'00000000-0000-4000-8000-000000001201','00000000-0000-4000-8000-000000001200');
INSERT INTO session_activity_releases(id,run_id,released_by,prompt,released_at) VALUES ('00000000-0000-4000-8000-000000001a29','00000000-0000-4000-8000-000000001a20','00000000-0000-4000-8000-000000001300','{"question":"Practice together"}',clock_timestamp());
INSERT INTO supervision_duty_events(id,block_id,person_id,kind,occurred_at,recorded_by,supervision_staff_id,staff_assignment_id,request_key) VALUES ('00000000-0000-4000-8000-000000001a2a','00000000-0000-4000-8000-000000001a16','00000000-0000-4000-8000-00000000000c','check_in',clock_timestamp(),'00000000-0000-4000-8000-00000000000c','00000000-0000-4000-8000-000000001a18','00000000-0000-4000-8000-000000001307','00000000-0000-4000-8000-000000001a2a');
UPDATE site_device_registrations SET state='suspended' WHERE id='00000000-0000-4000-8000-000000001201';
SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',false);
SELECT becomuna_auth.accept_room_handoff('00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000001a16','00000000-0000-4000-8000-000000001a17','00000000-0000-4000-8000-000000001a18','00000000-0000-4000-8000-000000001a23','00000000-0000-4000-8000-000000001a24','00000000-0000-4000-8000-000000001a25','Accepted staff handoff');
SELECT becomuna_auth.accept_room_handoff('00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000001a16','00000000-0000-4000-8000-000000001a17','00000000-0000-4000-8000-000000001a18','00000000-0000-4000-8000-000000001a23','00000000-0000-4000-8000-000000001a24','00000000-0000-4000-8000-000000001a25','Accepted staff handoff');
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001300',false);
DO $$ BEGIN BEGIN PERFORM becomuna_auth.finish_instructional_session('00000000-0000-4000-8000-00000000170e','synthetic-command-3','00000000-0000-4000-8000-000000001a20','00000000-0000-4000-8000-000000001a21','00000000-0000-4000-8000-000000001a22'); RAISE EXCEPTION 'released primary closed delivery'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $$;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',false);
-- Learner 000b has no recorded birth date: direct check-out is refused
-- (0116), and the learner is released to a verified collector.
DO $$ BEGIN BEGIN PERFORM becomuna_auth.record_room_presence('00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000001a16','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-000000001a26',true); RAISE EXCEPTION 'unknown-age learner checked out without release'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%requires release%' THEN RAISE; END IF; END; END $$;
RESET ROLE;
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES ('00000000-0000-4000-8000-000000001a40','00000000-0000-4000-8000-00000000000e','00000000-0000-4000-8000-00000000000b','{"kind":"care","instruction":true}','00000000-0000-4000-8000-00000000000c',now()-interval '1 day');
INSERT INTO pickup_authorizations(id,dependent_id,collector_id,guardian_authority_id,valid_from) VALUES ('00000000-0000-4000-8000-000000001a41','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000e','00000000-0000-4000-8000-000000001a40',now()-interval '1 day');
SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',false);
SELECT becomuna_auth.instruction_checkout_presence('00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000001a26','00000000-0000-4000-8000-00000000000e','00000000-0000-4000-8000-000000001a41','00000000-0000-4000-8000-000000001a42');
SELECT becomuna_auth.instruction_record_supervision_duty('00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000001a23','00000000-0000-4000-8000-000000001a32','00000000-0000-4000-8000-000000001a33','check_out');
SELECT becomuna_auth.finish_instructional_session('00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000001a20','00000000-0000-4000-8000-000000001a21','00000000-0000-4000-8000-000000001a22');
SELECT becomuna_auth.finish_instructional_session('00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000001a20','00000000-0000-4000-8000-000000001a21','00000000-0000-4000-8000-000000001a22');
RESET ROLE;
UPDATE site_device_registrations SET state='active' WHERE id='00000000-0000-4000-8000-000000001201';
-- Retire the collector so later scenarios start without one for 000b.
UPDATE pickup_authorizations SET revoked_at=now() WHERE id='00000000-0000-4000-8000-000000001a41';
COMMIT;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM class_sessions s JOIN session_delivery_runs r ON r.session_id=s.id
 JOIN session_device_connections dc ON dc.run_id=r.id JOIN session_activity_releases ar ON ar.run_id=r.id
 JOIN resource_reservations rr ON rr.event_id=s.event_id JOIN calendar_events ev ON ev.id=s.event_id
 JOIN session_control_events ce ON ce.run_id=r.id
 WHERE s.id='00000000-0000-4000-8000-000000001a12' AND s.state='completed' AND ev.state='completed' AND r.state='ended'
 AND dc.disconnected_at=r.ended_at AND ar.closed_at=r.ended_at AND rr.state='released' AND ce.command='end' AND ce.actor_id='00000000-0000-4000-8000-00000000000c')
 THEN RAISE EXCEPTION 'delivery lifecycle evidence incomplete'; END IF;
 IF NOT EXISTS(SELECT 1 FROM supervision_staff n JOIN supervision_staff p ON p.id=n.replaces_id JOIN supervision_duty_events e ON e.handoff_to_id=n.id
 JOIN physical_presence pp ON pp.block_id=n.block_id WHERE n.id='00000000-0000-4000-8000-000000001a23' AND p.released_at=n.assigned_at
 AND p.person_id='00000000-0000-4000-8000-000000001300' AND n.person_id='00000000-0000-4000-8000-00000000000c' AND e.kind='handoff' AND pp.id='00000000-0000-4000-8000-000000001a26' AND pp.departed_at IS NOT NULL)
 THEN RAISE EXCEPTION 'handoff evidence incomplete'; END IF;
END $$;
