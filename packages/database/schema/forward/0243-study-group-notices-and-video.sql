-- Study group notices and online meetings.
--
-- 1. Nobody was told about a study group. A learner now learns that they are
--    invited, their guardians that a child needs their permission, and the
--    learner that it was given.
-- 2. Members, and the guardians of members not known to be adults, learn that a
--    session is scheduled, moved or cancelled, and are reminded before it
--    starts, through the notices every other calendar entry already uses.
-- 3. A session can have Becomuna-hosted video, on the same rooms, usage and
--    enforcement as class sessions, events and appointments. The class's
--    teaching staff add, remove and present; permitted members join from 15
--    minutes before it starts until it ends. Losing the membership or the
--    guardian's permission ends a connection that is already open.
--
-- The API goes first: a calendar can report a new kind of online meeting.

-- Known to be 18 or over, from the operation's own record.
CREATE FUNCTION becomuna_auth.study_group_adult(p_person uuid,p_operation uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM public.person_operation_profiles pp
    WHERE pp.person_id=p_person AND pp.operation_id=p_operation
      AND pp.birth_date<=current_date-interval '18 years')
$$;
REVOKE ALL ON FUNCTION becomuna_auth.study_group_adult(uuid,uuid) FROM PUBLIC;

-- 1. Invitations and permission ---------------------------------------------
-- Archives open study group notices about one membership.
CREATE FUNCTION becomuna_auth.archive_study_group_notices(p_member uuid,p_events text[])
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  UPDATE public.notifications n SET state='archived'
  WHERE n.kind='workflow' AND n.state IN ('unread','read')
    AND n.payload->>'event'=ANY(p_events) AND n.payload->>'memberId'=p_member::text
    AND n.person_id IN (
      SELECT ce.person_id FROM public.study_group_members m
        JOIN public.class_enrollments ce ON ce.id=m.class_enrollment_id WHERE m.id=p_member
      UNION
      SELECT ga.guardian_id FROM public.study_group_members m
        JOIN public.class_enrollments ce ON ce.id=m.class_enrollment_id
        JOIN public.guardian_authorities ga ON ga.dependent_id=ce.person_id WHERE m.id=p_member)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.archive_study_group_notices(uuid,text[]) FROM PUBLIC;

