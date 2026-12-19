-- People for learners, guardians and instructors, and contact sharing.
--
-- Everyone works with a set of people. 0149 gave staff their directory
-- circles; this migration gives everyone else theirs, derived only from
-- records that already connect them:
--
-- * a learner: the staff of each class they are enrolled in, their
--   classmates, and the members of their active study groups;
-- * an instructor: the learners, co-teachers and learners' guardians of each
--   class they teach;
-- * a guardian: for each child, the child's class staff and the child's other
--   guardians.
--
-- No one can search for a stranger: my_people reads only the actor's own
-- relationships. Classmates see each other's name. Email and phone appear
-- only when a learner chose to share them with that class, recorded as a
-- consent with the purpose contact_sharing on a consent scope for the class.
-- The person who consents shares their own email and phone: an adult learner
-- shares their own, and a guardian deciding for a learner under 18 shares the
-- guardian's. A learner whose birth date is unknown counts as under 18.
-- Withdrawing appends a revoked decision and hides the details at once.
--
-- No tables change. consents and consent_scopes are used as they are.

-- True when the person's profile in the operation says they are 18 or older.
CREATE FUNCTION becomuna_auth.contact_sharing_adult(p_person uuid, p_operation uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM person_operation_profiles pp
    WHERE pp.person_id = p_person AND pp.operation_id = p_operation
      AND pp.birth_date <= current_date - interval '18 years'
  )
$$;

-- True when the guardian holds a current authority over the dependent that
-- covers their schooling.
CREATE FUNCTION becomuna_auth.contact_sharing_guardian(p_guardian uuid, p_dependent uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM guardian_authorities ga
    WHERE ga.guardian_id = p_guardian AND ga.dependent_id = p_dependent
      AND ga.revoked_at IS NULL AND ga.valid_from <= now()
      AND (ga.valid_to IS NULL OR ga.valid_to > now())
      AND (ga.scope->'custody' = 'true'::jsonb OR ga.scope->'instruction' = 'true'::jsonb
        OR ga.scope->'learning' = 'true'::jsonb OR ga.scope->'enrollment' = 'true'::jsonb)
  )
$$;

-- The class's contact sharing consent scope, created on first use when
-- p_create is true.
CREATE FUNCTION becomuna_auth.contact_sharing_scope(p_class uuid, p_create boolean)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  controller uuid;
  ref_id uuid;
  found uuid;
BEGIN
  SELECT op.operator_id INTO controller
  FROM classes c JOIN deployments d ON d.id = c.deployment_id
  JOIN operations op ON op.id = d.operation_id
  WHERE c.id = p_class;
  IF controller IS NULL THEN
    RETURN NULL;
  END IF;
  IF p_create THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('contact_sharing:' || p_class::text, 0));
  END IF;
  SELECT er.id INTO ref_id FROM entity_refs er WHERE er.class_id = p_class;
  IF ref_id IS NOT NULL THEN
    SELECT cs.id INTO found FROM consent_scopes cs
    WHERE cs.scope_id = ref_id AND cs.controller_id = controller AND cs.recipient_id IS NULL
      AND cs.purpose = 'contact_sharing' AND cs.policy_version = 'contact-sharing-1'
    ORDER BY cs.created_at, cs.id LIMIT 1;
  END IF;
  IF found IS NOT NULL OR NOT p_create THEN
    RETURN found;
  END IF;
  IF ref_id IS NULL THEN
    INSERT INTO entity_refs (id, kind, class_id) VALUES (gen_random_uuid(), 'class', p_class)
    ON CONFLICT (class_id) WHERE class_id IS NOT NULL DO NOTHING;
    SELECT er.id INTO ref_id FROM entity_refs er WHERE er.class_id = p_class;
  END IF;
  INSERT INTO consent_scopes (id, controller_id, recipient_id, scope_id, purpose, policy_version)
  VALUES (gen_random_uuid(), controller, NULL, ref_id, 'contact_sharing', 'contact-sharing-1')
  RETURNING id INTO found;
  RETURN found;
