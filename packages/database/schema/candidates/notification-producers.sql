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

-- Guardians who can read a learner's grades for a class. This is the
-- guardian-authority branch of effective_grant(read_gradebook) evaluated for
-- each grantee rather than the actor: a current individual access grant for
-- read_gradebook with basis guardian_authority and purpose learning, backed by
-- a current role assignment holding the permission and by current guardian
-- authority whose scope includes gradebook, with both grant and role in scope
-- for the class. Staff grants on other bases are not family recipients.
-- Kept alongside notification_guardians for guardians whose read access
-- comes from such a grant rather than from a guardian role in the operation.
CREATE FUNCTION becomuna_auth.notification_gradebook_guardians(
  p_subject uuid, p_operation uuid, p_deployment uuid, p_class uuid
) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT DISTINCT g.grantee_id
  FROM public.individual_access_grants g
  JOIN public.role_assignments ra ON ra.id=g.role_assignment_id AND ra.person_id=g.grantee_id
  JOIN public.role_permissions rp ON rp.role_id=ra.role_id AND rp.permission_id=g.permission_id
  JOIN public.permissions perm ON perm.id=g.permission_id AND perm.code='read_gradebook'
  JOIN public.guardian_authorities ga ON ga.id=g.guardian_authority_id
    AND ga.guardian_id=g.grantee_id AND ga.dependent_id=g.subject_id
  WHERE g.subject_id=p_subject AND g.basis='guardian_authority' AND g.purpose='learning'
    AND g.revoked_at IS NULL AND g.valid_from<=transaction_timestamp()
    AND g.valid_to>transaction_timestamp()
    AND ra.revoked_at IS NULL AND ra.valid_from<=transaction_timestamp()
    AND (ra.valid_to IS NULL OR ra.valid_to>transaction_timestamp())
    AND ga.revoked_at IS NULL AND ga.valid_from<=transaction_timestamp()
    AND (ga.valid_to IS NULL OR ga.valid_to>transaction_timestamp())
    AND ga.scope @> '{"gradebook":true}'::jsonb
    AND becomuna_auth.scope_matches(g.scope_id,p_operation,p_deployment,p_class)
    AND becomuna_auth.scope_matches(ra.scope_id,p_operation,p_deployment,p_class)
$$;

-- A released grade notifies the learner and the guardians who can read that
-- class's grades: those with gradebook guardian authority and a guardian
-- role (notification_guardians, the rule guardian-gradebook-access.sql adds
-- to authorized_class_gradebook), and those with an existing guardian-basis
-- grant (notification_gradebook_guardians). Release is the moment the learner
-- and family reads first show the revision, so drafts and unreleased
-- finalized revisions notify nobody. A release that supersedes an earlier
-- released revision is a correction, and archives the recipient's still-open
-- notifications about that evaluation. A feedback-only revision is announced
-- as feedback. Payloads carry identifiers only: no points, level, item title
-- or feedback text.
CREATE FUNCTION becomuna_auth.notify_grade_release()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  v_learner uuid;
  v_operation uuid;
  v_deployment uuid;
  v_event text;
  v_recipient uuid;
  v_id uuid;
BEGIN
  IF NEW.state<>'finalized' OR NEW.released_at IS NULL
     OR (TG_OP='UPDATE' AND OLD.released_at IS NOT NULL) THEN
    RETURN NEW;
  END IF;
  SELECT ce.person_id,ce.operation_id,ce.deployment_id
    INTO v_learner,v_operation,v_deployment
  FROM public.class_enrollments ce WHERE ce.id=NEW.class_enrollment_id;
  IF v_learner IS NULL OR v_operation IS NULL THEN
    RETURN NEW;
  END IF;
  v_event:=CASE
    WHEN EXISTS (
      SELECT 1 FROM public.evaluation_revisions x
      WHERE x.evaluation_id=NEW.evaluation_id AND x.id<>NEW.id
        AND x.revision<NEW.revision AND x.released_at IS NOT NULL
    ) THEN 'corrected'
    WHEN NEW.disposition='feedback_only' THEN 'feedback'
    ELSE 'released'
  END;
  FOR v_recipient IN
    SELECT v_learner
    UNION
    SELECT becomuna_auth.notification_guardians(v_learner,v_operation,'gradebook')
    UNION
    SELECT becomuna_auth.notification_gradebook_guardians(
      v_learner,v_operation,v_deployment,NEW.class_id)
  LOOP
    v_id:=md5('grade-notification:'||NEW.id::text||':'||v_recipient::text)::uuid;
    IF v_event='corrected' THEN
      UPDATE public.notifications n SET state='archived'
      WHERE n.person_id=v_recipient AND n.id<>v_id
        AND n.kind='academic' AND n.state IN ('unread','read')
        AND n.payload->>'source'='grade'
        AND n.payload->>'evaluationId'=NEW.evaluation_id::text;
    END IF;
    INSERT INTO public.notifications(id,person_id,kind,payload,state)
    VALUES(v_id,v_recipient,'academic',jsonb_build_object(
      'source','grade',
      'event',v_event,
      'evaluationId',NEW.evaluation_id::text,
      'revisionId',NEW.id::text,
      'classId',NEW.class_id::text,
      'hasFeedback',COALESCE(btrim(NEW.feedback),'')<>'',
      'family',v_recipient<>v_learner),'unread')
    ON CONFLICT(id) DO NOTHING;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_grade_release
AFTER INSERT OR UPDATE OF released_at ON public.evaluation_revisions
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_grade_release();

REVOKE ALL ON FUNCTION becomuna_auth.notification_guardians(uuid,uuid,text),
  becomuna_auth.notify_daily_absence(),
  becomuna_auth.notify_enrollment_change(),
  becomuna_auth.notification_gradebook_guardians(uuid,uuid,uuid,uuid),
  becomuna_auth.notify_grade_release()
FROM PUBLIC,becomuna_app;
