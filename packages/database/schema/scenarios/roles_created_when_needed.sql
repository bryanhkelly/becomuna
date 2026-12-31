-- Production creates a role when somebody is first given it, so a role must
-- get its permissions then, not from whichever migration ran beforehand.
-- Starts with no role holding any permission. Rolls back.
BEGIN;
DELETE FROM role_permissions;
DO $$
DECLARE expected record; actual text[];
BEGIN
  FOR expected IN SELECT * FROM (VALUES
    ('organization_administrator','organization','issue_academic_record,manage_completion,manage_delivery,manage_devices,manage_organization,manage_supervision,read_academic_record,read_attendance,read_catalog,read_directory,read_finance,read_gradebook,read_submission,record_completion,write_attendance,write_catalog,write_conference,write_enrollment,write_event,write_finance,write_gradebook'),
    ('site_leader','site','issue_academic_record,manage_delivery,manage_devices,manage_organization,read_academic_record,read_attendance,read_catalog,read_directory,read_gradebook,read_submission,record_completion,write_attendance,write_catalog,write_conference,write_enrollment,write_event,write_gradebook'),
    ('partner_administrator','organization','coordinate_partner,read_directory'),
    ('registrar','operation','issue_academic_record,read_academic_record,read_attendance,read_catalog,read_directory,write_attendance,write_catalog,write_conference,write_enrollment'),
    ('teacher','class','manage_delivery,read_gradebook,read_learner,read_submission,record_completion,write_conference,write_event,write_gradebook'),
    ('room_facilitator','site','facilitate_room,manage_delivery,write_presence'),
    ('safeguarding_team','operation','read_custody_status,read_directory,read_safeguarding,write_safeguarding'),
    ('health_staff','operation','read_directory,read_student_health,write_student_health'),
    ('support_coordinator','operation','read_directory,read_student_support,write_student_support'),
    ('finance','organization','read_finance,write_finance'),
    ('learner','class','read_learner'),
    ('guardian','operation','guardian_relationship')
  ) v(code, scope, permissions) LOOP
    PERFORM becomuna_auth.staff_role(expected.code, expected.scope);
    SELECT array_agg(p.code::text ORDER BY p.code) INTO actual
      FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
      JOIN roles r ON r.id = rp.role_id WHERE r.code = expected.code;
    IF actual IS DISTINCT FROM string_to_array(expected.permissions, ',') THEN
      RAISE EXCEPTION '% holds %, expected %', expected.code, actual, expected.permissions;
    END IF;
  END LOOP;
END $$;
ROLLBACK;
