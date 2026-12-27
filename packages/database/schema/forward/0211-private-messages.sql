-- Private messages for everyone (WS-PRODUCT-COHESION cycle 2, product-owner
-- approved, December 27: PRIVATE-MESSAGES-PROPOSAL.md).
--
-- 1. A private thread may belong to the organization instead of a class. It
--    uses the same threads, messages, participants, read receipts and
--    notifications. Class threads keep their own rules.
-- 2. private_message_peers is the only rule for who may write to whom: the
--    contact list, starting, and every reply read it. Staff write to staff and
--    to the learners and guardians their role covers; guardians to their child
--    and the child's staff; adult learners to their staff, guardians and adult
--    classmates or study group members. A learner under 18, or without a
--    recorded birth date, never reaches another learner.
-- 3. When the relationship ends both can still read, and neither can send.
-- 4. A person can block a learner or guardian, never staff, and report any
--    message. Managers outside the conversation decide a report.

CREATE TABLE public.communication_blocks (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  blocker_id uuid NOT NULL REFERENCES public.persons(id),
  blocked_id uuid NOT NULL REFERENCES public.persons(id),
  active boolean NOT NULL DEFAULT true,
  changed_at timestamptz NOT NULL,
  UNIQUE (organization_id, blocker_id, blocked_id),
  CONSTRAINT communication_blocks_distinct CHECK (blocker_id <> blocked_id)
);
REVOKE ALL ON public.communication_blocks FROM PUBLIC, becomuna_app;

CREATE TABLE public.communication_message_reports (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  message_id uuid NOT NULL REFERENCES public.communication_messages(id),
  reporter_id uuid NOT NULL REFERENCES public.persons(id),
  reason text NOT NULL,
  reported_at timestamptz NOT NULL,
  state text NOT NULL DEFAULT 'open',
  decided_by uuid REFERENCES public.persons(id),
  decided_at timestamptz,
  decision_reason text,
  UNIQUE (message_id, reporter_id),
  CONSTRAINT communication_message_reports_reason CHECK (reason = btrim(reason) AND char_length(reason) BETWEEN 1 AND 1000),
  CONSTRAINT communication_message_reports_state_allowed CHECK (state IN ('open', 'dismissed', 'removed')),
  CONSTRAINT communication_message_reports_decision CHECK ((state = 'open' AND decided_by IS NULL AND decided_at IS NULL AND decision_reason IS NULL)
    OR (state <> 'open' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND decision_reason IS NOT NULL))
);
CREATE INDEX communication_message_reports_queue ON public.communication_message_reports (organization_id, state, reported_at);
REVOKE ALL ON public.communication_message_reports FROM PUBLIC, becomuna_app;

-- ---------------------------------------------------------------------------
-- Who may write to whom
-- ---------------------------------------------------------------------------