-- Asks a member's guardians, when the group has a policy to agree to and the
-- member may not take part without them. A guardian who already has the
-- request is not asked twice. p_linked is a guardian being linked right now,
-- whom the shared lookup cannot see yet.
CREATE FUNCTION becomuna_auth.request_study_group_permission(p_member uuid,p_linked uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_member record; v_guardian uuid;
BEGIN
  SELECT m.id,m.group_id,m.class_id,ce.id AS enrollment_id,ce.person_id,ce.operation_id INTO v_member
    FROM public.study_group_members m
    JOIN public.study_groups g ON g.id=m.group_id AND g.state='active' AND g.guardian_consent_scope_id IS NOT NULL
    JOIN public.class_enrollments ce ON ce.id=m.class_enrollment_id AND ce.state='active'
   WHERE m.id=p_member AND m.state IN ('invited','active');
  IF NOT FOUND OR becomuna_auth.study_group_participation_allowed(v_member.group_id,v_member.enrollment_id) THEN
    RETURN;
  END IF;
  FOR v_guardian IN
    SELECT guardian
    FROM (SELECT p_linked WHERE p_linked IS NOT NULL
      UNION
      SELECT becomuna_auth.notification_guardians(v_member.person_id,v_member.operation_id,'instruction')) who(guardian)
    WHERE NOT EXISTS(SELECT 1 FROM public.notifications n
      WHERE n.person_id=guardian AND n.kind='workflow' AND n.state IN ('unread','read')
        AND n.payload->>'event'='study_group.permission.requested'
        AND n.payload->>'memberId'=p_member::text)
  LOOP
    INSERT INTO public.notifications(id,person_id,kind,payload,state)
    VALUES(gen_random_uuid(),v_guardian,'workflow',jsonb_build_object(
      'event','study_group.permission.requested',
      'classId',v_member.class_id::text,
      'groupId',v_member.group_id::text,
      'memberId',p_member::text,
      'learnerId',v_member.person_id::text),'unread');
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.request_study_group_permission(uuid,uuid) FROM PUBLIC;

-- Ends a member's open connections to their group's hosted video. The
-- realtime worker removes them from the room.
CREATE FUNCTION becomuna_auth.revoke_study_group_connections(p_group uuid,p_person uuid)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  UPDATE public.native_meeting_connections mc SET revoked_at=clock_timestamp()
    FROM public.native_meeting_room_instances mr
    JOIN public.event_virtual_meetings a ON a.id=mr.association_id
    JOIN public.study_group_sessions s ON s.event_id=a.event_id
   WHERE mc.room_instance_id=mr.id AND s.group_id=p_group
     AND mc.actor_person_id=p_person AND mc.revoked_at IS NULL
$$;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_study_group_connections(uuid,uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.notify_study_group_membership()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_person uuid;
BEGIN
  IF TG_OP='UPDATE' AND NEW.state IS NOT DISTINCT FROM OLD.state THEN RETURN NEW; END IF;
  SELECT ce.person_id INTO STRICT v_person
    FROM public.class_enrollments ce WHERE ce.id=NEW.class_enrollment_id;
  IF NEW.state='invited' THEN
    INSERT INTO public.notifications(id,person_id,kind,payload,state)
    VALUES(gen_random_uuid(),v_person,'workflow',jsonb_build_object(
      'event','study_group.invited',
      'classId',NEW.class_id::text,
      'groupId',NEW.group_id::text,
      'memberId',NEW.id::text,
      'needsPermission',NOT becomuna_auth.study_group_participation_allowed(NEW.group_id,NEW.class_enrollment_id)),'unread');
    PERFORM becomuna_auth.request_study_group_permission(NEW.id);
    RETURN NEW;
  END IF;
  PERFORM becomuna_auth.archive_study_group_notices(NEW.id,
    ARRAY['study_group.invited','study_group.permission.granted']);
  IF NEW.state<>'active' THEN
    PERFORM becomuna_auth.archive_study_group_notices(NEW.id,ARRAY['study_group.permission.requested']);
    PERFORM becomuna_auth.revoke_study_group_connections(NEW.group_id,v_person);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.notify_study_group_membership() FROM PUBLIC;
CREATE TRIGGER notify_study_group_membership AFTER INSERT OR UPDATE OF state ON public.study_group_members
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_study_group_membership();

-- A policy published or changed after the invitations asks then. A closed
-- group has nothing left to answer.
CREATE FUNCTION becomuna_auth.notify_study_group_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_member record;
BEGIN
  IF NEW.state IS NOT DISTINCT FROM OLD.state
    AND NEW.guardian_consent_scope_id IS NOT DISTINCT FROM OLD.guardian_consent_scope_id THEN
    RETURN NEW;
  END IF;
  FOR v_member IN
    SELECT m.id,ce.id AS enrollment_id,ce.person_id FROM public.study_group_members m
      JOIN public.class_enrollments ce ON ce.id=m.class_enrollment_id
     WHERE m.group_id=NEW.id AND m.state IN ('invited','active')
  LOOP
    IF NEW.state<>'active' THEN
      PERFORM becomuna_auth.archive_study_group_notices(v_member.id,ARRAY[
        'study_group.invited','study_group.permission.requested','study_group.permission.granted']);
    ELSE
      -- A new policy is a new question.
      PERFORM becomuna_auth.archive_study_group_notices(v_member.id,ARRAY['study_group.permission.requested']);
      PERFORM becomuna_auth.request_study_group_permission(v_member.id);
    END IF;
    IF NEW.state<>'active'
      OR NOT becomuna_auth.study_group_participation_allowed(NEW.id,v_member.enrollment_id) THEN
      PERFORM becomuna_auth.revoke_study_group_connections(NEW.id,v_member.person_id);
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.notify_study_group_change() FROM PUBLIC;
CREATE TRIGGER notify_study_group_change
  AFTER UPDATE OF state,guardian_consent_scope_id ON public.study_groups
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_study_group_change();

-- A guardian linked to a child after the invitation is asked then.
CREATE FUNCTION becomuna_auth.notify_study_group_guardian()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.valid_from>clock_timestamp() THEN RETURN NEW; END IF;
  PERFORM becomuna_auth.request_study_group_permission(m.id,NEW.guardian_id)
    FROM public.class_enrollments ce
    JOIN public.study_group_members m ON m.class_enrollment_id=ce.id AND m.state IN ('invited','active')
   WHERE ce.person_id=NEW.dependent_id AND ce.state='active';
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.notify_study_group_guardian() FROM PUBLIC;
CREATE TRIGGER notify_study_group_guardian AFTER INSERT ON public.guardian_authorities
  FOR EACH ROW WHEN (NEW.revoked_at IS NULL AND NEW.scope @> '{"instruction":true}'::jsonb)
  EXECUTE FUNCTION becomuna_auth.notify_study_group_guardian();

-- One guardian's answer settles the request for all of them. It covers every
-- group of the class that uses the policy.
CREATE FUNCTION becomuna_auth.notify_study_group_permission()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_member record;
BEGIN
  FOR v_member IN
    SELECT m.id,m.group_id,m.class_id,ce.id AS enrollment_id FROM public.study_groups g
      JOIN public.study_group_members m ON m.group_id=g.id AND m.state IN ('invited','active')
      JOIN public.class_enrollments ce ON ce.id=m.class_enrollment_id AND ce.person_id=NEW.subject_id
     WHERE g.guardian_consent_scope_id=NEW.consent_scope_id AND g.state='active'
  LOOP
    PERFORM becomuna_auth.archive_study_group_notices(v_member.id,
      ARRAY['study_group.permission.requested','study_group.permission.granted']);
    IF NOT becomuna_auth.study_group_participation_allowed(v_member.group_id,v_member.enrollment_id) THEN
      PERFORM becomuna_auth.revoke_study_group_connections(v_member.group_id,NEW.subject_id);
    ELSIF NEW.decision='granted' THEN
      INSERT INTO public.notifications(id,person_id,kind,payload,state)
      VALUES(gen_random_uuid(),NEW.subject_id,'workflow',jsonb_build_object(
        'event','study_group.permission.granted',
        'classId',v_member.class_id::text,
        'groupId',v_member.group_id::text,
        'memberId',v_member.id::text),'unread');
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.notify_study_group_permission() FROM PUBLIC;
CREATE TRIGGER notify_study_group_permission AFTER INSERT ON public.consents
  FOR EACH ROW WHEN (NEW.purpose='study_group_participation')
  EXECUTE FUNCTION becomuna_auth.notify_study_group_permission();

-- 2. Session notices and reminders ------------------------------------------
CREATE OR REPLACE FUNCTION becomuna_auth.calendar_notice_recipients(p_event uuid)
RETURNS TABLE(person_id uuid,family boolean,context text,class_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT DISTINCT cp.person_id,false,'appointment',NULL::uuid
  FROM public.calendar_events e
  JOIN public.calendars c ON c.id=e.calendar_id AND c.owner_person_id IS NOT NULL
  JOIN public.calendar_participants cp ON cp.event_id=e.id
  JOIN public.persons p ON p.id=cp.person_id AND p.status='active'
  WHERE e.id=p_event AND cp.response_state IS DISTINCT FROM 'declined'
  UNION
  SELECT who.person_id,false,'organization_event',NULL::uuid
  FROM public.interest_events i
  JOIN public.calendar_events e ON e.id=i.event_id
  JOIN public.calendars c ON c.id=e.calendar_id AND c.owner_person_id IS NULL
  JOIN public.operations op ON op.id=c.operation_id
  CROSS JOIN LATERAL (
    SELECT cp.person_id FROM public.calendar_participants cp
    WHERE cp.event_id=e.id AND cp.role='invitee'
      AND cp.response_state IS DISTINCT FROM 'declined'
    UNION
    SELECT pr.person_id FROM public.interest_event_registrations r
    JOIN public.prospects pr ON pr.id=r.prospect_id
    WHERE r.event_id=i.id AND r.state='registered'
      AND pr.person_id IS NOT NULL AND pr.owner_id=op.operator_id
  ) who
  JOIN public.persons p ON p.id=who.person_id AND p.status='active'
  WHERE i.event_id=p_event AND i.publication_state='published'
  UNION
  SELECT learner.person_id,learner.family,'class_session',s.class_id
  FROM public.class_sessions s
  JOIN public.calendar_events e ON e.id=s.event_id
  JOIN public.calendars cal ON cal.id=e.calendar_id
  CROSS JOIN LATERAL (
    SELECT ce.person_id,false AS family FROM public.class_enrollments ce
    WHERE ce.class_id=s.class_id AND ce.state='active' AND ce.starts_at<=e.starts_at
      AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)
    UNION
    SELECT g,true FROM public.class_enrollments ce
    CROSS JOIN LATERAL (
      SELECT becomuna_auth.notification_guardians(ce.person_id,ce.operation_id,'attendance')
      UNION
      SELECT becomuna_auth.notification_guardians(ce.person_id,ce.operation_id,'enrollment')
    ) AS guardian(g)
    WHERE ce.class_id=s.class_id AND ce.state='active' AND ce.starts_at<=e.starts_at
      AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)
      AND NOT becomuna_auth.calendar_person_is_adult(ce.person_id,ce.operation_id,e.starts_at,cal.timezone)
  ) learner
  WHERE s.event_id=p_event
  UNION
  -- Permitted members of a study group. Guardians are told only about a
  -- member who is not known to be an adult.
  SELECT who.person_id,who.family,'study_group',g.class_id
  FROM public.study_group_sessions s
  JOIN public.calendar_events e ON e.id=s.event_id
  JOIN public.study_groups g ON g.id=s.group_id AND g.state='active'
  JOIN public.study_group_members m ON m.group_id=g.id AND m.state='active'
  JOIN public.class_enrollments ce ON ce.id=m.class_enrollment_id AND ce.state='active'
    AND ce.starts_at<=e.starts_at AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)
  CROSS JOIN LATERAL (
    SELECT ce.person_id,false AS family
    UNION
    SELECT guardian,true
    FROM becomuna_auth.notification_guardians(ce.person_id,ce.operation_id,'instruction') guardian
    WHERE NOT becomuna_auth.study_group_adult(ce.person_id,ce.operation_id)
  ) who
  WHERE s.event_id=p_event AND becomuna_auth.study_group_participation_allowed(g.id,ce.id)
