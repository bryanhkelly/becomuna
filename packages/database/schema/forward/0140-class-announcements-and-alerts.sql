-- WS-COMMUNICATIONS class announcements and school-family alerts (migration
-- 0140-class-announcements-and-alerts).
-- Applied after 0139-notification-delivery-controls.
-- Product owner decisions, December 18, 2026:
--   * A class's teachers and organization administrators post class
--     announcements. Active learners and their guardians with learning
--     authority are notified; announcements are "activity" (feed, and email
--     or summary when the person turned on Communications email).
--   * Only organization administrators send school-family alerts, to one
--     site or the whole organization. Everyone holding a role there and the
--     guardians of its learners are notified. Alerts are "emergency": always
--     emailed, never held by quiet hours or summaries.

CREATE TABLE public.class_announcements (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  class_id uuid NOT NULL REFERENCES public.classes(id),
  author_person_id uuid NOT NULL REFERENCES public.persons(id),
  title text NOT NULL,
  body text NOT NULL,
  published_at timestamptz NOT NULL,
  withdrawn_at timestamptz,
  CONSTRAINT class_announcements_title_length CHECK (char_length(title) BETWEEN 1 AND 160),
  CONSTRAINT class_announcements_body_length CHECK (char_length(body) BETWEEN 1 AND 5000)
);
CREATE INDEX class_announcements_class ON public.class_announcements(class_id,published_at);
REVOKE ALL ON public.class_announcements FROM PUBLIC,becomuna_app;

CREATE TABLE public.organization_alerts (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  site_id uuid REFERENCES public.sites(id),
  author_person_id uuid NOT NULL REFERENCES public.persons(id),
  title text NOT NULL,
  body text NOT NULL,
  sent_at timestamptz NOT NULL,
  recipient_count integer NOT NULL,
  CONSTRAINT organization_alerts_title_length CHECK (char_length(title) BETWEEN 1 AND 160),
  CONSTRAINT organization_alerts_body_length CHECK (char_length(body) BETWEEN 1 AND 2000),
  CONSTRAINT organization_alerts_recipient_count CHECK (recipient_count >= 0)
);
CREATE INDEX organization_alerts_organization ON public.organization_alerts(organization_id,sent_at);
REVOKE ALL ON public.organization_alerts FROM PUBLIC,becomuna_app;

-- ---------------------------------------------------------------------------
-- Class announcements
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.class_ref(p_class uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT er.id FROM public.entity_refs er WHERE er.class_id=p_class AND er.kind='class' LIMIT 1
$$;

-- A class's active teachers, or an organization administrator over it.
CREATE FUNCTION becomuna_auth.can_announce_to_class(p_class uuid,p_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT p_actor IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.class_staff_assignments ca
      WHERE ca.class_id=p_class AND ca.person_id=p_actor
        AND ca.role IN ('teacher','instructor')
        AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now()))
    OR COALESCE(becomuna_auth.actor_covers(becomuna_auth.class_ref(p_class),'manage_organization'),false))
$$;

-- Active learners of the class and their guardians with learning authority.
CREATE FUNCTION becomuna_auth.class_announcement_audience(p_class uuid)
RETURNS TABLE(person_id uuid, family boolean) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  WITH learners AS (
    SELECT DISTINCT ce.person_id,ce.operation_id FROM public.class_enrollments ce
    WHERE ce.class_id=p_class AND ce.state='active' AND ce.starts_at<=now()
      AND (ce.ends_at IS NULL OR ce.ends_at>now())
  )
  SELECT l.person_id,false FROM learners l
  UNION
  SELECT g,true FROM learners l,
    LATERAL becomuna_auth.notification_guardians(l.person_id,l.operation_id,'learning') g
    WHERE g NOT IN (SELECT person_id FROM learners)
$$;

