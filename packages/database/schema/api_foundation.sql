-- Narrow API foundation commands and projections.
-- Security definer, fixed search_path, executable only by becomuna_app.
-- These functions establish a verified session from an issuer/subject binding and
-- expose scoped reads. They do not grant table writes to the application role.

CREATE OR REPLACE FUNCTION becomuna_auth.open_oidc_session(
  p_issuer text,
  p_subject text,
  p_token_digest text,
  p_expires_at timestamptz,
  p_session uuid,
  p_context uuid
) RETURNS TABLE (
  session_id uuid,
  account_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  grant_id uuid,
  expires_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  ident auth_identities%ROWTYPE;
  acct accounts%ROWTYPE;
  grant_row account_person_grants%ROWTYPE;
  person_row persons%ROWTYPE;
  existing auth_sessions%ROWTYPE;
  opened_at timestamptz;
BEGIN
  IF p_issuer IS NULL OR btrim(p_issuer) = '' OR p_subject IS NULL OR btrim(p_subject) = ''
     OR p_token_digest IS NULL OR length(p_token_digest) < 32
     OR p_session IS NULL OR p_context IS NULL THEN
    RAISE EXCEPTION 'session request invalid' USING ERRCODE = 'check_violation';
  END IF;
  opened_at := clock_timestamp();
  IF p_expires_at IS NULL OR p_expires_at <= opened_at THEN
    RAISE EXCEPTION 'session expiry invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO ident FROM auth_identities WHERE issuer = p_issuer AND subject = p_subject;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'identity not bound' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO acct FROM accounts WHERE id = ident.account_id;
  IF acct.status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'account disabled' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO grant_row FROM account_person_grants g
   WHERE g.account_id = acct.id AND g.grant_kind = 'self' AND g.revoked_at IS NULL
     AND g.valid_from <= opened_at AND (g.valid_to IS NULL OR g.valid_to > opened_at);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'actor grant invalid' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO person_row FROM persons WHERE id = grant_row.person_id AND status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'account disabled' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM auth_sessions WHERE token_digest = p_token_digest;
  IF FOUND THEN
    IF existing.account_id <> acct.id OR existing.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'session credential conflict' USING ERRCODE = 'unique_violation';
    END IF;
    session_id := existing.id;
    account_id := existing.account_id;
    person_id := existing.actor_person_id;
    given_name := person_row.given_name;
    family_name := person_row.family_name;
    grant_id := existing.self_grant_id;
    expires_at := existing.expires_at;
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO auth_sessions(
    id, account_id, token_digest, expires_at, actor_person_id, self_grant_id,
    authenticated_at, last_activity_at, authentication_method
  ) VALUES (
    p_session, acct.id, p_token_digest, p_expires_at, person_row.id, grant_row.id,
    opened_at, opened_at, 'oidc'
  );
  INSERT INTO auth_session_contexts(
    id, session_id, account_id, represented_person_id, representation_grant_id,
    mode, grant_kind, valid_from
  ) VALUES (
    p_context, p_session, acct.id, person_row.id, grant_row.id, 'self', 'self', opened_at
  );
  session_id := p_session;
  account_id := acct.id;
  person_id := person_row.id;
  given_name := person_row.given_name;
  family_name := person_row.family_name;
  grant_id := grant_row.id;
  expires_at := p_expires_at;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.resolve_session(p_digest text)
RETURNS TABLE (
  session_id uuid,
  account_id uuid,
  actor_person_id uuid,
  represented_person_id uuid,
  grant_id uuid,
  grant_kind text,
  purpose text,
  given_name text,
  family_name text,
  represented_given_name text,
  represented_family_name text,
  expires_at timestamptz,
  authentication_method text,
  allowed boolean,
  code text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  sess auth_sessions%ROWTYPE;
  decision record;
  ctx auth_session_contexts%ROWTYPE;
BEGIN
  IF p_digest IS NULL OR length(p_digest) < 32 THEN
    RETURN;
  END IF;
  SELECT * INTO sess FROM auth_sessions WHERE token_digest = p_digest;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  SELECT * INTO decision FROM session_status(sess.id, clock_timestamp());
  SELECT * INTO ctx FROM auth_session_contexts c
   WHERE c.session_id = sess.id AND c.ended_at IS NULL
   ORDER BY c.valid_from DESC LIMIT 1;
  session_id := sess.id;
  account_id := sess.account_id;
  actor_person_id := sess.actor_person_id;
  represented_person_id := decision.represented_person_id;
  grant_id := ctx.representation_grant_id;
  grant_kind := ctx.grant_kind;
  purpose := ctx.reason;
  expires_at := sess.expires_at;
  authentication_method := sess.authentication_method;
  allowed := decision.allowed;
  code := decision.code;
  SELECT p.given_name, p.family_name INTO given_name, family_name
    FROM persons p WHERE p.id = sess.actor_person_id;
  SELECT p.given_name, p.family_name INTO represented_given_name, represented_family_name
    FROM persons p WHERE p.id = decision.represented_person_id;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_contexts(p_session uuid, p_digest text)
RETURNS TABLE (
  grant_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  grant_kind text,
  purpose text,
  valid_to timestamptz,
  selected boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE sess auth_sessions%ROWTYPE;
BEGIN
  SELECT * INTO sess FROM auth_sessions WHERE id = p_session AND token_digest = p_digest;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid command session' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT g.id, g.person_id, p.given_name, p.family_name, g.grant_kind, g.purpose, g.valid_to,
         EXISTS (
           SELECT 1 FROM auth_session_contexts c
            WHERE c.session_id = sess.id AND c.ended_at IS NULL AND c.representation_grant_id = g.id
         )
  FROM account_person_grants g
  JOIN persons p ON p.id = g.person_id
  WHERE g.account_id = sess.account_id
    AND g.revoked_at IS NULL
    AND g.valid_from <= clock_timestamp()
    AND (g.valid_to IS NULL OR g.valid_to > clock_timestamp())
  ORDER BY g.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.select_context(
  p_session uuid,
  p_digest text,
  p_grant uuid,
  p_new_digest text,
  p_context uuid
) RETURNS TABLE (
  session_id uuid,
  represented_person_id uuid,
  grant_id uuid,
  grant_kind text,
  purpose text,
  given_name text,
  family_name text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  sess auth_sessions%ROWTYPE;
  grant_row account_person_grants%ROWTYPE;
  decision record;
  opened_at timestamptz;
  mode_value text;
BEGIN
  IF p_new_digest IS NULL OR length(p_new_digest) < 32 OR p_context IS NULL THEN
    RAISE EXCEPTION 'session request invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO sess FROM auth_sessions WHERE id = p_session AND token_digest = p_digest FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid command session' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO decision FROM session_status(sess.id, clock_timestamp());
  IF decision.allowed IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'invalid command session' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO grant_row FROM account_person_grants g
   WHERE g.id = p_grant AND g.account_id = sess.account_id AND g.revoked_at IS NULL
     AND g.valid_from <= clock_timestamp() AND (g.valid_to IS NULL OR g.valid_to > clock_timestamp());
  IF NOT FOUND THEN
    RAISE EXCEPTION 'context not found' USING ERRCODE = 'no_data_found';
  END IF;
  opened_at := clock_timestamp();
  UPDATE auth_session_contexts AS open_context
     SET ended_at = opened_at
   WHERE open_context.session_id = sess.id AND open_context.ended_at IS NULL;
  IF grant_row.grant_kind = 'delegated_representation' THEN
    mode_value := 'delegated';
  ELSE
    mode_value := 'self';
  END IF;
  INSERT INTO auth_session_contexts(
    id, session_id, account_id, represented_person_id, representation_grant_id,
    mode, grant_kind, reason, valid_from, valid_to
  ) VALUES (
    p_context, sess.id, sess.account_id, grant_row.person_id, grant_row.id,
    mode_value, grant_row.grant_kind,
    CASE WHEN mode_value = 'delegated' THEN grant_row.purpose ELSE NULL END,
    opened_at,
    CASE WHEN mode_value = 'delegated' THEN grant_row.valid_to ELSE NULL END
  );
  UPDATE auth_sessions SET token_digest = p_new_digest, last_activity_at = opened_at WHERE id = sess.id;
  session_id := sess.id;
  represented_person_id := grant_row.person_id;
  grant_id := grant_row.id;
  grant_kind := grant_row.grant_kind;
  purpose := grant_row.purpose;
  SELECT p.given_name, p.family_name INTO given_name, family_name
    FROM persons p WHERE p.id = grant_row.person_id;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.revoke_session(p_session uuid, p_digest text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE sess auth_sessions%ROWTYPE;
BEGIN
  SELECT * INTO sess FROM auth_sessions WHERE id = p_session AND token_digest = p_digest FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid command session' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF sess.revoked_at IS NULL THEN
    UPDATE auth_sessions SET revoked_at = clock_timestamp() WHERE id = sess.id;
  END IF;
  RETURN sess.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.actor_organizations()
RETURNS TABLE (organization_id uuid, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT DISTINCT org.id, org.name
  FROM role_assignments ra
  JOIN entity_refs s ON s.id = ra.scope_id
  LEFT JOIN operations op_direct ON op_direct.id = s.operation_id
  LEFT JOIN classes c ON c.id = s.class_id
  LEFT JOIN deployments d ON d.id = COALESCE(s.deployment_id, c.deployment_id)
  LEFT JOIN operations op_dep ON op_dep.id = d.operation_id
  JOIN organizations org ON org.id = COALESCE(s.organization_id, op_direct.operator_id, op_dep.operator_id)
  WHERE ra.person_id = becomuna_auth.actor()
    AND ra.revoked_at IS NULL
    AND ra.valid_from <= now()
    AND (ra.valid_to IS NULL OR ra.valid_to > now())
  ORDER BY org.name, org.id
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.class_access(p_class uuid)
RETURNS TABLE (
  class_id uuid,
  title text,
  state text,
  delivery_mode text,
  as_teacher boolean,
  as_learner boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT c.id, c.title, c.state, c.delivery_mode,
    EXISTS (
      SELECT 1 FROM class_staff_assignments a
      WHERE a.class_id = c.id AND a.person_id = becomuna_auth.actor()
        AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now())
    ),
    EXISTS (
      SELECT 1 FROM class_enrollments ce
      WHERE ce.class_id = c.id AND ce.person_id = becomuna_auth.actor()
        AND ce.state IN ('active', 'pending')
        AND ce.starts_at <= now() AND (ce.ends_at IS NULL OR ce.ends_at > now())
    )
  FROM classes c
  WHERE c.id = p_class
    AND (
      EXISTS (
        SELECT 1 FROM class_staff_assignments a
        WHERE a.class_id = c.id AND a.person_id = becomuna_auth.actor()
          AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now())
      )
      OR EXISTS (
        SELECT 1 FROM class_enrollments ce
        WHERE ce.class_id = c.id AND ce.person_id = becomuna_auth.actor()
          AND ce.state IN ('active', 'pending')
          AND ce.starts_at <= now() AND (ce.ends_at IS NULL OR ce.ends_at > now())
      )
    )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.class_schedule_upcoming(
  p_class uuid,
  p_limit integer DEFAULT 4
) RETURNS TABLE (
  session_id uuid,
  state text,
  delivery_mode text,
  event_title text,
  scheduled_start timestamptz,
  scheduled_end timestamptz,
  actual_start timestamptz,
  actual_end timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT s.id, s.state, s.delivery_mode, e.title, e.starts_at, e.ends_at, s.actual_start, s.actual_end
  FROM class_sessions s
  LEFT JOIN calendar_events e ON e.id = s.event_id
  WHERE s.class_id = p_class
    AND (e.starts_at IS NULL OR e.starts_at >= now())
    AND (
      EXISTS (
        SELECT 1 FROM class_enrollments ce
        WHERE ce.class_id = p_class AND ce.person_id = becomuna_auth.actor()
          AND ce.state IN ('active', 'pending')
          AND ce.starts_at <= now() AND (ce.ends_at IS NULL OR ce.ends_at > now())
      )
      OR EXISTS (
        SELECT 1 FROM class_staff_assignments a
        WHERE a.class_id = p_class AND a.person_id = becomuna_auth.actor()
          AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now())
      )
    )
  ORDER BY e.starts_at NULLS LAST, s.id
  LIMIT greatest(1, least(coalesce(p_limit, 4), 4))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.class_submissions(
  p_class uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE (
  submission_id uuid,
  revision_id uuid,
  recipient_id uuid,
  assignment_id uuid,
  evaluation_id uuid,
  learner_person_id uuid,
  given_name text,
  family_name text,
  state text,
  revision integer,
  expected_head integer,
  points numeric,
  feedback text,
  released_at timestamptz,
  response jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT s.id, sr.id, s.recipient_id, a.id, e.id, ce.person_id, p.given_name, p.family_name, s.state,
         sr.revision,
         COALESCE((SELECT max(v.revision) FROM evaluation_revisions v WHERE v.evaluation_id = e.id), 0),
         head.points, head.feedback, head.released_at, sr.response
  FROM submissions s
  JOIN assignment_recipients ar ON ar.id = s.recipient_id
  JOIN class_enrollments ce ON ce.id = ar.class_enrollment_id
  JOIN persons p ON p.id = ce.person_id
  JOIN assignment_revisions r ON r.id = ar.assignment_revision_id
  JOIN assignments a ON a.id = r.assignment_id
  JOIN LATERAL (
    SELECT x.* FROM submission_revisions x
    WHERE x.submission_id = s.id
    ORDER BY x.revision DESC
    LIMIT 1
  ) sr ON true
  LEFT JOIN gradebook_items i
    ON i.assignment_id = a.id AND i.class_id = ce.class_id AND i.administration_key = 'none'
  LEFT JOIN evaluations e ON e.item_id = i.id AND e.class_enrollment_id = ce.id
  LEFT JOIN LATERAL (
    SELECT v.points, v.feedback, v.released_at
    FROM evaluation_revisions v
    WHERE v.evaluation_id = e.id
    ORDER BY v.revision DESC
    LIMIT 1
  ) head ON true
  WHERE ce.class_id = p_class
    AND (p_after IS NULL OR s.id > p_after)
    AND EXISTS (
      SELECT 1 FROM class_staff_assignments ca
      WHERE ca.class_id = p_class AND ca.person_id = becomuna_auth.actor()
        AND ca.role IN ('teacher', 'instructor', 'grader')
        AND ca.valid_from <= now() AND (ca.valid_to IS NULL OR ca.valid_to > now())
    )
  ORDER BY s.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.available_conference_slots(
  p_learner uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE (
  slot_id uuid,
  series_id uuid,
  title text,
  starts_at timestamptz,
  ends_at timestamptz,
  capacity integer,
  booked integer,
  remaining integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT sl.id, series.id, series.title, ev.starts_at, ev.ends_at, sl.capacity,
         COALESCE(booked.count, 0)::integer,
         (sl.capacity - COALESCE(booked.count, 0))::integer
  FROM conference_slots sl
  JOIN conference_series series ON series.id = sl.series_id
  JOIN calendar_events ev ON ev.id = sl.event_id
  LEFT JOIN LATERAL (
    SELECT count(*) AS count
    FROM conference_bookings b
    WHERE b.slot_id = sl.id AND b.state IN ('booked', 'completed', 'no_show')
  ) booked ON true
  WHERE (p_after IS NULL OR sl.id > p_after)
    AND series.state = 'published'
    AND ev.state = 'scheduled'
    AND ev.starts_at > now()
    AND (
      becomuna_auth.actor() = p_learner
      OR EXISTS (
        SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id = becomuna_auth.actor() AND ga.dependent_id = p_learner
          AND ga.valid_from <= now() AND (ga.valid_to IS NULL OR ga.valid_to > now())
          AND ga.revoked_at IS NULL
          AND ga.scope @> '{"conference":true}'::jsonb
      )
    )
    AND EXISTS (
      SELECT 1 FROM enrollments e
      JOIN deployments d ON d.id = e.deployment_id
      WHERE e.person_id = p_learner AND d.operation_id = series.operation_id
        AND e.state = 'active' AND e.starts_at <= now()
        AND (e.ends_at IS NULL OR e.ends_at > now())
    )
  ORDER BY sl.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.organization_invoices(
  p_organization uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE (
  invoice_id uuid,
  issuer_id uuid,
  issuer_name text,
  payer_organization_id uuid,
  payer_name text,
  currency text,
  state text,
  issued_at timestamptz,
  total numeric,
  allocated numeric,
  outstanding numeric
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT i.id, i.issuer_id, issuer.name, i.payer_id, payer.name, i.currency, i.state, i.issued_at,
         COALESCE(b.total, 0), COALESCE(b.allocated, 0), COALESCE(b.outstanding, 0)
  FROM invoices i
  JOIN organizations issuer ON issuer.id = i.issuer_id
  LEFT JOIN organizations payer ON payer.id = i.payer_id
  LEFT JOIN LATERAL (
    SELECT sum(v.line_amount) AS total, sum(v.allocated) AS allocated, sum(v.outstanding) AS outstanding
    FROM invoice_lines l
    CROSS JOIN LATERAL invoice_line_balance(l.id) v
    WHERE l.invoice_id = i.id AND l.invoice_state <> 'void'
  ) b ON true
  WHERE (i.issuer_id = p_organization OR i.payer_id = p_organization)
    AND (p_after IS NULL OR i.id > p_after)
    AND EXISTS (
      SELECT 1 FROM operations o
      WHERE o.operator_id = p_organization
        AND becomuna_auth.has_role_permission(o.id, NULL, NULL, 'read_finance')
    )
  ORDER BY i.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.invoice_detail(p_invoice uuid)
RETURNS TABLE (
  invoice_id uuid,
  issuer_id uuid,
  issuer_name text,
  payer_person_id uuid,
  payer_organization_id uuid,
  currency text,
  state text,
  issued_at timestamptz,
  total numeric,
  allocated numeric,
  outstanding numeric,
  line_id uuid,
  description text,
  line_amount numeric,
  line_allocated numeric,
  line_outstanding numeric
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT i.id, i.issuer_id, issuer.name, i.payer_person_id, i.payer_id, i.currency, i.state, i.issued_at,
         COALESCE(b.total, 0), COALESCE(b.allocated, 0), COALESCE(b.outstanding, 0),
         l.id, l.description, v.line_amount, v.allocated, v.outstanding
  FROM invoices i
  JOIN organizations issuer ON issuer.id = i.issuer_id
  LEFT JOIN LATERAL (
    SELECT sum(x.line_amount) AS total, sum(x.allocated) AS allocated, sum(x.outstanding) AS outstanding
    FROM invoice_lines line
    CROSS JOIN LATERAL invoice_line_balance(line.id) x
    WHERE line.invoice_id = i.id AND line.invoice_state <> 'void'
  ) b ON true
  LEFT JOIN invoice_lines l ON l.invoice_id = i.id
  LEFT JOIN LATERAL invoice_line_balance(l.id) v ON l.id IS NOT NULL
  WHERE i.id = p_invoice AND becomuna_auth.can_read_invoice(i.id)
  ORDER BY l.id
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.actor_workspaces()
RETURNS TABLE (
  organization_id uuid,
  organization_name text,
  operation_id uuid,
  operation_name text,
  site_id uuid,
  site_name text,
  role_code text,
  permission_code text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH assigned AS (
    SELECT r.code AS role_code, perm.code AS permission_code, s.organization_id, s.site_id,
           s.operation_id, s.class_id, s.deployment_id
    FROM role_assignments ra
    JOIN roles r ON r.id = ra.role_id
    JOIN role_permissions rp ON rp.role_id = r.id
    JOIN permissions perm ON perm.id = rp.permission_id
    JOIN entity_refs s ON s.id = ra.scope_id
    WHERE ra.person_id = becomuna_auth.actor()
      AND ra.revoked_at IS NULL
      AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
  ),
  resolved AS (
    SELECT assigned.role_code, assigned.permission_code,
      COALESCE(
        assigned.organization_id,
        direct_operation.operator_id,
        deployment_operation.operator_id,
        class_operation.operator_id,
        scope_site.owner_id
      ) AS organization_id,
      COALESCE(assigned.operation_id, deployment.operation_id, class_deployment.operation_id) AS operation_id,
      assigned.site_id
    FROM assigned
    LEFT JOIN operations direct_operation ON direct_operation.id = assigned.operation_id
    LEFT JOIN sites scope_site ON scope_site.id = assigned.site_id
    LEFT JOIN deployments deployment ON deployment.id = assigned.deployment_id
    LEFT JOIN operations deployment_operation ON deployment_operation.id = deployment.operation_id
    LEFT JOIN classes class_row ON class_row.id = assigned.class_id
    LEFT JOIN deployments class_deployment ON class_deployment.id = class_row.deployment_id
    LEFT JOIN operations class_operation ON class_operation.id = class_deployment.operation_id
  )
  SELECT org.id, org.name, operation_row.id, operation_row.name, site.id, site.name,
         resolved.role_code, resolved.permission_code
  FROM resolved
  JOIN organizations org ON org.id = resolved.organization_id
  LEFT JOIN operations operation_row ON operation_row.id = resolved.operation_id
  LEFT JOIN operation_sites placement
    ON resolved.site_id IS NULL
   AND placement.operation_id = resolved.operation_id
   AND placement.valid_from <= now()
   AND (placement.valid_to IS NULL OR placement.valid_to > now())
  LEFT JOIN sites site ON site.id = COALESCE(resolved.site_id, placement.site_id)
  ORDER BY org.name, operation_row.name NULLS LAST, site.name NULLS LAST,
           resolved.role_code, resolved.permission_code
$$;

REVOKE ALL ON FUNCTION becomuna_auth.open_oidc_session(text, text, text, timestamptz, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.resolve_session(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_contexts(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.select_context(uuid, text, uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_session(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.actor_organizations() FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_access(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_schedule_upcoming(uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_submissions(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.available_conference_slots(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_invoices(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.invoice_detail(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.actor_workspaces() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.open_oidc_session(text, text, text, timestamptz, uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.resolve_session(text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_contexts(uuid, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.select_context(uuid, text, uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_session(uuid, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.actor_organizations() TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_access(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_schedule_upcoming(uuid, integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_submissions(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.available_conference_slots(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_invoices(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.invoice_detail(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.actor_workspaces() TO becomuna_app;
