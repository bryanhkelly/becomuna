-- An operation must explicitly approve intake and maintain independent
-- authorized responder coverage. Approval is never automatic; the operation
-- must separately verify its off-platform emergency/reporting procedures.
INSERT INTO capabilities(id,code,name)
VALUES(md5('becomuna:safeguarding_intake')::uuid,'safeguarding_intake','Approved safeguarding intake')
ON CONFLICT(code) DO NOTHING;

CREATE OR REPLACE FUNCTION becomuna_auth.require_safeguarding_intake_coverage(
  p_operation uuid,p_reporter uuid,p_subject uuid
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_ref uuid; v_count integer; v_independent integer;
BEGIN
  SELECT ref.id INTO v_ref FROM entity_refs ref JOIN operations o ON o.id=ref.operation_id
    WHERE ref.kind='operation' AND ref.operation_id=p_operation AND o.status='active';
  IF v_ref IS NULL OR NOT EXISTS(
    SELECT 1 FROM operation_capabilities cap WHERE cap.operation_id=p_operation
      AND cap.capability_code='safeguarding_intake' AND cap.enabled
  ) THEN RAISE EXCEPTION 'safeguarding intake unavailable' USING ERRCODE='check_violation'; END IF;
  SELECT count(DISTINCT pe.id),count(DISTINCT pe.id) FILTER(WHERE pe.id<>p_reporter AND pe.id<>p_subject)
    INTO v_count,v_independent
  FROM persons pe JOIN role_assignments ra ON ra.person_id=pe.id
  JOIN role_permissions rp ON rp.role_id=ra.role_id
  JOIN permissions perm ON perm.id=rp.permission_id
  WHERE pe.status='active' AND perm.code='write_safeguarding'
    AND ra.revoked_at IS NULL AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
    AND becomuna_auth.scope_covers(ra.scope_id,v_ref)
    AND EXISTS(SELECT 1 FROM account_person_grants g JOIN accounts a ON a.id=g.account_id
      WHERE g.person_id=pe.id AND g.grant_kind='self' AND g.revoked_at IS NULL
        AND g.valid_from<=now() AND (g.valid_to IS NULL OR g.valid_to>now()) AND a.status='active');
  IF v_count<2 OR v_independent<1 THEN
    RAISE EXCEPTION 'safeguarding intake unavailable' USING ERRCODE='check_violation';
  END IF;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_safeguarding_intake_coverage(uuid,uuid,uuid) FROM PUBLIC;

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
  -- Coverage is a prerequisite for a new report, not for reading an
  -- already accepted receipt. Replays remain bound to the original payload.
  IF NOT EXISTS(SELECT 1 FROM safeguarding_reports r WHERE r.id=p_report) THEN
    PERFORM becomuna_auth.require_safeguarding_intake_coverage(p_operation,v_actor,p_subject);
  END IF;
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
