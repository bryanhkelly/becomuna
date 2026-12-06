-- Disposable browser regression only. Builds on study_groups_browser.sql:
-- one in-progress live session of the same native Class, hosted by the
-- synthetic teacher, with the enrolled synthetic learner as its participant.
-- Attendance itself is recorded and corrected through the application.
BEGIN;
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
VALUES('1000000c-0000-4000-8000-000000000001','1000000a-0000-4000-8000-000000003001',
  'Browser attendance session','instruction',now()-interval '30 minutes',now()+interval '30 minutes','scheduled');
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state,actual_start)
VALUES('1000000c-0000-4000-8000-000000000002','1000000b-0000-4000-8000-000000000007','online_live',
  '1000000c-0000-4000-8000-000000000001','in_progress',now()-interval '30 minutes');
INSERT INTO session_staff(id,session_id,person_id,role)
VALUES('1000000c-0000-4000-8000-000000000003','1000000c-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000001003','facilitator');
INSERT INTO session_participants(id,session_id,class_enrollment_id)
VALUES('1000000c-0000-4000-8000-000000000004','1000000c-0000-4000-8000-000000000002',
  '1000000b-0000-4000-8000-00000000000a');
-- Attendance needs its own class-scoped grant under the learner's existing
-- instruction consent; read_learner alone does not authorize recording.
INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,purpose,basis,consent_id,valid_from,valid_to)
SELECT '1000000c-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000001001','10000000-0000-4000-8000-000000001003',
  '1000000b-0000-4000-8000-000000000008','10000006-0000-4000-8000-000000001003',p.id,
  '10000000-0000-4000-8000-000000001001','instruction','consent','1000000b-0000-4000-8000-00000000000f',
  now()-interval '1 hour',now()+interval '30 days'
FROM permissions p WHERE p.code='write_attendance';
-- Only synthetic role assignments are affected. Production policy is unchanged.
SELECT becomuna_auth.ensure_role_permission(ra.role_id,'write_attendance')
FROM role_assignments ra WHERE ra.id='10000006-0000-4000-8000-000000001003';
COMMIT;