END $$;

-- What the learner shares with the class, or null: who shared (the learner
-- or a guardian), their name, and their email and phone.
CREATE FUNCTION becomuna_auth.shared_contacts(p_class uuid, p_subject uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT jsonb_build_object(
    'sharedBy', CASE WHEN decision.actor_id = p_subject THEN 'self' ELSE 'guardian' END,
    'name', coalesce(sharer.preferred_name, sharer.given_name) || ' ' || sharer.family_name,
    'contacts', coalesce((
      SELECT jsonb_agg(jsonb_build_object('kind', pc.kind, 'value', pc.value) ORDER BY pc.kind, pc.value)
      FROM person_contacts pc
      WHERE pc.person_id = decision.actor_id AND pc.kind IN ('email', 'phone')
    ), '[]'::jsonb))
  FROM entity_refs er
  JOIN classes c ON c.id = er.class_id
  JOIN deployments d ON d.id = c.deployment_id
  JOIN operations op ON op.id = d.operation_id
  JOIN consent_scopes cs ON cs.scope_id = er.id AND cs.controller_id = op.operator_id
    AND cs.recipient_id IS NULL AND cs.purpose = 'contact_sharing'
  JOIN consents decision ON decision.consent_scope_id = cs.id AND decision.subject_id = p_subject
    AND decision.is_current AND decision.decision = 'granted'
    AND decision.policy_revision = cs.policy_version
    AND (decision.expires_at IS NULL OR decision.expires_at > now())
  JOIN persons sharer ON sharer.id = decision.actor_id AND sharer.status = 'active'
  WHERE er.class_id = p_class
    AND (decision.actor_id = p_subject
      OR becomuna_auth.contact_sharing_guardian(decision.actor_id, p_subject))
  ORDER BY decision.recorded_at DESC
  LIMIT 1
$$;

-- The actor's circles: one row per person in each circle. circle_kind is
-- class (a class the actor learns in), study_group, teaching (a class the
-- actor teaches) or dependent (one of the actor's children). relationship
-- is the person's class staff role, classmate, study_group_member, learner
-- or guardian. context names the class, or the child a guardian is
-- connected through. message_class_id is a class whose correspondence
-- allows the actor to message the person; null when none does.
CREATE FUNCTION becomuna_auth.my_people(p_limit integer DEFAULT 500)
RETURNS TABLE (
  circle_kind text,
  circle_id uuid,
  circle_label text,
  person_id uuid,
  given_name text,
  family_name text,
  preferred_name text,
  relationship text,
  context text,
  message_class_id uuid,
  shared jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH me AS (
    SELECT becomuna_auth.actor() AS id
  ),
  current_enrollments AS (
    SELECT ce.id, ce.class_id, ce.person_id, c.title
    FROM class_enrollments ce JOIN classes c ON c.id = ce.class_id
    WHERE ce.state = 'active' AND ce.starts_at <= now()
      AND (ce.ends_at IS NULL OR ce.ends_at > now())
      AND c.state IN ('planned', 'active')
  ),
  current_staff AS (
    SELECT a.class_id, a.person_id, a.role, c.title
    FROM class_staff_assignments a JOIN classes c ON c.id = a.class_id
    WHERE a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now())
      AND c.state IN ('planned', 'active')
  ),
  learning AS (
    SELECT e.id AS enrollment_id, e.class_id, e.title
    FROM current_enrollments e, me WHERE e.person_id = me.id
  ),
  teaching AS (
    SELECT DISTINCT s.class_id, s.title FROM current_staff s, me WHERE s.person_id = me.id
  ),
  dependents AS (
    SELECT DISTINCT ON (ga.dependent_id) ga.id AS authority_id, ga.dependent_id,
      coalesce(child.preferred_name, child.given_name) || ' ' || child.family_name AS label
    FROM guardian_authorities ga JOIN persons child ON child.id = ga.dependent_id, me
    WHERE ga.guardian_id = me.id AND child.status = 'active'
      AND becomuna_auth.contact_sharing_guardian(me.id, ga.dependent_id)
      AND ga.revoked_at IS NULL AND ga.valid_from <= now()
      AND (ga.valid_to IS NULL OR ga.valid_to > now())
    ORDER BY ga.dependent_id, ga.id
  ),
  links AS (
    -- The staff of the classes the actor learns in.
    SELECT 'class' AS kind, l.class_id AS circle_id, l.title AS label, s.person_id,
      s.role AS relationship, NULL::text AS context, l.class_id AS message_class,
      NULL::uuid AS authority_id, NULL::jsonb AS shared
    FROM learning l JOIN current_staff s ON s.class_id = l.class_id
    UNION ALL
    -- Classmates.
    SELECT 'class', l.class_id, l.title, e.person_id, 'classmate', NULL, l.class_id, NULL,
      becomuna_auth.shared_contacts(l.class_id, e.person_id)
    FROM learning l JOIN current_enrollments e ON e.class_id = l.class_id
    UNION ALL
    -- Members of the actor's active study groups.
    SELECT 'study_group', g.id, g.title, peer.person_id, 'study_group_member', l.title,
      g.class_id, NULL, becomuna_auth.shared_contacts(g.class_id, peer.person_id)
    FROM learning l
    JOIN study_group_members mine ON mine.class_enrollment_id = l.enrollment_id AND mine.state = 'active'
    JOIN study_groups g ON g.id = mine.group_id AND g.state = 'active'
    JOIN study_group_members other ON other.group_id = g.id AND other.state = 'active'
    JOIN current_enrollments peer ON peer.id = other.class_enrollment_id
    UNION ALL
    -- The learners of the classes the actor teaches.
    SELECT 'teaching', t.class_id, t.title, e.person_id, 'learner', NULL, t.class_id, NULL, NULL
    FROM teaching t JOIN current_enrollments e ON e.class_id = t.class_id
    UNION ALL
    -- Co-teachers and other class staff.
    SELECT 'teaching', t.class_id, t.title, s.person_id, s.role, NULL, t.class_id, NULL, NULL
    FROM teaching t JOIN current_staff s ON s.class_id = t.class_id
    UNION ALL
    -- The learners' guardians.
    SELECT 'teaching', t.class_id, t.title, ga.guardian_id, 'guardian',
      coalesce(child.preferred_name, child.given_name) || ' ' || child.family_name,
      t.class_id, ga.id, NULL
    FROM teaching t
    JOIN current_enrollments e ON e.class_id = t.class_id
    JOIN persons child ON child.id = e.person_id
    JOIN guardian_authorities ga ON ga.dependent_id = e.person_id
      AND becomuna_auth.contact_sharing_guardian(ga.guardian_id, ga.dependent_id)
      AND ga.revoked_at IS NULL AND ga.valid_from <= now()
      AND (ga.valid_to IS NULL OR ga.valid_to > now())
    UNION ALL
    -- A child's class staff.
    SELECT 'dependent', d.dependent_id, d.label, s.person_id, s.role, s.title, s.class_id,
      d.authority_id, NULL
    FROM dependents d
    JOIN current_enrollments e ON e.person_id = d.dependent_id
    JOIN current_staff s ON s.class_id = e.class_id
    UNION ALL
    -- A child's other guardians.
    SELECT 'dependent', d.dependent_id, d.label, ga.guardian_id, 'guardian', NULL, NULL,
      NULL, NULL
    FROM dependents d
    JOIN guardian_authorities ga ON ga.dependent_id = d.dependent_id
      AND becomuna_auth.contact_sharing_guardian(ga.guardian_id, ga.dependent_id)
  ),
  checked AS (
    SELECT links.*,
      message_class IS NOT NULL AND becomuna_auth.class_message_relationship(
        message_class, me.id, links.person_id, links.authority_id) AS can_message
    FROM links, me
    WHERE links.person_id <> me.id
  ),
  grouped AS (
    SELECT kind, circle_id, label, person_id, relationship,
      string_agg(DISTINCT context, ', ') AS context,
      (array_agg(message_class ORDER BY message_class) FILTER (WHERE can_message))[1] AS message_class,
      (array_agg(shared) FILTER (WHERE shared IS NOT NULL))[1] AS shared
    FROM checked
    GROUP BY kind, circle_id, label, person_id, relationship
  )
  SELECT g.kind, g.circle_id, g.label, p.id, p.given_name, p.family_name, p.preferred_name,
    g.relationship, g.context, g.message_class, g.shared
  FROM grouped g JOIN persons p ON p.id = g.person_id AND p.status = 'active'
  ORDER BY CASE g.kind WHEN 'dependent' THEN 0 WHEN 'teaching' THEN 1 WHEN 'class' THEN 2 ELSE 3 END,
    g.label, g.circle_id,
    CASE WHEN g.relationship IN ('classmate', 'study_group_member', 'learner', 'guardian') THEN 1 ELSE 0 END,
    p.family_name, p.given_name, p.id, g.relationship
  LIMIT greatest(1, least(coalesce(p_limit, 500), 1000))
$$;

-- The sharing choices the actor makes: one row for each class they are
-- enrolled in and each class their children are enrolled in. can_decide is
-- true for an adult's own enrollment and for a guardian of a learner under
-- 18. shared_by names who shared, when shared.
CREATE FUNCTION becomuna_auth.my_contact_sharing()
RETURNS TABLE (
  class_id uuid,
  class_title text,
  subject_id uuid,
  given_name text,
  family_name text,
  preferred_name text,
  is_self boolean,
  can_decide boolean,
  shared boolean,
  shared_by text,
  decided_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH me AS (
    SELECT becomuna_auth.actor() AS id
  ),
  subjects AS (
    SELECT DISTINCT ON (ce.class_id, ce.person_id) ce.class_id, c.title, ce.person_id,
      ce.operation_id, ce.person_id = me.id AS is_self
    FROM class_enrollments ce JOIN classes c ON c.id = ce.class_id, me
    WHERE ce.state = 'active' AND ce.starts_at <= now()
      AND (ce.ends_at IS NULL OR ce.ends_at > now())
      AND c.state IN ('planned', 'active')
      AND (ce.person_id = me.id OR becomuna_auth.contact_sharing_guardian(me.id, ce.person_id))
    ORDER BY ce.class_id, ce.person_id, ce.id
  )
  SELECT s.class_id, s.title, p.id, p.given_name, p.family_name, p.preferred_name, s.is_self,
    CASE WHEN s.is_self THEN becomuna_auth.contact_sharing_adult(s.person_id, s.operation_id)
      ELSE NOT becomuna_auth.contact_sharing_adult(s.person_id, s.operation_id) END,
    shared.value IS NOT NULL,
    shared.value->>'name',
    CASE WHEN shared.value IS NOT NULL THEN (
      SELECT decision.recorded_at FROM entity_refs er
      JOIN consent_scopes cs ON cs.scope_id = er.id AND cs.purpose = 'contact_sharing'
      JOIN consents decision ON decision.consent_scope_id = cs.id
        AND decision.subject_id = s.person_id AND decision.is_current
      WHERE er.class_id = s.class_id
      ORDER BY decision.recorded_at DESC LIMIT 1) END
  FROM subjects s
  JOIN persons p ON p.id = s.person_id
  CROSS JOIN LATERAL (SELECT becomuna_auth.shared_contacts(s.class_id, s.person_id) AS value) shared
  ORDER BY s.is_self DESC, p.family_name, p.given_name, p.id, s.title, s.class_id
$$;

-- Shares or withdraws a learner's contact details with one class. An adult
-- learner decides for themselves; a guardian decides for a learner under 18
-- and shares the guardian's own email and phone. The learner can always
-- withdraw. Repeating the same choice changes nothing. Returns the choice.
CREATE FUNCTION becomuna_auth.set_contact_sharing(
  p_session uuid,
  p_digest text,
  p_class uuid,
  p_subject uuid,
  p_shared boolean
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  enrollment class_enrollments%ROWTYPE;
  is_self boolean;
  adult boolean;
  scope_id uuid;
  head consents%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_class IS NULL OR p_subject IS NULL OR p_shared IS NULL THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  is_self := p_subject = actor_id;
  SELECT ce.* INTO enrollment FROM class_enrollments ce
  WHERE ce.class_id = p_class AND ce.person_id = p_subject
  ORDER BY (ce.state = 'active' AND ce.starts_at <= now()
    AND (ce.ends_at IS NULL OR ce.ends_at > now())) DESC, ce.created_at DESC, ce.id
  LIMIT 1;
  IF enrollment.id IS NULL
    OR NOT (is_self OR becomuna_auth.contact_sharing_guardian(actor_id, p_subject)) THEN
    RAISE EXCEPTION 'contact sharing unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_workspace_operation(enrollment.operation_id);
  adult := becomuna_auth.contact_sharing_adult(p_subject, enrollment.operation_id);
  IF p_shared THEN
    IF NOT (enrollment.state = 'active' AND enrollment.starts_at <= now()
      AND (enrollment.ends_at IS NULL OR enrollment.ends_at > now())
      AND EXISTS (SELECT 1 FROM classes c WHERE c.id = p_class AND c.state IN ('planned', 'active'))) THEN
      RAISE EXCEPTION 'an active class enrollment is required' USING ERRCODE = 'check_violation';
    END IF;
    IF is_self AND NOT adult THEN
      RAISE EXCEPTION 'a guardian decides for a learner under 18' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT is_self AND adult THEN
      RAISE EXCEPTION 'an adult learner decides for themselves' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  scope_id := becomuna_auth.contact_sharing_scope(p_class, p_shared);
  IF scope_id IS NULL THEN
    RETURN false;
  END IF;
  PERFORM 1 FROM persons WHERE id = p_subject FOR UPDATE;
  SELECT * INTO head FROM consents
  WHERE subject_id = p_subject AND consent_scope_id = scope_id AND is_current
  FOR UPDATE;
  IF p_shared AND head.decision = 'granted' AND head.actor_id = actor_id THEN
    RETURN true;
  END IF;
  IF NOT p_shared THEN
    IF head.id IS NULL OR head.decision <> 'granted' THEN
      RETURN false;
    END IF;
    IF NOT is_self AND adult AND head.actor_id <> actor_id THEN
      RAISE EXCEPTION 'an adult learner decides for themselves' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF head.id IS NOT NULL THEN
    UPDATE consents SET is_current = false WHERE id = head.id;
  END IF;
  INSERT INTO consents (id, subject_id, actor_id, purpose, policy_revision, decision,
    recorded_at, is_current, consent_scope_id, supersedes_id)
  VALUES (gen_random_uuid(), p_subject, actor_id, 'contact_sharing', 'contact-sharing-1',
    CASE WHEN p_shared THEN 'granted' ELSE 'revoked' END, now(), true, scope_id, head.id);
  RETURN p_shared;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.contact_sharing_adult(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.contact_sharing_guardian(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.contact_sharing_scope(uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.shared_contacts(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_people(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_contact_sharing() FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_contact_sharing(uuid, text, uuid, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_people(integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_contact_sharing() TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_contact_sharing(uuid, text, uuid, uuid, boolean) TO becomuna_app;
