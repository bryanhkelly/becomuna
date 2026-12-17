-- Candidate notification producers for migration 0098 (WS-COMMUNICATIONS).
-- Not applied anywhere. In-app intents only: no email or SMS delivery claim,
-- and no grades, reasons, names or free text in payloads.
--
-- Recipients follow the same rule as the existing family reads: the person
-- the record is about, and each guardian whose current authority over that
-- person includes the purpose and who holds a current guardian role in scope
-- for the record's operation. Each notification id is derived from the
-- source record and recipient, so a replayed insert writes nothing new.

CREATE FUNCTION becomuna_auth.notification_guardians(
  p_subject uuid, p_operation uuid, p_purpose text
) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT DISTINCT ga.guardian_id
  FROM public.guardian_authorities ga
  WHERE p_subject IS NOT NULL AND p_operation IS NOT NULL
    AND ga.dependent_id=p_subject
    AND ga.revoked_at IS NULL AND ga.valid_from<=transaction_timestamp()
    AND (ga.valid_to IS NULL OR ga.valid_to>transaction_timestamp())
    AND ga.scope @> jsonb_build_object(p_purpose,true)
    AND EXISTS (
      SELECT 1 FROM public.role_assignments ra
      JOIN public.roles r ON r.id=ra.role_id AND r.code='guardian'
      JOIN public.role_permissions rp ON rp.role_id=r.id
      JOIN public.permissions perm ON perm.id=rp.permission_id
        AND perm.code='guardian_relationship'
      WHERE ra.person_id=ga.guardian_id
        AND ra.revoked_at IS NULL AND ra.valid_from<=transaction_timestamp()
        AND (ra.valid_to IS NULL OR ra.valid_to>transaction_timestamp())
        AND becomuna_auth.scope_matches(ra.scope_id,p_operation,NULL,NULL)
    )
$$;

-- An unexcused absence notifies guardians with attendance authority. A later
-- current record for the same enrollment and day that is not an absence
-- archives those notifications, so a correction does not leave a stale alert.
CREATE FUNCTION becomuna_auth.notify_daily_absence()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  v_learner uuid;
  v_operation uuid;
  v_guardian uuid;
  v_payload jsonb;
  v_id uuid;
BEGIN
  IF NOT NEW.is_current THEN
    RETURN NEW;
  END IF;
  IF NEW.state<>'absent' THEN
    UPDATE public.notifications n SET state='archived'
    WHERE n.kind='workflow'
      AND n.state IN ('unread','read')
      AND n.payload->>'event'='attendance.absence.recorded'
      AND n.payload->>'enrollmentId'=NEW.enrollment_id::text
      AND n.payload->>'attendanceDate'=NEW.attendance_date::text;
    RETURN NEW;
  END IF;
  SELECT e.person_id,d.operation_id INTO v_learner,v_operation
  FROM public.enrollments e JOIN public.deployments d ON d.id=e.deployment_id
  WHERE e.id=NEW.enrollment_id;
  IF v_learner IS NULL OR v_operation IS NULL THEN
    RETURN NEW;
  END IF;
  v_payload:=jsonb_build_object(
    'event','attendance.absence.recorded',
    'attendanceId',NEW.id::text,
    'enrollmentId',NEW.enrollment_id::text,
    'attendanceDate',NEW.attendance_date::text,
    'family',true);
  FOR v_guardian IN
    SELECT becomuna_auth.notification_guardians(v_learner,v_operation,'attendance')
  LOOP
    v_id:=md5('absence-notification:'||NEW.id::text||':'||v_guardian::text)::uuid;
    INSERT INTO public.notifications(id,person_id,kind,payload,state)
    VALUES(v_id,v_guardian,'workflow',v_payload,'unread')
    ON CONFLICT(id) DO NOTHING;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_daily_absence AFTER INSERT ON public.daily_attendance
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_daily_absence();

-- A recorded enrollment outcome notifies the learner and guardians with
-- enrollment authority. Pending applications and baseline rows do not.
CREATE FUNCTION becomuna_auth.notify_enrollment_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  v_recipient uuid;
  v_id uuid;
BEGIN
  IF NEW.event_kind NOT IN ('created','changed')
     OR NEW.state NOT IN ('active','withdrawn','transferred','completed','cancelled')
     OR NEW.person_id IS NULL THEN
    RETURN NEW;
  END IF;
  FOR v_recipient IN
    SELECT NEW.person_id
    UNION
    SELECT becomuna_auth.notification_guardians(NEW.person_id,NEW.operation_id,'enrollment')
  LOOP
    v_id:=md5('enrollment-notification:'||NEW.id::text||':'||v_recipient::text)::uuid;
    INSERT INTO public.notifications(id,person_id,kind,payload,state)
    VALUES(v_id,v_recipient,'workflow',jsonb_build_object(
      'event','enrollment.changed',
      'lifecycleEventId',NEW.id::text,
      'enrollmentId',NEW.enrollment_id::text,
      'classId',NEW.class_id::text,
      'state',NEW.state,
      'family',v_recipient<>NEW.person_id),'unread')
    ON CONFLICT(id) DO NOTHING;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_enrollment_change AFTER INSERT ON public.enrollment_lifecycle_events
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_enrollment_change();

REVOKE ALL ON FUNCTION becomuna_auth.notification_guardians(uuid,uuid,text),
  becomuna_auth.notify_daily_absence(),
  becomuna_auth.notify_enrollment_change()
FROM PUBLIC,becomuna_app;