-- Where people learn in the organization now: classes, and programs without one.
CREATE FUNCTION becomuna_auth.private_message_learning(p_organization uuid, p_person uuid)
RETURNS TABLE(person_id uuid, operation_id uuid, deployment_id uuid, class_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT e.person_id, o.id, d.id, c.id
  FROM operations o
  JOIN deployments d ON d.operation_id = o.id AND d.state = 'active'
  JOIN enrollments e ON e.deployment_id = d.id
  JOIN persons p ON p.id = e.person_id AND p.status = 'active'
  LEFT JOIN class_enrollments ce ON ce.enrollment_id = e.id AND ce.state = 'active'
    AND ce.starts_at <= now() AND (ce.ends_at IS NULL OR ce.ends_at > now())
  LEFT JOIN classes c ON c.id = ce.class_id AND c.state = 'active'
    AND (c.ends_at IS NULL OR c.ends_at > now())
  WHERE o.operator_id = p_organization AND o.status = 'active'
    AND (p_person IS NULL OR e.person_id = p_person)
    AND e.state = 'active' AND e.starts_at <= now() AND (e.ends_at IS NULL OR e.ends_at > now())
$$;

-- Adult only on a recorded birth date; every date recorded here must agree.
CREATE FUNCTION becomuna_auth.private_message_adult(p_organization uuid, p_person uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT coalesce(bool_and(profile.birth_date <= current_date - interval '18 years'), false)
  FROM person_operation_profiles profile
  JOIN operations o ON o.id = profile.operation_id AND o.operator_id = p_organization
  WHERE profile.person_id = p_person AND profile.birth_date IS NOT NULL
$$;

-- Current staff roles and their scope. A learner under 18 who also helps as
-- staff stays a learner here.
CREATE FUNCTION becomuna_auth.private_message_staff(p_organization uuid, p_person uuid)
RETURNS TABLE(person_id uuid, code text, scope_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT ra.person_id, r.code, ra.scope_id
  FROM role_assignments ra
  JOIN roles r ON r.id = ra.role_id
  JOIN persons p ON p.id = ra.person_id AND p.status = 'active'
  WHERE (p_person IS NULL OR ra.person_id = p_person)
    AND r.code IN ('organization_administrator', 'site_leader', 'registrar', 'teacher',
      'room_facilitator', 'partner_administrator')
    AND ra.revoked_at IS NULL AND ra.valid_from <= now() AND (ra.valid_to IS NULL OR ra.valid_to > now())
    AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
    AND (becomuna_auth.private_message_adult(p_organization, ra.person_id)
      OR NOT EXISTS (SELECT 1 FROM becomuna_auth.private_message_learning(p_organization, ra.person_id)))
$$;

-- The learners a staff member's role covers: a site leader's site, a
-- registrar's or administrator's scope, the classes someone teaches, and the
-- sessions someone supervises until a week after they end.
CREATE FUNCTION becomuna_auth.private_message_reach(p_organization uuid, p_staff uuid, p_learner uuid)
RETURNS TABLE(staff_id uuid, staff_role text, learner_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT s.person_id, min(s.code), l.person_id
  FROM becomuna_auth.private_message_staff(p_organization, p_staff) s
  JOIN entity_refs scope ON scope.id = s.scope_id
  JOIN becomuna_auth.private_message_learning(p_organization, p_learner) l ON l.person_id <> s.person_id
  WHERE (s.code IN ('organization_administrator', 'site_leader', 'registrar') AND (
      scope.kind = 'organization'
      OR scope.operation_id = l.operation_id OR scope.deployment_id = l.deployment_id
      OR scope.class_id = l.class_id
      OR (scope.kind = 'site' AND EXISTS (SELECT 1 FROM deployment_sites ds
        WHERE ds.deployment_id = l.deployment_id AND ds.site_id = scope.site_id))))
    OR EXISTS (SELECT 1 FROM class_staff_assignments a
      WHERE a.class_id = l.class_id AND a.person_id = s.person_id
        AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now()))
    OR EXISTS (SELECT 1 FROM supervision_staff assigned
      JOIN supervision_blocks block ON block.id = assigned.block_id
      JOIN class_sessions session ON session.event_id = block.event_id AND session.class_id = l.class_id
      JOIN calendar_events event ON event.id = block.event_id
      WHERE assigned.person_id = s.person_id AND assigned.released_at IS NULL
        AND event.state <> 'cancelled' AND event.ends_at > now() - interval '7 days')
  GROUP BY s.person_id, l.person_id
$$;

-- Guardians with current authority over someone who learns here.
CREATE FUNCTION becomuna_auth.private_message_guardians(p_organization uuid, p_guardian uuid, p_child uuid)
RETURNS TABLE(guardian_id uuid, child_id uuid, child_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT DISTINCT ga.guardian_id, ga.dependent_id,
    coalesce(child.preferred_name, child.given_name) || ' ' || child.family_name
  FROM guardian_authorities ga
  JOIN persons guardian ON guardian.id = ga.guardian_id AND guardian.status = 'active'
  JOIN persons child ON child.id = ga.dependent_id AND child.status = 'active'
  WHERE (p_guardian IS NULL OR ga.guardian_id = p_guardian)
    AND (p_child IS NULL OR ga.dependent_id = p_child)
    AND ga.revoked_at IS NULL AND ga.valid_from <= now() AND (ga.valid_to IS NULL OR ga.valid_to > now())
    AND (ga.scope->'instruction' = 'true'::jsonb OR ga.scope->'learning' = 'true'::jsonb
      OR ga.scope->'enrollment' = 'true'::jsonb OR ga.scope->'custody' = 'true'::jsonb)
    AND EXISTS (SELECT 1 FROM becomuna_auth.private_message_learning(p_organization, ga.dependent_id))
$$;

-- Everyone a person may write to in the organization, blocks aside. With
-- p_peer, only that person.
CREATE FUNCTION becomuna_auth.private_message_peers(p_organization uuid, p_person uuid, p_peer uuid)
RETURNS TABLE(peer_id uuid, relationship text, about text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH found AS (
    -- Staff and staff.
    SELECT s.person_id AS peer_id, s.code AS relationship, NULL::text AS about
    FROM becomuna_auth.private_message_staff(p_organization, p_peer) s
    WHERE EXISTS (SELECT 1 FROM becomuna_auth.private_message_staff(p_organization, p_person))
    UNION ALL
    -- Staff and the learners they work with, each way.
    SELECT r.learner_id, 'learner', NULL FROM becomuna_auth.private_message_reach(p_organization, p_person, p_peer) r
    UNION ALL
    SELECT r.staff_id, r.staff_role, NULL FROM becomuna_auth.private_message_reach(p_organization, p_peer, p_person) r
    UNION ALL
    -- Staff and those learners' guardians, each way.
    SELECT g.guardian_id, 'guardian', g.child_name
    FROM becomuna_auth.private_message_reach(p_organization, p_person, NULL) r
    JOIN becomuna_auth.private_message_guardians(p_organization, p_peer, NULL) g ON g.child_id = r.learner_id
    UNION ALL
    SELECT r.staff_id, r.staff_role, g.child_name
    FROM becomuna_auth.private_message_guardians(p_organization, p_person, NULL) g
    CROSS JOIN LATERAL becomuna_auth.private_message_reach(p_organization, p_peer, g.child_id) r
    UNION ALL
    -- A guardian and their child, each way.
    SELECT g.child_id, 'child', NULL FROM becomuna_auth.private_message_guardians(p_organization, p_person, p_peer) g
    UNION ALL
    SELECT g.guardian_id, 'guardian', NULL FROM becomuna_auth.private_message_guardians(p_organization, p_peer, p_person) g
    UNION ALL
    -- Adult learners of one active class. A study group is always inside one.
    SELECT theirs.person_id, 'classmate', NULL
    FROM becomuna_auth.private_message_learning(p_organization, p_person) mine
    JOIN class_enrollments theirs ON theirs.class_id = mine.class_id
    WHERE (p_peer IS NULL OR theirs.person_id = p_peer) AND theirs.person_id <> p_person
      AND becomuna_auth.private_message_adult(p_organization, p_person)
      AND becomuna_auth.private_message_adult(p_organization, theirs.person_id)
      AND EXISTS (SELECT 1 FROM becomuna_auth.private_message_learning(p_organization, theirs.person_id) l
        WHERE l.class_id = mine.class_id)
  )
  SELECT f.peer_id, min(f.relationship), string_agg(DISTINCT f.about, ', ')
  FROM found f WHERE f.peer_id <> p_person
  GROUP BY f.peer_id
$$;

CREATE FUNCTION becomuna_auth.private_message_blocked(p_organization uuid, p_first uuid, p_second uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  -- Someone who has since become staff can no longer be blocked.
  SELECT EXISTS (SELECT 1 FROM communication_blocks b
    WHERE b.organization_id = p_organization AND b.active
      AND ((b.blocker_id = p_first AND b.blocked_id = p_second)
        OR (b.blocker_id = p_second AND b.blocked_id = p_first))
      AND NOT EXISTS (SELECT 1 FROM becomuna_auth.private_message_staff(p_organization, b.blocked_id)))
$$;

CREATE FUNCTION becomuna_auth.private_message_allowed(p_organization uuid, p_first uuid, p_second uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM persons WHERE id = p_first AND status = 'active')
    AND EXISTS (SELECT 1 FROM organizations WHERE id = p_organization AND status = 'active')
    AND EXISTS (SELECT 1 FROM becomuna_auth.private_message_peers(p_organization, p_first, p_second))
    AND NOT becomuna_auth.private_message_blocked(p_organization, p_first, p_second)
$$;

-- A block also covers the private threads kept with a class.
CREATE FUNCTION becomuna_auth.private_thread_blocked(p_thread uuid, p_person uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM communication_threads t
    JOIN communication_participants other ON other.thread_id = t.id AND other.person_id <> p_person
    WHERE t.id = p_thread AND t.thread_kind = 'private'
      AND becomuna_auth.private_message_blocked(becomuna_auth.organization_of_ref(t.scope_id), p_person, other.person_id))
$$;

CREATE FUNCTION becomuna_auth.refuse_blocked_private_message() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  IF becomuna_auth.private_thread_blocked(NEW.thread_id, NEW.sender_id) THEN
    RAISE EXCEPTION 'conversation unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER communication_message_block_guard BEFORE INSERT ON communication_messages
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.refuse_blocked_private_message();

CREATE FUNCTION becomuna_auth.private_message_name(p_organization uuid, p_person uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT coalesce((SELECT profile.display_name FROM person_operation_profiles profile
      JOIN operations o ON o.id = profile.operation_id AND o.operator_id = p_organization
      WHERE profile.person_id = p.id ORDER BY profile.created_at, profile.id LIMIT 1),
    coalesce(p.preferred_name, p.given_name) || ' ' || p.family_name)
  FROM persons p WHERE p.id = p_person
$$;

-- The person acts for themselves, inside the organization they selected.
CREATE FUNCTION becomuna_auth.require_private_message_actor(p_session uuid, p_digest text, p_organization uuid)
RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_selected text := nullif(current_setting('becomuna.workspace_organization_id', true), '');
BEGIN
  IF p_organization IS NULL OR (v_selected IS NOT NULL AND v_selected <> p_organization::text) THEN
    RAISE EXCEPTION 'conversation unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN v_actor;
END $$;

CREATE FUNCTION becomuna_auth.private_message_contacts(
  p_session uuid, p_digest text, p_organization uuid, p_search text, p_person uuid, p_limit integer, p_after uuid
) RETURNS TABLE(person_id uuid, display_name text, relationship text, about text, organization_id uuid, organization_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid; v_organizations uuid[];
BEGIN
  IF p_organization IS NOT NULL THEN
    v_actor := becomuna_auth.require_private_message_actor(p_session, p_digest, p_organization);
    v_organizations := ARRAY[p_organization];
  ELSE
    -- A learner or guardian without a staff role selects no organization:
    -- the ones where they or their children learn apply.
    v_actor := becomuna_auth.require_command_actor(p_session, p_digest);
    IF nullif(current_setting('becomuna.workspace_organization_id', true), '') IS NOT NULL THEN
      RAISE EXCEPTION 'conversation unavailable' USING ERRCODE='insufficient_privilege';
    END IF;
    SELECT array_agg(DISTINCT o.operator_id) INTO v_organizations
    FROM enrollments e JOIN deployments d ON d.id = e.deployment_id JOIN operations o ON o.id = d.operation_id
    WHERE e.state = 'active' AND (e.person_id = v_actor OR e.person_id IN (
      SELECT ga.dependent_id FROM guardian_authorities ga WHERE ga.guardian_id = v_actor));
  END IF;
  RETURN QUERY
  -- Someone known in two organizations is listed once.
  WITH named AS (
    SELECT DISTINCT ON (peers.peer_id) peers.peer_id,
      becomuna_auth.private_message_name(org.id, peers.peer_id) AS name,
      peers.relationship, peers.about, org.id AS org, org.name AS org_name
    FROM organizations org
    CROSS JOIN LATERAL becomuna_auth.private_message_peers(org.id, v_actor, p_person) peers
    WHERE org.id = ANY(v_organizations) AND org.status = 'active'
      AND NOT becomuna_auth.private_message_blocked(org.id, v_actor, peers.peer_id)
    ORDER BY peers.peer_id, org.name, org.id
  )
  SELECT n.peer_id, n.name, n.relationship, n.about, n.org, n.org_name
  FROM named n
  WHERE (nullif(btrim(p_search), '') IS NULL OR position(lower(btrim(p_search)) IN lower(n.name)) > 0)
    AND (p_after IS NULL OR (lower(n.name), n.peer_id) >
      (SELECT lower(prior.name), prior.peer_id FROM named prior WHERE prior.peer_id = p_after))
  ORDER BY lower(n.name), n.peer_id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

-- ---------------------------------------------------------------------------
-- Conversations
-- ---------------------------------------------------------------------------

-- The organization of a private thread the person takes part in, and the other
-- person. Taking part is enough to read; sending is checked separately.
CREATE FUNCTION becomuna_auth.private_thread_context(p_session uuid, p_digest text, p_thread uuid)
RETURNS TABLE(organization_id uuid, actor_id uuid, peer_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_organization uuid; v_actor uuid; v_peer uuid;
BEGIN
  SELECT scope.organization_id INTO v_organization
  FROM communication_threads t JOIN entity_refs scope ON scope.id = t.scope_id AND scope.kind = 'organization'
  WHERE t.id = p_thread AND t.thread_kind = 'private';
  v_actor := becomuna_auth.require_private_message_actor(p_session, p_digest, v_organization);
  IF NOT EXISTS (SELECT 1 FROM communication_participants own
    WHERE own.thread_id = p_thread AND own.person_id = v_actor AND own.valid_from <= now() AND own.revoked_at IS NULL) THEN
    RAISE EXCEPTION 'conversation unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT other.person_id INTO STRICT v_peer FROM communication_participants other
  WHERE other.thread_id = p_thread AND other.person_id <> v_actor;
  RETURN QUERY SELECT v_organization, v_actor, v_peer;
END $$;

CREATE FUNCTION becomuna_auth.start_private_thread(
  p_session uuid, p_digest text, p_organization uuid, p_recipient uuid, p_thread uuid, p_message uuid,
  p_actor_member uuid, p_peer_member uuid, p_event uuid, p_subject text, p_body text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_private_message_actor(p_session, p_digest, p_organization);
  v_scope uuid; v_prior domain_events%ROWTYPE; v_payload jsonb;
BEGIN
  IF NOT becomuna_auth.private_message_allowed(p_organization, v_actor, p_recipient) THEN
    RAISE EXCEPTION 'recipient unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF char_length(btrim(coalesce(p_subject, ''))) NOT BETWEEN 1 AND 120
    OR char_length(btrim(coalesce(p_body, ''))) NOT BETWEEN 1 AND 4000 THEN
    RAISE EXCEPTION 'invalid correspondence' USING ERRCODE='check_violation';
  END IF;
  v_payload := jsonb_build_object('organizationId', p_organization, 'actorId', v_actor,
    'recipientId', p_recipient, 'messageId', p_message);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_event::text, 0));
  SELECT * INTO v_prior FROM domain_events WHERE id = p_event;
  IF FOUND THEN
    IF v_prior.aggregate_id = p_thread AND v_prior.event_kind = 'private_thread_created' AND v_prior.payload = v_payload
      AND EXISTS (SELECT 1 FROM communication_threads t JOIN communication_messages m ON m.thread_id = t.id
        WHERE t.id = p_thread AND t.subject = btrim(p_subject) AND m.id = p_message AND m.body = btrim(p_body)) THEN
      RETURN p_thread;
    END IF;
    RAISE EXCEPTION 'thread replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  SELECT id INTO v_scope FROM entity_refs WHERE kind = 'organization' AND organization_id = p_organization;
  IF v_scope IS NULL THEN RAISE EXCEPTION 'recipient unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  INSERT INTO communication_threads(id, scope_id, subject, thread_kind, created_by)
  VALUES (p_thread, v_scope, btrim(p_subject), 'private', v_actor);
  INSERT INTO communication_participants(id, thread_id, person_id)
  VALUES (p_actor_member, p_thread, v_actor), (p_peer_member, p_thread, p_recipient);
  INSERT INTO communication_messages(id, thread_id, sender_id, body, sent_at)
  VALUES (p_message, p_thread, v_actor, btrim(p_body), clock_timestamp());
  INSERT INTO notifications(id, person_id, kind, payload, state)
  VALUES (p_message, p_recipient, 'message', jsonb_build_object(
    'source', 'private_message', 'threadId', p_thread, 'messageId', p_message), 'unread');
  INSERT INTO domain_events(id, event_kind, aggregate_type, aggregate_id, occurred_at, payload)
  VALUES (p_event, 'private_thread_created', 'communication_thread', p_thread, clock_timestamp(), v_payload);
  RETURN p_thread;
END $$;

-- The caller holds the thread's row lock and has checked access and replays.
CREATE FUNCTION becomuna_auth.reply_private_thread(
  p_session uuid, p_digest text, p_thread uuid, p_message uuid, p_event uuid, p_body text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v record; v_prior communication_messages%ROWTYPE;
BEGIN
  SELECT * INTO v FROM becomuna_auth.private_thread_context(p_session, p_digest, p_thread);
  IF NOT becomuna_auth.private_message_allowed(v.organization_id, v.actor_id, v.peer_id)
    OR NOT EXISTS (SELECT 1 FROM communication_threads WHERE id = p_thread AND state = 'open') THEN
    RAISE EXCEPTION 'recipient unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF char_length(btrim(coalesce(p_body, ''))) NOT BETWEEN 1 AND 4000 THEN
    RAISE EXCEPTION 'invalid message' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO v_prior FROM communication_messages WHERE id = p_message;
  IF FOUND THEN
    IF v_prior.thread_id = p_thread AND v_prior.sender_id = v.actor_id AND v_prior.body = btrim(p_body) THEN
      RETURN p_message;
    END IF;
    RAISE EXCEPTION 'message replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  INSERT INTO communication_messages(id, thread_id, sender_id, body, sent_at)
  VALUES (p_message, p_thread, v.actor_id, btrim(p_body), clock_timestamp());
  INSERT INTO notifications(id, person_id, kind, payload, state)
  VALUES (p_message, v.peer_id, 'message', jsonb_build_object(
    'source', 'private_message', 'threadId', p_thread, 'messageId', p_message), 'unread');
  INSERT INTO domain_events(id, event_kind, aggregate_type, aggregate_id, occurred_at, payload)
  VALUES (p_event, 'private_message_sent', 'communication_message', p_message, clock_timestamp(),
    jsonb_build_object('organizationId', v.organization_id, 'actorId', v.actor_id, 'threadId', p_thread));
  RETURN p_message;
END $$;

-- What the conversation page needs about the other person.
CREATE FUNCTION becomuna_auth.read_private_thread(p_session uuid, p_digest text, p_thread uuid)
RETURNS TABLE(organization_id uuid, peer_id uuid, peer_name text, can_post boolean, blocked boolean, can_block boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT v.organization_id, v.peer_id, becomuna_auth.private_message_name(v.organization_id, v.peer_id),
    t.state = 'open' AND becomuna_auth.private_message_allowed(v.organization_id, v.actor_id, v.peer_id),
    EXISTS (SELECT 1 FROM communication_blocks b WHERE b.organization_id = v.organization_id
      AND b.blocker_id = v.actor_id AND b.blocked_id = v.peer_id AND b.active),
    NOT EXISTS (SELECT 1 FROM becomuna_auth.private_message_staff(v.organization_id, v.peer_id))
  FROM becomuna_auth.private_thread_context(p_session, p_digest, p_thread) v
  JOIN communication_threads t ON t.id = p_thread
$$;

CREATE FUNCTION becomuna_auth.set_private_message_block(p_session uuid, p_digest text, p_thread uuid, p_blocked boolean)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v record;
BEGIN
  SELECT * INTO v FROM becomuna_auth.private_thread_context(p_session, p_digest, p_thread);
  IF p_blocked AND EXISTS (SELECT 1 FROM becomuna_auth.private_message_staff(v.organization_id, v.peer_id)) THEN
    RAISE EXCEPTION 'staff cannot be blocked' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO communication_blocks(id, organization_id, blocker_id, blocked_id, active, changed_at)
  VALUES (gen_random_uuid(), v.organization_id, v.actor_id, v.peer_id, p_blocked, clock_timestamp())
  ON CONFLICT (organization_id, blocker_id, blocked_id)
  DO UPDATE SET active = excluded.active, changed_at = excluded.changed_at
  WHERE communication_blocks.active IS DISTINCT FROM excluded.active;
  RETURN p_thread;
END $$;

-- ---------------------------------------------------------------------------
-- Reported messages
-- ---------------------------------------------------------------------------

-- Managers of the organization, and the leader of its only site or of the site
-- where the sender or reporter learns. Nobody decides about a conversation
-- they are part of.
CREATE FUNCTION becomuna_auth.message_report_reviewers(p_organization uuid, p_message uuid, p_reporter uuid, p_person uuid)
RETURNS TABLE(person_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT DISTINCT s.person_id
  FROM becomuna_auth.private_message_staff(p_organization, p_person) s
  JOIN entity_refs scope ON scope.id = s.scope_id
  JOIN communication_messages m ON m.id = p_message
  WHERE s.person_id NOT IN (p_reporter, m.sender_id)
    AND NOT EXISTS (SELECT 1 FROM communication_participants part
      WHERE part.thread_id = m.thread_id AND part.person_id = s.person_id)
    AND s.code IN ('organization_administrator', 'site_leader')
    AND (scope.kind = 'organization' OR (scope.kind = 'site' AND (
      (SELECT count(*) FROM sites WHERE owner_id = p_organization AND status = 'active') = 1
      OR EXISTS (SELECT 1 FROM becomuna_auth.private_message_reach(p_organization, s.person_id, m.sender_id))
      OR EXISTS (SELECT 1 FROM becomuna_auth.private_message_reach(p_organization, s.person_id, p_reporter)))))
$$;

CREATE FUNCTION becomuna_auth.report_thread_message(
  p_session uuid, p_digest text, p_thread uuid, p_message uuid, p_report uuid, p_reason text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_organization uuid; v_prior communication_message_reports%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.internal_thread_access(p_session, p_digest, p_thread);
  SELECT becomuna_auth.organization_of_ref(t.scope_id) INTO v_organization
  FROM communication_threads t JOIN communication_messages m ON m.thread_id = t.id
  WHERE t.id = p_thread AND m.id = p_message AND m.sender_id <> v_actor AND m.hidden_at IS NULL;
  SELECT * INTO v_prior FROM communication_message_reports WHERE message_id = p_message AND reporter_id = v_actor;
  IF FOUND THEN RETURN v_prior.id; END IF;
  IF v_organization IS NULL THEN RAISE EXCEPTION 'message unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  IF char_length(btrim(coalesce(p_reason, ''))) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'reason required' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO communication_message_reports(id, organization_id, message_id, reporter_id, reason, reported_at)
  VALUES (p_report, v_organization, p_message, v_actor, btrim(p_reason), clock_timestamp());
  INSERT INTO notifications(id, person_id, kind, payload, state)
  SELECT gen_random_uuid(), r.person_id, 'workflow',
    jsonb_build_object('event', 'message.reported', 'organizationId', v_organization, 'reportId', p_report), 'unread'
  FROM becomuna_auth.message_report_reviewers(v_organization, p_message, v_actor, NULL) r;
  RETURN p_report;
END $$;

CREATE FUNCTION becomuna_auth.list_message_reports(
  p_session uuid, p_digest text, p_organization uuid, p_limit integer, p_after uuid
) RETURNS TABLE(report_id uuid, reported_at timestamptz, reporter_name text, reason text,
  author_name text, body text, sent_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_private_message_actor(p_session, p_digest, p_organization);
BEGIN
  RETURN QUERY SELECT r.id, r.reported_at, becomuna_auth.private_message_name(p_organization, r.reporter_id), r.reason,
    becomuna_auth.private_message_name(p_organization, m.sender_id), m.body, m.sent_at
  FROM communication_message_reports r JOIN communication_messages m ON m.id = r.message_id
  WHERE r.organization_id = p_organization AND r.state = 'open' AND (p_after IS NULL OR r.id > p_after)
    AND EXISTS (SELECT 1 FROM becomuna_auth.message_report_reviewers(p_organization, m.id, r.reporter_id, v_actor))
  ORDER BY r.id LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE FUNCTION becomuna_auth.decide_message_report(
  p_session uuid, p_digest text, p_organization uuid, p_report uuid, p_remove boolean, p_reason text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_private_message_actor(p_session, p_digest, p_organization);
  v_report communication_message_reports%ROWTYPE; v_state text := CASE WHEN p_remove THEN 'removed' ELSE 'dismissed' END;
BEGIN
  SELECT * INTO v_report FROM communication_message_reports
  WHERE id = p_report AND organization_id = p_organization FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM becomuna_auth.message_report_reviewers(
    p_organization, v_report.message_id, v_report.reporter_id, v_actor)) THEN
    RAISE EXCEPTION 'report unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_remove IS NULL OR char_length(btrim(coalesce(p_reason, ''))) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'reason required' USING ERRCODE='check_violation';
  END IF;
  IF v_report.state <> 'open' THEN
    IF v_report.state = v_state AND v_report.decided_by = v_actor AND v_report.decision_reason = btrim(p_reason) THEN
      RETURN p_report;
    END IF;
    RAISE EXCEPTION 'report already decided' USING ERRCODE='unique_violation';
  END IF;
  IF p_remove THEN
    UPDATE communication_messages SET hidden_at = clock_timestamp(), hidden_by = v_actor, hidden_reason = btrim(p_reason)
    WHERE id = v_report.message_id AND hidden_at IS NULL;
  END IF;
  UPDATE communication_message_reports SET state = v_state, decided_by = v_actor,
    decided_at = clock_timestamp(), decision_reason = btrim(p_reason)
  WHERE id = p_report OR (p_remove AND message_id = v_report.message_id AND state = 'open');
  INSERT INTO domain_events(id, event_kind, aggregate_type, aggregate_id, occurred_at, payload)
  VALUES (gen_random_uuid(), 'message_report_decided', 'communication_message', v_report.message_id, clock_timestamp(),
    jsonb_build_object('reportId', p_report, 'actorId', v_actor, 'state', v_state));
  RETURN p_report;
END $$;

-- ---------------------------------------------------------------------------
-- The shared inbox also opens organization threads
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.internal_thread_access(p_session uuid, p_digest text, p_thread uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE t communication_threads%ROWTYPE; scoped_class uuid; scoped_operation uuid;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO t FROM communication_threads WHERE id=p_thread;
 SELECT er.class_id,d.operation_id INTO scoped_class,scoped_operation
 FROM entity_refs er JOIN classes c ON c.id=er.class_id
 JOIN deployments d ON d.id=c.deployment_id WHERE er.id=t.scope_id;
 IF t.thread_kind='private' AND scoped_class IS NULL THEN
  PERFORM becomuna_auth.private_thread_context(p_session,p_digest,t.id);
  RETURN false;
 END IF;
 IF scoped_class IS NULL OR t.id IS NULL
 THEN RAISE EXCEPTION 'conversation unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_workspace_operation(scoped_operation);
 CASE t.thread_kind
 WHEN 'private' THEN
  PERFORM becomuna_auth.class_message_peer(p_session,p_digest,scoped_class,t.id);
  RETURN false;
 WHEN 'class_discussion' THEN
  RETURN becomuna_auth.class_discussion_context(p_session,p_digest,scoped_class,t.id);
 WHEN 'lesson_discussion' THEN
  RETURN becomuna_auth.class_discussion_context(p_session,p_digest,scoped_class,t.id);
 WHEN 'study_group' THEN
  RETURN becomuna_auth.study_group_access(p_session,p_digest,scoped_class,t.study_group_id,false,false);
 WHEN 'session_chat' THEN
  RETURN becomuna_auth.session_chat_access(p_session,p_digest,t.session_run_id,false);
 ELSE
  RAISE EXCEPTION 'conversation unavailable' USING ERRCODE='insufficient_privilege';
 END CASE;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_my_internal_threads(p_session uuid, p_digest text, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid, p_run uuid DEFAULT NULL::uuid)
 RETURNS TABLE(thread_id uuid, subject text, thread_kind text, class_id uuid, lesson_id uuid, study_group_id uuid, session_run_id uuid, state text, last_message_at timestamp with time zone, unread_count integer, can_post boolean, can_moderate boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 org_id uuid:=nullif(current_setting('becomuna.workspace_organization_id',true),'')::uuid;
 op_ids text:=coalesce(current_setting('becomuna.workspace_operation_ids',true),'');
 org_wide boolean:=coalesce(current_setting('becomuna.workspace_organization_wide',true),'false')='true';
 item record; staff boolean; returned integer:=0;
BEGIN
 -- Prefilter the selected workspace before invoking domain access checks. A
 -- learner or guardian has no workspace: participation alone authorizes them.
 FOR item IN
  SELECT t.*,er.class_id AS scoped_class FROM communication_threads t
  JOIN entity_refs er ON er.id=t.scope_id JOIN classes c ON c.id=er.class_id
  JOIN deployments d ON d.id=c.deployment_id JOIN operations o ON o.id=d.operation_id
  WHERE o.status='active'
   AND (org_id IS NULL OR (o.operator_id=org_id
    AND (org_wide OR o.id::text=ANY(string_to_array(op_ids,',')))))
   AND t.thread_kind IN ('private','class_discussion','lesson_discussion','study_group','session_chat')
   AND (p_run IS NULL OR t.session_run_id=p_run)
   AND (p_after IS NULL OR t.id>p_after)
   AND (t.thread_kind<>'private' OR EXISTS(
    SELECT 1 FROM communication_participants p WHERE p.thread_id=t.id AND p.person_id=actor_id
     AND p.valid_from<=now() AND p.revoked_at IS NULL))
  UNION ALL
  -- Private threads of the organization itself.
  SELECT t.*,NULL::uuid FROM communication_threads t
  JOIN entity_refs er ON er.id=t.scope_id AND er.kind='organization'
  JOIN communication_participants p ON p.thread_id=t.id AND p.person_id=actor_id
   AND p.valid_from<=now() AND p.revoked_at IS NULL
  WHERE t.thread_kind='private' AND p_run IS NULL
   AND (org_id IS NULL OR er.organization_id=org_id)
   AND (p_after IS NULL OR t.id>p_after)
  ORDER BY id
 LOOP
  BEGIN
   staff:=becomuna_auth.internal_thread_access(p_session,p_digest,item.id);
  EXCEPTION WHEN insufficient_privilege THEN CONTINUE;
  END;
  thread_id:=item.id;
  subject:=item.subject;
  thread_kind:=item.thread_kind;
  class_id:=item.scoped_class;
  lesson_id:=item.lesson_id;
  study_group_id:=item.study_group_id;
  session_run_id:=item.session_run_id;
  state:=item.state;
  SELECT max(m.sent_at),count(*) FILTER(WHERE m.sender_id<>actor_id AND m.hidden_at IS NULL
   AND NOT EXISTS(SELECT 1 FROM communication_read_states r WHERE r.message_id=m.id AND r.person_id=actor_id))::integer
  INTO last_message_at,unread_count FROM communication_messages m
  WHERE m.thread_id=item.id AND (staff OR m.hidden_at IS NULL);
  can_post:=item.state='open';
  IF can_post AND item.scoped_class IS NULL THEN
   SELECT v.can_post INTO can_post FROM becomuna_auth.read_private_thread(p_session,p_digest,item.id) v;
  END IF;
  IF can_post AND item.thread_kind='session_chat' THEN
   BEGIN
    PERFORM becomuna_auth.session_chat_access(p_session,p_digest,item.session_run_id,true);
   EXCEPTION WHEN insufficient_privilege OR check_violation THEN can_post:=false;
   END;
  END IF;
  IF can_post AND item.thread_kind='private' AND item.scoped_class IS NOT NULL THEN
   can_post:=NOT becomuna_auth.private_thread_blocked(item.id,actor_id);
  END IF;
  can_moderate:=staff AND item.thread_kind<>'private';
  RETURN NEXT;
  returned:=returned+1;
  EXIT WHEN returned>=greatest(1,least(coalesce(p_limit,50),100));
 END LOOP;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_internal_thread_messages(p_session uuid, p_digest text, p_thread uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(message_id uuid, author_name text, is_own boolean, body text, sent_at timestamp with time zone, hidden boolean, unread boolean, reply_to_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 staff boolean:=becomuna_auth.internal_thread_access(p_session,p_digest,p_thread);
BEGIN
 RETURN QUERY SELECT m.id,CASE WHEN c.id IS NULL THEN becomuna_auth.private_message_name(er.organization_id,m.sender_id)
   ELSE coalesce(profile.display_name,'Participant') END,
  m.sender_id=actor_id,m.body,m.sent_at,m.hidden_at IS NOT NULL,
  m.sender_id<>actor_id AND m.hidden_at IS NULL AND NOT EXISTS(
   SELECT 1 FROM communication_read_states r WHERE r.message_id=m.id AND r.person_id=actor_id),
  CASE WHEN parent.hidden_at IS NULL OR staff THEN m.reply_to_id ELSE NULL END
 FROM communication_messages m
 JOIN communication_threads t ON t.id=m.thread_id JOIN entity_refs er ON er.id=t.scope_id
 LEFT JOIN classes c ON c.id=er.class_id LEFT JOIN deployments d ON d.id=c.deployment_id
 LEFT JOIN person_operation_profiles profile ON profile.person_id=m.sender_id AND profile.operation_id=d.operation_id
 LEFT JOIN communication_messages parent ON parent.id=m.reply_to_id AND parent.thread_id=m.thread_id
 WHERE m.thread_id=p_thread AND (staff OR m.hidden_at IS NULL)
  AND (p_after IS NULL OR m.id>p_after)
 ORDER BY m.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.post_internal_thread_message(p_session uuid, p_digest text, p_thread uuid, p_message uuid, p_event uuid, p_body text, p_reply uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE t communication_threads%ROWTYPE; scoped_class uuid; prior communication_messages%ROWTYPE;
 result_id uuid;
BEGIN
 PERFORM becomuna_auth.internal_thread_access(p_session,p_digest,p_thread);
 SELECT * INTO t FROM communication_threads WHERE id=p_thread;
 -- Match the owning domain's lock order. Group commands serialize on the
 -- group; private and Class discussion commands serialize on their thread.
 IF t.thread_kind='study_group' THEN
  PERFORM 1 FROM study_groups WHERE id=t.study_group_id FOR UPDATE;
 ELSIF t.thread_kind='session_chat' THEN
  PERFORM 1 FROM session_delivery_runs WHERE id=t.session_run_id FOR UPDATE;
 END IF;
 SELECT * INTO t FROM communication_threads WHERE id=p_thread FOR UPDATE;
 PERFORM becomuna_auth.internal_thread_access(p_session,p_digest,p_thread);
 SELECT er.class_id INTO scoped_class FROM entity_refs er WHERE er.id=t.scope_id;
 SELECT * INTO prior FROM communication_messages m WHERE m.id=p_message;
 IF prior.id IS NOT NULL AND (prior.thread_id<>p_thread OR prior.reply_to_id IS DISTINCT FROM p_reply)
 THEN RAISE EXCEPTION 'message reply replay mismatch' USING ERRCODE='unique_violation'; END IF;
 IF prior.id IS NULL AND p_reply IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM communication_messages m WHERE m.id=p_reply AND m.thread_id=p_thread AND m.hidden_at IS NULL
 )
 THEN RAISE EXCEPTION 'reply target unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 CASE t.thread_kind
 WHEN 'private' THEN
  IF scoped_class IS NULL THEN
   result_id:=becomuna_auth.reply_private_thread(p_session,p_digest,t.id,p_message,p_event,p_body);
  ELSE
   result_id:=becomuna_auth.reply_private_class_thread(p_session,p_digest,scoped_class,t.id,p_message,p_event,p_body);
  END IF;
 WHEN 'class_discussion','lesson_discussion' THEN
  result_id:=becomuna_auth.post_class_discussion(p_session,p_digest,scoped_class,t.id,p_message,p_event,p_body);
 WHEN 'study_group' THEN
  result_id:=becomuna_auth.create_study_group_post(p_session,p_digest,scoped_class,t.study_group_id,p_message,p_event,p_body);
 WHEN 'session_chat' THEN
  result_id:=becomuna_auth.post_session_chat_message(p_session,p_digest,t.id,p_message,p_event,p_body);
 ELSE
  RAISE EXCEPTION 'conversation unavailable' USING ERRCODE='insufficient_privilege';
 END CASE;
 IF prior.id IS NULL AND p_reply IS NOT NULL THEN
  UPDATE communication_messages SET reply_to_id=p_reply WHERE id=result_id AND thread_id=p_thread;
 END IF;
 RETURN result_id;
END $function$;

-- Notifications: a new private message, and a reported one for its reviewers.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_class(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'action_required'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message') THEN 'activity'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'action_required'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'activity'
    WHEN p_kind='safety' AND p_payload->>'source'='organization_alert' THEN 'emergency'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' THEN 'emergency'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN 'action_required'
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
      END
  END
$function$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event'='account.sign_in.new_device' THEN 'New sign-in to your account'
    WHEN p_kind='other' AND p_payload->>'event'='account.sessions.revoked_by_administrator' THEN 'Signed out by an administrator'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN CASE p_payload->>'context'
      WHEN 'appointment' THEN 'Upcoming appointment'
      WHEN 'class_session' THEN 'Upcoming class session'
      WHEN 'organization_event' THEN 'Upcoming event' END
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'Assignment due tomorrow'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN CASE p_payload->>'stage'
      WHEN 'expiring' THEN 'Site document expiring soon'
      WHEN 'expired' THEN 'Site document expired' END
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message') THEN 'New message'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'Message reported'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'New class announcement'
    WHEN p_kind='safety' AND p_payload->>'source'='organization_alert' THEN 'Urgent notice'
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
$function$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_purpose(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'learning'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'schedule'
    WHEN p_kind='workflow' AND p_payload->>'event'='calendar.event.changed' THEN 'schedule'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message') THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'communications'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('purchase.fulfilled','purchase.refunded') THEN 'purchases'
    WHEN p_kind='workflow' AND p_payload->>'event' IN (
      'attendance.excuse.reviewed','attendance.notice.acknowledged',
      'attendance.absence.recorded','enrollment.changed',
      'admission.application.submitted','admission.decided','admission.offer.responded',
      'admission.offer.changed','admission.information.requested','requirement.changed',
      'assessment.scorer.appointed','assessment.access.granted') THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source' IN (
      'report_card','learning_credential','grade') THEN 'learning'
  END
$function$;

REVOKE ALL ON FUNCTION becomuna_auth.private_message_learning(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.private_message_adult(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.private_message_staff(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.private_message_reach(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.private_message_guardians(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.private_message_peers(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.private_message_blocked(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.private_thread_blocked(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.refuse_blocked_private_message() FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.private_message_allowed(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.private_message_name(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.require_private_message_actor(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.private_thread_context(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.reply_private_thread(uuid, text, uuid, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.message_report_reviewers(uuid, uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.private_message_contacts(uuid, text, uuid, text, uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.start_private_thread(uuid, text, uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.read_private_thread(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_private_message_block(uuid, text, uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.report_thread_message(uuid, text, uuid, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_message_reports(uuid, text, uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.decide_message_report(uuid, text, uuid, uuid, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.private_message_contacts(uuid, text, uuid, text, uuid, integer, uuid),
  becomuna_auth.start_private_thread(uuid, text, uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text),
  becomuna_auth.read_private_thread(uuid, text, uuid),
  becomuna_auth.set_private_message_block(uuid, text, uuid, boolean),
  becomuna_auth.report_thread_message(uuid, text, uuid, uuid, uuid, text),
  becomuna_auth.list_message_reports(uuid, text, uuid, integer, uuid),
  becomuna_auth.decide_message_report(uuid, text, uuid, uuid, boolean, text) TO becomuna_app;
