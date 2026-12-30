-- WS-COMMUNICATIONS notification follow-through (migration
-- 0256-notification-follow-through). Applied after
-- 0255-website-design-catalog-1-25.
-- Opening a conversation reads its notices, so the bell and email stop
-- reporting what a person has already seen. A person can put a notice off until
-- later, and mute one conversation or one class. Neither changes who may open
-- anything, and only updates (the activity class) can be muted.

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS snoozed_until timestamptz;
COMMENT ON COLUMN public.notifications.snoozed_until IS
  'Hidden from its reader until this moment, then listed as if it had just arrived';

CREATE TABLE public.notification_mutes (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  subject_kind text NOT NULL,
  subject_id uuid NOT NULL,
  CONSTRAINT notification_mutes_subject_kind_allowed CHECK (subject_kind IN ('conversation', 'class')),
  CONSTRAINT notification_mutes_person_subject_key UNIQUE (person_id, subject_kind, subject_id)
);
COMMENT ON TABLE public.notification_mutes IS 'A conversation or class whose updates a person silenced';
REVOKE ALL ON public.notification_mutes FROM PUBLIC, becomuna_app;

-- The conversation or class a notice can be muted by. Private messages belong
-- to their conversation even inside a class; missing work is not an update, so
-- it is never muted.
CREATE FUNCTION becomuna_auth.notification_mute_subject(p_kind text, p_payload jsonb)
RETURNS TABLE(subject_kind text, subject_id uuid)
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog, pg_temp AS $$
  SELECT s.subject_kind, s.subject_id::uuid
  FROM (SELECT
    CASE WHEN p_kind = 'message' THEN 'conversation' ELSE 'class' END AS subject_kind,
    CASE WHEN p_kind = 'message' THEN p_payload->>'threadId' ELSE p_payload->>'classId' END AS subject_id
  ) s
  WHERE s.subject_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND ((p_kind = 'message' AND p_payload->>'source' IN ('private_message', 'private_class_message'))
      OR (p_kind = 'announcement' AND p_payload->>'source' = 'class_announcement')
      OR (p_kind = 'academic' AND p_payload->>'source' = 'grade' AND p_payload->>'event' <> 'missing'))
$$;

CREATE FUNCTION becomuna_auth.notification_muted(p_person uuid, p_kind text, p_payload jsonb)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM becomuna_auth.notification_mute_subject(p_kind, p_payload) s
    JOIN public.notification_mutes m ON m.person_id = p_person
      AND m.subject_kind = s.subject_kind AND m.subject_id = s.subject_id)
$$;

-- A muted notice is kept, already read: it is in the list, but it is not
-- counted, emailed or pushed.
CREATE FUNCTION becomuna_auth.apply_notification_mute() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
BEGIN
  IF becomuna_auth.notification_muted(NEW.person_id, NEW.kind, NEW.payload) THEN NEW.state := 'read'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER notifications_apply_mute BEFORE INSERT ON public.notifications
  FOR EACH ROW WHEN (NEW.state = 'unread') EXECUTE FUNCTION becomuna_auth.apply_notification_mute();

-- Reading a message anywhere reads its notice.
CREATE FUNCTION becomuna_auth.read_message_notifications() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.notifications n SET state = 'read', snoozed_until = NULL
  FROM seen WHERE n.person_id = seen.person_id AND n.state = 'unread' AND n.kind = 'message'
    AND n.payload->>'source' IN ('private_message', 'private_class_message')
    AND n.payload->>'messageId' = seen.message_id::text;
  RETURN NULL;
END $$;
CREATE TRIGGER communication_read_states_read_notifications AFTER INSERT ON public.communication_read_states
  REFERENCING NEW TABLE AS seen
  FOR EACH STATEMENT EXECUTE FUNCTION becomuna_auth.read_message_notifications();

-- Notices of messages people had read before this migration.
UPDATE public.notifications n SET state = 'read'
FROM public.communication_read_states r
WHERE r.person_id = n.person_id AND n.state = 'unread' AND n.kind = 'message'
  AND n.payload->>'source' IN ('private_message', 'private_class_message')
  AND n.payload->>'messageId' = r.message_id::text;

