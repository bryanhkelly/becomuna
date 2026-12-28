-- Two follow-ups.
--
-- 1. Removing a Launch Studio source clears its free-text label too (#149).
--    0068 wiped the text and link and kept the label, which can name a person.
--    Sources removed before this get the same fixed label. The digest, actor,
--    time and reason stay. A removed source refuses a repeated append, because
--    the original label can no longer be compared.
-- 2. A conference organizer is told when a class session they staff overlaps a
--    conference they have booked (#288): when the session is scheduled or
--    moved, and when they are given the class. The class is still scheduled.
--    When the clash goes away, the open notice is archived.

-- ---------------------------------------------------------------------------
-- 1. Labels of removed sources.
-- ---------------------------------------------------------------------------

LOCK TABLE public.launch_inputs IN ACCESS EXCLUSIVE MODE;

CREATE OR REPLACE FUNCTION becomuna_auth.guard_launch_input() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'launch input is append-only' USING ERRCODE='check_violation';
  END IF;
  -- Only the fixed non-identifying label can repair an already redacted row.
  IF OLD.redacted_at IS NOT NULL AND OLD.label<>'Redacted source'
    AND NEW.label='Redacted source'
    AND (to_jsonb(NEW)-'label') IS NOT DISTINCT FROM (to_jsonb(OLD)-'label') THEN
    RETURN NEW;
  END IF;
  IF OLD.redacted_at IS NOT NULL OR NEW.redacted_at IS NULL
    OR NEW.label<>'Redacted source'
    OR NEW.content IS NOT NULL OR NEW.source_uri IS NOT NULL
    OR (to_jsonb(NEW)-ARRAY['label','content','source_uri','redacted_at','redacted_by','redaction_reason'])
      IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['label','content','source_uri','redacted_at','redacted_by','redaction_reason']) THEN
    RAISE EXCEPTION 'launch input is append-only' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;

UPDATE public.launch_inputs SET label='Redacted source'
WHERE redacted_at IS NOT NULL AND label<>'Redacted source';

CREATE OR REPLACE FUNCTION becomuna_auth.launch_append_input(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,
  p_id uuid,p_workstream text,p_kind text,p_label text,p_content text,p_source_uri text,
  p_document_version uuid,p_observed_at timestamptz,p_rights text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; target uuid; stream_id uuid; input_digest text; existing launch_inputs%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  IF p_workstream IS NOT NULL THEN
    SELECT w.id INTO stream_id FROM launch_workstreams w WHERE w.launch_id=p_launch AND w.key=p_workstream;
    IF stream_id IS NULL THEN RAISE EXCEPTION 'workstream not found' USING ERRCODE='insufficient_privilege'; END IF;
  END IF;
  -- The digest is computed here, never accepted from the caller.
  input_digest:=CASE p_kind
    WHEN 'text' THEN encode(sha256(convert_to(p_content,'UTF8')),'hex')
    WHEN 'url' THEN encode(sha256(convert_to(p_source_uri,'UTF8')),'hex')
    WHEN 'document' THEN (SELECT v.digest FROM document_versions v JOIN documents d ON d.id=v.document_id
      WHERE v.id=p_document_version AND d.owner_id=p_organization) END;
  SELECT * INTO existing FROM launch_inputs i WHERE i.id=p_id;
  IF FOUND THEN
    -- Original free-text label is deliberately irrecoverable. Do not accept
    -- an unverifiable append replay or restore any redacted material.
    IF existing.redacted_at IS NOT NULL THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
    END IF;
    IF existing.launch_id=p_launch AND existing.workstream_id IS NOT DISTINCT FROM stream_id
      AND existing.kind=p_kind AND existing.label=p_label AND existing.digest IS NOT DISTINCT FROM input_digest
      AND existing.document_version_id IS NOT DISTINCT FROM p_document_version
      AND existing.observed_at IS NOT DISTINCT FROM p_observed_at AND existing.rights_basis=p_rights THEN
      RETURN p_id;
    END IF;
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
  END IF;
  PERFORM becomuna_auth.launch_hold_open(p_launch);
  IF input_digest IS NULL THEN
    RAISE EXCEPTION 'launch input source unavailable' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO launch_inputs(id,launch_id,workstream_id,kind,label,content,source_uri,document_version_id,
    digest,observed_at,rights_basis,created_by)
  VALUES(p_id,p_launch,stream_id,p_kind,p_label,p_content,p_source_uri,p_document_version,input_digest,
    p_observed_at,p_rights,actor_id);
  -- Audit the identity of the input, never its private text.
  PERFORM becomuna_auth.ws06_record_event(p_session,target,'launch_input.appended','launch_input',p_id,
    jsonb_build_object('launchId',p_launch,'workstream',p_workstream,'kind',p_kind,'digest',input_digest));
  RETURN p_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.launch_redact_input(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,
  p_input uuid,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; target uuid; existing launch_inputs%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  SELECT * INTO existing FROM launch_inputs i WHERE i.id=p_input AND i.launch_id=p_launch FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'launch input not found' USING ERRCODE='insufficient_privilege'; END IF;
  IF existing.redacted_at IS NOT NULL THEN
    IF existing.redacted_by=actor_id AND existing.redaction_reason=p_reason THEN RETURN p_input; END IF;
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
  END IF;
  UPDATE launch_inputs i SET label='Redacted source',content=NULL,source_uri=NULL,redacted_at=clock_timestamp(),
    redacted_by=actor_id,redaction_reason=p_reason WHERE i.id=p_input;
  PERFORM becomuna_auth.ws06_record_event(p_session,target,'launch_input.redacted','launch_input',p_input,
    jsonb_build_object('launchId',p_launch,'digest',existing.digest));
  RETURN p_input;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.launch_list_inputs(
  p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,p_input uuid,p_limit integer,p_after uuid
) RETURNS TABLE(id uuid,workstream text,kind text,label text,content text,source_uri text,
  document_version_id uuid,digest text,observed_at timestamptz,rights_basis text,created_by uuid,
  created_at timestamptz,redacted_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  RETURN QUERY SELECT i.id,w.key,i.kind,CASE WHEN i.redacted_at IS NULL THEN i.label ELSE 'Redacted source' END,i.content,i.source_uri,i.document_version_id,i.digest,
    i.observed_at,i.rights_basis,i.created_by,i.created_at,i.redacted_at
  FROM launch_inputs i LEFT JOIN launch_workstreams w ON w.id=i.workstream_id
  WHERE i.launch_id=p_launch AND (p_input IS NULL OR i.id=p_input)
    AND (p_after IS NULL OR (i.created_at,i.id)<(SELECT a.created_at,a.id FROM launch_inputs a
      WHERE a.id=p_after AND a.launch_id=p_launch))
  ORDER BY i.created_at DESC,i.id DESC LIMIT least(greatest(p_limit,1),100);
END $$;

-- ---------------------------------------------------------------------------
-- 2. A class session over a booked conference.
-- ---------------------------------------------------------------------------

-- Tells each organizer about the clashes of one class session, or only
-- p_person, and archives open notices about clashes the session no longer has.
-- The staff test is staffs_class_session_between (0233). The payload carries
-- identifiers and the conference start only.
CREATE FUNCTION becomuna_auth.notify_conference_class_clashes(p_class_session uuid, p_person uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  v_clash record;
  v_current uuid[] := '{}';
BEGIN
  FOR v_clash IN
    SELECT DISTINCT series.organizer_id, slot.id AS slot_id, slot.event_id, held.starts_at,
      md5('conference-class-clash:'||slot.id::text||':'||session.id::text||':'||
        extract(epoch FROM event.starts_at)::text||':'||series.organizer_id::text)::uuid AS id
    FROM public.class_sessions session
    JOIN public.calendar_events event ON event.id=session.event_id
    JOIN public.class_staff_assignments staff ON staff.class_id=session.class_id
      AND staff.role IN ('teacher','instructor','facilitator','assistant')
      AND staff.valid_from<=event.starts_at
      AND (staff.valid_to IS NULL OR staff.valid_to>event.starts_at)
    JOIN public.conference_series series ON series.organizer_id=staff.person_id
    JOIN public.conference_slots slot ON slot.series_id=series.id
    JOIN public.calendar_events held ON held.id=slot.event_id
    WHERE session.id=p_class_session AND session.state IN ('scheduled','in_progress')
      AND event.state='scheduled' AND held.state='scheduled' AND held.ends_at>now()
      AND held.starts_at<event.ends_at AND held.ends_at>event.starts_at
      AND EXISTS (SELECT 1 FROM public.conference_bookings booking
        WHERE booking.slot_id=slot.id AND booking.state='booked')
      AND (p_person IS NULL OR series.organizer_id=p_person)
  LOOP
    v_current:=v_current||v_clash.id;
    INSERT INTO public.notifications(id,person_id,kind,payload,state)
    VALUES(v_clash.id,v_clash.organizer_id,'workflow',jsonb_build_object(
      'event','conference.class.clash',
      'slotId',v_clash.slot_id::text,
      'eventId',v_clash.event_id::text,
      'classSessionId',p_class_session::text,
      'startsAt',to_char(v_clash.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')),'unread')
    ON CONFLICT(id) DO UPDATE SET state='unread' WHERE notifications.state='archived';
  END LOOP;
  UPDATE public.notifications n SET state='archived'
  WHERE n.kind='workflow' AND n.payload->>'event'='conference.class.clash'
    AND n.payload->>'classSessionId'=p_class_session::text
    AND n.state IN ('unread','read') AND n.id<>ALL(v_current)
    AND (p_person IS NULL OR n.person_id=p_person);
END $$;

CREATE FUNCTION becomuna_auth.notify_conference_clash_of_session()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.notify_conference_class_clashes(NEW.id,NULL);
  RETURN NEW;
END $$;
CREATE TRIGGER notify_conference_clash_of_session
AFTER INSERT ON public.class_sessions
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_conference_clash_of_session();

CREATE FUNCTION becomuna_auth.notify_conference_clash_of_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.notify_conference_class_clashes(s.id,NULL)
  FROM public.class_sessions s WHERE s.event_id=NEW.id;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_conference_clash_of_change
AFTER UPDATE OF starts_at,ends_at,state ON public.calendar_events
FOR EACH ROW WHEN (NEW.kind='instruction' AND
  (NEW.starts_at,NEW.ends_at,NEW.state) IS DISTINCT FROM (OLD.starts_at,OLD.ends_at,OLD.state))
EXECUTE FUNCTION becomuna_auth.notify_conference_clash_of_change();

CREATE FUNCTION becomuna_auth.notify_conference_clash_of_staffing()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.notify_conference_class_clashes(s.id,NEW.person_id)
  FROM public.class_sessions s JOIN public.calendar_events e ON e.id=s.event_id
  WHERE s.class_id=NEW.class_id AND e.state='scheduled' AND e.ends_at>now();
  RETURN NEW;
END $$;
CREATE TRIGGER notify_conference_clash_of_staffing
AFTER INSERT ON public.class_staff_assignments
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_conference_clash_of_staffing();

REVOKE ALL ON FUNCTION becomuna_auth.notify_conference_class_clashes(uuid,uuid),
  becomuna_auth.notify_conference_clash_of_session(),
  becomuna_auth.notify_conference_clash_of_change(),
  becomuna_auth.notify_conference_clash_of_staffing() FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_class(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event' IN (
      'account.sign_in.new_device','account.sessions.revoked_by_administrator')
      THEN 'security'
    WHEN p_kind='academic' AND p_payload->>'source'='grade' THEN
      CASE WHEN p_payload->>'event'='missing' THEN 'action_required' ELSE 'activity' END
    WHEN p_kind='academic' AND p_payload->>'source' IN ('report_card','learning_credential')
      THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'action_required'
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'action_required'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'activity'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'action_required'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'activity'
    WHEN p_kind='safety' AND p_payload->>'source' IN ('organization_alert','safety_alert','safeguarding_report') THEN 'emergency'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN 'action_required'
      WHEN 'conference.class.clash' THEN 'action_required'
      WHEN 'attendance.absence.recorded' THEN 'action_required'
      WHEN 'attendance.excuse.reviewed' THEN 'transactional'
      WHEN 'attendance.notice.acknowledged' THEN 'transactional'
      WHEN 'enrollment.changed' THEN 'transactional'
      WHEN 'purchase.fulfilled' THEN 'transactional'
      WHEN 'purchase.refunded' THEN 'transactional'
      WHEN 'admission.application.submitted' THEN 'action_required'
      WHEN 'admission.decided' THEN 'transactional'
      WHEN 'admission.offer.responded' THEN 'action_required'
      WHEN 'admission.offer.changed' THEN 'transactional'
      WHEN 'admission.information.requested' THEN 'action_required'
      WHEN 'requirement.changed' THEN 'transactional'
      WHEN 'assessment.scorer.appointed' THEN 'action_required'
      WHEN 'assessment.access.granted' THEN 'action_required'
      WHEN 'health.update.submitted' THEN 'action_required'
      WHEN 'health.visit.recorded' THEN 'action_required'
      WHEN 'support.referral.submitted' THEN 'action_required'
      WHEN 'custody.release.requested' THEN 'action_required'
      WHEN 'health.update.reviewed' THEN 'transactional'
      WHEN 'support.referral.answered' THEN 'transactional'
      WHEN 'custody.release.decided' THEN 'transactional'
      END
  END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_purpose(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'learning'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'schedule'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('calendar.event.changed','conference.class.clash') THEN 'schedule'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'communications'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('purchase.fulfilled','purchase.refunded') THEN 'purchases'
    WHEN p_kind='workflow' AND p_payload->>'event' IN (
      'attendance.excuse.reviewed','attendance.notice.acknowledged',
      'attendance.absence.recorded','enrollment.changed',
      'admission.application.submitted','admission.decided','admission.offer.responded',
      'admission.offer.changed','admission.information.requested','requirement.changed',
      'assessment.scorer.appointed','assessment.access.granted',
      'health.update.submitted','health.update.reviewed','health.visit.recorded',
      'support.referral.submitted','support.referral.answered',
      'custody.release.requested','custody.release.decided') THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source' IN (
      'report_card','learning_credential','grade') THEN 'learning'
  END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event'='account.sign_in.new_device' THEN 'New sign-in to your account'
    WHEN p_kind='other' AND p_payload->>'event'='account.sessions.revoked_by_administrator' THEN 'Signed out by an administrator'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN CASE p_payload->>'context'
      WHEN 'appointment' THEN 'Upcoming appointment'
      WHEN 'class_session' THEN 'Upcoming class session'
      WHEN 'organization_event' THEN 'Upcoming event' END
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'Assignment due tomorrow'
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'Your teacher reopened an assignment'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN CASE p_payload->>'stage'
      WHEN 'ending' THEN 'Launch approval ending soon'
      WHEN 'ended' THEN 'Launch approval ended'
      WHEN 'withdrawn' THEN 'Launch approval withdrawn' END
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN CASE p_payload->>'stage'
      WHEN 'expiring' THEN 'Site document expiring soon'
      WHEN 'expired' THEN 'Site document expired' END
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'New message'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'Message reported'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'New class announcement'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' AND p_payload->>'stage'='overdue' THEN 'Safety alert still waiting'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' AND p_payload->>'stage'='unattended' THEN 'Safety alert not answered'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' THEN 'Safety alert needs attention'
    WHEN p_kind='safety' AND p_payload->>'source'='organization_alert' THEN 'Urgent notice'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' AND p_payload->>'stage'='overdue' THEN 'Safety report still waiting'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' AND p_payload->>'stage'='unattended' THEN 'Safety report not taken up'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' THEN 'New safety report to review'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.fulfilled' THEN 'Purchase complete'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.refunded' THEN 'Refund issued'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN CASE p_payload->>'context'||'.'||(p_payload->>'change')
        WHEN 'appointment.rescheduled' THEN 'Appointment rescheduled'
        WHEN 'appointment.cancelled' THEN 'Appointment cancelled'
        WHEN 'class_session.rescheduled' THEN 'Class session rescheduled'
        WHEN 'class_session.cancelled' THEN 'Class session cancelled'
        WHEN 'organization_event.rescheduled' THEN 'Event rescheduled'
        WHEN 'organization_event.cancelled' THEN 'Event cancelled'
        WHEN 'organization_event.invited' THEN 'Event invitation' END
      WHEN 'conference.class.clash' THEN 'Class clashes with your conference'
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
      WHEN 'admission.application.submitted' THEN 'New application to review'
      WHEN 'admission.decided' THEN 'Admission decision'
      WHEN 'admission.offer.responded' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Admission offer accepted'
        WHEN 'declined' THEN 'Admission offer declined' END
      WHEN 'admission.offer.changed' THEN CASE p_payload->>'state'
        WHEN 'expired' THEN 'Admission offer expired'
        WHEN 'withdrawn' THEN 'Admission offer withdrawn' END
      WHEN 'admission.information.requested' THEN 'More information needed for an application'
      WHEN 'requirement.changed' THEN CASE p_payload->>'state'
        WHEN 'satisfied' THEN 'Program requirement met'
        WHEN 'waived' THEN 'Program requirement waived'
        WHEN 'cancelled' THEN 'Program requirement removed'
        WHEN 'expired' THEN 'Program requirement expired' END
      WHEN 'assessment.scorer.appointed' THEN 'You were asked to score an assessment'
      WHEN 'assessment.access.granted' THEN 'An assessment is open to you'
      WHEN 'health.update.submitted' THEN CASE p_payload->>'stage'
        WHEN 'overdue' THEN 'Health update still waiting'
        WHEN 'unattended' THEN 'Health update not reviewed'
        ELSE 'Health update to review' END
      WHEN 'health.update.reviewed' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Health update accepted'
        WHEN 'returned' THEN 'Health update returned' END
      WHEN 'health.visit.recorded' THEN 'Health visit recorded'
      WHEN 'support.referral.submitted' THEN CASE p_payload->>'stage'
        WHEN 'overdue' THEN 'Support referral still waiting'
        WHEN 'unattended' THEN 'Support referral not taken up'
        ELSE 'New support referral' END
      WHEN 'support.referral.answered' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Support referral accepted'
        WHEN 'declined' THEN 'Support referral declined'
        WHEN 'completed' THEN 'Support referral completed' END
      WHEN 'custody.release.requested' THEN CASE p_payload->>'stage'
        WHEN 'overdue' THEN 'Custody hold request still waiting'
        WHEN 'unattended' THEN 'Custody hold request not reviewed'
        ELSE 'Custody hold request to review' END
      WHEN 'custody.release.decided' THEN CASE p_payload->>'state'
        WHEN 'approved' THEN 'Custody hold lifted'
        WHEN 'declined' THEN 'Custody hold kept' END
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
        WHEN 'missing' THEN 'Missing work'
        WHEN 'corrected' THEN 'Grade updated'
        WHEN 'released' THEN CASE WHEN p_payload->>'hasFeedback'='true'
          THEN 'Grade and feedback released' ELSE 'Grade released' END
        END
      END
  END
$$;
