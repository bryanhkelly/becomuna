-- Candidate: identified first-observer intake, independent of case ownership.
-- Uses the existing restricted safeguarding_reports and safeguarding_cases.
-- No new role grants, automatic guardian notices, or external dispatch.

-- Explicit scope-kind checks: a role at another site never covers this session.
CREATE OR REPLACE FUNCTION becomuna_auth.safeguarding_observer_permission(
  p_operation uuid,p_deployment uuid,p_class uuid,p_site uuid
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(
    SELECT 1 FROM role_assignments ra
    JOIN role_permissions rp ON rp.role_id=ra.role_id
    JOIN permissions p ON p.id=rp.permission_id
    JOIN entity_refs ref ON ref.id=ra.scope_id
    JOIN operations o ON o.id=p_operation
    WHERE ra.person_id=becomuna_auth.actor()
      AND ra.revoked_at IS NULL AND ra.valid_from<=now()
      AND (ra.valid_to IS NULL OR ra.valid_to>now())
      AND p.code IN ('read_learner','facilitate_room')
      AND (
        (ref.kind='organization' AND ref.organization_id=o.operator_id)
        OR (ref.kind='operation' AND ref.operation_id=p_operation)
        OR (ref.kind='deployment' AND ref.deployment_id=p_deployment)
        OR (ref.kind='class' AND ref.class_id=p_class)
        OR (ref.kind='site' AND ref.site_id=p_site AND EXISTS(
          SELECT 1 FROM operation_sites os JOIN sites si ON si.id=os.site_id
          WHERE os.operation_id=p_operation AND os.site_id=p_site
            AND si.status='active' AND os.valid_from<=now()
            AND (os.valid_to IS NULL OR os.valid_to>now())
        ))
      )
  )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.safeguarding_observer_permission(uuid,uuid,uuid,uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.submit_safeguarding_observation(
  p_session uuid, p_digest text, p_report uuid, p_operation uuid,
  p_subject uuid, p_context_kind text, p_context_id uuid, p_site uuid,
  p_observed_at timestamptz, p_category text, p_source text,
  p_observation text, p_action text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid;
  v_class uuid;
  v_deployment uuid;
  v_site uuid;
  v_site_count integer;
  v_payload jsonb;
  v_prior safeguarding_reports%ROWTYPE;
BEGIN
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  IF NOT EXISTS(SELECT 1 FROM operations o WHERE o.id=p_operation AND o.status='active')
    OR p_subject IS NULL OR p_report IS NULL OR p_observed_at IS NULL
    OR p_observed_at > now() + interval '5 minutes'
    OR p_context_kind IS NULL OR p_context_kind NOT IN ('self','guardian','class','session')
    OR p_category IS NULL OR p_category NOT IN
      ('bullying','harassment','violence','abuse_neglect','welfare','medical_danger','other')
    OR p_source IS NULL OR p_source NOT IN ('observed','disclosed','reported','unknown')
    OR length(btrim(coalesce(p_observation,''))) NOT BETWEEN 1 AND 12000
    OR length(btrim(coalesce(p_action,''))) NOT BETWEEN 1 AND 4000
  THEN
    RAISE EXCEPTION 'invalid safeguarding observation' USING ERRCODE='check_violation';
  END IF;

  -- Personal reporting is limited to an active enrollment, and guardian
  -- reporting requires a current verified, relevant authority.
  IF p_context_kind IN ('self','guardian') THEN
    IF p_context_id IS NOT NULL OR p_site IS NOT NULL
      OR NOT EXISTS(
        SELECT 1 FROM enrollments e JOIN deployments d ON d.id=e.deployment_id
        WHERE e.person_id=p_subject AND d.operation_id=p_operation
          AND e.state='active' AND e.starts_at<=now()
          AND (e.ends_at IS NULL OR e.ends_at>now())
      )
      OR (p_context_kind='self' AND v_actor<>p_subject)
      OR (p_context_kind='guardian' AND (
        v_actor=p_subject OR NOT EXISTS(
          SELECT 1 FROM guardian_authorities g
          WHERE g.guardian_id=v_actor AND g.dependent_id=p_subject
            AND g.revoked_at IS NULL AND g.valid_from<=now()
            AND (g.valid_to IS NULL OR g.valid_to>now())
            AND (g.scope @> '{"support":true}'::jsonb
              OR g.scope @> '{"instruction":true}'::jsonb
              OR g.scope @> '{"health":true}'::jsonb)
        )
      ))
    THEN RAISE EXCEPTION 'report subject unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  ELSE
    IF p_context_kind='class' THEN
      SELECT c.id,c.deployment_id INTO v_class,v_deployment
      FROM classes c JOIN deployments d ON d.id=c.deployment_id
      WHERE c.id=p_context_id AND d.operation_id=p_operation;
      IF v_class IS NULL OR NOT EXISTS(
        SELECT 1 FROM class_staff_assignments a
        WHERE a.class_id=v_class AND a.person_id=v_actor
          AND a.role IN ('teacher','instructor','facilitator','tutor','assistant')
          AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now())
      ) OR p_site IS NOT NULL
        OR NOT becomuna_auth.safeguarding_observer_permission(p_operation,v_deployment,v_class,NULL) THEN RAISE EXCEPTION 'report class unavailable' USING ERRCODE='insufficient_privilege'; END IF;
    ELSE
      SELECT c.id,c.deployment_id INTO v_class,v_deployment
      FROM class_sessions s JOIN classes c ON c.id=s.class_id
      JOIN deployments d ON d.id=c.deployment_id
      WHERE s.id=p_context_id AND d.operation_id=p_operation;
      -- Derive physical site from actual session resources, not a caller label.
      SELECT count(DISTINCT place.site_id),min(place.site_id::text)::uuid
      INTO v_site_count,v_site
      FROM (
        SELECT room.site_id FROM class_sessions cs
        JOIN resource_reservations rr ON rr.event_id=cs.event_id
        JOIN spaces room ON room.id=rr.space_id
        WHERE cs.id=p_context_id AND rr.state IN ('confirmed','released')
          AND room.kind<>'virtual'
        UNION
        SELECT room.site_id FROM class_sessions cs
        JOIN supervision_blocks sb ON sb.event_id=cs.event_id AND sb.operation_id=p_operation
        JOIN spaces room ON room.id=sb.space_id
        WHERE cs.id=p_context_id AND room.kind<>'virtual'
      ) place;
      IF v_site_count>1 OR (v_site IS NOT NULL AND NOT EXISTS(
        SELECT 1 FROM operation_sites os JOIN sites si ON si.id=os.site_id
        WHERE os.operation_id=p_operation AND os.site_id=v_site
          AND si.kind='physical' AND si.status='active'
          AND os.valid_from<=now() AND (os.valid_to IS NULL OR os.valid_to>now())
      )) THEN RAISE EXCEPTION 'ambiguous or unavailable session site' USING ERRCODE='insufficient_privilege'; END IF;
      IF v_class IS NULL OR NOT EXISTS(
        SELECT 1 FROM session_staff ss WHERE ss.session_id=p_context_id
          AND ss.person_id=v_actor AND ss.role IN ('teacher','instructor','facilitator','assistant')
      ) OR NOT becomuna_auth.safeguarding_observer_permission(p_operation,v_deployment,v_class,v_site)
        OR (p_site IS NOT NULL AND v_site IS DISTINCT FROM p_site)
      OR NOT EXISTS(
        SELECT 1 FROM session_participants sp
        JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
        WHERE sp.session_id=p_context_id AND ce.person_id=p_subject
          AND ce.class_id=v_class AND ce.operation_id=p_operation
      ) THEN RAISE EXCEPTION 'report participant unavailable' USING ERRCODE='insufficient_privilege'; END IF;
    END IF;
    IF NOT EXISTS(
      SELECT 1 FROM class_enrollments ce
      WHERE ce.class_id=v_class AND ce.operation_id=p_operation
        AND ce.person_id=p_subject AND ce.state='active' AND ce.starts_at<=now()
        AND (ce.ends_at IS NULL OR ce.ends_at>now())
    ) THEN RAISE EXCEPTION 'report participant unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  END IF;

  v_payload := jsonb_build_object(
    'subjectId',p_subject,'contextKind',p_context_kind,'contextId',p_context_id,
    'siteId',coalesce(v_site,p_site),'observedAt',p_observed_at,'category',p_category,
    'source',p_source,'observation',btrim(p_observation),'actionTaken',btrim(p_action)
  );
  -- A single ID is reserved by the insert. Concurrent identical retries
  -- compare against the winning immutable payload, after live authorization.
  INSERT INTO safeguarding_reports(id,operation_id,reporter_id,mode,report,received_at)
  VALUES(p_report,p_operation,v_actor,'identified',v_payload,clock_timestamp())
  ON CONFLICT(id) DO NOTHING;
  SELECT * INTO v_prior FROM safeguarding_reports WHERE id=p_report;
  IF v_prior.operation_id IS DISTINCT FROM p_operation
    OR v_prior.reporter_id IS DISTINCT FROM v_actor
    OR v_prior.mode IS DISTINCT FROM 'identified'
    OR v_prior.report IS DISTINCT FROM v_payload
  THEN RAISE EXCEPTION 'report replay mismatch' USING ERRCODE='unique_violation'; END IF;
  RETURN p_report;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.my_safeguarding_receipt(
  p_session uuid,p_digest text,p_report uuid
) RETURNS TABLE(report_id uuid,received_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid;
BEGIN
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  RETURN QUERY SELECT r.id,r.received_at FROM safeguarding_reports r
    WHERE r.id=p_report AND r.reporter_id=v_actor AND r.mode='identified';
END $$;

-- Triage is an operation-wide responsibility, not a reporter privilege.
CREATE OR REPLACE FUNCTION becomuna_auth.require_safeguarding_triage(
  p_session uuid,p_digest text,p_operation uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_operator uuid; v_scope uuid;
BEGIN
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  SELECT operator_id INTO v_operator FROM operations WHERE id=p_operation AND status='active';
  v_scope := becomuna_auth.resolve_scope_ref(v_operator,'operation',p_operation);
  IF v_scope IS NULL OR NOT becomuna_auth.actor_covers(v_scope,'write_safeguarding') THEN
    RAISE EXCEPTION 'triage not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN v_actor;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.safeguarding_intake_queue(
  p_session uuid,p_digest text,p_operation uuid,p_limit integer,p_after uuid
) RETURNS TABLE(report_id uuid,received_at timestamptz,report jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_safeguarding_triage(p_session,p_digest,p_operation);
  RETURN QUERY SELECT r.id,r.received_at,r.report
    FROM safeguarding_reports r
    WHERE r.operation_id=p_operation AND r.case_id IS NULL AND r.mode='identified'
      AND (p_after IS NULL OR r.id>p_after)
    ORDER BY r.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.triage_safeguarding_observation(
  p_session uuid,p_digest text,p_operation uuid,p_report uuid,p_case uuid,
  p_access uuid,p_event uuid,p_reason text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_report safeguarding_reports%ROWTYPE; v_subject uuid;
BEGIN
  v_actor := becomuna_auth.require_safeguarding_triage(p_session,p_digest,p_operation);
  SELECT * INTO v_report FROM safeguarding_reports
    WHERE id=p_report AND operation_id=p_operation AND mode='identified' FOR UPDATE;
  IF v_report.id IS NULL OR length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 4000 THEN
    RAISE EXCEPTION 'report unavailable' USING ERRCODE='check_violation';
  END IF;
  IF v_report.case_id IS NOT NULL THEN
    IF v_report.case_id=p_case AND EXISTS(
      SELECT 1 FROM safeguarding_events e
      JOIN safeguarding_case_access a ON a.case_id=e.case_id
      JOIN safeguarding_cases c ON c.id=e.case_id
      WHERE e.id=p_event AND e.case_id=p_case AND e.actor_id=v_actor
        AND c.case_owner_id=v_actor
        AND e.kind='triage' AND e.details=jsonb_build_object('reportId',p_report,'reason',btrim(p_reason))
        AND a.id=p_access AND a.person_id=v_actor AND a.purpose='case_owner'
        AND a.revoked_at IS NULL AND a.valid_from<=now()
        AND (a.valid_to IS NULL OR a.valid_to>now())
    ) THEN RETURN p_case; END IF;
    RAISE EXCEPTION 'report already triaged' USING ERRCODE='unique_violation';
  END IF;
  v_subject := (v_report.report->>'subjectId')::uuid;
  -- The original accepted intake is the authorization evidence for the
  -- subject relationship at receipt. A later withdrawal must not prevent
  -- investigation of that already-recorded concern.
  INSERT INTO safeguarding_cases(id,operation_id,subject_id,case_owner_id,state,details)
  VALUES(p_case,p_operation,v_subject,v_actor,'triaged',
    jsonb_build_object('intakeReportId',p_report,'category',v_report.report->>'category'));
  INSERT INTO safeguarding_case_access(id,case_id,person_id,granted_by,purpose,valid_from)
  VALUES(p_access,p_case,v_actor,v_actor,'case_owner',now());
  INSERT INTO safeguarding_events(id,case_id,actor_id,kind,occurred_at,details)
  VALUES(p_event,p_case,v_actor,'triage',clock_timestamp(),
    jsonb_build_object('reportId',p_report,'reason',btrim(p_reason)));
  UPDATE safeguarding_reports SET case_id=p_case WHERE id=p_report;
  RETURN p_case;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.submit_safeguarding_observation(uuid,text,uuid,uuid,uuid,text,uuid,uuid,timestamptz,text,text,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_safeguarding_receipt(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.require_safeguarding_triage(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.safeguarding_intake_queue(uuid,text,uuid,integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.triage_safeguarding_observation(uuid,text,uuid,uuid,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_safeguarding_observation(uuid,text,uuid,uuid,uuid,text,uuid,uuid,timestamptz,text,text,text,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_safeguarding_receipt(uuid,text,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.safeguarding_intake_queue(uuid,text,uuid,integer,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.triage_safeguarding_observation(uuid,text,uuid,uuid,uuid,uuid,uuid,text) TO becomuna_app;

-- Case access is separate from triage queue authority. A revoked case
-- assignment must stop access even if the actor previously owned the case.
CREATE OR REPLACE FUNCTION becomuna_auth.safeguarding_case_intake(
  p_session uuid,p_digest text,p_operation uuid,p_case uuid,p_limit integer,p_after uuid
) RETURNS TABLE(report_id uuid,received_at timestamptz,report jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid;
BEGIN
  v_actor:=becomuna_auth.require_safeguarding_triage(p_session,p_digest,p_operation);
  IF NOT EXISTS(
    SELECT 1 FROM safeguarding_cases c JOIN safeguarding_case_access a ON a.case_id=c.id
    WHERE c.id=p_case AND c.operation_id=p_operation AND a.person_id=v_actor
      AND a.purpose IN ('case_owner','investigator','reviewer')
      AND a.revoked_at IS NULL AND a.valid_from<=now()
      AND (a.valid_to IS NULL OR a.valid_to>now())
  ) THEN RAISE EXCEPTION 'case access unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  RETURN QUERY SELECT r.id,r.received_at,r.report FROM safeguarding_reports r
    WHERE r.case_id=p_case AND r.operation_id=p_operation
      AND (p_after IS NULL OR r.id>p_after)
    ORDER BY r.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

-- State transitions are locked, append-only and require a current named
-- owner grant as well as operation-wide safeguarding command permission.
CREATE OR REPLACE FUNCTION becomuna_auth.advance_safeguarding_case(
  p_session uuid,p_digest text,p_operation uuid,p_case uuid,p_event uuid,
  p_expected text,p_next text,p_reason text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_case safeguarding_cases%ROWTYPE;
  v_prior safeguarding_events%ROWTYPE; v_payload jsonb; v_kind text;
BEGIN
  v_actor:=becomuna_auth.require_safeguarding_triage(p_session,p_digest,p_operation);
  SELECT * INTO v_case FROM safeguarding_cases
    WHERE id=p_case AND operation_id=p_operation FOR UPDATE;
  IF v_case.id IS NULL OR v_case.case_owner_id<>v_actor OR NOT EXISTS(
    SELECT 1 FROM safeguarding_case_access a
    WHERE a.case_id=p_case AND a.person_id=v_actor AND a.purpose='case_owner'
      AND a.revoked_at IS NULL AND a.valid_from<=now()
      AND (a.valid_to IS NULL OR a.valid_to>now())
  ) THEN RAISE EXCEPTION 'case command unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  IF p_event IS NULL OR p_expected IS NULL OR p_next IS NULL
    OR length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 4000
    OR NOT ((p_expected='open' AND p_next='triaged')
      OR (p_expected='triaged' AND p_next='investigating')
      OR (p_expected='investigating' AND p_next='resolved')
      OR (p_expected='resolved' AND p_next='closed'))
  THEN RAISE EXCEPTION 'invalid case transition' USING ERRCODE='check_violation'; END IF;
  v_kind:=CASE p_next WHEN 'triaged' THEN 'triage'
    WHEN 'investigating' THEN 'review' ELSE 'resolution' END;
  v_payload:=jsonb_build_object('previousState',p_expected,'nextState',p_next,'reason',btrim(p_reason));
  SELECT * INTO v_prior FROM safeguarding_events WHERE id=p_event;
  IF v_prior.id IS NOT NULL THEN
    IF v_prior.case_id=p_case AND v_prior.actor_id=v_actor AND v_prior.kind=v_kind
      AND v_prior.details=v_payload THEN RETURN p_next; END IF;
    RAISE EXCEPTION 'case event replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  IF v_case.state<>p_expected THEN
    RAISE EXCEPTION 'stale case state' USING ERRCODE='serialization_failure';
  END IF;
  INSERT INTO safeguarding_events(id,case_id,actor_id,kind,occurred_at,details)
    VALUES(p_event,p_case,v_actor,v_kind,clock_timestamp(),v_payload);
  UPDATE safeguarding_cases SET state=p_next WHERE id=p_case;
  RETURN p_next;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.safeguarding_case_intake(uuid,text,uuid,uuid,integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.advance_safeguarding_case(uuid,text,uuid,uuid,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.safeguarding_case_intake(uuid,text,uuid,uuid,integer,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.advance_safeguarding_case(uuid,text,uuid,uuid,uuid,text,text,text) TO becomuna_app;

-- Close legacy restricted-record ownership bypass after case access revocation.
CREATE OR REPLACE FUNCTION becomuna_auth.my_restricted_student_records(
  p_operation uuid,
  p_person uuid
) RETURNS TABLE(record_type text, record_id uuid, state text, details jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT 'health_visit', visit.id, 'recorded', visit.details
  FROM health_visits visit
  WHERE visit.operation_id = p_operation AND visit.person_id = p_person
    AND (
      visit.person_id = becomuna_auth.actor()
      OR becomuna_auth.effective_grant(
        visit.person_id, visit.operation_id, NULL, NULL, 'read_student_health'
      )
      OR EXISTS (
        SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id = becomuna_auth.actor()
          AND ga.dependent_id = visit.person_id
          AND ga.scope @> '{"health":true}'::jsonb
          AND ga.valid_from <= now()
          AND (ga.valid_to IS NULL OR ga.valid_to > now())
          AND ga.revoked_at IS NULL
      )
    )
  UNION ALL
  SELECT 'support_plan', plan.id, plan.state, plan.goals
  FROM support_plans plan
  WHERE plan.operation_id = p_operation AND plan.person_id = p_person
    AND (
      plan.person_id = becomuna_auth.actor()
      OR plan.owner_id = becomuna_auth.actor()
      OR becomuna_auth.effective_grant(
        plan.person_id, plan.operation_id, NULL, NULL, 'read_student_support'
      )
      OR EXISTS (
        SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id = becomuna_auth.actor()
          AND ga.dependent_id = plan.person_id
          AND ga.scope @> '{"support":true}'::jsonb
          AND ga.valid_from <= now()
          AND (ga.valid_to IS NULL OR ga.valid_to > now())
          AND ga.revoked_at IS NULL
      )
    )
  UNION ALL
  SELECT 'safeguarding_case', c.id, c.state, c.details
  FROM safeguarding_cases c
  WHERE c.operation_id = p_operation AND c.subject_id = p_person
    AND EXISTS (
      SELECT 1 FROM safeguarding_case_access access
      WHERE access.case_id = c.id
        AND access.person_id = becomuna_auth.actor()
        AND access.purpose IN ('case_owner','investigator','reviewer')
        AND access.valid_from <= now()
        AND (access.valid_to IS NULL OR access.valid_to > now())
        AND access.revoked_at IS NULL
    )
    AND EXISTS (
      SELECT 1 FROM entity_refs ref
      WHERE ref.kind='operation' AND ref.operation_id=c.operation_id
        AND (becomuna_auth.actor_covers(ref.id,'read_safeguarding')
          OR becomuna_auth.actor_covers(ref.id,'write_safeguarding'))
    )
  UNION ALL
  SELECT 'custody_hold', hold.id, 'active',
    jsonb_build_object('validFrom', hold.valid_from, 'validTo', hold.valid_to)
  FROM custody_holds hold
  WHERE hold.dependent_id = p_person
    AND hold.valid_from <= now()
    AND (hold.valid_to IS NULL OR hold.valid_to > now())
    AND (
      hold.dependent_id = becomuna_auth.actor()
      OR EXISTS (
        SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id = becomuna_auth.actor()
          AND ga.dependent_id = hold.dependent_id
          AND ga.scope @> '{"custody":true}'::jsonb
          AND ga.valid_from <= now()
          AND (ga.valid_to IS NULL OR ga.valid_to > now())
          AND ga.revoked_at IS NULL
      )
      OR EXISTS (
        SELECT 1 FROM enrollments e
        JOIN deployments d ON d.id = e.deployment_id
        WHERE e.person_id = hold.dependent_id AND d.operation_id = p_operation
          AND becomuna_auth.effective_grant(
            e.person_id, p_operation, d.id, NULL, 'read_custody_status'
          )
      )
    )
$$;
