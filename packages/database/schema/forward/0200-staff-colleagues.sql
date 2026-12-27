-- 0200: staff of one organization see each other in People.
--
-- Until now my_people held only classes, study groups and children, and an
-- organization's people needed read_directory. A teacher therefore could not
-- see the site leader or administrator they work for. my_people gains a fifth
-- circle, organization: the people who hold a current staff role in an
-- organization where the actor holds one. It returns names and roles only.
-- Learners, guardians and offered roles are not in it, and learners and
-- guardians do not receive it. No permission is granted: the directory, its
-- contact details and person records still need read_directory.

CREATE OR REPLACE FUNCTION becomuna_auth.my_people(p_limit integer DEFAULT 500)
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
  -- Everyone who holds a current staff role, and the organization it is in.
  staff_roles AS (
    SELECT ra.person_id, r.code, ra.scope_id
    FROM role_assignments ra JOIN roles r ON r.id = ra.role_id
    WHERE r.code IN ('organization_administrator', 'site_leader', 'registrar', 'teacher',
        'room_facilitator', 'partner_administrator')
      AND ra.revoked_at IS NULL AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
  ),
  workplaces AS MATERIALIZED (
    SELECT DISTINCT o.id, o.name
    FROM me JOIN staff_roles mine ON mine.person_id = me.id
    JOIN organizations o ON o.id = becomuna_auth.organization_of_ref(mine.scope_id)
    WHERE o.status IN ('draft', 'active')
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
    UNION ALL
    -- The staff of the organizations the actor is on the staff of.
    SELECT 'organization', w.id, w.name, s.person_id, s.code, NULL, NULL, NULL, NULL
    FROM staff_roles s JOIN workplaces w ON w.id = becomuna_auth.organization_of_ref(s.scope_id)
    WHERE EXISTS (SELECT 1 FROM workplaces)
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
  ORDER BY CASE g.kind WHEN 'dependent' THEN 0 WHEN 'teaching' THEN 1 WHEN 'class' THEN 2
      WHEN 'study_group' THEN 3 ELSE 4 END,
    g.label, g.circle_id,
    CASE WHEN g.relationship IN ('classmate', 'study_group_member', 'learner', 'guardian') THEN 1 ELSE 0 END,
    p.family_name, p.given_name, p.id, g.relationship
  LIMIT greatest(1, least(coalesce(p_limit, 500), 1000))
$$;
