-- Two follow-ups. Searching people takes a whole name, first name or last name
-- first. A teenager corrects the parent's email they gave at sign-up.

-- A name starts with what was typed: first, last or preferred name, or a whole
-- name in either order.
CREATE FUNCTION becomuna_auth.person_name_starts(p_given text, p_family text, p_preferred text, p_search text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM unnest(ARRAY[p_given, p_family, p_preferred, p_given || ' ' || p_family,
      p_preferred || ' ' || p_family, p_family || ' ' || p_given, p_family || ', ' || p_given]) name
     WHERE name ILIKE regexp_replace(btrim(p_search), '\s+', ' ', 'g') || '%')
$$;
REVOKE ALL ON FUNCTION becomuna_auth.person_name_starts(text, text, text, text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.list_people(
  p_organization uuid,
  p_limit integer,
  p_after uuid,
  p_role text DEFAULT NULL,
  p_name text DEFAULT NULL
) RETURNS TABLE (
  assignment_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  role_code text,
  scope_kind text,
  scope_id uuid,
  valid_from timestamptz,
  valid_to timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT ra.id, person.id, person.given_name, person.family_name, role_row.code,
         scope.kind,
         COALESCE(scope.organization_id, scope.operation_id, scope.site_id, scope.network_id, scope.class_id),
         ra.valid_from, ra.valid_to
  FROM role_assignments ra
  JOIN persons person ON person.id = ra.person_id
  JOIN roles role_row ON role_row.id = ra.role_id
  JOIN entity_refs scope ON scope.id = ra.scope_id
  WHERE becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
    AND becomuna_auth.actor_reads_scope(ra.scope_id)
    AND ra.revoked_at IS NULL
    AND ra.valid_from <= now()
    AND (ra.valid_to IS NULL OR ra.valid_to > now())
    AND (p_role IS NULL OR role_row.code = p_role)
    AND (
      p_name IS NULL
      OR becomuna_auth.person_name_starts(person.given_name, person.family_name, person.preferred_name, p_name)
    )
    AND (p_after IS NULL OR ra.id > p_after)
  ORDER BY ra.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.organization_person_directory(p_organization uuid, p_limit integer, p_after uuid, p_role text DEFAULT NULL::text, p_name text DEFAULT NULL::text, p_site uuid DEFAULT NULL::uuid, p_state text DEFAULT NULL::text)
 RETURNS TABLE(person_id uuid, given_name text, family_name text, preferred_name text, roles jsonb, enrollment_state text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  after_family text;
  after_given text;
  search text := NULLIF(btrim(p_name), '');
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  IF p_state IS NOT NULL AND p_state NOT IN ('active', 'pending', 'former') THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF p_after IS NOT NULL THEN
    SELECT lower(person.family_name), lower(person.given_name)
      INTO after_family, after_given
    FROM persons person WHERE person.id = p_after;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN QUERY
  WITH visible AS (
    SELECT ra.person_id, ra.id AS assignment_id, role_row.code AS role_code,
           scope.kind AS scope_kind,
           COALESCE(scope.organization_id, scope.operation_id, scope.site_id,
                    scope.network_id, scope.class_id) AS scope_id,
           CASE WHEN ra.valid_from = 'infinity'::timestamptz THEN 'pending'
                WHEN ra.valid_from <= now() THEN 'active'
                ELSE 'scheduled' END AS state,
           ra.scope_id AS scope_ref,
           becomuna_auth.actor_covers(ra.scope_id, 'manage_organization') AS managed
    FROM role_assignments ra
    JOIN roles role_row ON role_row.id = ra.role_id
    JOIN entity_refs scope ON scope.id = ra.scope_id
    WHERE becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.actor_reads_scope(ra.scope_id)
  ), learners AS MATERIALIZED (
    SELECT enrolled.person_id, enrolled.operation_id, enrolled.state
    FROM becomuna_auth.enrolled_learners(p_organization) enrolled
  ), matched AS (
    SELECT person.id, person.given_name, person.family_name, person.preferred_name
    FROM persons person
    WHERE (EXISTS (
        SELECT 1 FROM visible v
        WHERE v.person_id = person.id
          AND (p_role IS NULL OR v.role_code = p_role)
          AND (p_state IS NULL OR v.state = p_state)
          AND (
            p_site IS NULL
            OR (v.scope_kind = 'site' AND v.scope_id = p_site)
            OR (v.scope_kind = 'operation' AND EXISTS (
              SELECT 1 FROM operation_sites link
              WHERE link.operation_id = v.scope_id AND link.site_id = p_site
                AND link.valid_to IS NULL
            ))
          )
      ) OR EXISTS (
        -- A former learner is listed only when asked for, and only if nothing
        -- else makes them part of the organization now.
        SELECT 1 FROM learners l
        WHERE l.person_id = person.id
          AND (p_role IS NULL OR p_role = 'learner')
          AND CASE WHEN p_state = 'former' THEN
                NOT EXISTS (SELECT 1 FROM learners other
                  WHERE other.person_id = person.id AND other.state = 'enrolled')
                AND NOT EXISTS (SELECT 1 FROM visible v WHERE v.person_id = person.id)
              ELSE l.state = 'enrolled' AND p_state IS DISTINCT FROM 'pending' END
          AND (p_site IS NULL OR EXISTS (
            SELECT 1 FROM operation_sites link
            WHERE link.operation_id = l.operation_id AND link.site_id = p_site
              AND link.valid_to IS NULL
          ))
      ))
      AND (
        search IS NULL
        OR becomuna_auth.person_name_starts(person.given_name, person.family_name, person.preferred_name, search)
        OR EXISTS (
          SELECT 1 FROM person_operation_profiles pop
          JOIN operations op ON op.id = pop.operation_id
          WHERE pop.person_id = person.id AND op.operator_id = p_organization
            AND lower(pop.local_identifier) = lower(search)
            AND becomuna_auth.person_record_reads(pop.operation_id, NULL)
        )
        OR (position('@' IN search) > 0 AND EXISTS (
          SELECT 1 FROM person_contacts contact
          WHERE contact.person_id = person.id AND contact.kind = 'email'
            AND lower(contact.value) = lower(search)
            AND EXISTS (SELECT 1 FROM visible v WHERE v.person_id = person.id AND v.managed)
        ))
      )
      AND (
        p_after IS NULL
        OR (lower(person.family_name), lower(person.given_name), person.id)
           > (after_family, after_given, p_after)
      )
    ORDER BY lower(person.family_name), lower(person.given_name), person.id
    LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
  )
  SELECT matched.id, matched.given_name, matched.family_name, matched.preferred_name,
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
             'assignmentId', v.assignment_id,
             'roleCode', v.role_code,
             'scopeKind', v.scope_kind,
             'scopeId', v.scope_id,
             'state', v.state
           ) ORDER BY v.state, v.role_code, v.assignment_id)
           FROM visible v WHERE v.person_id = matched.id
         ), '[]'::jsonb),
         -- 'enrolled' sorts before 'former', so one current enrollment wins.
         (SELECT min(l.state) FROM learners l WHERE l.person_id = matched.id)
  FROM matched
  ORDER BY lower(matched.family_name), lower(matched.given_name), matched.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.organization_people_view(p_organization uuid, p_limit integer, p_after uuid, p_role text DEFAULT NULL::text, p_name text DEFAULT NULL::text, p_site uuid DEFAULT NULL::uuid, p_state text DEFAULT NULL::text, p_tag uuid DEFAULT NULL::uuid, p_list uuid DEFAULT NULL::uuid, p_favorites boolean DEFAULT false)
 RETURNS TABLE(person_id uuid, given_name text, family_name text, preferred_name text, roles jsonb, tags jsonb, favorite boolean, enrollment_state text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  reader uuid := becomuna_auth.actor();
  after_family text;
  after_given text;
  search text := NULLIF(btrim(p_name), '');
  only_favorites boolean := coalesce(p_favorites, false);
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  IF p_state IS NOT NULL AND p_state NOT IN ('active', 'pending', 'former') THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF p_tag IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM tags t WHERE t.id = p_tag AND t.owner_id = p_organization
      AND becomuna_auth.actor_sees_tag_audience(p_organization, t.audience)
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_list IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM person_lists l WHERE l.id = p_list AND l.organization_id = p_organization
      AND l.owner_person_id = reader AND l.archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'list unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_after IS NOT NULL THEN
    SELECT lower(person.family_name), lower(person.given_name)
      INTO after_family, after_given
    FROM persons person WHERE person.id = p_after;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN QUERY
  WITH visible AS (
    SELECT ra.person_id, ra.id AS assignment_id, role_row.code AS role_code,
           scope.kind AS scope_kind,
           COALESCE(scope.organization_id, scope.operation_id, scope.site_id,
                    scope.network_id, scope.class_id) AS scope_id,
           CASE WHEN ra.valid_from = 'infinity'::timestamptz THEN 'pending'
                WHEN ra.valid_from <= now() THEN 'active'
                ELSE 'scheduled' END AS state,
           becomuna_auth.actor_covers(ra.scope_id, 'manage_organization') AS managed
    FROM role_assignments ra
    JOIN roles role_row ON role_row.id = ra.role_id
    JOIN entity_refs scope ON scope.id = ra.scope_id
    WHERE becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.actor_reads_scope(ra.scope_id)
  ), learners AS MATERIALIZED (
    SELECT enrolled.person_id, enrolled.operation_id, enrolled.state
    FROM becomuna_auth.enrolled_learners(p_organization) enrolled
  ), matched AS (
    SELECT person.id, person.given_name, person.family_name, person.preferred_name
    FROM persons person
    WHERE (EXISTS (
        SELECT 1 FROM visible v
        WHERE v.person_id = person.id
          AND (p_role IS NULL OR v.role_code = p_role)
          AND (p_state IS NULL OR v.state = p_state)
          AND (
            p_site IS NULL
            OR (v.scope_kind = 'site' AND v.scope_id = p_site)
            OR (v.scope_kind = 'operation' AND EXISTS (
              SELECT 1 FROM operation_sites link
              WHERE link.operation_id = v.scope_id AND link.site_id = p_site
                AND link.valid_to IS NULL
            ))
          )
      ) OR EXISTS (
        -- A former learner is listed only when asked for, and only if nothing
        -- else makes them part of the organization now.
        SELECT 1 FROM learners l
        WHERE l.person_id = person.id
          AND (p_role IS NULL OR p_role = 'learner')
          AND CASE WHEN p_state = 'former' THEN
                NOT EXISTS (SELECT 1 FROM learners other
                  WHERE other.person_id = person.id AND other.state = 'enrolled')
                AND NOT EXISTS (SELECT 1 FROM visible v WHERE v.person_id = person.id)
              ELSE l.state = 'enrolled' AND p_state IS DISTINCT FROM 'pending' END
          AND (p_site IS NULL OR EXISTS (
            SELECT 1 FROM operation_sites link
            WHERE link.operation_id = l.operation_id AND link.site_id = p_site
              AND link.valid_to IS NULL
          ))
      ))
      AND (p_tag IS NULL OR EXISTS (
        SELECT 1 FROM person_tags pt WHERE pt.tag_id = p_tag AND pt.person_id = person.id))
      AND (p_list IS NULL OR EXISTS (
        SELECT 1 FROM person_list_members m WHERE m.list_id = p_list AND m.person_id = person.id))
      AND (NOT only_favorites OR EXISTS (
        SELECT 1 FROM person_favorites f
        WHERE f.organization_id = p_organization AND f.owner_person_id = reader
          AND f.person_id = person.id))
      AND (
        search IS NULL
        OR becomuna_auth.person_name_starts(person.given_name, person.family_name, person.preferred_name, search)
        OR EXISTS (
          SELECT 1 FROM person_operation_profiles pop
          JOIN operations op ON op.id = pop.operation_id
          WHERE pop.person_id = person.id AND op.operator_id = p_organization
            AND lower(pop.local_identifier) = lower(search)
            AND becomuna_auth.person_record_reads(pop.operation_id, NULL)
        )
        OR (position('@' IN search) > 0 AND EXISTS (
          SELECT 1 FROM person_contacts contact
          WHERE contact.person_id = person.id AND contact.kind = 'email'
            AND lower(contact.value) = lower(search)
            AND EXISTS (SELECT 1 FROM visible v WHERE v.person_id = person.id AND v.managed)
        ))
      )
      AND (
        p_after IS NULL
        OR (lower(person.family_name), lower(person.given_name), person.id)
           > (after_family, after_given, p_after)
      )
    ORDER BY lower(person.family_name), lower(person.given_name), person.id
    LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
  )
  SELECT matched.id, matched.given_name, matched.family_name, matched.preferred_name,
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
             'assignmentId', v.assignment_id,
             'roleCode', v.role_code,
             'scopeKind', v.scope_kind,
             'scopeId', v.scope_id,
             'state', v.state
           ) ORDER BY v.state, v.role_code, v.assignment_id)
           FROM visible v WHERE v.person_id = matched.id
         ), '[]'::jsonb),
         becomuna_auth.person_visible_tags(p_organization, matched.id),
         EXISTS (
           SELECT 1 FROM person_favorites f
           WHERE f.organization_id = p_organization AND f.owner_person_id = reader
             AND f.person_id = matched.id
         ),
         -- 'enrolled' sorts before 'former', so one current enrollment wins.
         (SELECT min(l.state) FROM learners l WHERE l.person_id = matched.id)
  FROM matched
  ORDER BY lower(matched.family_name), lower(matched.given_name), matched.id;
