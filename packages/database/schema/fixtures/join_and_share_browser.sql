-- Disposable browser regression only, applied just before the join and share
-- journey. A live online Class of the study-groups deployment, taught by the
-- synthetic teacher, with Ada and Theo enrolled and its session running. It has
-- no online room yet, and nobody has shared a record with the teacher in it.
BEGIN;
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at)
VALUES('10000013-0000-4000-8000-000000000001','1000000b-0000-4000-8000-000000000005','Browser live algebra','active','online_live',now()-interval '1 day',now()+interval '30 days');
INSERT INTO entity_refs(id,class_id,kind)
VALUES('10000013-0000-4000-8000-000000000002','10000013-0000-4000-8000-000000000001','class');
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from)
VALUES('10000013-0000-4000-8000-000000000003','10000013-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000001003','teacher',now()-interval '1 hour');
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
VALUES('10000013-0000-4000-8000-000000000004','10000013-0000-4000-8000-000000000001','1000000b-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000001001','active','noncredit',now()-interval '1 hour','1000000b-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000003001'),
('10000013-0000-4000-8000-000000000005','10000013-0000-4000-8000-000000000001','1000000d-0000-4000-8000-000000000072','1000000d-0000-4000-8000-000000000070','active','noncredit',now()-interval '1 hour','1000000b-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000003001');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
VALUES('10000013-0000-4000-8000-000000000006','1000000a-0000-4000-8000-000000003001','Browser live algebra session','instruction',now()-interval '10 minutes',now()+interval '2 hours','scheduled');
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state,actual_start)
VALUES('10000013-0000-4000-8000-000000000007','10000013-0000-4000-8000-000000000001','online_live','10000013-0000-4000-8000-000000000006','in_progress',now()-interval '10 minutes');
INSERT INTO session_staff(id,session_id,person_id,role)
VALUES('10000013-0000-4000-8000-000000000008','10000013-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000001003','teacher');
INSERT INTO session_participants(id,session_id,class_enrollment_id)
VALUES('10000013-0000-4000-8000-000000000009','10000013-0000-4000-8000-000000000007','10000013-0000-4000-8000-000000000004'),
('10000013-0000-4000-8000-00000000000a','10000013-0000-4000-8000-000000000007','10000013-0000-4000-8000-000000000005');
INSERT INTO session_delivery_runs(id,session_id,delivery_mode,facilitator_id,state,started_at)
VALUES('10000013-0000-4000-8000-00000000000b','10000013-0000-4000-8000-000000000007','online_live','10000000-0000-4000-8000-000000001003','running',now()-interval '10 minutes');
-- Ruth already holds instruction care authority for Theo. Reading his
-- enrollments, which names the class to share in, needs enrollment as well.
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
VALUES('10000013-0000-4000-8000-00000000000c','10000000-0000-4000-8000-000000001005','1000000d-0000-4000-8000-000000000070','{"kind":"care","enrollment":true}','10000000-0000-4000-8000-000000001006',now()-interval '1 hour');
-- Only synthetic role assignments are affected. Production policy is unchanged.
SELECT becomuna_auth.ensure_role_permission(ra.role_id,'read_learner')
FROM role_assignments ra WHERE ra.id='10000006-0000-4000-8000-000000001003';
COMMIT;