$$;

-- A new session. Moves and cancellations already notify every recipient above.
CREATE FUNCTION becomuna_auth.notify_study_group_session_scheduled()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_event public.calendar_events%ROWTYPE; v_recipient record; v_actor uuid:=becomuna_auth.actor();
BEGIN
  SELECT * INTO STRICT v_event FROM public.calendar_events e WHERE e.id=NEW.event_id;
  IF v_event.state<>'scheduled' OR v_event.ends_at<=now() THEN RETURN NEW; END IF;
  FOR v_recipient IN
    SELECT r.* FROM becomuna_auth.calendar_notice_recipients(v_event.id) r
    WHERE r.context='study_group' AND r.person_id IS DISTINCT FROM v_actor
    ORDER BY r.person_id,r.family
  LOOP
    INSERT INTO public.notifications(id,person_id,kind,payload,state)
    VALUES(md5('calendar-change:'||v_event.id::text||':scheduled:'||v_recipient.person_id::text)::uuid,v_recipient.person_id,'workflow',jsonb_build_object(
      'event','calendar.event.changed',
      'change','scheduled',
      'context',v_recipient.context,
      'eventId',v_event.id::text,
      'classId',v_recipient.class_id::text,
      'startsAt',to_char(v_event.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'family',v_recipient.family),'unread')
    ON CONFLICT(id) DO NOTHING;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.notify_study_group_session_scheduled() FROM PUBLIC;
CREATE TRIGGER notify_study_group_session_scheduled AFTER INSERT ON public.study_group_sessions
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_study_group_session_scheduled();

CREATE OR REPLACE FUNCTION becomuna_auth.issue_calendar_reminders(p_limit integer)
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  v_due record;
  v_count integer := 0;
BEGIN
  IF p_limit IS NULL OR p_limit<1 OR p_limit>1000 THEN
    RAISE EXCEPTION 'Invalid reminder batch' USING ERRCODE='22023';
  END IF;
  FOR v_due IN
    SELECT e.id AS event_id,e.starts_at,lead.code AS lead,lead.offset_by,
      r.person_id,r.family,r.context,r.class_id,
      md5('calendar-reminder:'||lead.code||':'||e.id::text||':'||
        extract(epoch FROM e.starts_at)::text||':'||r.person_id::text)::uuid AS reminder_id
    FROM public.calendar_events e
    CROSS JOIN (VALUES ('P1D',interval '1 day',interval '3 hours'),
                       ('PT1H',interval '1 hour',interval '1 hour')) AS lead(code,offset_by,grace)
    CROSS JOIN LATERAL becomuna_auth.calendar_notice_recipients(e.id) r
    WHERE e.state='scheduled' AND e.starts_at>now() AND e.starts_at<=now()+interval '1 day'
      AND now()>=e.starts_at-lead.offset_by
      AND now()<e.starts_at-lead.offset_by+lead.grace
      AND (lead.code<>'P1D' OR e.starts_at>now()+interval '2 hours')
      AND (EXISTS (SELECT 1 FROM public.calendars c WHERE c.id=e.calendar_id AND c.owner_person_id IS NOT NULL)
        OR EXISTS (SELECT 1 FROM public.class_sessions s WHERE s.event_id=e.id AND s.state='scheduled')
        OR EXISTS (SELECT 1 FROM public.interest_events i WHERE i.event_id=e.id AND i.publication_state='published')
        OR EXISTS (SELECT 1 FROM public.study_group_sessions g WHERE g.event_id=e.id))
      AND NOT EXISTS (SELECT 1 FROM public.scheduled_reminders sr
        WHERE sr.id=md5('calendar-reminder:'||lead.code||':'||e.id::text||':'||
          extract(epoch FROM e.starts_at)::text||':'||r.person_id::text)::uuid)
    ORDER BY e.starts_at,e.id,r.person_id,lead.code
    LIMIT p_limit
  LOOP
    INSERT INTO public.scheduled_reminders(id,event_id,person_id,send_at,state)
    VALUES(v_due.reminder_id,v_due.event_id,v_due.person_id,v_due.starts_at-v_due.offset_by,'sent')
    ON CONFLICT(id) DO NOTHING;
    IF NOT FOUND THEN CONTINUE; END IF;
    INSERT INTO public.notifications(id,person_id,kind,payload,state)
    VALUES(v_due.reminder_id,v_due.person_id,'reminder',jsonb_strip_nulls(jsonb_build_object(
      'source','calendar_reminder',
      'lead',v_due.lead,
      'context',v_due.context,
      'eventId',v_due.event_id::text,
      'classId',v_due.class_id::text,
      'startsAt',to_char(v_due.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'family',v_due.family,
      'online',CASE WHEN becomuna_auth.calendar_event_has_native_video(v_due.event_id) THEN true END)),'unread')
    ON CONFLICT(id) DO NOTHING;
    v_count:=v_count+1;
  END LOOP;
  RETURN v_count;
END $$;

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
      WHEN 'study_group.invited' THEN 'action_required'
      WHEN 'study_group.permission.requested' THEN 'action_required'
      WHEN 'study_group.permission.granted' THEN 'action_required'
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
      'custody.release.requested','custody.release.decided',
      'study_group.invited','study_group.permission.requested','study_group.permission.granted') THEN 'learning'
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
      WHEN 'study_group' THEN 'Upcoming study group session'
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
        WHEN 'study_group.scheduled' THEN 'Study group session scheduled'
        WHEN 'study_group.rescheduled' THEN 'Study group session rescheduled'
        WHEN 'study_group.cancelled' THEN 'Study group session cancelled'
        WHEN 'organization_event.rescheduled' THEN 'Event rescheduled'
        WHEN 'organization_event.cancelled' THEN 'Event cancelled'
        WHEN 'organization_event.invited' THEN 'Event invitation' END
      WHEN 'conference.class.clash' THEN 'Class clashes with your conference'
      WHEN 'study_group.invited' THEN 'Study group invitation'
      WHEN 'study_group.permission.requested' THEN 'Your permission is needed for a study group'
      WHEN 'study_group.permission.granted' THEN 'You can take part in a study group'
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

-- 3. Online meetings ----------------------------------------------------------
-- The session, for the class's teaching staff and permitted members only. To
-- anyone else it does not exist.
CREATE FUNCTION becomuna_auth.study_group_session_meeting_access(
  p_session uuid,p_digest text,p_class uuid,p_group uuid,p_occurrence uuid
) RETURNS TABLE(calendar_event_id uuid,organization_id uuid,event_state text,
  starts_at timestamptz,ends_at timestamptz,manager boolean,group_active boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_staff boolean := becomuna_auth.study_group_access(p_session,p_digest,p_class,p_group,false,false);
BEGIN
  RETURN QUERY SELECT e.id,op.operator_id,e.state,e.starts_at,e.ends_at,v_staff,g.state='active'
    FROM public.study_group_sessions s
    JOIN public.study_groups g ON g.id=s.group_id AND g.class_id=p_class
    JOIN public.calendar_events e ON e.id=s.event_id
    JOIN public.classes c ON c.id=g.class_id
    JOIN public.deployments d ON d.id=c.deployment_id
    JOIN public.operations op ON op.id=d.operation_id
   WHERE s.id=p_occurrence AND s.group_id=p_group;
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
END $$;

CREATE FUNCTION becomuna_auth.study_group_session_meeting_state(
  p_session uuid,p_digest text,p_class uuid,p_group uuid,p_occurrence uuid
) RETURNS TABLE(organization_id uuid,meeting_kind text,can_join boolean,
  can_manage boolean,native_available boolean,starts_at timestamptz,ends_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_access record; v_now timestamptz := clock_timestamp(); v_kind text := 'none';
BEGIN
  SELECT * INTO STRICT v_access FROM becomuna_auth.study_group_session_meeting_access(
    p_session,p_digest,p_class,p_group,p_occurrence);
  IF EXISTS(SELECT 1 FROM becomuna_auth.appointment_current_native_meeting(v_access.calendar_event_id,v_access.organization_id)) THEN
    v_kind := 'native';
  ELSIF EXISTS(SELECT 1 FROM public.event_virtual_meetings a
      WHERE a.event_id=v_access.calendar_event_id AND a.detached_at IS NULL) THEN
    v_kind := 'external';
  END IF;
  RETURN QUERY SELECT v_access.organization_id,v_kind,
    v_kind='native' AND v_access.group_active AND v_access.event_state='scheduled'
      AND v_access.starts_at-interval '15 minutes'<=v_now AND v_access.ends_at>v_now,
    v_access.manager AND v_access.group_active AND v_access.event_state='scheduled' AND v_access.ends_at>v_now,
    EXISTS(SELECT 1 FROM public.provider_connections pc
      WHERE pc.owner_id=v_access.organization_id AND pc.provider='native' AND pc.state='active'),
    v_access.starts_at,v_access.ends_at;
END $$;

-- Room and connection intent, as authorize_appointment_meeting_join. The locks
-- keep a membership or permission from ending unseen while this decides.
CREATE FUNCTION becomuna_auth.authorize_study_group_session_meeting_join(
  p_session uuid,p_digest text,p_class uuid,p_group uuid,p_occurrence uuid,p_request uuid
) RETURNS TABLE(owner_organization_id uuid,room_instance_id uuid,actor_person_id uuid,
  connection_id uuid,provider_connection_id uuid,participation text,
  provider_room_name text,provider_identity text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_access record;
  v_meeting record;
  v_role text;
  v_room public.native_meeting_room_instances%ROWTYPE;
  v_connection public.native_meeting_connections%ROWTYPE;
  v_room_id uuid := gen_random_uuid();
  v_connection_id uuid := gen_random_uuid();
  v_now timestamptz;
BEGIN
  IF p_request IS NULL THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.study_groups g WHERE g.id=p_group FOR SHARE;
  PERFORM 1 FROM public.persons p WHERE p.id=v_actor FOR SHARE;
  SELECT * INTO STRICT v_access FROM becomuna_auth.study_group_session_meeting_access(
    p_session,p_digest,p_class,p_group,p_occurrence);
  v_now := clock_timestamp();
  IF NOT v_access.group_active OR v_access.event_state<>'scheduled'
    OR v_access.starts_at-interval '15 minutes'>v_now OR v_access.ends_at<=v_now THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_meeting FROM becomuna_auth.appointment_current_native_meeting(
    v_access.calendar_event_id,v_access.organization_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  v_role := CASE WHEN v_access.manager THEN 'presenter' ELSE 'participant' END;
  INSERT INTO public.native_meeting_room_instances(id,association_id,owner_id,provider_connection_id,provider_room_name)
    VALUES(v_room_id,v_meeting.association_id,v_meeting.owner_id,v_meeting.connection_id,
      becomuna_auth.native_media_room_name(v_meeting.owner_id,v_room_id))
    ON CONFLICT (association_id) DO NOTHING;
  SELECT * INTO STRICT v_room FROM public.native_meeting_room_instances mr
    WHERE mr.association_id=v_meeting.association_id FOR UPDATE;
  IF v_room.closed_at IS NOT NULL OR v_room.owner_id IS DISTINCT FROM v_meeting.owner_id
    OR v_room.provider_connection_id IS DISTINCT FROM v_meeting.connection_id THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_connection FROM public.native_meeting_connections mc
    WHERE mc.room_instance_id=v_room.id AND mc.actor_person_id=v_actor AND mc.request_id=p_request;
  IF FOUND THEN
    IF v_connection.auth_session_id IS DISTINCT FROM p_session
      OR v_connection.participation IS DISTINCT FROM v_role OR v_connection.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'Meeting connection replay conflict' USING ERRCODE='23505';
    END IF;
  ELSE
    INSERT INTO public.native_meeting_connections(id,room_instance_id,actor_person_id,auth_session_id,request_id,participation,provider_identity)
      VALUES(v_connection_id,v_room.id,v_actor,p_session,p_request,v_role,
        becomuna_auth.native_media_participant_identity(v_meeting.owner_id,v_room.id,v_actor,v_connection_id))
      RETURNING * INTO v_connection;
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
      VALUES(gen_random_uuid(),v_actor,p_session,'meeting.native.join.authorized','calendar_event',v_access.calendar_event_id,clock_timestamp(),
        jsonb_build_object('associationId',v_meeting.association_id,'meetingId',v_meeting.meeting_id,
          'roomInstanceId',v_room.id,'connectionId',v_connection.id,'consumerId',v_access.organization_id));
  END IF;
  RETURN QUERY SELECT v_room.owner_id,v_room.id,v_actor,v_connection.id,
    v_room.provider_connection_id,v_connection.participation,v_room.provider_room_name,v_connection.provider_identity;
END $$;

-- Locks the group for a video change by the class's teaching staff.
CREATE FUNCTION becomuna_auth.lock_study_group_session_media(
  p_session uuid,p_digest text,p_class uuid,p_group uuid,p_occurrence uuid
) RETURNS TABLE(actor_id uuid,calendar_event_id uuid,organization_id uuid,is_open boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest); v_access record;
BEGIN
  PERFORM 1 FROM public.study_groups g WHERE g.id=p_group AND g.class_id=p_class FOR UPDATE;
  SELECT * INTO STRICT v_access FROM becomuna_auth.study_group_session_meeting_access(
    p_session,p_digest,p_class,p_group,p_occurrence);
  IF NOT v_access.manager THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT v_actor,v_access.calendar_event_id,v_access.organization_id,
    v_access.group_active AND v_access.event_state='scheduled' AND v_access.ends_at>clock_timestamp();
END $$;

-- Give the session hosted video, as provision_appointment_native_meeting.
CREATE FUNCTION becomuna_auth.provision_study_group_session_native_meeting(
  p_session uuid,p_digest text,p_class uuid,p_group uuid,p_occurrence uuid
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_lock record;
  v_now timestamptz := clock_timestamp();
  v_connection uuid;
  v_current record;
  v_key text;
  v_resource uuid;
  v_version uuid;
  v_meeting uuid;
  v_association uuid := gen_random_uuid();
BEGIN
  SELECT * INTO STRICT v_lock FROM becomuna_auth.lock_study_group_session_media(
    p_session,p_digest,p_class,p_group,p_occurrence);
  IF NOT v_lock.is_open THEN
    RAISE EXCEPTION 'study group session is closed' USING ERRCODE='check_violation';
  END IF;
  SELECT pc.id INTO v_connection FROM public.provider_connections pc
    WHERE pc.owner_id=v_lock.organization_id AND pc.provider='native' AND pc.state='active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Native media is not activated' USING ERRCODE='check_violation';
  END IF;
  SELECT a.id,r.provider,r.owner_id,mr.closed_at AS room_closed_at INTO v_current
    FROM public.event_virtual_meetings a JOIN public.external_resources r ON r.id=a.resource_id
    LEFT JOIN public.native_meeting_room_instances mr ON mr.association_id=a.id
    WHERE a.event_id=v_lock.calendar_event_id AND a.detached_at IS NULL
    FOR UPDATE OF a;
  IF FOUND THEN
    IF v_current.provider<>'native' OR v_current.owner_id<>v_lock.organization_id THEN
      RAISE EXCEPTION 'Another meeting is attached' USING ERRCODE='23505';
    END IF;
    IF v_current.room_closed_at IS NULL THEN RETURN v_current.id; END IF;
    UPDATE public.event_virtual_meetings SET detached_at=v_now WHERE id=v_current.id;
  END IF;
  v_key := 'study-group-session:'||p_occurrence;
  SELECT r.id INTO v_resource FROM public.external_resources r
    WHERE r.owner_id=v_lock.organization_id AND r.provider='native' AND r.resource_kind='meeting'
      AND r.external_key=v_key;
  IF NOT FOUND THEN
    v_resource := gen_random_uuid();
    INSERT INTO public.external_resources(id,owner_id,provider,resource_kind,external_key,connection_id,created_by,state)
      VALUES(v_resource,v_lock.organization_id,'native','meeting',v_key,v_connection,v_lock.actor_id,'active');
    v_version := gen_random_uuid();
    INSERT INTO public.external_resource_versions(id,resource_id,revision,canonical_url,resolution_state,access_kind,resolved_by,resolved_at)
      VALUES(v_version,v_resource,1,'https://native-media.invalid/meetings/'||v_resource,'resolved','restricted',v_lock.actor_id,v_now);
    v_meeting := gen_random_uuid();
    INSERT INTO public.virtual_meetings(id,owner_id,resource_id,state,created_by)
      VALUES(v_meeting,v_lock.organization_id,v_resource,'active',v_lock.actor_id);
  ELSE
    UPDATE public.external_resources SET connection_id=v_connection,state='active' WHERE id=v_resource;
    SELECT v.id INTO STRICT v_version FROM public.external_resource_versions v
      WHERE v.resource_id=v_resource ORDER BY v.revision DESC LIMIT 1;
    SELECT m.id INTO STRICT v_meeting FROM public.virtual_meetings m WHERE m.resource_id=v_resource;
    UPDATE public.virtual_meetings SET state='active' WHERE id=v_meeting;
  END IF;
  INSERT INTO public.event_virtual_meetings(id,event_id,meeting_id,resource_id,resource_version_id,consumer_id,attached_by,attached_at)
    VALUES(v_association,v_lock.calendar_event_id,v_meeting,v_resource,v_version,v_lock.organization_id,v_lock.actor_id,v_now);
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_lock.actor_id,p_session,'meeting.native.provisioned','calendar_event',v_lock.calendar_event_id,v_now,
      jsonb_build_object('associationId',v_association,'meetingId',v_meeting,'resourceId',v_resource,
        'studyGroupId',p_group));
  RETURN v_association;
END $$;

-- Remove it: the room closes and every connection ends.
CREATE FUNCTION becomuna_auth.detach_study_group_session_native_meeting(
  p_session uuid,p_digest text,p_class uuid,p_group uuid,p_occurrence uuid
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_lock record;
  v_now timestamptz := clock_timestamp();
  v_association uuid;
BEGIN
  SELECT * INTO STRICT v_lock FROM becomuna_auth.lock_study_group_session_media(
    p_session,p_digest,p_class,p_group,p_occurrence);
  SELECT a.id INTO v_association FROM public.event_virtual_meetings a
    JOIN public.external_resources r ON r.id=a.resource_id AND r.provider='native' AND r.owner_id=v_lock.organization_id
    WHERE a.event_id=v_lock.calendar_event_id AND a.detached_at IS NULL
    FOR UPDATE OF a;
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  UPDATE public.event_virtual_meetings SET detached_at=v_now WHERE id=v_association;
  -- Closing first waits for a join in progress, so its connection ends too.
  UPDATE public.native_meeting_room_instances SET closed_at=greatest(v_now,created_at)
    WHERE association_id=v_association AND closed_at IS NULL;
  UPDATE public.native_meeting_connections mc SET revoked_at=clock_timestamp()
    FROM public.native_meeting_room_instances mr
    WHERE mr.id=mc.room_instance_id AND mr.association_id=v_association AND mc.revoked_at IS NULL;
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_lock.actor_id,p_session,'meeting.native.detached','calendar_event',v_lock.calendar_event_id,v_now,
      jsonb_build_object('associationId',v_association,'studyGroupId',p_group));
  RETURN v_association;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.study_group_session_meeting_access(uuid,text,uuid,uuid,uuid),
  becomuna_auth.lock_study_group_session_media(uuid,text,uuid,uuid,uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.study_group_session_meeting_state(uuid,text,uuid,uuid,uuid),
  becomuna_auth.authorize_study_group_session_meeting_join(uuid,text,uuid,uuid,uuid,uuid),
  becomuna_auth.provision_study_group_session_native_meeting(uuid,text,uuid,uuid,uuid),
  becomuna_auth.detach_study_group_session_native_meeting(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.study_group_session_meeting_state(uuid,text,uuid,uuid,uuid),
  becomuna_auth.authorize_study_group_session_meeting_join(uuid,text,uuid,uuid,uuid,uuid),
  becomuna_auth.provision_study_group_session_native_meeting(uuid,text,uuid,uuid,uuid),
  becomuna_auth.detach_study_group_session_native_meeting(uuid,text,uuid,uuid,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_calendar_online_meetings(
  p_session uuid,p_digest text,p_events uuid[]
) RETURNS TABLE(event_id uuid,kind text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
BEGIN
  IF p_events IS NULL OR cardinality(p_events)>200 THEN
    RAISE EXCEPTION 'Invalid calendar entries' USING ERRCODE='22023';
  END IF;
  RETURN QUERY
  SELECT DISTINCT e.id,'event'::text
    FROM unnest(p_events) AS e(id)
    CROSS JOIN LATERAL becomuna_auth.organization_event_meeting_access(v_actor,e.id) x
   WHERE (x.organizer OR (x.attendee AND x.admission IS DISTINCT FROM 'denied'
       AND x.admission IS DISTINCT FROM 'removed'))
     AND EXISTS(SELECT 1 FROM public.event_virtual_meetings a
       JOIN public.external_resources r ON r.id=a.resource_id
       WHERE a.event_id=e.id AND a.detached_at IS NULL AND r.provider='native'
         AND r.owner_id=x.organization_id AND r.state='active')
  UNION
  SELECT DISTINCT e.id,'appointment'::text
    FROM unnest(p_events) AS e(id)
    CROSS JOIN LATERAL becomuna_auth.appointment_meeting_access(v_actor,e.id) x
   WHERE (x.owner OR x.attendee)
     AND EXISTS(SELECT 1 FROM becomuna_auth.appointment_current_native_meeting(e.id,x.organization_id))
  UNION
  SELECT DISTINCT e.id,'study_group'::text
    FROM unnest(p_events) AS e(id)
    JOIN public.study_group_sessions s ON s.event_id=e.id
    JOIN public.study_groups g ON g.id=s.group_id AND g.state='active'
    JOIN public.classes c ON c.id=g.class_id
    JOIN public.deployments d ON d.id=c.deployment_id
    JOIN public.operations op ON op.id=d.operation_id
   WHERE (EXISTS(SELECT 1 FROM public.study_group_members m
       JOIN public.class_enrollments ce ON ce.id=m.class_enrollment_id
       WHERE m.group_id=g.id AND m.state='active' AND ce.person_id=v_actor AND ce.state='active'
         AND becomuna_auth.study_group_participation_allowed(g.id,ce.id))
     OR (becomuna_auth.has_role_permission(op.id,d.id,c.id,'manage_delivery')
       AND EXISTS(SELECT 1 FROM public.class_staff_assignments a
         WHERE a.class_id=c.id AND a.person_id=v_actor AND a.role IN ('teacher','instructor','facilitator')
           AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now()))))
     AND EXISTS(SELECT 1 FROM becomuna_auth.appointment_current_native_meeting(e.id,op.operator_id));
END $$;
