-- Search also finds the work, applications, events, conversations, certificates
-- and invoices a person can already open.
--
-- 1. It still adds no access. Each kind repeats the rule of the page it opens
--    and starts from the person's own rows, or from the organization they are
--    working in, before any name is compared.
-- 2. Some of these pages are addressed by more than the record's id, for
--    example an assignment within its class. my_search_match_places gives those
--    parts, under the same rules.
-- 3. Messages are found by their subject and by who is in them, never by what
--    was written. Health, safeguarding, support and custody are not searched.
-- 4. The old kinds are found exactly as before.

-- A conversation the person may open now, by the rule that opens it.
CREATE FUNCTION becomuna_auth.may_open_conversation(p_session uuid, p_digest text, p_thread uuid)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.internal_thread_access(p_session, p_digest, p_thread);
  RETURN true;
EXCEPTION WHEN insufficient_privilege OR no_data_found OR too_many_rows THEN
  RETURN false;
END $$;

-- Assignments the person can open: published ones given to them in a class they
-- are in, and those of the classes they teach.
CREATE FUNCTION becomuna_auth.openable_assignments()
RETURNS TABLE (kind text, id uuid, title text, class_id uuid, class_title text, operation_id uuid, organization_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT DISTINCT 'assignment', a.id, a.title, c.id, c.title, ce.operation_id, NULL::uuid
  FROM enrollments e
  JOIN class_enrollments ce ON ce.enrollment_id = e.id AND ce.person_id = e.person_id
  JOIN assignment_recipients ar ON ar.class_enrollment_id = ce.id
  JOIN assignment_revisions rev ON rev.id = ar.assignment_revision_id
  JOIN assignments a ON a.id = rev.assignment_id AND a.class_id = ce.class_id
  JOIN classes c ON c.id = a.class_id
  WHERE e.person_id = becomuna_auth.actor()
    AND ce.state IN ('active', 'pending')
    AND ce.starts_at <= now() AND (ce.ends_at IS NULL OR ce.ends_at > now())
    AND rev.published_at <= now() AND a.state IN ('published', 'closed')
  UNION ALL
  SELECT DISTINCT 'class_assignment', a.id, a.title, c.id, c.title, d.operation_id, o.operator_id
  FROM class_staff_assignments s
  JOIN classes c ON c.id = s.class_id
  JOIN deployments d ON d.id = c.deployment_id
  JOIN operations o ON o.id = d.operation_id
  JOIN assignments a ON a.class_id = c.id
  WHERE s.person_id = becomuna_auth.actor() AND s.role IN ('teacher', 'instructor')
    AND s.valid_from <= now() AND (s.valid_to IS NULL OR s.valid_to > now())
    AND a.state <> 'withdrawn'
    AND becomuna_auth.in_selected_workspace(d.operation_id)
$$;

-- Applications the person can open: their own and those of children they may
-- enroll, and, for staff who review applications, the organization's.
CREATE FUNCTION becomuna_auth.openable_applications(p_organization uuid)
RETURNS TABLE (kind text, id uuid, person_id uuid, applicant text, deployment_id uuid, program text,
  operation_id uuid, organization_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH subjects AS (
    SELECT becomuna_auth.actor() AS id
    UNION SELECT g.dependent_id FROM guardian_authorities g WHERE g.guardian_id = becomuna_auth.actor()
  ), reviewed AS MATERIALIZED (
    SELECT o.id FROM operations o
    JOIN entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = o.id
    WHERE o.operator_id = p_organization AND o.status = 'active'
      AND becomuna_auth.in_selected_workspace(o.id)
      AND becomuna_auth.actor_covers(scope.id, 'write_enrollment')
  )
  -- A program's page shows the latest application of each person.
  SELECT * FROM (
    SELECT DISTINCT ON (a.deployment_id, a.person_id) 'my_application', a.id, a.person_id,
      p.given_name || ' ' || p.family_name, d.id, d.name, d.operation_id, NULL::uuid
    FROM subjects s
    JOIN applications a ON a.person_id = s.id
    JOIN persons p ON p.id = a.person_id
    JOIN deployments d ON d.id = a.deployment_id
    JOIN offering_versions v ON v.id = d.offering_version_id
    WHERE becomuna_auth.actor_is_self_or_enrollment_guardian(s.id)
      AND coalesce((v.configuration->>'creditEligible')::boolean, false)
    ORDER BY a.deployment_id, a.person_id, a.created_at DESC, a.id DESC
  ) mine
  UNION ALL
  SELECT 'application', a.id, a.person_id, p.given_name || ' ' || p.family_name, d.id, d.name,
    d.operation_id, p_organization
  FROM reviewed r
  JOIN deployments d ON d.operation_id = r.id
  JOIN applications a ON a.deployment_id = d.id
  JOIN persons p ON p.id = a.person_id
$$;

-- Certificates and badges, as the wallet and a child's records list them.
CREATE FUNCTION becomuna_auth.openable_credentials()
RETURNS TABLE (kind text, id uuid, person_id uuid, recipient text, title text, issuer text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT 'credential', c.issuance_id, c.person_id, NULL::text, c.title, c.issuer_name
  FROM becomuna_auth.my_source_backed_credentials(NULL, 101) c
  WHERE c.award_kind IS NOT NULL
  UNION ALL
  SELECT DISTINCT 'child_credential', c.issuance_id, c.person_id, p.given_name || ' ' || p.family_name,
    c.title, c.issuer_name
  FROM (SELECT DISTINCT g.dependent_id AS id FROM guardian_authorities g
    WHERE g.guardian_id = becomuna_auth.actor() AND g.revoked_at IS NULL
      AND g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now())) child
  JOIN persons p ON p.id = child.id
  CROSS JOIN LATERAL becomuna_auth.child_record_programs(child.id) held
  CROSS JOIN LATERAL becomuna_auth.my_source_backed_credentials(
    held.issuer_id, 101, NULL, NULL, child.id, held.operation_id) c
  WHERE held.credentials AND c.award_kind IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.search_my_records(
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
  ), managed AS MATERIALIZED (
    -- Calendars of the organization whose events the person manages.
    SELECT c.id, c.timezone FROM operations o JOIN calendars c ON c.operation_id = o.id AND c.owner_person_id IS NULL
    WHERE o.operator_id = p_organization AND o.status = 'active'
      AND becomuna_auth.in_selected_workspace(o.id)
      AND becomuna_auth.organization_event_authorized(o.id)
  ), organization_events AS (
    SELECT i.id, i.event_id, i.title, e.starts_at, m.timezone
    FROM managed m
    JOIN calendar_events e ON e.calendar_id = m.id AND e.kind = 'community_event' AND e.state <> 'cancelled'
    JOIN interest_events i ON i.event_id = e.id
    WHERE becomuna_auth.search_name_matches(i.title, v_words)
  ), conversations AS MATERIALIZED (
    -- Private messages the person is in, by subject or the other person.
    SELECT t.id, t.subject, named.name AS detail, c.id AS class_id
    FROM communication_participants own
    JOIN communication_threads t ON t.id = own.thread_id AND t.thread_kind = 'private'
    JOIN entity_refs scope ON scope.id = t.scope_id
    LEFT JOIN classes c ON c.id = scope.class_id
    CROSS JOIN LATERAL (SELECT becomuna_auth.thread_person_name(t.id, other.person_id) AS name
      FROM communication_participants other
      WHERE other.thread_id = t.id AND other.person_id <> v_actor LIMIT 1) named
    WHERE own.person_id = v_actor AND own.revoked_at IS NULL AND own.valid_from <= now()
      AND becomuna_auth.search_name_matches(concat_ws(' ', t.subject, named.name), v_words)
    UNION ALL
    -- Discussions of the classes the person teaches or learns in, by subject.
    SELECT t.id, t.subject, c.title, c.id
    FROM (
      SELECT s.class_id FROM class_staff_assignments s
      WHERE s.person_id = v_actor AND s.valid_from <= now() AND (s.valid_to IS NULL OR s.valid_to > now())
      UNION
      SELECT ce.class_id FROM enrollments e JOIN class_enrollments ce ON ce.enrollment_id = e.id
      WHERE e.person_id = v_actor AND ce.state = 'active'
    ) mine
    JOIN classes c ON c.id = mine.class_id
    JOIN entity_refs scope ON scope.class_id = c.id AND scope.kind = 'class'
    JOIN communication_threads t ON t.scope_id = scope.id
      AND t.thread_kind IN ('class_discussion', 'lesson_discussion')
    WHERE becomuna_auth.search_name_matches(t.subject, v_words)
  ), invoiced AS MATERIALIZED (
    SELECT i.id, i.payer_id, i.payer_person_id, issuer.name AS issuer, payer.name AS payer,
      coalesce(left(line.items, 200), 'Invoice') AS items
    FROM invoices i
    JOIN organizations issuer ON issuer.id = i.issuer_id
    LEFT JOIN organizations payer ON payer.id = i.payer_id
    CROSS JOIN LATERAL (SELECT string_agg(l.description, ', ' ORDER BY l.id) AS items
      FROM invoice_lines l WHERE l.invoice_id = i.id) line
    WHERE i.state <> 'draft'
      AND (i.payer_person_id = v_actor
        OR (p_organization IN (i.issuer_id, i.payer_id)
          AND EXISTS (SELECT 1 FROM operations o WHERE o.operator_id = p_organization
            AND becomuna_auth.has_role_permission(o.id, NULL, NULL, 'read_finance'))
          -- A person's invoice also needs a grant for that person, checked below.
          AND (i.payer_person_id IS NULL OR i.payer_person_id IN (
            SELECT g.subject_id FROM individual_access_grants g WHERE g.grantee_id = v_actor))))
      AND becomuna_auth.search_name_matches(concat_ws(' ', line.items, issuer.name, payer.name), v_words)
  ), found AS (
    SELECT 'child' AS kind, c.id, NULL::uuid AS organization_id, c.name AS title, NULL::text AS detail,
      NULL::timestamptz AS happens_at
    FROM children c
    UNION ALL
    SELECT 'person', p.id, p_organization,
      coalesce(p.preferred_name, p.given_name) || ' ' || p.family_name, NULL, NULL
    FROM directory d JOIN persons p ON p.id = d.person_id
    WHERE p.id <> v_actor
      AND becomuna_auth.search_name_matches(concat_ws(' ', p.given_name, p.preferred_name, p.family_name), v_words)
    UNION ALL
    -- Everyone else on the person's own People page.
    SELECT DISTINCT ON (m.person_id) 'contact', m.person_id, NULL::uuid,
      coalesce(m.preferred_name, m.given_name) || ' ' || m.family_name, m.circle_label, NULL::timestamptz
    FROM becomuna_auth.my_people(1000) m
    WHERE becomuna_auth.search_name_matches(concat_ws(' ', m.given_name, m.preferred_name, m.family_name), v_words)
      AND NOT EXISTS (SELECT 1 FROM directory d WHERE d.person_id = m.person_id)
      AND NOT EXISTS (SELECT 1 FROM children c WHERE c.id = m.person_id)
    UNION ALL
    SELECT 'class', c.id, o.operator_id, c.title, op.name, NULL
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
    SELECT a.kind, a.id, a.organization_id, a.title, a.class_title, NULL
    FROM becomuna_auth.openable_assignments() a
    WHERE becomuna_auth.search_name_matches(a.title, v_words)
    UNION ALL
    SELECT 'program', p.id, p.publisher_id, p.title, NULL, NULL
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
    SELECT 'site', s.id, s.owner_id, s.name, NULL, NULL
    FROM sites s JOIN entity_refs ref ON ref.site_id = s.id AND ref.kind = 'site'
    WHERE s.owner_id = p_organization
      AND becomuna_auth.search_name_matches(s.name, v_words)
      AND becomuna_auth.actor_covers(ref.id, 'manage_organization')
    UNION ALL
    SELECT a.kind, a.id, a.organization_id, a.applicant, a.program, NULL
    FROM becomuna_auth.openable_applications(p_organization) a
    WHERE becomuna_auth.search_name_matches(concat_ws(' ', a.applicant, a.program), v_words)
    UNION ALL
    SELECT 'event', e.id, p_organization, e.title,
      to_char(e.starts_at AT TIME ZONE e.timezone, 'FMMonth FMDD, YYYY'), e.starts_at
    FROM organization_events e
    UNION ALL
    -- What the calendar entry page opens: the person's own appointments, those
    -- they are invited to, and published events they are invited or going to.
    SELECT 'personal_event', e.id, NULL::uuid, e.title,
      to_char(e.starts_at AT TIME ZONE c.timezone, 'FMMonth FMDD, YYYY'), e.starts_at
    FROM (SELECT DISTINCT cp.event_id FROM calendar_participants cp WHERE cp.person_id = v_actor) own
    JOIN calendar_events e ON e.id = own.event_id AND e.state <> 'cancelled'
    JOIN calendars c ON c.id = e.calendar_id
    WHERE becomuna_auth.search_name_matches(e.title, v_words)
      AND EXISTS (SELECT 1 FROM becomuna_auth.my_calendar_event(e.id))
      AND NOT EXISTS (SELECT 1 FROM organization_events o WHERE o.event_id = e.id)
    UNION ALL
    SELECT 'conversation', t.id, NULL::uuid, t.subject, t.detail, NULL
    FROM conversations t LEFT JOIN classes c ON c.id = t.class_id LEFT JOIN deployments d ON d.id = c.deployment_id
    WHERE (c.id IS NULL OR becomuna_auth.in_selected_workspace(d.operation_id))
      AND becomuna_auth.may_open_conversation(p_session, p_digest, t.id)
    UNION ALL
    SELECT a.kind, a.id, NULL::uuid, a.title, concat_ws(' · ', a.recipient, a.issuer), NULL
    FROM becomuna_auth.openable_credentials() a
    WHERE becomuna_auth.search_name_matches(concat_ws(' ', a.title, a.recipient, a.issuer), v_words)
    UNION ALL
    SELECT 'purchase', i.id, NULL::uuid, i.items, i.issuer, NULL
    FROM invoiced i WHERE i.payer_person_id = v_actor
    UNION ALL
    SELECT 'invoice', i.id, p_organization, i.items, coalesce(i.payer, i.issuer), NULL
    FROM invoiced i
    WHERE i.payer_id IS NOT NULL
      OR (i.payer_person_id <> v_actor AND becomuna_auth.can_read_invoice(i.id))
  ), ranked AS (
    -- Records with the same name are listed nearest in time first.
    SELECT f.*, row_number() OVER (PARTITION BY f.kind
      ORDER BY lower(f.title) <> lower(btrim(p_query)), lower(f.title),
        abs(extract(epoch FROM f.happens_at - now())), f.id) AS place
    FROM found f
  )
  SELECT r.kind, r.id, r.organization_id, r.title, r.detail
  FROM ranked r WHERE r.place <= v_each
  ORDER BY array_position(ARRAY['child', 'person', 'contact', 'class', 'assignment', 'class_assignment',
    'program', 'site', 'application', 'my_application', 'event', 'personal_event', 'conversation',
    'credential', 'child_credential', 'purchase', 'invoice'], r.kind), r.place;
END $$;

-- Where matches are, when the record's id alone does not address its page.
CREATE FUNCTION becomuna_auth.my_search_match_places(
  p_session uuid, p_digest text, p_organization uuid, p_ids uuid[]
) RETURNS TABLE (kind text, id uuid, class_id uuid, operation_id uuid, deployment_id uuid, person_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  IF cardinality(p_ids) > 200 THEN
    RAISE EXCEPTION 'too many matches' USING ERRCODE = 'check_violation';
  END IF;
  RETURN QUERY
  SELECT a.kind, a.id, a.class_id, a.operation_id, NULL::uuid, NULL::uuid
  FROM becomuna_auth.openable_assignments() a WHERE a.id = ANY(p_ids)
  UNION ALL
  SELECT a.kind, a.id, NULL, a.operation_id, a.deployment_id, a.person_id
  FROM becomuna_auth.openable_applications(p_organization) a WHERE a.id = ANY(p_ids)
  UNION ALL
  SELECT c.kind, c.id, NULL, NULL, NULL, c.person_id
  FROM becomuna_auth.openable_credentials() c WHERE c.id = ANY(p_ids);
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.may_open_conversation(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.openable_assignments() FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.openable_applications(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.openable_credentials() FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.search_my_records(uuid,text,uuid,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.search_my_records(uuid,text,uuid,text,integer) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.my_search_match_places(uuid,text,uuid,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_search_match_places(uuid,text,uuid,uuid[]) TO becomuna_app;
