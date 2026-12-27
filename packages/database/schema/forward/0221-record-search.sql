-- One search for the records a person can already open (WS-PRODUCT-COHESION
-- cycle 5, product-owner directed, December 27: "start cycle 5 once cycle 4 is
-- live").
--
-- 1. It adds no access. Each kind repeats the rule of the page it opens, so a
--    result is never a record that page would refuse.
-- 2. Work records come from the one organization the person is working in,
--    because those pages open in that workspace. The person's own classes,
--    children and people are found from anywhere.
-- 3. Every word typed must begin a word of the name, so "sam ri" finds
--    "Sam Rivera".
-- 4. Nothing typed is stored.

CREATE FUNCTION becomuna_auth.search_name_matches(p_name text, p_words text[])
RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog, pg_temp AS $$
  SELECT coalesce(bool_and(' ' || translate(lower(p_name), '-_/,.()''’&:', '            ') LIKE
      '% ' || replace(replace(replace(word, '\', '\\'), '%', '\%'), '_', '\_') || '%'), false)
  FROM unnest(p_words) word
$$;

CREATE FUNCTION becomuna_auth.search_my_records(
  p_session uuid, p_digest text, p_organization uuid, p_query text, p_limit integer DEFAULT 5
) RETURNS TABLE (kind text, id uuid, organization_id uuid, title text, detail text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_words text[];
  v_each integer := greatest(1, least(coalesce(p_limit, 5), 10));
BEGIN
  IF p_query IS NULL OR length(btrim(p_query)) NOT BETWEEN 2 AND 80 OR p_query ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'search text is not valid' USING ERRCODE = 'check_violation';
  END IF;
  v_words := array_remove(string_to_array(
    translate(lower(p_query), '-_/,.()''’&:', '            '), ' '), '');
  IF cardinality(v_words) = 0 THEN RETURN; END IF;

  RETURN QUERY
  WITH children AS (
    SELECT DISTINCT p.id, coalesce(p.preferred_name, p.given_name) || ' ' || p.family_name AS name
    FROM guardian_authorities g JOIN persons p ON p.id = g.dependent_id
    WHERE g.guardian_id = v_actor AND p.status = 'active' AND g.revoked_at IS NULL
      AND g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now())
      AND becomuna_auth.search_name_matches(concat_ws(' ', p.given_name, p.preferred_name, p.family_name), v_words)
  ), directory AS (
    -- The people of the organization, as its People page lists them.
    SELECT ra.person_id FROM role_assignments ra
    WHERE becomuna_auth.actor_has_any_directory(p_organization)
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND ra.revoked_at IS NULL AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.actor_reads_scope(ra.scope_id)
    UNION
    SELECT e.person_id FROM becomuna_auth.enrolled_learners(p_organization) e
    WHERE becomuna_auth.actor_has_any_directory(p_organization) AND e.state = 'enrolled'
  ), found AS (
    SELECT 'child' AS kind, c.id, NULL::uuid AS organization_id, c.name AS title, NULL::text AS detail
    FROM children c
    UNION ALL
    SELECT 'person', p.id, p_organization,
      coalesce(p.preferred_name, p.given_name) || ' ' || p.family_name, NULL
    FROM directory d JOIN persons p ON p.id = d.person_id
    WHERE p.id <> v_actor
      AND becomuna_auth.search_name_matches(concat_ws(' ', p.given_name, p.preferred_name, p.family_name), v_words)
    UNION ALL
    -- Everyone else on the person's own People page.
    SELECT DISTINCT ON (m.person_id) 'contact', m.person_id, NULL::uuid,
      coalesce(m.preferred_name, m.given_name) || ' ' || m.family_name, m.circle_label
    FROM becomuna_auth.my_people(1000) m
    WHERE becomuna_auth.search_name_matches(concat_ws(' ', m.given_name, m.preferred_name, m.family_name), v_words)
      AND NOT EXISTS (SELECT 1 FROM directory d WHERE d.person_id = m.person_id)
      AND NOT EXISTS (SELECT 1 FROM children c WHERE c.id = m.person_id)
    UNION ALL
    SELECT 'class', c.id, o.operator_id, c.title, op.name
    FROM classes c
    JOIN deployments d ON d.id = c.deployment_id
    JOIN operations o ON o.id = d.operation_id
    JOIN organizations op ON op.id = o.operator_id
    WHERE becomuna_auth.search_name_matches(c.title, v_words)
      AND ((o.operator_id = p_organization AND (
          becomuna_auth.has_role_permission(o.id, d.id, NULL, 'read_catalog')
          OR becomuna_auth.has_role_permission(o.id, d.id, NULL, 'write_catalog')
          OR becomuna_auth.has_role_permission(o.id, d.id, NULL, 'write_enrollment')))
        OR EXISTS (SELECT 1 FROM class_enrollments ce
          WHERE ce.class_id = c.id AND ce.person_id = v_actor)
        OR EXISTS (SELECT 1 FROM class_staff_assignments a
          WHERE a.class_id = c.id AND a.person_id = v_actor
            AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now())))
    UNION ALL
    SELECT 'program', p.id, p.publisher_id, p.title, NULL
    FROM programs p
    WHERE p.publisher_id = p_organization
      AND becomuna_auth.search_name_matches(p.title, v_words)
      AND (becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization')
        OR becomuna_auth.actor_has_organization_permission(p_organization, 'write_catalog')
        OR becomuna_auth.actor_has_organization_permission(p_organization, 'read_catalog'))
      -- Tutoring and materials are sold alone and are not programs.
      AND NOT EXISTS (SELECT 1 FROM offerings mo JOIN offering_versions mv ON mv.offering_id = mo.id
        WHERE mo.program_id = p.id AND becomuna_auth.sold_alone(mv.id))
    UNION ALL
    SELECT 'site', s.id, s.owner_id, s.name, NULL
    FROM sites s JOIN entity_refs ref ON ref.site_id = s.id AND ref.kind = 'site'
    WHERE s.owner_id = p_organization
      AND becomuna_auth.search_name_matches(s.name, v_words)
      AND becomuna_auth.actor_covers(ref.id, 'manage_organization')
  ), ranked AS (
    SELECT f.*, row_number() OVER (PARTITION BY f.kind
      ORDER BY lower(f.title) <> lower(btrim(p_query)), lower(f.title), f.id) AS place
    FROM found f
  )
  SELECT r.kind, r.id, r.organization_id, r.title, r.detail
  FROM ranked r WHERE r.place <= v_each
  ORDER BY array_position(ARRAY['child', 'person', 'contact', 'class', 'program', 'site'], r.kind), r.place;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.search_name_matches(text,text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.search_my_records(uuid,text,uuid,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.search_my_records(uuid,text,uuid,text,integer) TO becomuna_app;
