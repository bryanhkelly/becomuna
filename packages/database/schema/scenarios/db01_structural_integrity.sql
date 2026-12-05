BEGIN;

-- DB-01 acceptance for the allocated structural migration.
-- Run after core.sql on a disposable database.
DO $scenario$
DECLARE
  op uuid := '00000000-0000-4000-8000-000000000004';
  c1 uuid := '00000000-0000-4000-8000-000000000010';
  c2 uuid := '00000000-0000-4000-8000-000000000017';
  e1 uuid := '00000000-0000-4000-8000-000000000012';
  e2 uuid := '00000000-0000-4000-8000-000000000019';
  teacher uuid := '00000000-0000-4000-8000-00000000000c';
  cal uuid := gen_random_uuid();
  ev uuid := gen_random_uuid();
  scope uuid;
  t1 uuid := gen_random_uuid();
  t2 uuid := gen_random_uuid();
  g1 uuid := gen_random_uuid();
  g2 uuid := gen_random_uuid();
  m1 uuid := gen_random_uuid();
  m2 uuid := gen_random_uuid();
  sess uuid := gen_random_uuid();
  att uuid := gen_random_uuid();
BEGIN
  INSERT INTO calendars(id,operation_id,name,timezone) VALUES(cal,op,'DB01 acceptance','UTC');
  INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
    VALUES(ev,cal,'Study','meeting','2026-06-10 17:00Z','2026-06-10 18:00Z','scheduled');
  SELECT id INTO scope FROM entity_refs WHERE operation_id=op AND kind='operation' LIMIT 1;
  IF scope IS NULL THEN
    scope := gen_random_uuid();
    INSERT INTO entity_refs(id,operation_id,kind) VALUES(scope,op,'operation');
  END IF;
  INSERT INTO work_tasks(id,scope_id,title,state) VALUES(t1,scope,'Prepare','pending'),(t2,scope,'Review','pending');
  INSERT INTO work_task_dependencies(id,task_id,prerequisite_id) VALUES(gen_random_uuid(),t2,t1);
  INSERT INTO study_groups(id,class_id,title,state) VALUES(g1,c1,'Study one','active'),(g2,c2,'Study two','active');
  INSERT INTO study_group_members(id,group_id,class_enrollment_id) VALUES(m1,g1,e1),(m2,g2,e2);
  INSERT INTO study_group_sessions(id,group_id,event_id) VALUES(sess,g1,ev);
  INSERT INTO study_group_attendance(id,session_id,member_id,recorded_by,state) VALUES(att,sess,m1,teacher,'present');
  UPDATE study_group_attendance SET state='excused' WHERE id=att;
  BEGIN
    UPDATE calendar_events SET ends_at=starts_at WHERE id=ev;
    RAISE EXCEPTION 'zero duration accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE calendar_events SET ends_at=starts_at-interval '1 second' WHERE id=ev;
    RAISE EXCEPTION 'negative duration accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO work_task_dependencies(id,task_id,prerequisite_id) VALUES(gen_random_uuid(),t1,t1);
    RAISE EXCEPTION 'self dependency accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO study_group_members(id,group_id,class_enrollment_id) VALUES(gen_random_uuid(),g1,e2);
    RAISE EXCEPTION 'cross-class member accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO study_group_attendance(id,session_id,member_id,recorded_by,state) VALUES(gen_random_uuid(),sess,m2,teacher,'present');
    RAISE EXCEPTION 'cross-group attendance accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    UPDATE study_groups SET class_id=c2 WHERE id=g1;
    RAISE EXCEPTION 'inconsistent group reassignment accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    UPDATE study_group_sessions SET group_id=g2 WHERE id=sess;
    RAISE EXCEPTION 'inconsistent session reassignment accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    UPDATE study_group_members SET class_id=c2 WHERE id=m1;
    RAISE EXCEPTION 'incorrect class pin accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    UPDATE study_group_attendance SET group_id=g2 WHERE id=att;
    RAISE EXCEPTION 'incorrect group pin accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  IF NOT EXISTS (SELECT 1 FROM study_group_members WHERE id=m1 AND class_id=c1)
    OR NOT EXISTS (SELECT 1 FROM study_group_attendance WHERE id=att AND group_id=g1 AND state='excused')
  THEN RAISE EXCEPTION 'valid facts or correction missing'; END IF;
  IF has_table_privilege('becomuna_app','public.study_group_members','INSERT,UPDATE,DELETE,SELECT')
    OR has_table_privilege('becomuna_app','public.study_group_attendance','INSERT,UPDATE,DELETE,SELECT')
    OR has_function_privilege('becomuna_app','becomuna_auth.db01_pin_study_member_class()','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.db01_pin_study_attendance_group()','EXECUTE')
  THEN RAISE EXCEPTION 'unexpected app access'; END IF;
END $scenario$;

ROLLBACK;
