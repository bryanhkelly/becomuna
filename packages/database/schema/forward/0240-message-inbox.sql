-- The Messages page: who a conversation is with, what was last said, what I
-- sent, what I set aside, and announcements across my classes.
--
-- It only adds. Who may read a conversation is still decided by
-- list_my_internal_threads and internal_thread_access; these functions read
-- through them and never widen them.
-- Safety alerts are not conversations and appear nowhere here.

CREATE TABLE public.communication_thread_marks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  thread_id uuid NOT NULL REFERENCES public.communication_threads(id),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  follow_up boolean NOT NULL DEFAULT false,
  marked_unread boolean NOT NULL DEFAULT false,
  changed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (thread_id, person_id)
);
CREATE INDEX communication_thread_marks_person_idx ON public.communication_thread_marks (person_id);
REVOKE ALL ON public.communication_thread_marks FROM PUBLIC, becomuna_app;

-- The name the conversation already shows for one of its authors. Class staff
-- without a site display name are named, as they are in the class's contacts; a
-- learner without one stays a participant to their classmates.
CREATE FUNCTION becomuna_auth.thread_person_name(p_thread uuid, p_person uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT CASE WHEN er.class_id IS NULL THEN becomuna_auth.private_message_name(er.organization_id, p_person)
    ELSE coalesce((SELECT profile.display_name FROM classes c JOIN deployments d ON d.id = c.deployment_id
      JOIN person_operation_profiles profile ON profile.operation_id = d.operation_id AND profile.person_id = p_person
      WHERE c.id = er.class_id),
      (SELECT p.given_name || ' ' || p.family_name FROM persons p WHERE p.id = p_person AND EXISTS (
        SELECT 1 FROM class_staff_assignments s WHERE s.class_id = er.class_id AND s.person_id = p.id)),
      'Participant') END
  FROM communication_threads t JOIN entity_refs er ON er.id = t.scope_id WHERE t.id = p_thread
$$;

CREATE FUNCTION becomuna_auth.list_my_message_inbox(p_session uuid, p_digest text, p_limit integer, p_after uuid, p_run uuid)
RETURNS TABLE(thread_id uuid, subject text, thread_kind text, class_id uuid, lesson_id uuid, study_group_id uuid,
  session_run_id uuid, state text, last_message_at timestamptz, unread_count integer, can_post boolean,
  can_moderate boolean, guardians_can_read boolean, class_title text, peer_id uuid, peer_name text, about_name text,
  message_count integer, first_author_id uuid, first_author_name text, first_body text, first_sent_at timestamptz,
  last_author_name text, last_is_own boolean, last_body text, own_body text, own_sent_at timestamptz,
  follow_up boolean, marked_unread boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY
  SELECT l.*, c.title, peer.person_id, becomuna_auth.thread_person_name(l.thread_id, peer.person_id),
    (SELECT coalesce(profile.display_name, child.given_name || ' ' || child.family_name)
      FROM guardian_authorities ga JOIN persons child ON child.id = ga.dependent_id
      LEFT JOIN deployments d ON d.id = c.deployment_id
      LEFT JOIN person_operation_profiles profile ON profile.person_id = child.id AND profile.operation_id = d.operation_id
      WHERE ga.id = t.guardian_authority_id),
    counted.total, opening.sender_id, becomuna_auth.thread_person_name(l.thread_id, opening.sender_id), opening.body, opening.sent_at,
    becomuna_auth.thread_person_name(l.thread_id, latest.sender_id), latest.sender_id = v_actor, latest.body,
    own.body, own.sent_at, coalesce(mark.follow_up, false), coalesce(mark.marked_unread, false)
  FROM becomuna_auth.list_my_internal_threads(p_session, p_digest, p_limit, p_after, p_run) l
  JOIN communication_threads t ON t.id = l.thread_id
  LEFT JOIN classes c ON c.id = l.class_id
  LEFT JOIN LATERAL (SELECT cp.person_id FROM communication_participants cp
    WHERE t.thread_kind = 'private' AND cp.thread_id = t.id AND cp.person_id <> v_actor LIMIT 1) peer ON true
  CROSS JOIN LATERAL (SELECT count(*)::integer AS total FROM communication_messages m
    WHERE m.thread_id = t.id AND m.hidden_at IS NULL) counted
  LEFT JOIN LATERAL (SELECT m.sender_id, m.body, m.sent_at FROM communication_messages m
    WHERE m.thread_id = t.id AND m.hidden_at IS NULL ORDER BY m.sent_at, m.id LIMIT 1) opening ON true
  LEFT JOIN LATERAL (SELECT m.sender_id, m.body FROM communication_messages m
    WHERE m.thread_id = t.id AND m.hidden_at IS NULL ORDER BY m.sent_at DESC, m.id DESC LIMIT 1) latest ON true
  LEFT JOIN LATERAL (SELECT m.body, m.sent_at FROM communication_messages m
    WHERE m.thread_id = t.id AND m.sender_id = v_actor AND m.hidden_at IS NULL ORDER BY m.sent_at DESC, m.id DESC LIMIT 1) own ON true
  LEFT JOIN communication_thread_marks mark ON mark.thread_id = t.id AND mark.person_id = v_actor
  ORDER BY l.thread_id;
END $$;

-- The same messages, with who wrote each so a name can open that person.
CREATE FUNCTION becomuna_auth.list_message_history(p_session uuid, p_digest text, p_thread uuid, p_limit integer, p_after uuid)
RETURNS TABLE(message_id uuid, author_name text, is_own boolean, body text, sent_at timestamptz, hidden boolean, unread boolean,
  reply_to_id uuid, author_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT l.message_id, CASE WHEN l.author_name = 'Participant' THEN becomuna_auth.thread_person_name(p_thread, m.sender_id)
      ELSE l.author_name END,
    l.is_own, l.body, l.sent_at, l.hidden, l.unread, l.reply_to_id, m.sender_id
  FROM becomuna_auth.list_internal_thread_messages(p_session, p_digest, p_thread, p_limit, p_after) l
  JOIN communication_messages m ON m.id = l.message_id
  ORDER BY l.message_id
$$;

-- Opening a conversation reads it: every message shown to the reader.
CREATE FUNCTION becomuna_auth.mark_internal_thread_read(p_session uuid, p_digest text, p_thread uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  PERFORM becomuna_auth.internal_thread_access(p_session, p_digest, p_thread);
  INSERT INTO communication_read_states(message_id, person_id)
  SELECT m.id, v_actor FROM communication_messages m
  WHERE m.thread_id = p_thread AND m.sender_id <> v_actor AND m.hidden_at IS NULL
  ON CONFLICT (message_id, person_id) DO NOTHING;
  UPDATE communication_thread_marks SET marked_unread = false, changed_at = clock_timestamp()
  WHERE thread_id = p_thread AND person_id = v_actor AND marked_unread;
  RETURN p_thread;
END $$;

-- A reminder to oneself. Nobody else sees it, and a read receipt stays.
CREATE FUNCTION becomuna_auth.set_internal_thread_mark(p_session uuid, p_digest text, p_thread uuid, p_follow_up boolean, p_unread boolean)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  PERFORM becomuna_auth.internal_thread_access(p_session, p_digest, p_thread);
  INSERT INTO communication_thread_marks AS mark (thread_id, person_id, follow_up, marked_unread)
  VALUES (p_thread, v_actor, coalesce(p_follow_up, false), coalesce(p_unread, false))
  ON CONFLICT (thread_id, person_id) DO UPDATE SET
    follow_up = coalesce(p_follow_up, mark.follow_up),
    marked_unread = coalesce(p_unread, mark.marked_unread),
    changed_at = clock_timestamp();
  RETURN p_thread;
END $$;

CREATE FUNCTION becomuna_auth.in_selected_workspace(p_operation uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM operations o WHERE o.id = p_operation AND o.status = 'active'
    AND (nullif(current_setting('becomuna.workspace_organization_id', true), '') IS NULL
      OR (o.operator_id::text = current_setting('becomuna.workspace_organization_id', true)
        AND (coalesce(current_setting('becomuna.workspace_organization_wide', true), 'false') = 'true'
          OR o.id::text = ANY(string_to_array(coalesce(current_setting('becomuna.workspace_operation_ids', true), ''), ','))))))
$$;

-- The classes the reader teaches or learns in, with their next session.
CREATE FUNCTION becomuna_auth.list_my_message_classes(p_session uuid, p_digest text)
RETURNS TABLE(class_id uuid, title text, teaches boolean, can_start_discussion boolean, next_session_at timestamptz, next_session_place text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY
  WITH mine AS (
    SELECT s.class_id FROM class_staff_assignments s WHERE s.person_id = v_actor AND s.role IN ('teacher', 'instructor')
    UNION SELECT ce.class_id FROM class_enrollments ce WHERE ce.person_id = v_actor AND ce.state = 'active'
  )
  SELECT c.id, c.title, part.teaches, becomuna_auth.class_discussion_teacher(c.id, v_actor), upcoming.starts_at, upcoming.place
  FROM mine JOIN classes c ON c.id = mine.class_id JOIN deployments d ON d.id = c.deployment_id
  CROSS JOIN LATERAL (SELECT becomuna_auth.class_message_staff(c.id, v_actor, 'teacher') AS teaches) part
  LEFT JOIN LATERAL (
    SELECT e.starts_at, (SELECT string_agg(sp.name, ', ' ORDER BY sp.name) FROM supervision_blocks b
      JOIN spaces sp ON sp.id = b.space_id WHERE b.event_id = e.id) AS place
    FROM class_sessions cs JOIN calendar_events e ON e.id = cs.event_id
    WHERE cs.class_id = c.id AND cs.state IN ('scheduled', 'in_progress') AND e.state = 'scheduled' AND e.ends_at > now()
    ORDER BY e.starts_at, e.id LIMIT 1) upcoming ON true
  WHERE becomuna_auth.class_message_active(c.id) AND becomuna_auth.in_selected_workspace(d.operation_id)
    AND (part.teaches OR becomuna_auth.class_message_learner(c.id, v_actor))
  ORDER BY lower(c.title), c.id;
END $$;

-- Announcements the reader received or wrote, newest first.
CREATE FUNCTION becomuna_auth.list_my_class_announcements(p_session uuid, p_digest text, p_limit integer, p_after uuid)
RETURNS TABLE(announcement_id uuid, class_id uuid, class_title text, author_person_id uuid, author_name text, title text, body text,
  published_at timestamptz, is_own boolean, notification_id uuid, unread boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY
  SELECT a.id, a.class_id, c.title, a.author_person_id, concat_ws(' ', p.given_name, p.family_name), a.title, a.body, a.published_at,
    a.author_person_id = v_actor, notice.id, coalesce(notice.state = 'unread', false)
  FROM class_announcements a JOIN classes c ON c.id = a.class_id JOIN deployments d ON d.id = c.deployment_id
  JOIN persons p ON p.id = a.author_person_id
  LEFT JOIN notifications notice ON notice.person_id = v_actor AND notice.kind = 'announcement'
    AND notice.id = md5('class-announcement:' || a.id::text || ':' || v_actor::text)::uuid
  WHERE a.withdrawn_at IS NULL AND (notice.id IS NOT NULL OR a.author_person_id = v_actor)
    AND becomuna_auth.in_selected_workspace(d.operation_id)
    AND (p_after IS NULL OR (a.published_at, a.id) < (SELECT prior.published_at, prior.id FROM class_announcements prior WHERE prior.id = p_after))
  ORDER BY a.published_at DESC, a.id DESC LIMIT greatest(1, least(coalesce(p_limit, 50), 101));
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.thread_person_name(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.in_selected_workspace(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_my_message_inbox(uuid, text, integer, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_message_history(uuid, text, uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.mark_internal_thread_read(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_internal_thread_mark(uuid, text, uuid, boolean, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_my_message_classes(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_my_class_announcements(uuid, text, integer, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_my_message_inbox(uuid, text, integer, uuid, uuid),
  becomuna_auth.list_message_history(uuid, text, uuid, integer, uuid),
  becomuna_auth.mark_internal_thread_read(uuid, text, uuid),
  becomuna_auth.set_internal_thread_mark(uuid, text, uuid, boolean, boolean),
  becomuna_auth.list_my_message_classes(uuid, text),
  becomuna_auth.list_my_class_announcements(uuid, text, integer, uuid) TO becomuna_app;
