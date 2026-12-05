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

-- Native student support referrals and intervention tasks.
-- Preserve existing support_plans, support_referrals, support_actions and audit_events.
-- Audit details contain only identifiers and lifecycle state, never the narrative.

CREATE OR REPLACE FUNCTION becomuna_auth.require_support_coordinator(
  p_session uuid,p_digest text,p_operation uuid,p_permission text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_ref uuid;
BEGIN
  v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  SELECT ref.id INTO v_ref FROM entity_refs ref JOIN operations o ON o.id=ref.operation_id
    WHERE ref.kind='operation' AND ref.operation_id=p_operation AND o.status='active';
  IF p_permission NOT IN ('read_student_support','write_student_support') OR
    v_ref IS NULL OR NOT becomuna_auth.actor_covers(v_ref,p_permission) THEN
    RAISE EXCEPTION 'support authority unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN v_actor;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_support_coordinator(uuid,text,uuid,text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.support_lifecycle_receipt(
  p_event uuid,p_session uuid,p_actor uuid,p_operation uuid,p_action text,p_type text,p_object uuid,p_details jsonb
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE prior audit_events%ROWTYPE; scope_ref uuid;
BEGIN
  IF p_event IS NULL THEN RAISE EXCEPTION 'event required' USING ERRCODE='check_violation'; END IF;
  SELECT ref.id INTO STRICT scope_ref FROM entity_refs ref WHERE ref.kind='operation' AND ref.operation_id=p_operation;
  SELECT * INTO prior FROM audit_events e WHERE e.id=p_event;
  IF FOUND THEN
    IF prior.actor_id=p_actor AND prior.scope_id=scope_ref AND prior.action=p_action
      AND prior.object_type=p_type AND prior.object_id=p_object AND prior.details=p_details
    THEN RETURN true; END IF;
    RAISE EXCEPTION 'support event replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  RETURN false;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.support_lifecycle_receipt(uuid,uuid,uuid,uuid,text,text,uuid,jsonb) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.record_support_lifecycle(
  p_event uuid,p_session uuid,p_actor uuid,p_operation uuid,p_action text,p_type text,p_object uuid,p_details jsonb
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  SELECT p_event,p_actor,ref.id,p_action,p_type,p_object,clock_timestamp(),p_details,p_session
    FROM entity_refs ref WHERE ref.kind='operation' AND ref.operation_id=p_operation;
  IF NOT FOUND THEN RAISE EXCEPTION 'support scope unavailable' USING ERRCODE='insufficient_privilege'; END IF;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.record_support_lifecycle(uuid,uuid,uuid,uuid,text,text,uuid,jsonb) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.submit_support_referral(
  p_session uuid,p_digest text,p_referral uuid,p_operation uuid,p_subject uuid,p_class uuid,p_reason text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_deployment uuid; v_prior support_referrals%ROWTYPE; v_payload jsonb;
BEGIN
  v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  IF p_referral IS NULL OR p_subject IS NULL OR length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 4000
    OR NOT EXISTS(SELECT 1 FROM operations o WHERE o.id=p_operation AND o.status='active')
    OR NOT EXISTS(SELECT 1 FROM enrollments e JOIN deployments d ON d.id=e.deployment_id
      WHERE e.person_id=p_subject AND d.operation_id=p_operation AND e.state='active'
        AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now()))
  THEN RAISE EXCEPTION 'support referral unavailable' USING ERRCODE='check_violation'; END IF;
  IF p_class IS NULL THEN
    PERFORM becomuna_auth.require_support_coordinator(p_session,p_digest,p_operation,'write_student_support');
  ELSE
    SELECT c.deployment_id INTO v_deployment FROM classes c JOIN deployments d ON d.id=c.deployment_id
      WHERE c.id=p_class AND d.operation_id=p_operation;
    IF v_deployment IS NULL OR NOT becomuna_auth.safeguarding_observer_permission(p_operation,v_deployment,p_class,NULL)
      OR NOT EXISTS(SELECT 1 FROM class_staff_assignments a WHERE a.class_id=p_class
        AND a.person_id=v_actor AND a.role IN ('teacher','instructor','tutor','assistant','facilitator')
        AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now()))
      OR NOT EXISTS(SELECT 1 FROM class_enrollments e WHERE e.class_id=p_class AND e.person_id=p_subject
        AND e.operation_id=p_operation AND e.state='active' AND e.starts_at<=now()
        AND (e.ends_at IS NULL OR e.ends_at>now()))
    THEN RAISE EXCEPTION 'support referral class unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  END IF;
  v_payload:=jsonb_build_object('classId',p_class,'subjectId',p_subject);
  INSERT INTO support_referrals(id,person_id,operation_id,referred_by,state,reason)
  VALUES(p_referral,p_subject,p_operation,v_actor,'open',btrim(p_reason))
  ON CONFLICT(id) DO NOTHING;
  SELECT * INTO v_prior FROM support_referrals WHERE id=p_referral FOR UPDATE;
  IF v_prior.person_id IS DISTINCT FROM p_subject OR v_prior.operation_id IS DISTINCT FROM p_operation
    OR v_prior.referred_by IS DISTINCT FROM v_actor OR v_prior.reason IS DISTINCT FROM btrim(p_reason)
  THEN RAISE EXCEPTION 'support referral replay mismatch' USING ERRCODE='unique_violation'; END IF;
  IF NOT becomuna_auth.support_lifecycle_receipt(p_referral,p_session,v_actor,p_operation,'support.referral.submitted','support_referral',p_referral,v_payload)
  THEN PERFORM becomuna_auth.record_support_lifecycle(p_referral,p_session,v_actor,p_operation,'support.referral.submitted','support_referral',p_referral,v_payload); END IF;
  RETURN p_referral;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.advance_support_referral(
  p_session uuid,p_digest text,p_operation uuid,p_referral uuid,p_event uuid,p_expected text,p_next text,p_plan uuid
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_ref support_referrals%ROWTYPE; v_payload jsonb; v_plan support_plans%ROWTYPE;
BEGIN
  v_actor:=becomuna_auth.require_support_coordinator(p_session,p_digest,p_operation,'write_student_support');
  SELECT * INTO v_ref FROM support_referrals WHERE id=p_referral AND operation_id=p_operation FOR UPDATE;
  IF v_ref.id IS NULL OR (v_ref.assigned_to IS NOT NULL AND v_ref.assigned_to<>v_actor)
  THEN RAISE EXCEPTION 'referral unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  IF p_expected IS NULL OR p_next IS NULL OR NOT (
    (p_expected='open' AND p_next IN ('accepted','declined'))
    OR (p_expected='accepted' AND p_next='in_progress')
    OR (p_expected='in_progress' AND p_next='completed')
    OR (p_expected IN ('completed','declined') AND p_next='closed'))
    OR (p_next<>'in_progress' AND p_plan IS NOT NULL)
  THEN RAISE EXCEPTION 'invalid referral transition' USING ERRCODE='check_violation'; END IF;
  v_payload:=jsonb_build_object('previousState',p_expected,'nextState',p_next,'planId',p_plan);
  IF becomuna_auth.support_lifecycle_receipt(p_event,p_session,v_actor,p_operation,'support.referral.transition','support_referral',p_referral,v_payload)
  THEN RETURN p_next; END IF;
  IF v_ref.state<>p_expected THEN RAISE EXCEPTION 'stale referral state' USING ERRCODE='serialization_failure'; END IF;
  IF p_next='in_progress' THEN
    SELECT * INTO v_plan FROM support_plans WHERE id=p_plan AND operation_id=p_operation
      AND person_id=v_ref.person_id AND owner_id=v_actor AND state='active' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'matching active support plan required' USING ERRCODE='check_violation'; END IF;
  ELSIF p_next='completed' AND NOT EXISTS(SELECT 1 FROM support_plans p WHERE p.id=v_ref.plan_id
    AND p.operation_id=p_operation AND p.person_id=v_ref.person_id AND p.state IN ('completed','closed'))
  THEN RAISE EXCEPTION 'complete the linked support plan first' USING ERRCODE='check_violation'; END IF;
  UPDATE support_referrals SET state=p_next,assigned_to=coalesce(assigned_to,v_actor),
    plan_id=CASE WHEN p_next='in_progress' THEN p_plan ELSE plan_id END WHERE id=p_referral;
  PERFORM becomuna_auth.record_support_lifecycle(p_event,p_session,v_actor,p_operation,'support.referral.transition','support_referral',p_referral,v_payload);
  RETURN p_next;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.create_support_action(
  p_session uuid,p_digest text,p_operation uuid,p_plan uuid,p_action uuid,p_description text,p_due timestamptz
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_plan support_plans%ROWTYPE; v_prior support_actions%ROWTYPE; v_payload jsonb;
BEGIN
  v_actor:=becomuna_auth.require_support_coordinator(p_session,p_digest,p_operation,'write_student_support');
  SELECT * INTO v_plan FROM support_plans WHERE id=p_plan AND operation_id=p_operation AND owner_id=v_actor FOR UPDATE;
  IF v_plan.id IS NULL THEN RAISE EXCEPTION 'support plan unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  IF p_action IS NULL OR length(btrim(coalesce(p_description,''))) NOT BETWEEN 1 AND 4000
  THEN RAISE EXCEPTION 'invalid support action' USING ERRCODE='check_violation'; END IF;
  v_payload:=jsonb_build_object('planId',p_plan,'dueAt',p_due);
  SELECT * INTO v_prior FROM support_actions WHERE id=p_action;
  IF FOUND THEN
    IF v_prior.plan_id=p_plan AND v_prior.actor_id=v_actor AND v_prior.action=btrim(p_description)
      AND v_prior.due_at IS NOT DISTINCT FROM p_due
      AND becomuna_auth.support_lifecycle_receipt(p_action,p_session,v_actor,p_operation,'support.action.created','support_action',p_action,v_payload)
    THEN RETURN p_action; END IF;
    RAISE EXCEPTION 'support action replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  IF v_plan.state<>'active' THEN RAISE EXCEPTION 'plan not active' USING ERRCODE='check_violation'; END IF;
  INSERT INTO support_actions(id,plan_id,actor_id,action,due_at,state)
  VALUES(p_action,p_plan,v_actor,btrim(p_description),p_due,'pending');
  PERFORM becomuna_auth.record_support_lifecycle(p_action,p_session,v_actor,p_operation,'support.action.created','support_action',p_action,v_payload);
  RETURN p_action;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.advance_support_action(
  p_session uuid,p_digest text,p_operation uuid,p_plan uuid,p_action uuid,p_event uuid,p_expected text,p_next text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_plan support_plans%ROWTYPE; v_action support_actions%ROWTYPE; v_payload jsonb;
BEGIN
  v_actor:=becomuna_auth.require_support_coordinator(p_session,p_digest,p_operation,'write_student_support');
  SELECT * INTO v_plan FROM support_plans WHERE id=p_plan AND operation_id=p_operation AND owner_id=v_actor FOR UPDATE;
  SELECT * INTO v_action FROM support_actions WHERE id=p_action AND plan_id=p_plan FOR UPDATE;
  IF v_plan.id IS NULL OR v_action.id IS NULL THEN RAISE EXCEPTION 'support action unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  IF p_expected IS NULL OR p_next IS NULL OR NOT (
    (p_expected='pending' AND p_next IN ('in_progress','cancelled'))
    OR (p_expected='in_progress' AND p_next IN ('completed','cancelled')))
  THEN RAISE EXCEPTION 'invalid action transition' USING ERRCODE='check_violation'; END IF;
  v_payload:=jsonb_build_object('planId',p_plan,'previousState',p_expected,'nextState',p_next);
  IF becomuna_auth.support_lifecycle_receipt(p_event,p_session,v_actor,p_operation,'support.action.transition','support_action',p_action,v_payload)
  THEN RETURN p_next; END IF;
  IF v_plan.state<>'active' OR v_action.state<>p_expected
  THEN RAISE EXCEPTION 'stale support action state' USING ERRCODE='serialization_failure'; END IF;
  UPDATE support_actions SET state=p_next WHERE id=p_action;
  PERFORM becomuna_auth.record_support_lifecycle(p_event,p_session,v_actor,p_operation,'support.action.transition','support_action',p_action,v_payload);
  RETURN p_next;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.advance_support_plan(
  p_session uuid,p_digest text,p_operation uuid,p_plan uuid,p_event uuid,p_expected text,p_next text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_plan support_plans%ROWTYPE; v_payload jsonb;
BEGIN
  v_actor:=becomuna_auth.require_support_coordinator(p_session,p_digest,p_operation,'write_student_support');
  SELECT * INTO v_plan FROM support_plans WHERE id=p_plan AND operation_id=p_operation AND owner_id=v_actor FOR UPDATE;
  IF v_plan.id IS NULL THEN RAISE EXCEPTION 'support plan unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  IF p_expected IS NULL OR p_next IS NULL OR NOT ((p_expected='active' AND p_next='completed')
    OR (p_expected='completed' AND p_next='closed'))
  THEN RAISE EXCEPTION 'invalid support plan transition' USING ERRCODE='check_violation'; END IF;
  v_payload:=jsonb_build_object('previousState',p_expected,'nextState',p_next);
  IF becomuna_auth.support_lifecycle_receipt(p_event,p_session,v_actor,p_operation,'support.plan.transition','support_plan',p_plan,v_payload)
  THEN RETURN p_next; END IF;
  IF v_plan.state<>p_expected THEN RAISE EXCEPTION 'stale support plan state' USING ERRCODE='serialization_failure'; END IF;
  IF p_next='completed' AND (
    NOT EXISTS(SELECT 1 FROM support_actions a WHERE a.plan_id=p_plan AND a.state='completed')
    OR EXISTS(SELECT 1 FROM support_actions a WHERE a.plan_id=p_plan AND a.state IN ('pending','in_progress')))
  THEN RAISE EXCEPTION 'finish outstanding actions before completing plan' USING ERRCODE='check_violation'; END IF;
  UPDATE support_plans SET state=p_next WHERE id=p_plan;
  PERFORM becomuna_auth.record_support_lifecycle(p_event,p_session,v_actor,p_operation,'support.plan.transition','support_plan',p_plan,v_payload);
  RETURN p_next;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.my_support_referrals(
  p_session uuid,p_digest text,p_operation uuid,p_limit integer,p_after uuid
) RETURNS TABLE(referral_id uuid,person_id uuid,state text,assigned_to uuid,plan_id uuid,reason text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid;
BEGIN
  v_actor:=becomuna_auth.require_support_coordinator(p_session,p_digest,p_operation,'write_student_support');
  RETURN QUERY SELECT r.id,r.person_id,r.state,r.assigned_to,r.plan_id,r.reason
    FROM support_referrals r WHERE r.operation_id=p_operation
      AND (r.assigned_to IS NULL OR r.assigned_to=v_actor)
      AND (p_after IS NULL OR r.id>p_after)
    ORDER BY r.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.my_support_actions(
  p_session uuid,p_digest text,p_operation uuid,p_plan uuid,p_limit integer,p_after uuid
) RETURNS TABLE(action_id uuid,description text,due_at timestamptz,state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid;
BEGIN
  v_actor:=becomuna_auth.require_support_coordinator(p_session,p_digest,p_operation,'write_student_support');
  IF NOT EXISTS(SELECT 1 FROM support_plans p WHERE p.id=p_plan AND p.operation_id=p_operation AND p.owner_id=v_actor)
  THEN RAISE EXCEPTION 'support plan unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  RETURN QUERY SELECT a.id,a.action,a.due_at,a.state FROM support_actions a
    WHERE a.plan_id=p_plan AND (p_after IS NULL OR a.id>p_after)
    ORDER BY a.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.submit_support_referral(uuid,text,uuid,uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.advance_support_referral(uuid,text,uuid,uuid,uuid,text,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.create_support_action(uuid,text,uuid,uuid,uuid,text,timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.advance_support_action(uuid,text,uuid,uuid,uuid,uuid,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.advance_support_plan(uuid,text,uuid,uuid,uuid,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_support_referrals(uuid,text,uuid,integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_support_actions(uuid,text,uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_support_referral(uuid,text,uuid,uuid,uuid,uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.advance_support_referral(uuid,text,uuid,uuid,uuid,text,text,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_support_action(uuid,text,uuid,uuid,uuid,text,timestamptz) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.advance_support_action(uuid,text,uuid,uuid,uuid,uuid,text,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.advance_support_plan(uuid,text,uuid,uuid,uuid,text,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_support_referrals(uuid,text,uuid,integer,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_support_actions(uuid,text,uuid,uuid,integer,uuid) TO becomuna_app;
