-- WS-COMMUNICATIONS notifications (migration 0099-notification-feed).
-- Applied after 0113-classroom-adult-departure; 0100-0104 and 0113 do not
-- touch the objects below. Sections, in order:
--   1. Personal feed: newest-first my_notification_feed and the unread count.
--   2. Achievement producers: report card and learning credential notices.
--   3. Record producers: messages, attendance, enrollment and grade release.
--   4. Guardian gradebook access: current guardian authority reads grades.
--   5. Notification email: opted-in delivery through the communications worker.
-- In-app notifications carry no grades, names, reasons or free text.

-- ---------------------------------------------------------------------------
-- 1. notification-feed
-- ---------------------------------------------------------------------------

-- The personal notification feed reads newest first. The original
-- my_notifications orders by notification id; producers derive ids from
-- message ids and digests, so id order is not time order and a recent
-- notification could fall outside the first page. The cursor stays the last
-- notification id returned, and it must belong to the actor.
--
-- The unread count backs the product shell's notification link. Both
-- functions read only the actor's own rows; my_notifications is retained for
-- existing callers.
CREATE OR REPLACE FUNCTION becomuna_auth.my_notification_feed(
  p_limit integer,
  p_before uuid DEFAULT NULL,
  p_unread_only boolean DEFAULT false
) RETURNS TABLE (
  id uuid,
  kind text,
  state text,
  payload jsonb,
  created_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.actor();
  v_before_at timestamptz;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE = '42501';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'Invalid page size' USING ERRCODE = '22023';
  END IF;
  IF p_before IS NOT NULL THEN
    SELECT n.created_at INTO v_before_at
    FROM public.notifications AS n
    WHERE n.id = p_before AND n.person_id = v_actor;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invalid cursor' USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN QUERY
    SELECT n.id, n.kind, n.state, n.payload, n.created_at
    FROM public.notifications AS n
    WHERE n.person_id = v_actor
      AND (NOT COALESCE(p_unread_only, false) OR n.state = 'unread')
      AND (
        p_before IS NULL
        OR (n.created_at, n.id) < (v_before_at, p_before)
      )
    ORDER BY n.created_at DESC, n.id DESC
    LIMIT p_limit;
END;
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.my_unread_notification_count()
RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.actor();
  v_count integer;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE = '42501';
  END IF;
  SELECT count(*)::integer INTO v_count
  FROM public.notifications AS n
  WHERE n.person_id = v_actor AND n.state = 'unread';
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.my_notification_feed(integer, uuid, boolean)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_unread_notification_count()
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_notification_feed(integer, uuid, boolean)
  TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_unread_notification_count()
  TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 2. achievement-notifications
-- ---------------------------------------------------------------------------

-- Transactional in-app intents, not email/SMS delivery claims.
-- No grades, award titles, learner names, or verification tokens in notification payloads.
CREATE FUNCTION becomuna_auth.notify_achievement_change(
 p_person uuid,p_operation uuid,p_record uuid,p_source text,p_event text,p_guardian_purpose text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE recipient uuid; v_notification_id uuid; v_payload jsonb;
BEGIN
 IF p_source IS NULL OR p_event IS NULL OR p_guardian_purpose IS NULL OR p_source NOT IN ('report_card','learning_credential') OR p_event NOT IN ('published','corrected','issued','reissued','revoked')
 OR p_guardian_purpose NOT IN ('academic_records','credentials') OR p_person IS NULL OR p_operation IS NULL OR p_record IS NULL THEN
   RAISE EXCEPTION 'invalid achievement notification' USING ERRCODE='check_violation';
 END IF;
 FOR recipient IN
   SELECT p_person
   UNION
   SELECT ga.guardian_id FROM public.guardian_authorities ga
   WHERE ga.dependent_id=p_person AND ga.revoked_at IS NULL AND ga.valid_from<=transaction_timestamp()
     AND (ga.valid_to IS NULL OR ga.valid_to>transaction_timestamp())
     AND ga.scope @> jsonb_build_object(p_guardian_purpose,true)
     AND EXISTS (
       SELECT 1 FROM public.role_assignments ra
       JOIN public.roles r ON r.id=ra.role_id AND r.code='guardian'
       JOIN public.role_permissions rp ON rp.role_id=r.id
       JOIN public.permissions perm ON perm.id=rp.permission_id AND perm.code='guardian_relationship'
       WHERE ra.person_id=ga.guardian_id AND ra.revoked_at IS NULL
         AND ra.valid_from<=transaction_timestamp()
         AND (ra.valid_to IS NULL OR ra.valid_to>transaction_timestamp())
         AND becomuna_auth.scope_matches(ra.scope_id,p_operation,NULL,NULL)
     )
 LOOP
   v_notification_id:=md5('achievement-notification:'||p_source||':'||p_event||':'||p_record::text||':'||recipient::text)::uuid;
   v_payload:=jsonb_build_object('source',p_source,'event',p_event,'family',recipient<>p_person);
   INSERT INTO public.notifications(id,person_id,kind,payload,state)
   VALUES(v_notification_id,recipient,'academic',v_payload,'unread')
   ON CONFLICT(id) DO NOTHING;
   IF NOT EXISTS(SELECT 1 FROM public.notifications n WHERE n.id=v_notification_id
      AND n.person_id=recipient AND n.kind='academic' AND n.payload=v_payload) THEN
     RAISE EXCEPTION 'achievement notification conflict' USING ERRCODE='unique_violation';
   END IF;
 END LOOP;
 INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(md5('achievement-event:'||p_source||':'||p_event||':'||p_record::text)::uuid,
   p_source||'.'||p_event,p_source,p_record,transaction_timestamp(),
   jsonb_build_object('operationId',p_operation))
 ON CONFLICT(id) DO NOTHING;
END $$;

CREATE FUNCTION becomuna_auth.notify_official_grade_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE subject_id uuid;
BEGIN
 IF NEW.is_current AND NEW.finalized_at<=clock_timestamp() THEN
   SELECT person_id INTO STRICT subject_id FROM public.academic_student_records WHERE id=NEW.student_record_id;
   PERFORM becomuna_auth.notify_achievement_change(subject_id,NEW.operation_id,NEW.id,'report_card',
     CASE WHEN NEW.supersedes_id IS NULL THEN 'published' ELSE 'corrected' END,'academic_records');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER notify_official_grade_change AFTER INSERT ON public.official_academic_grades
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_official_grade_change();

CREATE FUNCTION becomuna_auth.notify_typed_award_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE operation_id uuid; kind text; event_name text;
BEGIN
 SELECT v.award_kind,d.operation_id INTO kind,operation_id
 FROM public.credential_versions v LEFT JOIN public.classes c ON c.id=v.award_class_id
 JOIN public.deployments d ON d.id=coalesce(v.award_deployment_id,c.deployment_id) WHERE v.id=NEW.credential_version_id;
 IF kind IS NULL OR operation_id IS NULL THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' THEN
   event_name:=CASE WHEN NEW.supersedes_id IS NULL THEN 'issued' ELSE 'reissued' END;
 ELSIF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
   event_name:='revoked';
 ELSE RETURN NEW;
 END IF;
 PERFORM becomuna_auth.notify_achievement_change(NEW.person_id,operation_id,NEW.id,
   'learning_credential',event_name,'credentials');
 RETURN NEW;
END $$;
-- Deferrable trigger ensures an issuance and its evidence pins commit together.
CREATE CONSTRAINT TRIGGER notify_typed_award_change AFTER INSERT OR UPDATE ON public.credential_issuances
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_typed_award_change();
REVOKE ALL ON FUNCTION becomuna_auth.notify_achievement_change(uuid,uuid,uuid,text,text,text),
 becomuna_auth.notify_official_grade_change(),becomuna_auth.notify_typed_award_change()
FROM PUBLIC,becomuna_app;

-- ---------------------------------------------------------------------------
-- 3. notification-producers
-- ---------------------------------------------------------------------------

-- In-app intents only: no email or SMS delivery claim, and no grades,
-- reasons, names or free text in payloads.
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

-- ---------------------------------------------------------------------------
-- 4. guardian-gradebook-access
-- ---------------------------------------------------------------------------

-- Product decision (owner, 2026-12-17): current guardian authority whose
-- scope includes gradebook is enough for a guardian to read a learner's
-- released grades. Until now the family gradebook read required a separate
-- read_gradebook individual access grant with basis guardian_authority, and
-- no command creates one, so guardians could not read grades at all.
--
-- The guardian rule is the one the report card and credential family reads
-- use (can_guardian_read_achievement): current authority over the learner for
-- the purpose, and a current guardian role in scope for the operation. The
-- shared effective_grant rule is unchanged, so staff and consent-based access
-- and existing individual grants keep working exactly as before.

CREATE FUNCTION becomuna_auth.can_guardian_read_gradebook(
  p_subject uuid,p_operation uuid
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT coalesce(
    p_subject IS NOT NULL AND p_operation IS NOT NULL
    AND p_subject<>becomuna_auth.actor()
    AND becomuna_auth.actor() IN (
      SELECT becomuna_auth.notification_guardians(p_subject,p_operation,'gradebook')
    ),false)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.can_guardian_read_gradebook(uuid,uuid) FROM PUBLIC,becomuna_app;
-- Only the restricted gradebook projection calls this helper.

-- Same signature, columns, ordering and paging as 0011. Only the access
-- predicate gains the guardian authority branch.
CREATE OR REPLACE FUNCTION becomuna_auth.authorized_class_gradebook(
 p_learner uuid,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
)
RETURNS TABLE(
 evaluation_id uuid,item_id uuid,title text,max_points numeric,revision_id uuid,
 points numeric,level text,feedback text,released_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT e.id,i.id,i.title,i.max_points,v.id,v.points,v.level,v.feedback,v.released_at
 FROM evaluations e JOIN gradebook_items i ON i.id=e.item_id
 JOIN class_enrollments ce ON ce.id=e.class_enrollment_id
 JOIN LATERAL(
  SELECT x.* FROM evaluation_revisions x
  WHERE x.evaluation_id=e.id AND x.released_at<=now()
  ORDER BY x.revision DESC LIMIT 1
 ) v ON true
 WHERE ce.person_id=p_learner AND ce.class_id=p_class
  AND (p_learner=becomuna_auth.actor()
   OR becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_gradebook')
   OR becomuna_auth.can_guardian_read_gradebook(ce.person_id,ce.operation_id))
  AND (p_after IS NULL OR e.id>p_after)
 ORDER BY e.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),100)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.authorized_class_gradebook(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.authorized_class_gradebook(uuid,uuid,integer,uuid) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 5. notification-email-delivery
-- ---------------------------------------------------------------------------

-- Notification email reuses the campaign dispatch contract from 0030, 0031
-- and 0035: one communications worker role, a claim lease, an attempt that is
-- committed as uncertain before content is released, bounded retries, a
-- recorded provider outcome, and authenticated receipts. The rows are the
-- existing notification_deliveries, which conference bookings already queue
-- (0012) and nothing has dispatched until now.
--
-- Registration also changes the logical model: notification_deliveries state
-- gains accepted, unconfirmed, bounced and complained, as campaign_deliveries
-- did in 0030.
--
-- Content is a title and a link only. Payloads carry identifiers, never grades,
-- names or message text, and the email repeats none of them.

ALTER TABLE public.notification_deliveries DROP CONSTRAINT notification_deliveries_state_allowed;
ALTER TABLE public.notification_deliveries ADD CONSTRAINT notification_deliveries_state_allowed
  CHECK (state IN ('queued', 'sent', 'delivered', 'failed', 'suppressed', 'bounced', 'accepted', 'unconfirmed', 'complained'));

CREATE INDEX IF NOT EXISTS notification_dispatch_event_lookup
  ON public.domain_events(aggregate_id,event_kind,occurred_at)
  WHERE aggregate_type='notification_delivery';

-- The communication_preferences purpose that governs email for a stored
-- notification, or NULL when no registered producer writes it. Matches
-- notificationEmailPurposes in the SDK.
CREATE FUNCTION becomuna_auth.notification_email_purpose(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'conference'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event' IN (
      'attendance.excuse.reviewed','attendance.notice.acknowledged',
      'attendance.absence.recorded','enrollment.changed') THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source' IN (
      'report_card','learning_credential','grade') THEN 'learning'
  END
$$;

-- The email subject: the same title the SDK's notificationTitle gives, so the
-- inbox and the feed agree. The SDK test checks every title appears here.
CREATE FUNCTION becomuna_auth.notification_email_title(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'New message'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'attendance.excuse.reviewed' THEN CASE p_payload->>'decision'
        WHEN 'approved' THEN 'Absence excuse approved'
        WHEN 'denied' THEN 'Absence excuse declined' END
      WHEN 'attendance.notice.acknowledged' THEN 'Absence notice acknowledged'
      WHEN 'attendance.absence.recorded' THEN 'Absence recorded'
      WHEN 'enrollment.changed' THEN CASE p_payload->>'state'
        WHEN 'active' THEN 'Enrollment confirmed'
        WHEN 'withdrawn' THEN 'Enrollment withdrawn'
        WHEN 'transferred' THEN 'Enrollment transferred'
        WHEN 'completed' THEN 'Enrollment completed'
        WHEN 'cancelled' THEN 'Enrollment cancelled' END
      END
    WHEN p_kind='academic' THEN CASE p_payload->>'source'
      WHEN 'report_card' THEN CASE p_payload->>'event'
        WHEN 'published' THEN 'Report card published'
        WHEN 'corrected' THEN 'Report card corrected' END
      WHEN 'learning_credential' THEN CASE p_payload->>'event'
        WHEN 'issued' THEN 'Credential issued'
        WHEN 'reissued' THEN 'Credential replaced'
        WHEN 'revoked' THEN 'Credential revoked' END
      WHEN 'grade' THEN CASE p_payload->>'event'
        WHEN 'feedback' THEN 'New feedback'
        WHEN 'corrected' THEN 'Grade updated'
        WHEN 'released' THEN CASE WHEN p_payload->>'hasFeedback'='true'
          THEN 'Grade and feedback released' ELSE 'Grade released' END
        END
      END
  END
$$;

-- The verified email a person can be sent notifications at, or NULL. An
-- address suppressed by any organization, or that bounced or complained on an
-- earlier notification email, is not used.
CREATE FUNCTION becomuna_auth.notification_email_destination(p_person uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT lower(btrim(pc.value))
  FROM public.person_contacts pc
  JOIN public.persons p ON p.id=pc.person_id AND p.status='active'
  WHERE pc.person_id=p_person AND pc.kind='email' AND pc.verified_at IS NOT NULL
    AND length(btrim(pc.value))<=254
    AND btrim(pc.value) ~* '^[^[:space:]@]+@[^[:space:]@]+[.][[:alpha:]]{2,63}$'
    AND lower(btrim(pc.value)) NOT LIKE '%.demo'
    AND NOT EXISTS (
      SELECT 1 FROM public.contact_suppressions s
      WHERE s.channel='email' AND lower(btrim(s.address))=lower(btrim(pc.value)))
    AND NOT EXISTS (
      SELECT 1 FROM public.domain_events e
      WHERE e.aggregate_type='notification_delivery'
        AND e.event_kind='notification.delivery.receipt_recorded'
        AND e.payload->>'state' IN ('bounced','complained')
        AND e.payload->>'destination'=lower(btrim(pc.value)))
  ORDER BY pc.verified_at DESC,pc.id
  LIMIT 1
$$;

CREATE FUNCTION becomuna_auth.notification_email_opted_in(p_person uuid,p_purpose text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.communication_preferences cp
    WHERE cp.person_id=p_person AND cp.channel='email'
      AND cp.purpose=p_purpose AND cp.state='opted_in')
$$;

-- A new notification queues one email when its purpose is opted in. Without a
-- usable address the decision is recorded as suppressed. Conference bookings
-- keep their own 0012 enqueue, which also requires conference consent.
CREATE FUNCTION becomuna_auth.enqueue_notification_email()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_purpose text;
BEGIN
  v_purpose:=becomuna_auth.notification_email_purpose(NEW.kind,NEW.payload);
  IF v_purpose IS NULL OR v_purpose='conference' OR NEW.state<>'unread'
     OR becomuna_auth.notification_email_title(NEW.kind,NEW.payload) IS NULL
     OR NOT becomuna_auth.notification_email_opted_in(NEW.person_id,v_purpose) THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.notification_deliveries(id,notification_id,channel,provider_ref,state,attempted_at)
  VALUES(md5('notification-email:'||NEW.id::text)::uuid,NEW.id,'email',NULL,
    CASE WHEN becomuna_auth.notification_email_destination(NEW.person_id) IS NULL
      THEN 'suppressed' ELSE 'queued' END,now())
  ON CONFLICT(id) DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER enqueue_notification_email AFTER INSERT ON public.notifications
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.enqueue_notification_email();

CREATE FUNCTION becomuna_auth.claim_notification_delivery(p_claim uuid,p_provider text)
RETURNS TABLE(delivery_id uuid,claim_id uuid,expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_delivery uuid; v_expires timestamptz;
BEGIN
  IF p_claim IS NULL OR p_provider IS NULL OR p_provider !~ '^[a-z][a-z0-9_-]{0,63}$' THEN
    RAISE EXCEPTION 'Invalid dispatch claim' USING ERRCODE='22023';
  END IF;
  SELECT d.id INTO v_delivery FROM public.notification_deliveries d
  WHERE d.state='queued' AND d.channel='email'
    AND NOT EXISTS (
      SELECT 1 FROM public.domain_events e WHERE e.aggregate_type='notification_delivery'
      AND e.aggregate_id=d.id AND (
        (e.event_kind='notification.delivery.claimed' AND (e.payload->>'expiresAt')::timestamptz>now())
        OR (e.event_kind='notification.delivery.outcome_recorded' AND (e.payload->>'retryAfter')::timestamptz>now())
        OR (e.event_kind='notification.delivery.attempt_started' AND e.payload->>'provider'<>p_provider)
      )
    )
  ORDER BY d.created_at,d.id LIMIT 1 FOR UPDATE OF d SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  v_expires:=now()+interval '2 minutes';
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(p_claim,'notification.delivery.claimed','notification_delivery',v_delivery,now(),
    jsonb_build_object('provider',p_provider,'expiresAt',v_expires));
  RETURN QUERY SELECT v_delivery,p_claim,v_expires;
END $$;

-- Rechecks everything at send time: the notification is still open, the
-- person still opts in, and the address is still usable. The returned title
-- and category are the only content; the worker adds the sender and links.
CREATE FUNCTION becomuna_auth.begin_notification_delivery(p_delivery uuid,p_claim uuid,p_provider text)
RETURNS TABLE(attempt_id uuid,provider text,destination text,subject text,category text,idempotency_key text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_delivery public.notification_deliveries%ROWTYPE;
  v_notification public.notifications%ROWTYPE;
  v_purpose text; v_title text; v_destination text;
  v_count integer; v_first timestamptz; v_attempt uuid; v_reason text;
BEGIN
  SELECT d.* INTO v_delivery FROM public.notification_deliveries d WHERE d.id=p_delivery FOR UPDATE;
  IF NOT FOUND OR v_delivery.state<>'queued' OR v_delivery.channel<>'email' OR NOT EXISTS (
    SELECT 1 FROM public.domain_events e WHERE e.id=p_claim
    AND e.aggregate_type='notification_delivery' AND e.aggregate_id=p_delivery
    AND e.event_kind='notification.delivery.claimed' AND e.payload->>'provider'=p_provider
    AND (e.payload->>'expiresAt')::timestamptz>=clock_timestamp()+interval '35 seconds'
  ) THEN RETURN; END IF;
  IF EXISTS (
    SELECT 1 FROM public.domain_events e WHERE e.aggregate_type='notification_delivery'
    AND e.aggregate_id=p_delivery AND e.event_kind='notification.delivery.attempt_started'
    AND (e.payload->>'provider'<>p_provider OR e.payload->>'claimId'=p_claim::text)
  ) THEN RETURN; END IF;
  SELECT count(*)::integer,min(e.occurred_at) INTO v_count,v_first
  FROM public.domain_events e WHERE e.aggregate_type='notification_delivery'
    AND e.aggregate_id=p_delivery AND e.event_kind='notification.delivery.attempt_started';
  SELECT n.* INTO v_notification FROM public.notifications n WHERE n.id=v_delivery.notification_id;
  v_purpose:=becomuna_auth.notification_email_purpose(v_notification.kind,v_notification.payload);
  v_title:=becomuna_auth.notification_email_title(v_notification.kind,v_notification.payload);
  v_destination:=becomuna_auth.notification_email_destination(v_notification.person_id);
  v_reason:=CASE
    WHEN v_notification.id IS NULL OR v_purpose IS NULL OR v_title IS NULL THEN 'unregistered'
    WHEN v_notification.state='archived' THEN 'notification_archived'
    WHEN NOT becomuna_auth.notification_email_opted_in(v_notification.person_id,v_purpose) THEN 'opted_out'
    WHEN v_destination IS NULL THEN 'no_destination'
  END;
  IF v_reason IS NOT NULL THEN
    UPDATE public.notification_deliveries SET state='suppressed' WHERE id=p_delivery;
    INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'notification.delivery.invalidated','notification_delivery',p_delivery,now(),
      jsonb_build_object('claimId',p_claim::text,'reason',v_reason));
    RETURN;
  END IF;
  IF v_count>=4 OR v_first<=now()-interval '20 hours' THEN
    UPDATE public.notification_deliveries SET state='failed' WHERE id=p_delivery;
    INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'notification.delivery.invalidated','notification_delivery',p_delivery,now(),
      jsonb_build_object('claimId',p_claim::text,'reason','retry_exhausted'));
    RETURN;
  END IF;
  v_attempt:=gen_random_uuid();
  -- Commit uncertainty BEFORE releasing the content. A crash cannot requeue it.
  UPDATE public.notification_deliveries SET state='unconfirmed',attempted_at=now() WHERE id=p_delivery;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(v_attempt,'notification.delivery.attempt_started','notification_delivery',p_delivery,now(),
    jsonb_build_object('claimId',p_claim::text,'provider',p_provider,'attemptNo',v_count+1,
      'destination',v_destination));
  RETURN QUERY SELECT v_attempt,p_provider,v_destination,v_title,
    CASE v_purpose WHEN 'communications' THEN 'Communications'
      WHEN 'conference' THEN 'Schedule' ELSE 'Learning' END,
    'notification/'||p_delivery::text;
END $$;

CREATE FUNCTION becomuna_auth.record_notification_delivery_outcome(
  p_delivery uuid,p_claim uuid,p_attempt uuid,p_provider text,p_state text,p_reference text,p_retryable boolean
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_current public.notification_deliveries%ROWTYPE; v_started jsonb; v_prior jsonb;
  v_payload jsonb; v_retry_after timestamptz; v_first timestamptz;
BEGIN
  IF p_state IS NULL OR p_state NOT IN ('accepted','rejected','unconfirmed')
    OR p_retryable IS NULL OR (p_state='accepted' AND (p_reference IS NULL OR p_reference !~ '^[A-Za-z0-9_-]{1,128}$'))
    OR (p_state<>'accepted' AND p_reference IS NOT NULL) THEN
    RAISE EXCEPTION 'Invalid dispatch outcome' USING ERRCODE='22023';
  END IF;
  SELECT d.* INTO v_current FROM public.notification_deliveries d WHERE d.id=p_delivery FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT e.payload INTO v_started FROM public.domain_events e WHERE e.id=p_attempt
    AND e.aggregate_type='notification_delivery' AND e.aggregate_id=p_delivery
    AND e.event_kind='notification.delivery.attempt_started' AND e.payload->>'claimId'=p_claim::text
    AND e.payload->>'provider'=p_provider;
  IF NOT FOUND THEN RETURN false; END IF;
  v_payload:=jsonb_build_object('attemptId',p_attempt::text,'provider',p_provider,
    'state',p_state,'reference',p_reference,'retryable',p_retryable);
  SELECT e.payload INTO v_prior FROM public.domain_events e
  WHERE e.aggregate_type='notification_delivery' AND e.aggregate_id=p_delivery
    AND e.event_kind='notification.delivery.outcome_recorded' AND e.payload->>'attemptId'=p_attempt::text;
  IF FOUND THEN RETURN (v_prior-'retryAfter')=v_payload; END IF;
  IF p_state='accepted' THEN
    IF v_current.provider_ref IS NOT NULL AND v_current.provider_ref<>p_reference THEN RETURN false; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('notification-reference/'||p_provider||'/'||p_reference,0));
    IF EXISTS (
      SELECT 1 FROM public.notification_deliveries d
      JOIN public.domain_events e ON e.aggregate_type='notification_delivery' AND e.aggregate_id=d.id
        AND e.event_kind='notification.delivery.attempt_started' AND e.payload->>'provider'=p_provider
      WHERE d.id<>p_delivery AND d.provider_ref=p_reference
    ) THEN RETURN false; END IF;
    UPDATE public.notification_deliveries SET provider_ref=p_reference,
      state=CASE WHEN state='unconfirmed' THEN 'accepted' ELSE state END WHERE id=p_delivery;
  ELSIF p_state='rejected' AND v_current.state='unconfirmed' THEN
    SELECT min(e.occurred_at) INTO v_first FROM public.domain_events e
      WHERE e.aggregate_type='notification_delivery' AND e.aggregate_id=p_delivery
      AND e.event_kind='notification.delivery.attempt_started';
    IF p_retryable AND (v_started->>'attemptNo')::integer<4 AND v_first>now()-interval '20 hours' THEN
      v_retry_after:=now()+interval '2 minutes';
      UPDATE public.notification_deliveries SET state='queued' WHERE id=p_delivery;
    ELSE
      UPDATE public.notification_deliveries SET state='failed' WHERE id=p_delivery;
    END IF;
  END IF;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'notification.delivery.outcome_recorded','notification_delivery',p_delivery,now(),
    v_payload||jsonb_build_object('retryAfter',v_retry_after));
  RETURN true;
END $$;

-- A bounce or complaint is recorded with the attempt's destination, which
-- notification_email_destination then refuses for every later notification.
CREATE FUNCTION becomuna_auth.record_notification_delivery_receipt(
  p_delivery uuid,p_provider text,p_event text,p_reference text,p_occurred timestamptz,p_state text
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $receipt$
DECLARE
  v_delivery public.notification_deliveries%ROWTYPE;
  v_prior public.domain_events%ROWTYPE;
  v_first timestamptz; v_destination text; v_payload jsonb; v_next text;
BEGIN
  IF p_delivery IS NULL OR p_provider IS NULL OR p_provider !~ '^[a-z][a-z0-9_-]{0,63}$'
    OR p_event IS NULL OR p_event !~ '^[A-Za-z0-9_-]{1,128}$'
    OR p_reference IS NULL OR p_reference !~ '^[A-Za-z0-9_-]{1,128}$'
    OR p_occurred IS NULL OR NOT isfinite(p_occurred)
    OR p_occurred>clock_timestamp()+interval '5 minutes'
    OR p_state IS NULL OR p_state NOT IN ('accepted','sent','delivered','bounced','complained','failed','suppressed') THEN
    RAISE EXCEPTION 'Invalid notification delivery receipt' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('notification-receipt/'||p_provider||'/'||p_event,0));
  SELECT d.* INTO v_delivery FROM public.notification_deliveries d WHERE d.id=p_delivery FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT min(e.occurred_at),(array_agg(e.payload->>'destination' ORDER BY e.occurred_at DESC))[1]
    INTO v_first,v_destination
  FROM public.domain_events e
  WHERE e.aggregate_type='notification_delivery' AND e.aggregate_id=p_delivery
    AND e.event_kind='notification.delivery.attempt_started' AND e.payload->>'provider'=p_provider;
  v_payload:=jsonb_build_object('provider',p_provider,'eventId',p_event,
    'reference',p_reference,'state',p_state,'destination',v_destination);
  SELECT e.* INTO v_prior FROM public.domain_events e
  WHERE e.aggregate_type='notification_delivery' AND e.event_kind='notification.delivery.receipt_recorded'
    AND e.payload->>'provider'=p_provider AND e.payload->>'eventId'=p_event;
  IF FOUND THEN
    RETURN v_prior.aggregate_id=p_delivery AND v_prior.payload=v_payload
      AND v_prior.occurred_at=p_occurred;
  END IF;
  IF v_first IS NULL OR p_occurred<v_first-interval '5 minutes'
    OR (v_delivery.provider_ref IS NOT NULL AND v_delivery.provider_ref<>p_reference)
    OR (v_delivery.provider_ref IS NULL AND v_delivery.state<>'unconfirmed') THEN
    RETURN false;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('notification-reference/'||p_provider||'/'||p_reference,0));
  IF EXISTS (
    SELECT 1 FROM public.notification_deliveries d
    JOIN public.domain_events e ON e.aggregate_type='notification_delivery' AND e.aggregate_id=d.id
      AND e.event_kind='notification.delivery.attempt_started' AND e.payload->>'provider'=p_provider
    WHERE d.id<>p_delivery AND d.provider_ref=p_reference
  ) THEN RETURN false; END IF;
  v_next:=CASE
    WHEN v_delivery.state='complained' OR p_state='complained' THEN 'complained'
    WHEN v_delivery.state='bounced' OR p_state='bounced' THEN 'bounced'
    WHEN v_delivery.state='delivered' OR p_state='delivered' THEN 'delivered'
    WHEN v_delivery.state='suppressed' OR p_state='suppressed' THEN 'suppressed'
    WHEN v_delivery.state='failed' OR p_state='failed' THEN 'failed'
    WHEN v_delivery.state='sent' OR p_state='sent' THEN 'sent'
    ELSE 'accepted' END;
  UPDATE public.notification_deliveries SET provider_ref=p_reference,state=v_next WHERE id=p_delivery;
  INSERT INTO public.domain_events(id,created_at,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),clock_timestamp(),'notification.delivery.receipt_recorded','notification_delivery',
    p_delivery,p_occurred,v_payload);
  RETURN true;
END $receipt$;

REVOKE ALL ON FUNCTION becomuna_auth.notification_email_purpose(text,jsonb),
  becomuna_auth.notification_email_title(text,jsonb),
  becomuna_auth.notification_email_destination(uuid),
  becomuna_auth.notification_email_opted_in(uuid,text),
  becomuna_auth.enqueue_notification_email(),
  becomuna_auth.claim_notification_delivery(uuid,text),
  becomuna_auth.begin_notification_delivery(uuid,uuid,text),
  becomuna_auth.record_notification_delivery_outcome(uuid,uuid,uuid,text,text,text,boolean),
  becomuna_auth.record_notification_delivery_receipt(uuid,text,text,text,timestamptz,text)
FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.claim_notification_delivery(uuid,text),
  becomuna_auth.begin_notification_delivery(uuid,uuid,text),
  becomuna_auth.record_notification_delivery_outcome(uuid,uuid,uuid,text,text,text,boolean),
  becomuna_auth.record_notification_delivery_receipt(uuid,text,text,text,timestamptz,text)
TO becomuna_communications_worker;