-- Publishes an announcement and notifies its audience once. Replaying the
-- same id with the same content returns it; a different content is refused.
CREATE FUNCTION becomuna_auth.post_class_announcement(
  p_session uuid,p_digest text,p_class uuid,p_announcement uuid,p_title text,p_body text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; prior class_announcements%ROWTYPE; r record;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  IF NOT becomuna_auth.can_announce_to_class(p_class,actor_id) THEN
    RAISE EXCEPTION 'announcement not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_announcement IS NULL OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 160
     OR p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 5000 THEN
    RAISE EXCEPTION 'invalid announcement' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO prior FROM class_announcements WHERE id=p_announcement;
  IF prior.id IS NOT NULL THEN
    IF prior.class_id=p_class AND prior.author_person_id=actor_id
       AND prior.title=btrim(p_title) AND prior.body=btrim(p_body) THEN
      RETURN p_announcement;
    END IF;
    RAISE EXCEPTION 'announcement replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  INSERT INTO class_announcements(id,class_id,author_person_id,title,body,published_at)
  VALUES(p_announcement,p_class,actor_id,btrim(p_title),btrim(p_body),now());
  FOR r IN SELECT * FROM becomuna_auth.class_announcement_audience(p_class) a
    WHERE a.person_id<>actor_id
  LOOP
    INSERT INTO notifications(id,person_id,kind,payload,state)
    VALUES(md5('class-announcement:'||p_announcement::text||':'||r.person_id::text)::uuid,
      r.person_id,'announcement',
      jsonb_build_object('source','class_announcement','classId',p_class,
        'announcementId',p_announcement,'family',r.family),'unread')
    ON CONFLICT (id) DO NOTHING;
  END LOOP;
  RETURN p_announcement;
END $$;

-- The author or an announcer of the class withdraws it; its unread and read
-- notifications are archived.
CREATE FUNCTION becomuna_auth.withdraw_class_announcement(
  p_session uuid,p_digest text,p_announcement uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; a class_announcements%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT * INTO a FROM class_announcements WHERE id=p_announcement FOR UPDATE;
  IF a.id IS NULL OR NOT becomuna_auth.can_announce_to_class(a.class_id,actor_id) THEN
    RAISE EXCEPTION 'announcement not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF a.withdrawn_at IS NULL THEN
    UPDATE class_announcements SET withdrawn_at=now() WHERE id=a.id;
    UPDATE notifications n SET state='archived'
    WHERE n.kind='announcement' AND n.payload->>'source'='class_announcement'
      AND n.payload->>'announcementId'=a.id::text AND n.state IN ('unread','read');
  END IF;
  RETURN a.id;
END $$;

-- Announcements of a class, newest first: for its announcers, everything;
-- for anyone else, the published ones they were notified of.
-- Whether the actor may read a class's announcements: 'manage' for those who
-- may post, 'read' for the audience or anyone already notified, else NULL.
CREATE FUNCTION becomuna_auth.class_announcement_access(p_class uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT CASE
    WHEN becomuna_auth.can_announce_to_class(p_class,becomuna_auth.actor()) THEN 'manage'
    WHEN EXISTS (SELECT 1 FROM becomuna_auth.class_announcement_audience(p_class) a
                 WHERE a.person_id=becomuna_auth.actor())
      OR EXISTS (SELECT 1 FROM public.notifications n
                 WHERE n.person_id=becomuna_auth.actor() AND n.kind='announcement'
                   AND n.payload->>'classId'=p_class::text) THEN 'read'
  END
$$;

CREATE FUNCTION becomuna_auth.class_announcements_for(
  p_class uuid,p_limit integer DEFAULT 50,p_before timestamptz DEFAULT NULL
) RETURNS TABLE(
  announcement_id uuid,class_id uuid,author_person_id uuid,author_name text,
  title text,body text,published_at timestamptz,withdrawn_at timestamptz,can_manage boolean
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT a.id,a.class_id,a.author_person_id,
    concat_ws(' ',p.given_name,p.family_name),a.title,a.body,a.published_at,a.withdrawn_at,
    becomuna_auth.can_announce_to_class(a.class_id,becomuna_auth.actor())
  FROM public.class_announcements a
  JOIN public.persons p ON p.id=a.author_person_id
  WHERE a.class_id=p_class AND (p_before IS NULL OR a.published_at<p_before)
    AND (becomuna_auth.can_announce_to_class(a.class_id,becomuna_auth.actor())
      OR (a.withdrawn_at IS NULL AND EXISTS (
        SELECT 1 FROM public.notifications n
        WHERE n.person_id=becomuna_auth.actor() AND n.kind='announcement'
          AND n.payload->>'announcementId'=a.id::text)))
  ORDER BY a.published_at DESC,a.id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

-- ---------------------------------------------------------------------------
-- School-family alerts
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.organization_ref(p_organization uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT er.id FROM public.entity_refs er
  WHERE er.organization_id=p_organization AND er.kind='organization' LIMIT 1
$$;

-- Everyone with a current role in the organization, or in the site and the
-- scopes under it, the learners enrolled in its classes there, and the
-- guardians of those people.
CREATE FUNCTION becomuna_auth.organization_alert_audience(p_organization uuid,p_site uuid)
RETURNS TABLE(person_id uuid) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  WITH members AS (
    SELECT DISTINCT ra.person_id FROM public.role_assignments ra
    WHERE ra.revoked_at IS NULL AND ra.valid_from<=now()
      AND (ra.valid_to IS NULL OR ra.valid_to>now())
      AND becomuna_auth.organization_of_ref(ra.scope_id)=p_organization
      AND (p_site IS NULL OR EXISTS (
        SELECT 1 FROM public.entity_refs site_ref
        WHERE site_ref.site_id=p_site AND site_ref.kind='site'
          AND becomuna_auth.scope_covers(site_ref.id,ra.scope_id)))
    UNION
    -- Learners enrolled in the organization's classes (under the site).
    SELECT DISTINCT ce.person_id FROM public.class_enrollments ce
    JOIN public.entity_refs class_ref ON class_ref.class_id=ce.class_id AND class_ref.kind='class'
    WHERE ce.state='active' AND ce.starts_at<=now()
      AND (ce.ends_at IS NULL OR ce.ends_at>now())
      AND becomuna_auth.organization_of_ref(class_ref.id)=p_organization
      AND (p_site IS NULL OR EXISTS (
        SELECT 1 FROM public.entity_refs site_ref
        WHERE site_ref.site_id=p_site AND site_ref.kind='site'
          AND becomuna_auth.scope_covers(site_ref.id,class_ref.id)))
  )
  SELECT m.person_id FROM members m
  UNION
  SELECT ga.guardian_id FROM public.guardian_authorities ga
  JOIN members m ON m.person_id=ga.dependent_id
  WHERE ga.revoked_at IS NULL AND ga.valid_from<=now()
    AND (ga.valid_to IS NULL OR ga.valid_to>now())
$$;

-- Sends an emergency alert. Only organization administrators; a site must
-- belong to the organization. Replay with the same content returns it.
CREATE FUNCTION becomuna_auth.send_organization_alert(
  p_session uuid,p_digest text,p_organization uuid,p_site uuid,p_alert uuid,p_title text,p_body text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; prior organization_alerts%ROWTYPE; n integer:=0; r record;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  IF NOT COALESCE(becomuna_auth.actor_covers(becomuna_auth.organization_ref(p_organization),
       'manage_organization'),false) THEN
    RAISE EXCEPTION 'alert not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_site IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM sites s WHERE s.id=p_site AND s.owner_id=p_organization) THEN
    RAISE EXCEPTION 'site is not in the organization' USING ERRCODE='check_violation';
  END IF;
  IF p_alert IS NULL OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 160
     OR p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'invalid alert' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO prior FROM organization_alerts WHERE id=p_alert;
  IF prior.id IS NOT NULL THEN
    IF prior.organization_id=p_organization AND prior.site_id IS NOT DISTINCT FROM p_site
       AND prior.author_person_id=actor_id AND prior.title=btrim(p_title)
       AND prior.body=btrim(p_body) THEN
      RETURN p_alert;
    END IF;
    RAISE EXCEPTION 'alert replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  INSERT INTO organization_alerts(id,organization_id,site_id,author_person_id,title,body,sent_at,recipient_count)
  VALUES(p_alert,p_organization,p_site,actor_id,btrim(p_title),btrim(p_body),now(),0);
  FOR r IN SELECT * FROM becomuna_auth.organization_alert_audience(p_organization,p_site) LOOP
    INSERT INTO notifications(id,person_id,kind,payload,state)
    VALUES(md5('organization-alert:'||p_alert::text||':'||r.person_id::text)::uuid,
      r.person_id,'safety',
      jsonb_build_object('source','organization_alert','organizationId',p_organization,
        'alertId',p_alert),'unread')
    ON CONFLICT (id) DO NOTHING;
    n:=n+1;
  END LOOP;
  UPDATE organization_alerts SET recipient_count=n WHERE id=p_alert;
  RETURN p_alert;
END $$;

-- An alert: for its organization's administrators, or a person notified of it.
CREATE FUNCTION becomuna_auth.organization_alert(p_alert uuid)
RETURNS TABLE(
  alert_id uuid,organization_id uuid,organization_name text,site_id uuid,site_name text,
  title text,body text,sent_at timestamptz,recipient_count integer
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT a.id,a.organization_id,o.name,a.site_id,s.name,a.title,a.body,a.sent_at,
    CASE WHEN COALESCE(becomuna_auth.actor_covers(becomuna_auth.organization_ref(a.organization_id),
      'manage_organization'),false) THEN a.recipient_count END
  FROM public.organization_alerts a
  JOIN public.organizations o ON o.id=a.organization_id
  LEFT JOIN public.sites s ON s.id=a.site_id
  WHERE a.id=p_alert AND (
    COALESCE(becomuna_auth.actor_covers(becomuna_auth.organization_ref(a.organization_id),
      'manage_organization'),false)
    OR EXISTS (SELECT 1 FROM public.notifications n
      WHERE n.person_id=becomuna_auth.actor() AND n.kind='safety'
        AND n.payload->>'alertId'=a.id::text))
$$;

-- An organization's alerts, newest first, for its administrators.
CREATE FUNCTION becomuna_auth.organization_alerts_for(p_organization uuid,p_limit integer DEFAULT 50)
RETURNS TABLE(
  alert_id uuid,site_id uuid,site_name text,title text,body text,sent_at timestamptz,
  recipient_count integer,author_name text
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT COALESCE(becomuna_auth.actor_covers(becomuna_auth.organization_ref(p_organization),
       'manage_organization'),false) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT a.id,a.site_id,s.name,a.title,a.body,a.sent_at,a.recipient_count,
    concat_ws(' ',p.given_name,p.family_name)
  FROM organization_alerts a
  LEFT JOIN sites s ON s.id=a.site_id
  JOIN persons p ON p.id=a.author_person_id
  WHERE a.organization_id=p_organization
  ORDER BY a.sent_at DESC,a.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

-- ---------------------------------------------------------------------------
-- Message class, email purpose and title (the SDK vocabulary must agree)
-- ---------------------------------------------------------------------------

-- As 0135-calendar-closures-and-due-dates with the two producers added.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_class(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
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
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'activity'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'activity'
    WHEN p_kind='safety' AND p_payload->>'source'='organization_alert' THEN 'emergency'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN 'action_required'
      WHEN 'attendance.absence.recorded' THEN 'action_required'
      WHEN 'attendance.excuse.reviewed' THEN 'transactional'
      WHEN 'attendance.notice.acknowledged' THEN 'transactional'
      WHEN 'enrollment.changed' THEN 'transactional'
      WHEN 'purchase.fulfilled' THEN 'transactional'
      WHEN 'purchase.refunded' THEN 'transactional'
      END
  END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_purpose(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'learning'
    WHEN p_kind='workflow' AND p_payload->>'event'='calendar.event.changed' THEN 'schedule'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'communications'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('purchase.fulfilled','purchase.refunded') THEN 'purchases'
    WHEN p_kind='workflow' AND p_payload->>'event' IN (
      'attendance.excuse.reviewed','attendance.notice.acknowledged',
      'attendance.absence.recorded','enrollment.changed') THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source' IN (
      'report_card','learning_credential','grade') THEN 'learning'
  END
$$;


CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event'='account.sign_in.new_device' THEN 'New sign-in to your account'
    WHEN p_kind='other' AND p_payload->>'event'='account.sessions.revoked_by_administrator' THEN 'Signed out by an administrator'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN CASE p_payload->>'context'
      WHEN 'appointment' THEN 'Upcoming appointment'
      WHEN 'class_session' THEN 'Upcoming class session'
      WHEN 'organization_event' THEN 'Upcoming event' END
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'Assignment due tomorrow'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'New message'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'New class announcement'
    WHEN p_kind='safety' AND p_payload->>'source'='organization_alert' THEN 'Urgent notice'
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
        WHEN 'missing' THEN 'Missing work'
        WHEN 'corrected' THEN 'Grade updated'
        WHEN 'released' THEN CASE WHEN p_payload->>'hasFeedback'='true'
          THEN 'Grade and feedback released' ELSE 'Grade released' END
        END
      END
  END
$$;


REVOKE ALL ON FUNCTION becomuna_auth.class_ref(uuid),
  becomuna_auth.can_announce_to_class(uuid,uuid),
  becomuna_auth.class_announcement_audience(uuid),
  becomuna_auth.organization_ref(uuid),
  becomuna_auth.organization_alert_audience(uuid,uuid),
  becomuna_auth.post_class_announcement(uuid,text,uuid,uuid,text,text),
  becomuna_auth.withdraw_class_announcement(uuid,text,uuid),
  becomuna_auth.class_announcements_for(uuid,integer,timestamptz),
  becomuna_auth.class_announcement_access(uuid),
  becomuna_auth.send_organization_alert(uuid,text,uuid,uuid,uuid,text,text),
  becomuna_auth.organization_alert(uuid),
  becomuna_auth.organization_alerts_for(uuid,integer)
  FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.post_class_announcement(uuid,text,uuid,uuid,text,text),
  becomuna_auth.withdraw_class_announcement(uuid,text,uuid),
  becomuna_auth.class_announcements_for(uuid,integer,timestamptz),
  becomuna_auth.class_announcement_access(uuid),
  becomuna_auth.send_organization_alert(uuid,text,uuid,uuid,uuid,text,text),
  becomuna_auth.organization_alert(uuid),
  becomuna_auth.organization_alerts_for(uuid,integer)
  TO becomuna_app;