-- The feed gains when a notice was put off to and whether its conversation or
-- class is muted. A notice that has come back is dated when it came back.
DROP FUNCTION becomuna_auth.my_notification_feed(integer, uuid, boolean);
CREATE FUNCTION becomuna_auth.my_notification_feed(
  p_limit integer, p_before uuid DEFAULT NULL, p_unread_only boolean DEFAULT false,
  p_snoozed boolean DEFAULT false, p_notification uuid DEFAULT NULL
) RETURNS TABLE(id uuid, kind text, state text, payload jsonb, created_at timestamptz,
  snoozed_until timestamptz, muted boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.actor(); v_before_at timestamptz;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE='42501';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'Invalid page size' USING ERRCODE='22023';
  END IF;
  IF p_before IS NOT NULL THEN
    SELECT greatest(n.created_at, n.snoozed_until) INTO v_before_at FROM public.notifications n
    WHERE n.id = p_before AND n.person_id = v_actor;
    IF NOT FOUND THEN RAISE EXCEPTION 'Invalid cursor' USING ERRCODE='22023'; END IF;
  END IF;
  RETURN QUERY
    SELECT n.id, n.kind, n.state, n.payload, n.created_at, n.snoozed_until,
      becomuna_auth.notification_muted(v_actor, n.kind, n.payload)
    FROM public.notifications n
    WHERE n.person_id = v_actor
      AND (p_notification IS NULL OR n.id = p_notification)
      AND (p_notification IS NOT NULL
        OR (coalesce(n.snoozed_until > now(), false) AND n.state <> 'archived') = coalesce(p_snoozed, false))
      AND (NOT coalesce(p_unread_only, false) OR n.state = 'unread')
      AND (p_before IS NULL OR (greatest(n.created_at, n.snoozed_until), n.id) < (v_before_at, p_before))
    ORDER BY greatest(n.created_at, n.snoozed_until) DESC, n.id DESC
    LIMIT p_limit;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.my_notification_feed(integer, uuid, boolean, boolean, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_notification_feed(integer, uuid, boolean, boolean, uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_unread_notification_count() RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.actor();
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE='42501';
  END IF;
  RETURN (SELECT count(*)::integer FROM public.notifications n
    WHERE n.person_id = v_actor AND n.state = 'unread' AND NOT coalesce(n.snoozed_until > now(), false));
END $$;

-- Deciding about a notice ends its snooze; one that already came back keeps its
-- place in the list.
CREATE OR REPLACE FUNCTION becomuna_auth.mark_my_notification_read(p_notification uuid) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE='42501';
  END IF;
  UPDATE public.notifications n
  SET state = 'read', snoozed_until = CASE WHEN n.snoozed_until <= now() THEN n.snoozed_until END
  WHERE n.id = p_notification AND n.person_id = becomuna_auth.actor() AND n.state IN ('read', 'unread');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Notification unavailable' USING ERRCODE='42501';
  END IF;
  RETURN p_notification;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.set_my_notification_state(p_notification uuid, p_state text)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.actor();
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE='42501';
  END IF;
  IF p_state IS NULL OR p_state NOT IN ('read', 'unread', 'archived') THEN
    RAISE EXCEPTION 'Invalid notification state' USING ERRCODE='22023';
  END IF;
  UPDATE public.notifications n
  SET state = p_state, snoozed_until = CASE WHEN n.snoozed_until <= now() THEN n.snoozed_until END
  WHERE n.id = p_notification AND n.person_id = v_actor AND n.state IN ('read', 'unread');
  IF NOT FOUND THEN
    -- Repeating a dismissal succeeds; anything else on an archived or
    -- foreign notification is concealed.
    IF p_state = 'archived' AND EXISTS (SELECT 1 FROM public.notifications n
      WHERE n.id = p_notification AND n.person_id = v_actor AND n.state = 'archived') THEN
      RETURN p_notification;
    END IF;
    RAISE EXCEPTION 'Notification unavailable' USING ERRCODE='42501';
  END IF;
  RETURN p_notification;
END $$;

-- "Mark all as read" covers what the person sees, so a snoozed notice stays.
CREATE OR REPLACE FUNCTION becomuna_auth.mark_all_my_notifications_read(p_through uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.actor(); v_at timestamptz; v_count integer;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE='42501';
  END IF;
  IF p_through IS NOT NULL THEN
    SELECT greatest(n.created_at, n.snoozed_until) INTO v_at FROM public.notifications n
    WHERE n.id = p_through AND n.person_id = v_actor;
    IF NOT FOUND THEN
      -- Concealed like any notification the actor does not own.
      RAISE EXCEPTION 'Notification unavailable' USING ERRCODE='42501';
    END IF;
  END IF;
  UPDATE public.notifications n SET state = 'read'
  WHERE n.person_id = v_actor AND n.state = 'unread' AND NOT coalesce(n.snoozed_until > now(), false)
    AND (p_through IS NULL OR (greatest(n.created_at, n.snoozed_until), n.id) <= (v_at, p_through));
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;

-- Puts a notice off until a later moment, or shows it again now without one.
CREATE FUNCTION becomuna_auth.snooze_my_notification(p_notification uuid, p_until timestamptz)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.actor();
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE='42501';
  END IF;
  IF p_until <= now() OR p_until > now() + interval '31 days' THEN
    RAISE EXCEPTION 'Invalid snooze' USING ERRCODE='22023';
  END IF;
  UPDATE public.notifications n SET state = 'unread', snoozed_until = p_until
  WHERE n.id = p_notification AND n.person_id = v_actor AND n.state IN ('read', 'unread');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Notification unavailable' USING ERRCODE='42501';
  END IF;
  -- They have seen it in the app, so what reading would have skipped is skipped.
  UPDATE public.notification_deliveries d SET state = 'suppressed'
  FROM public.notifications n
  WHERE d.notification_id = p_notification AND n.id = d.notification_id AND d.state = 'queued'
    AND p_until IS NOT NULL
    AND becomuna_auth.notification_class(n.kind, n.payload) IN ('action_required', 'activity');
  RETURN p_notification;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.snooze_my_notification(uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.snooze_my_notification(uuid, timestamptz) TO becomuna_app;

-- A person may mute only what has notified them, so an id says nothing about
-- whether a conversation or class exists.
CREATE FUNCTION becomuna_auth.set_my_notification_mute(p_kind text, p_subject uuid, p_muted boolean)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.actor();
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE='42501';
  END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('conversation', 'class') OR p_subject IS NULL OR p_muted IS NULL THEN
    RAISE EXCEPTION 'Invalid mute' USING ERRCODE='22023';
  END IF;
  IF NOT p_muted THEN
    DELETE FROM public.notification_mutes m
    WHERE m.person_id = v_actor AND m.subject_kind = p_kind AND m.subject_id = p_subject;
    RETURN false;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.notifications n
    CROSS JOIN LATERAL becomuna_auth.notification_mute_subject(n.kind, n.payload) s
    WHERE n.person_id = v_actor AND s.subject_kind = p_kind AND s.subject_id = p_subject
  ) THEN
    RAISE EXCEPTION 'Notification unavailable' USING ERRCODE='42501';
  END IF;
  INSERT INTO public.notification_mutes(id, person_id, subject_kind, subject_id)
  VALUES (gen_random_uuid(), v_actor, p_kind, p_subject)
  ON CONFLICT (person_id, subject_kind, subject_id) DO NOTHING;
  -- What is already waiting goes quiet too.
  UPDATE public.notifications n SET state = 'read'
  WHERE n.person_id = v_actor AND n.state = 'unread' AND n.snoozed_until IS NULL
    AND EXISTS (SELECT 1 FROM becomuna_auth.notification_mute_subject(n.kind, n.payload) s
      WHERE s.subject_kind = p_kind AND s.subject_id = p_subject);
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.set_my_notification_mute(text, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_my_notification_mute(text, uuid, boolean) TO becomuna_app;

-- What the person muted. A conversation is named only while they are in it.
CREATE FUNCTION becomuna_auth.my_notification_mutes()
RETURNS TABLE(subject_kind text, subject_id uuid, title text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
  SELECT m.subject_kind, m.subject_id,
    CASE m.subject_kind
      WHEN 'class' THEN (SELECT c.title FROM public.classes c WHERE c.id = m.subject_id)
      ELSE (SELECT concat_ws(': ',
          (SELECT nullif(becomuna_auth.thread_person_name(t.id, peer.person_id), 'Participant')
            FROM public.communication_participants peer
            WHERE t.thread_kind = 'private' AND peer.thread_id = t.id AND peer.person_id <> m.person_id LIMIT 1),
          t.subject)
        FROM public.communication_threads t
        WHERE t.id = m.subject_id AND EXISTS (SELECT 1 FROM public.communication_participants own
          WHERE own.thread_id = t.id AND own.person_id = m.person_id AND own.revoked_at IS NULL))
    END, m.created_at
  FROM public.notification_mutes m
  WHERE m.person_id = becomuna_auth.actor()
  ORDER BY m.created_at DESC, m.id
  LIMIT 200
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_notification_mutes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_notification_mutes() TO becomuna_app;

-- Which notice an email is about, for its link. The id opens nothing by itself.
CREATE FUNCTION becomuna_auth.notification_of_delivery(p_delivery uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
  SELECT d.notification_id FROM public.notification_deliveries d WHERE d.id = p_delivery
$$;
REVOKE ALL ON FUNCTION becomuna_auth.notification_of_delivery(uuid) FROM PUBLIC, becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.notification_of_delivery(uuid)
  TO becomuna_communications_worker, becomuna_api_email;

REVOKE ALL ON FUNCTION becomuna_auth.notification_mute_subject(text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.notification_muted(uuid, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.apply_notification_mute() FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.read_message_notifications() FROM PUBLIC;

-- 0251 told the bell whom a notice is about. It now also says whose page to
-- open: the one child a guardian's notice concerns, or the student a referral
-- was about with the class they are taught in, or the session in the family's
-- calendar. The rules for whom it answers
-- are unchanged.
DROP FUNCTION becomuna_auth.my_notification_learners(uuid[]);
CREATE FUNCTION becomuna_auth.my_notification_learners(p_notifications uuid[])
RETURNS TABLE(notification_id uuid, learner_name text, title text, class_title text,
  learner_id uuid, class_id uuid, calendar_row_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  WITH mine AS (
    SELECT n.id, n.person_id, n.kind, n.payload
    FROM public.notifications n
    WHERE n.id = ANY(p_notifications[1:100]) AND n.person_id = becomuna_auth.actor()
  ), learner AS (
    SELECT becomuna_auth.actor() AS id, NULL::text AS name
    UNION
    SELECT p.id, p.given_name FROM public.guardian_authorities ga
    JOIN public.persons p ON p.id = ga.dependent_id
    WHERE ga.guardian_id = becomuna_auth.actor() AND ga.revoked_at IS NULL AND ga.valid_from <= now()
      AND (ga.valid_to IS NULL OR ga.valid_to > now())
  )
  SELECT n.id, learner.name, NULL::text, c.title, CASE WHEN learner.name IS NOT NULL THEN learner.id END, NULL::uuid, NULL::uuid
  FROM mine n
  CROSS JOIN learner
  JOIN public.academic_student_records sr ON sr.person_id = learner.id
  JOIN public.official_academic_grades g ON g.student_record_id = sr.id
    AND n.id = md5('achievement-notification:report_card:' || (n.payload->>'event') || ':'
      || g.id::text || ':' || n.person_id::text)::uuid
  JOIN public.class_enrollments ce ON ce.id = g.class_enrollment_id
  JOIN public.classes c ON c.id = ce.class_id
  WHERE n.kind = 'academic' AND n.payload->>'source' = 'report_card'
    AND (becomuna_auth.can_read_student_record(sr.id, g.operation_id)
      OR becomuna_auth.can_guardian_read_achievement(sr.person_id, g.operation_id, 'academic_records'))
  UNION ALL
  SELECT n.id, learner.name, nullif(i.snapshot->>'title', ''), NULL,
    CASE WHEN learner.name IS NOT NULL THEN learner.id END, NULL, NULL
  FROM mine n
  CROSS JOIN learner
  JOIN public.credential_issuances i ON i.person_id = learner.id
    AND n.id = md5('achievement-notification:learning_credential:' || (n.payload->>'event') || ':'
      || i.id::text || ':' || n.person_id::text)::uuid
  JOIN public.credential_versions v ON v.id = i.credential_version_id
  LEFT JOIN public.classes c ON c.id = v.award_class_id
  JOIN public.deployments d ON d.id = coalesce(v.award_deployment_id, c.deployment_id)
  WHERE n.kind = 'academic' AND n.payload->>'source' = 'learning_credential'
    AND (i.person_id = n.person_id
      OR becomuna_auth.can_guardian_read_achievement(i.person_id, d.operation_id, 'credentials'))
  UNION ALL
  -- Whoever made the referral, while they still work with student support or
  -- still teach the student. A teacher opens the student in the class they
  -- share; a coordinator opens the student's support.
  SELECT n.id, concat_ws(' ', p.given_name, p.family_name), NULL, NULL, p.id,
    CASE WHEN NOT coordinator.covers THEN taught.class_id END, NULL
  FROM mine n
  JOIN public.support_referrals r ON r.id::text = n.payload->>'itemId' AND r.referred_by = n.person_id
  JOIN public.persons p ON p.id = r.person_id
  CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM public.entity_refs ref WHERE ref.kind = 'operation'
      AND ref.operation_id = r.operation_id
      AND becomuna_auth.actor_covers(ref.id, 'write_student_support')) AS covers) coordinator
  LEFT JOIN LATERAL (SELECT a.class_id FROM public.class_staff_assignments a
    JOIN public.class_enrollments e ON e.class_id = a.class_id AND e.person_id = r.person_id
      AND e.operation_id = r.operation_id AND e.state = 'active' AND e.starts_at <= now()
      AND (e.ends_at IS NULL OR e.ends_at > now())
    WHERE a.person_id = n.person_id
      AND a.role IN ('teacher', 'instructor', 'tutor', 'assistant', 'facilitator')
      AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now())
    ORDER BY e.starts_at DESC, a.class_id LIMIT 1) taught ON true
  WHERE n.kind = 'workflow' AND n.payload->>'event' = 'support.referral.answered'
    AND (coordinator.covers OR taught.class_id IS NOT NULL)
  UNION ALL
  -- Whoever asked to lift the hold, while they may still open custody holds.
  SELECT n.id, concat_ws(' ', p.given_name, p.family_name), NULL, NULL, p.id, NULL, NULL
  FROM mine n
  JOIN public.custody_hold_releases r ON r.id::text = n.payload->>'itemId' AND r.requested_by = n.person_id
  JOIN public.custody_holds ch ON ch.id = r.hold_id
  JOIN public.persons p ON p.id = ch.dependent_id
  JOIN public.operations o ON o.id = r.operation_id AND o.status = 'active'
  WHERE n.kind = 'workflow' AND n.payload->>'event' = 'custody.release.decided'
    AND (EXISTS (SELECT 1 FROM public.entity_refs ref WHERE ref.kind = 'operation'
        AND ref.operation_id = o.id AND becomuna_auth.actor_covers(ref.id, 'write_safeguarding'))
      OR becomuna_auth.has_role_permission(o.id, NULL, NULL, 'write_safeguarding')
      OR becomuna_auth.actor_has_organization_permission(o.operator_id, 'write_safeguarding'))
    AND NOT becomuna_auth.safeguarding_left_out(n.person_id, ch.dependent_id, NULL)
  UNION ALL
  -- Every child of this guardian in the class, by the rule that chose whom to
  -- tell (calendar_notice_recipients).
  SELECT n.id, string_agg(DISTINCT p.given_name, ' and '), NULL, c.title,
    CASE WHEN count(DISTINCT p.id) = 1 THEN min(p.id::text)::uuid END, c.id,
    -- The session as my_family_calendar lists it for that child.
    CASE WHEN count(DISTINCT p.id) = 1
      THEN md5('family-calendar:' || min(p.id::text) || ':' || e.id::text)::uuid END
  FROM mine n
  JOIN public.class_sessions s ON s.event_id::text = n.payload->>'eventId'
  JOIN public.classes c ON c.id = s.class_id
  JOIN public.calendar_events e ON e.id = s.event_id
  JOIN public.calendars cal ON cal.id = e.calendar_id
  JOIN public.class_enrollments ce ON ce.class_id = s.class_id AND ce.state = 'active'
    AND ce.starts_at <= e.starts_at AND (ce.ends_at IS NULL OR ce.ends_at > e.starts_at)
  JOIN learner ON learner.id = ce.person_id AND learner.name IS NOT NULL
  JOIN public.persons p ON p.id = ce.person_id
  WHERE n.payload->>'context' = 'class_session' AND (n.payload->>'family')::boolean
    AND ((n.kind = 'workflow' AND n.payload->>'event' = 'calendar.event.changed')
      OR (n.kind = 'reminder' AND n.payload->>'source' = 'calendar_reminder'))
    AND n.person_id IN (
      SELECT becomuna_auth.notification_guardians(ce.person_id, ce.operation_id, 'attendance')
      UNION
      SELECT becomuna_auth.notification_guardians(ce.person_id, ce.operation_id, 'enrollment'))
    AND NOT becomuna_auth.calendar_person_is_adult(ce.person_id, ce.operation_id, e.starts_at, cal.timezone)
  GROUP BY n.id, c.id, c.title, e.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_notification_learners(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_notification_learners(uuid[]) TO becomuna_app;