END $$;

-- The parent's email a teenager gave, while that parent has not agreed.
CREATE FUNCTION becomuna_auth.my_parent_request()
RETURNS TABLE(request_id uuid, guardian_email text, declined boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT r.id, r.guardian_email, r.decision IS NOT NULL FROM guardian_requests r
   WHERE r.dependent_id = becomuna_auth.actor() AND r.decision IS DISTINCT FROM 'approved'
     AND becomuna_auth.declared_minor(r.dependent_id)
   ORDER BY r.created_at DESC, r.id LIMIT 1
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_parent_request() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_parent_request() TO becomuna_app;

-- Sends the request to another address. The earlier one can no longer answer.
-- Returns the first name to put in the email, or nothing when nothing changed.
CREATE FUNCTION becomuna_auth.change_parent_email(p_session uuid, p_digest text, p_email text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  wanted text := lower(btrim(p_email));
  asked guardian_requests%ROWTYPE;
BEGIN
  SELECT r.* INTO asked FROM guardian_requests r
   WHERE r.id = (SELECT m.request_id FROM becomuna_auth.my_parent_request() m) FOR UPDATE;
  IF NOT FOUND OR asked.dependent_id <> actor_id OR asked.decision = 'approved' THEN
    RAISE EXCEPTION 'guardian request has ended' USING ERRCODE = 'check_violation';
  END IF;
  IF wanted IS NULL OR wanted !~ '^[^[:space:]@]+@[^[:space:]@]+$' OR length(wanted) > 254
     OR EXISTS (SELECT 1 FROM person_contacts c WHERE c.person_id = actor_id AND c.kind = 'email' AND lower(c.value) = wanted)
     OR EXISTS (SELECT 1 FROM account_person_grants g JOIN native_access_credentials c ON c.account_id = g.account_id
                 WHERE g.person_id = actor_id AND g.grant_kind = 'self' AND lower(c.email) = wanted) THEN
    RAISE EXCEPTION 'parent email is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF asked.guardian_email = wanted AND asked.decision IS NULL AND asked.expires_at > now() THEN RETURN NULL; END IF;
  UPDATE guardian_requests SET guardian_email = wanted, decision = NULL, decided_at = NULL, decided_by = NULL,
         expires_at = clock_timestamp() + interval '1 year' WHERE id = asked.id;
  RETURN asked.given_name;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.change_parent_email(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.change_parent_email(uuid, text, text) TO becomuna_app;
