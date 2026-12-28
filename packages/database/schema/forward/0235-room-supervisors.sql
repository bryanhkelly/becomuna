-- Approving room supervisors (WS-PRODUCT-COHESION, product-owner directed,
-- December 28).
--
-- Room supervision was complete but could not be used: a person supervises a
-- room only with a current eligible decision, and nothing recorded one.
--
-- 1. A manager approves someone placed in a program to supervise its rooms, on
--    a clearance the organization has verified, until a date they choose, and
--    withdraws it at any time.
-- 2. Managers of an organization hold the permission to arrange supervision.
-- 3. A supervisor sees and checks in the learners of the classes in their room
--    without a grant for each learner, which nothing in the product gave.
-- 4. A checked-in backup takes over a room without being a manager.

-- 1. Approval --------------------------------------------------------------
-- An approval rests on a stored document or a verified professional record.
ALTER TABLE public.staffing_eligibility_decisions ALTER COLUMN evidence_id DROP NOT NULL;
ALTER TABLE public.staffing_eligibility_decisions ADD COLUMN IF NOT EXISTS qualification_id uuid;
ALTER TABLE public.staffing_eligibility_decisions
  DROP CONSTRAINT IF EXISTS staffing_eligibility_decisions_qualification_id_fkey,
  DROP CONSTRAINT IF EXISTS staffing_eligibility_decisions_basis;
ALTER TABLE public.staffing_eligibility_decisions
  ADD CONSTRAINT staffing_eligibility_decisions_qualification_id_fkey FOREIGN KEY (qualification_id) REFERENCES public.professional_qualifications(id),
  ADD CONSTRAINT staffing_eligibility_decisions_basis CHECK (evidence_id IS NOT NULL OR qualification_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS ix_staffing_eligibility_decisions_qualification_id ON public.staffing_eligibility_decisions (qualification_id);

-- The clearances a person's approval can rest on: verified by someone else for
-- this organization, and valid now.
CREATE FUNCTION becomuna_auth.room_supervision_clearances(p_organization uuid, p_person uuid)
RETURNS SETOF professional_qualifications
LANGUAGE sql STABLE SET search_path=public, pg_temp AS $$
  SELECT pq.* FROM professional_qualifications pq
  WHERE pq.person_id = p_person AND pq.organization_id = p_organization AND pq.kind = 'clearance'
    AND pq.state = 'verified' AND pq.verified_by <> pq.person_id
    AND pq.valid_from <= now() AND (pq.valid_to IS NULL OR pq.valid_to > now())
$$;

-- Why a placed person cannot be approved by this manager yet, or null.
CREATE FUNCTION becomuna_auth.room_supervision_blocker(p_actor uuid, p_organization uuid, p_operation uuid, p_person uuid)
RETURNS text
LANGUAGE sql STABLE SET search_path=public, pg_temp AS $$
  SELECT CASE
    WHEN p_actor = p_person THEN 'self'
    WHEN EXISTS (SELECT 1 FROM person_operation_profiles pp
      WHERE pp.person_id = p_person AND pp.birth_date > current_date - interval '18 years') THEN 'minor'
    WHEN NOT EXISTS (SELECT 1 FROM role_assignments ra JOIN role_permissions rp ON rp.role_id = ra.role_id
      JOIN permissions p ON p.id = rp.permission_id
      WHERE ra.person_id = p_person AND p.code = 'write_presence' AND ra.revoked_at IS NULL
        AND ra.valid_from <= now() AND (ra.valid_to IS NULL OR ra.valid_to > now())
        AND becomuna_auth.scope_matches(ra.scope_id, p_operation, NULL, NULL)) THEN 'role'
    WHEN NOT EXISTS (SELECT 1 FROM becomuna_auth.room_supervision_clearances(p_organization, p_person)) THEN 'clearance'
  END
$$;

-- Ends an approval now. Rooms the person has not checked in to are freed for
-- someone else. A room they are supervising stays theirs until they hand it
-- over, so learners are not left alone.
CREATE FUNCTION becomuna_auth.end_room_supervision(p_actor uuid, p_assignment uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE prior staffing_eligibility_decisions%ROWTYPE;
BEGIN
  FOR prior IN SELECT * FROM staffing_eligibility_decisions
    WHERE staff_assignment_id = p_assignment AND is_current AND decision = 'eligible' ORDER BY id FOR UPDATE
  LOOP
    UPDATE staffing_eligibility_decisions SET is_current = false WHERE id = prior.id;
    INSERT INTO staffing_eligibility_decisions(id, staff_assignment_id, requirement_version_id, evaluated_by,
      evidence_id, qualification_id, decision, evaluated_at, supersedes_id)
    VALUES (gen_random_uuid(), p_assignment, prior.requirement_version_id, p_actor,
      prior.evidence_id, prior.qualification_id, 'ineligible', clock_timestamp(), prior.id);
  END LOOP;
  UPDATE supervision_staff ss SET released_at = clock_timestamp()
  FROM supervision_blocks b JOIN calendar_events ev ON ev.id = b.event_id
  WHERE ss.staff_assignment_id = p_assignment AND ss.released_at IS NULL AND b.id = ss.block_id
    AND ev.state = 'scheduled' AND ev.ends_at > now()
    AND NOT EXISTS (SELECT 1 FROM supervision_duty_events de WHERE de.supervision_staff_id = ss.id);
END $$;

CREATE FUNCTION becomuna_auth.approve_room_supervisor(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid, p_assignment uuid,
  p_decision uuid, p_qualification uuid, p_until timestamptz
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_staff_placement_manager(p_session, p_digest, p_organization, p_operation);
  v_placed staff_assignments%ROWTYPE;
  v_clearance professional_qualifications%ROWTYPE;
  v_requirement uuid;
  v_version uuid;
  v_prior uuid;
  v_now timestamptz := clock_timestamp();
  v_until timestamptz;
BEGIN
  SELECT * INTO v_placed FROM staff_assignments WHERE id = p_assignment AND operation_id = p_operation FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'staff placement not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM staffing_eligibility_decisions WHERE id = p_decision) THEN
    IF EXISTS (SELECT 1 FROM staffing_eligibility_decisions WHERE id = p_decision AND staff_assignment_id = p_assignment
      AND qualification_id = p_qualification AND evaluated_by = v_actor) THEN
      RETURN p_decision;
    END IF;
    RAISE EXCEPTION 'room supervision replay mismatch' USING ERRCODE = 'unique_violation';
  END IF;
  -- Locked, so a clearance is not revoked while it is being relied on.
  PERFORM 1 FROM professional_qualifications WHERE id = p_qualification FOR UPDATE;
  SELECT * INTO v_clearance FROM becomuna_auth.room_supervision_clearances(p_organization, v_placed.person_id) c
  WHERE c.id = p_qualification;
  v_until := least(p_until, v_clearance.valid_to);
  IF p_decision IS NULL OR v_clearance.id IS NULL OR p_until IS NULL OR NOT isfinite(p_until) OR v_until <= v_now
    OR (v_placed.valid_to IS NOT NULL AND v_placed.valid_to <= v_now)
    OR becomuna_auth.room_supervision_blocker(v_actor, p_organization, p_operation, v_placed.person_id) IS NOT NULL THEN
    RAISE EXCEPTION 'room supervision cannot be approved' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO requirements(id, owner_id, code, title)
  VALUES (gen_random_uuid(), p_organization, 'room_supervision', 'Room supervision')
  ON CONFLICT (owner_id, code) DO NOTHING;
  SELECT id INTO v_requirement FROM requirements WHERE owner_id = p_organization AND code = 'room_supervision';
  INSERT INTO requirement_versions(id, requirement_id, revision, criteria, state)
  VALUES (gen_random_uuid(), v_requirement, 1, '{"verifiedRecord":"clearance"}', 'published')
  ON CONFLICT (requirement_id, revision) DO NOTHING;
  SELECT id INTO v_version FROM requirement_versions WHERE requirement_id = v_requirement AND revision = 1;
  UPDATE staffing_eligibility_decisions SET is_current = false
  WHERE staff_assignment_id = p_assignment AND requirement_version_id = v_version AND is_current
  RETURNING id INTO v_prior;
  INSERT INTO staffing_eligibility_decisions(id, staff_assignment_id, requirement_version_id, evaluated_by,
    qualification_id, decision, evaluated_at, valid_to, supersedes_id)
  VALUES (p_decision, p_assignment, v_version, v_actor, p_qualification, 'eligible', v_now, v_until, v_prior);
  INSERT INTO audit_events(id, actor_id, scope_id, action, object_type, object_id, occurred_at, details, auth_session_id)
  VALUES (gen_random_uuid(), v_actor, becomuna_auth.resolve_scope_ref(p_organization, 'operation', p_operation),
    'room_supervision_approved', 'staff_assignment', p_assignment, v_now,
    jsonb_build_object('personId', v_placed.person_id, 'qualificationId', p_qualification, 'validTo', v_until), p_session);
  RETURN p_decision;
END $$;

-- Returns whether they are still on duty in a room, which needs a handover.
CREATE FUNCTION becomuna_auth.withdraw_room_supervisor(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid, p_assignment uuid, p_reason text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_staff_placement_manager(p_session, p_digest, p_organization, p_operation);
  v_person uuid;
  v_reason text := nullif(btrim(p_reason), '');
BEGIN
  SELECT person_id INTO v_person FROM staff_assignments WHERE id = p_assignment AND operation_id = p_operation FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'staff placement not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_reason IS NULL OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'withdrawal needs a reason' USING ERRCODE = 'check_violation';
  END IF;
  -- Already withdrawn: the same answer, and nothing more to record.
  IF EXISTS (SELECT 1 FROM staffing_eligibility_decisions
    WHERE staff_assignment_id = p_assignment AND is_current AND decision = 'eligible') THEN
    PERFORM becomuna_auth.end_room_supervision(v_actor, p_assignment);
    INSERT INTO audit_events(id, actor_id, scope_id, action, object_type, object_id, occurred_at, details, auth_session_id)
    VALUES (gen_random_uuid(), v_actor, becomuna_auth.resolve_scope_ref(p_organization, 'operation', p_operation),
      'room_supervision_withdrawn', 'staff_assignment', p_assignment, clock_timestamp(),
      jsonb_build_object('personId', v_person, 'reason', v_reason), p_session);
  END IF;
  RETURN EXISTS (SELECT 1 FROM supervision_staff ss JOIN supervision_blocks b ON b.id = ss.block_id
    JOIN calendar_events ev ON ev.id = b.event_id
    WHERE ss.staff_assignment_id = p_assignment AND ss.released_at IS NULL
      AND ev.state = 'scheduled' AND ev.ends_at > now());
END $$;

-- A person's placements in the programs the actor manages, whether each may
-- supervise rooms, and what is missing.
CREATE FUNCTION becomuna_auth.person_room_supervision(p_session uuid, p_digest text, p_organization uuid, p_person uuid)
RETURNS TABLE(assignment_id uuid, operation_id uuid, operation_name text, approved boolean, approved_until timestamptz,
  approved_by text, clearance text, blocker text, clearances jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY
  SELECT sa.id, o.id, o.name, ok.id IS NOT NULL, ok.valid_to, nullif(concat_ws(' ', by_person.given_name, by_person.family_name), ''), q.title,
    becomuna_auth.room_supervision_blocker(v_actor, p_organization, o.id, p_person),
    (SELECT coalesce(jsonb_agg(jsonb_build_object('qualificationId', c.id, 'title', coalesce(c.title, c.issuer),
        'validTo', c.valid_to) ORDER BY c.valid_to DESC NULLS FIRST, c.id), '[]'::jsonb)
      FROM becomuna_auth.room_supervision_clearances(p_organization, p_person) c)
  FROM staff_assignments sa
  JOIN operations o ON o.id = sa.operation_id AND o.operator_id = p_organization AND o.status = 'active'
  JOIN entity_refs ref ON ref.operation_id = o.id AND ref.kind = 'operation'
  LEFT JOIN LATERAL (SELECT * FROM staffing_eligibility_decisions ed
    WHERE ed.staff_assignment_id = sa.id AND ed.is_current AND ed.decision = 'eligible'
      AND (ed.valid_to IS NULL OR ed.valid_to > now())
    ORDER BY ed.valid_to DESC NULLS FIRST, ed.id LIMIT 1) ok ON true
  LEFT JOIN persons by_person ON by_person.id = ok.evaluated_by
  LEFT JOIN professional_qualifications q ON q.id = ok.qualification_id
  WHERE sa.person_id = p_person AND (sa.valid_to IS NULL OR sa.valid_to > now())
    AND becomuna_auth.actor_covers(ref.id, 'manage_organization')
  ORDER BY o.name, sa.valid_from, sa.id;
END $$;

-- A revoked clearance ends the approvals that rest on it.
CREATE OR REPLACE FUNCTION becomuna_auth.decide_professional_qualification(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_qualification uuid,
  p_decision text,
  p_reason text
) RETURNS TABLE (qualification_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing professional_qualifications%ROWTYPE;
  cleaned_reason text := NULLIF(btrim(p_reason), '');
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO existing FROM professional_qualifications
  WHERE id = p_qualification AND organization_id = p_organization FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = existing.person_id
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_decision = 'verify' THEN
    IF existing.state = 'verified' THEN
      qualification_id := existing.id; state := existing.state; RETURN NEXT; RETURN;
    END IF;
    IF existing.state <> 'pending' THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE professional_qualifications
       SET state = 'verified', verified_by = actor_id, verified_at = clock_timestamp()
     WHERE id = existing.id;
    state := 'verified';
  ELSIF p_decision = 'revoke' THEN
    IF existing.state = 'revoked' THEN
      qualification_id := existing.id; state := existing.state; RETURN NEXT; RETURN;
    END IF;
    IF cleaned_reason IS NULL OR char_length(cleaned_reason) > 500 THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE professional_qualifications
       SET state = 'revoked', revoked_at = clock_timestamp(), revocation_reason = cleaned_reason
     WHERE id = existing.id;
    -- A room approval stands only on a clearance that still stands.
    PERFORM becomuna_auth.end_room_supervision(actor_id, ended.staff_assignment_id)
    FROM (SELECT DISTINCT ed.staff_assignment_id FROM staffing_eligibility_decisions ed
      WHERE ed.qualification_id = existing.id AND ed.is_current AND ed.decision = 'eligible') ended;
    state := 'revoked';
  ELSE
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO audit_events(
    id, actor_id, scope_id, action, object_type, object_id, occurred_at, details, auth_session_id
  ) VALUES (
    gen_random_uuid(), actor_id, becomuna_auth.organization_scope_ref(p_organization),
    'professional_qualification_' || CASE WHEN p_decision = 'verify' THEN 'verified' ELSE 'revoked' END,
    'professional_qualification', existing.id, clock_timestamp(),
    jsonb_strip_nulls(jsonb_build_object('personId', existing.person_id, 'reason', cleaned_reason)),
    p_session
  );
  qualification_id := existing.id;
  RETURN NEXT;
END $$;

-- 2. Managers arrange supervision ------------------------------------------
CREATE OR REPLACE FUNCTION becomuna_auth.staff_role(p_code text, p_scope_kind text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE role_id uuid;
BEGIN
  -- Separate delegated award duties, never implicitly widen existing staff roles.
  IF p_code IN ('credential_author','credential_approver','credential_issuer','credential_revoker') THEN
    IF p_scope_kind IS DISTINCT FROM 'operation' THEN
      RAISE EXCEPTION 'credential responsibility requires operation scope' USING ERRCODE='check_violation';
    END IF;
    role_id:=becomuna_auth.ensure_role(p_code,CASE p_code
      WHEN 'credential_author' THEN 'Credential author'
      WHEN 'credential_approver' THEN 'Credential approver'
      WHEN 'credential_issuer' THEN 'Credential issuer'
      ELSE 'Credential revoker' END);
    PERFORM becomuna_auth.ensure_role_permission(role_id,CASE p_code
      WHEN 'credential_author' THEN 'author_learning_credential'
      WHEN 'credential_approver' THEN 'approve_learning_credential'
      WHEN 'credential_issuer' THEN 'issue_learning_credential'
      ELSE 'revoke_learning_credential' END);
    RETURN role_id;
  END IF;
  IF p_code = 'organization_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('organization_administrator', 'Organization administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_completion');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_supervision');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    RETURN role_id;
  END IF;
  IF p_code = 'partner_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('partner_administrator', 'Partner administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'coordinate_partner');
    RETURN role_id;
  END IF;
  IF p_code = 'registrar' THEN
    IF p_scope_kind NOT IN ('organization', 'operation', 'site', 'network') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('registrar', 'Registrar');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_catalog');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_catalog');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_enrollment');
    RETURN role_id;
  END IF;
  IF p_code = 'site_leader' THEN
    IF p_scope_kind IS DISTINCT FROM 'site' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('site_leader', 'Site leader');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    RETURN role_id;
  END IF;
  IF p_code = 'room_facilitator' THEN
    IF p_scope_kind NOT IN ('operation', 'site') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('room_facilitator', 'Room facilitator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'facilitate_room');
    RETURN role_id;
  END IF;
  -- Safeguarding, health and support records open only to people given one of
  -- these, for the whole organization or one program. Each finds learners in
  -- the directory.
  IF p_code IN ('safeguarding_team', 'health_staff', 'support_coordinator') THEN
    IF p_scope_kind IS NULL OR p_scope_kind NOT IN ('organization', 'operation') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role(p_code, CASE p_code
      WHEN 'safeguarding_team' THEN 'Safeguarding team'
      WHEN 'health_staff' THEN 'Health staff'
      ELSE 'Support coordinator' END);
    PERFORM becomuna_auth.ensure_role_permission(role_id, permission) FROM unnest(CASE p_code
      WHEN 'safeguarding_team' THEN ARRAY['read_directory', 'read_custody_status', 'read_safeguarding', 'write_safeguarding']
      WHEN 'health_staff' THEN ARRAY['read_directory', 'read_student_health', 'write_student_health']
      ELSE ARRAY['read_directory', 'read_student_support', 'write_student_support'] END) permission;
    RETURN role_id;
  END IF;
  IF p_code = 'teacher' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    SELECT id INTO role_id FROM roles WHERE code = 'teacher';
    IF role_id IS NULL THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'record_completion');
    RETURN role_id;
  END IF;
  IF p_code = 'learner' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('learner', 'Learner');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_learner');
    RETURN role_id;
  END IF;
  IF p_code = 'guardian' THEN
    IF p_scope_kind NOT IN ('organization', 'operation') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('guardian', 'Guardian');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'guardian_relationship');
    RETURN role_id;
  END IF;
  RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
END $function$;

SELECT becomuna_auth.ensure_permission('manage_supervision');
SELECT becomuna_auth.ensure_role_permission(id, 'manage_supervision') FROM roles WHERE code = 'organization_administrator';

-- 3. The learners in a supervisor's room -----------------------------------
-- The actor is assigned to this room now, and the learner is enrolled in a
-- class meeting in it. The day either side covers early arrival and late
-- collection.
CREATE FUNCTION becomuna_auth.supervises_learner(p_block uuid, p_enrollment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM supervision_blocks b
    JOIN calendar_events ev ON ev.id = b.event_id
    JOIN supervision_staff ss ON ss.block_id = b.id AND ss.person_id = becomuna_auth.actor() AND ss.released_at IS NULL
    JOIN class_sessions cs ON cs.event_id = b.event_id
    JOIN class_enrollments ce ON ce.class_id = cs.class_id AND ce.enrollment_id = p_enrollment
      AND ce.state = 'active' AND ce.starts_at <= now() AND (ce.ends_at IS NULL OR ce.ends_at > now())
    WHERE b.id = p_block
      AND now() BETWEEN ev.starts_at - interval '1 day' AND ev.ends_at + interval '1 day'
      AND becomuna_auth.has_role_permission(b.operation_id, NULL, NULL, 'write_presence')
  )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_supervision_block_roster(
  p_block uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE(
  enrollment_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  presence_id uuid,
  arrived_at timestamptz,
  on_site boolean,
  departure text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT DISTINCT ON (e.id)
    e.id,
    pe.id,
    pe.given_name,
    pe.family_name,
    pp.id,
    pp.arrived_at,
    (pp.id IS NOT NULL AND pp.departed_at IS NULL) AS on_site,
    CASE
      WHEN becomuna_auth.instruction_learner_departs_alone(b.id, pe.id, now())
        THEN 'self'
      ELSE 'release_required'
    END AS departure
  FROM supervision_blocks b
  JOIN spaces block_space ON block_space.id = b.space_id
  JOIN class_sessions cs ON cs.event_id = b.event_id
  -- Learners arrive before the facilitator opens the run, so eligibility is
  -- the Class's current enrollment, not run-time session participants.
  JOIN class_enrollments ce
    ON ce.class_id = cs.class_id AND ce.state = 'active'
   AND ce.starts_at <= now() AND (ce.ends_at IS NULL OR ce.ends_at > now())
  JOIN enrollments e ON e.id = ce.enrollment_id AND e.state = 'active'
  JOIN deployments d ON d.id = e.deployment_id AND d.operation_id = b.operation_id
  JOIN persons pe ON pe.id = e.person_id
  -- Each learner's latest presence in this block, open or departed, so a
  -- departure stays visible. DISTINCT ON keeps the most recent arrival.
  LEFT JOIN physical_presence pp
    ON pp.block_id = b.id AND pp.enrollment_id = e.id
  WHERE b.id = p_block
    AND (p_after IS NULL OR e.id > p_after)
    AND (
      becomuna_auth.effective_grant(e.person_id, b.operation_id, d.id, NULL, 'write_presence')
      OR becomuna_auth.supervises_learner(b.id, e.id)
    )
    AND EXISTS (
      SELECT 1 FROM supervision_staff ss
      WHERE ss.block_id = b.id
        AND ss.person_id = becomuna_auth.actor()
        AND ss.released_at IS NULL
    )
    AND EXISTS (
      SELECT 1 FROM operation_sites os
      WHERE os.operation_id = b.operation_id
        AND os.site_id = block_space.site_id
        AND os.valid_from <= now()
        AND (os.valid_to IS NULL OR os.valid_to > now())
    )
  ORDER BY e.id, pp.arrived_at DESC NULLS LAST
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.record_room_presence(
 p_session uuid,p_digest text,p_block uuid,p_enrollment uuid,p_presence uuid,p_depart boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; b supervision_blocks%ROWTYPE; e enrollments%ROWTYPE; d deployments%ROWTYPE;
 ev calendar_events%ROWTYPE; presence physical_presence%ROWTYPE; last_kind text;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO b FROM supervision_blocks WHERE id=p_block FOR UPDATE;
 SELECT * INTO e FROM enrollments WHERE id=p_enrollment;
 SELECT * INTO d FROM deployments WHERE id=e.deployment_id;
 SELECT * INTO ev FROM calendar_events WHERE id=b.event_id;
 SELECT de.kind INTO last_kind FROM supervision_staff ss
 JOIN supervision_duty_events de ON de.supervision_staff_id=ss.id
 WHERE ss.block_id=b.id AND ss.person_id=actor_id AND ss.role='primary'
  AND ss.released_at IS NULL
 ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1;
 IF b.id IS NULL OR e.id IS NULL OR d.operation_id<>b.operation_id
  OR NOT (becomuna_auth.effective_grant(e.person_id,b.operation_id,d.id,NULL,'write_presence')
   OR becomuna_auth.supervises_learner(b.id,e.id))
  OR last_kind IS DISTINCT FROM 'check_in'
  OR NOT EXISTS(
   SELECT 1 FROM supervision_staff ss JOIN staff_assignments sa ON sa.id=ss.staff_assignment_id
   WHERE ss.block_id=b.id AND ss.person_id=actor_id AND ss.role='primary'
    AND ss.released_at IS NULL AND ss.assigned_at<=clock_timestamp()
    AND sa.valid_from<=clock_timestamp() AND (sa.valid_to IS NULL OR sa.valid_to>clock_timestamp())
  ) THEN RAISE EXCEPTION 'room presence not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO presence FROM physical_presence WHERE id=p_presence FOR UPDATE;
 IF presence.id IS NOT NULL THEN
  IF presence.block_id<>b.id OR presence.enrollment_id<>e.id THEN
   RAISE EXCEPTION 'presence record mismatch' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_depart AND presence.departed_at IS NULL THEN
   IF NOT becomuna_auth.instruction_learner_departs_alone(b.id,presence.person_id,clock_timestamp()) THEN
    RAISE EXCEPTION 'learner requires release to an authorized collector'
      USING ERRCODE='check_violation';
   END IF;
   UPDATE physical_presence SET departed_at=clock_timestamp() WHERE id=presence.id;
  END IF;
  RETURN presence.id;
 END IF;
 IF p_depart OR ev.state<>'scheduled' OR clock_timestamp()<ev.starts_at OR clock_timestamp()>=ev.ends_at
  OR e.state<>'active' THEN
  RAISE EXCEPTION 'room check-in unavailable' USING ERRCODE='check_violation';
 END IF;
 PERFORM id FROM persons WHERE id=e.person_id FOR UPDATE;
 INSERT INTO physical_presence(id,block_id,enrollment_id,person_id,recorded_by,arrived_at)
 VALUES(p_presence,b.id,e.id,e.person_id,actor_id,clock_timestamp());
 RETURN p_presence;
END $$;

-- 4. Taking over a room ----------------------------------------------------
-- The checks below already require the assigned, eligible, checked-in backup.
CREATE OR REPLACE FUNCTION becomuna_auth.accept_room_handoff(p_session uuid,p_digest text,p_block uuid,p_outgoing uuid,p_incoming uuid,p_new_primary uuid,p_event uuid,p_request uuid,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; b supervision_blocks%ROWTYPE; outgoing supervision_staff%ROWTYPE; incoming supervision_staff%ROWTYPE; at_time timestamptz;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO b FROM supervision_blocks WHERE id=p_block FOR UPDATE;
 SELECT * INTO outgoing FROM supervision_staff WHERE id=p_outgoing AND block_id=b.id FOR UPDATE;
 SELECT * INTO incoming FROM supervision_staff WHERE id=p_incoming AND block_id=b.id FOR UPDATE;
 IF incoming.id IS NULL OR outgoing.id IS NULL OR incoming.person_id<>actor_id
 THEN RAISE EXCEPTION 'handoff not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(SELECT 1 FROM supervision_staff ss JOIN supervision_duty_events de ON de.handoff_to_id=ss.id
 WHERE ss.id=p_new_primary AND ss.replaces_id=outgoing.id AND ss.person_id=actor_id AND de.id=p_event AND de.request_key=p_request) THEN RETURN p_new_primary; END IF;
 IF outgoing.role<>'primary' OR incoming.role<>'backup' OR outgoing.released_at IS NOT NULL OR incoming.released_at IS NOT NULL
 OR p_reason IS NULL OR btrim(p_reason)='' OR NOT EXISTS(SELECT 1 FROM calendar_events e WHERE e.id=b.event_id AND e.state='scheduled' AND now()>=e.starts_at AND now()<e.ends_at)
 OR NOT EXISTS(SELECT 1 FROM staff_assignments sa WHERE sa.id=incoming.staff_assignment_id AND sa.valid_from<=now() AND (sa.valid_to IS NULL OR sa.valid_to>now()))
 OR (SELECT de.kind FROM supervision_duty_events de WHERE de.supervision_staff_id=incoming.id ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1) IS DISTINCT FROM 'check_in'
 OR (SELECT de.kind FROM supervision_duty_events de WHERE de.supervision_staff_id=outgoing.id ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1) IS DISTINCT FROM 'check_in'
 OR EXISTS(SELECT 1 FROM staffing_eligibility_decisions ed WHERE ed.staff_assignment_id=incoming.staff_assignment_id AND ed.is_current AND (ed.decision<>'eligible' OR (ed.valid_to IS NOT NULL AND ed.valid_to<=now())))
 THEN RAISE EXCEPTION 'handoff requires active eligible checked-in backup and primary' USING ERRCODE='check_violation'; END IF;
 at_time:=clock_timestamp();
 UPDATE supervision_staff SET released_at=at_time WHERE id IN (outgoing.id,incoming.id);
 INSERT INTO supervision_staff(id,block_id,person_id,role,staff_assignment_id,operation_id,assigned_by,assigned_at,replaces_id,reason)
 VALUES(p_new_primary,b.id,actor_id,'primary',incoming.staff_assignment_id,b.operation_id,actor_id,at_time,outgoing.id,p_reason);
 INSERT INTO supervision_duty_events(id,block_id,person_id,kind,occurred_at,recorded_by,supervision_staff_id,staff_assignment_id,handoff_to_id,request_key)
 VALUES(p_event,b.id,outgoing.person_id,'handoff',at_time,actor_id,outgoing.id,outgoing.staff_assignment_id,p_new_primary,p_request);
 -- The new primary's acceptance inherits the checked-in backup's duty; record the new duty explicitly.
 INSERT INTO supervision_duty_events(id,block_id,person_id,kind,occurred_at,recorded_by,supervision_staff_id,staff_assignment_id,request_key)
 VALUES(p_new_primary,b.id,actor_id,'check_in',at_time,actor_id,p_new_primary,incoming.staff_assignment_id,p_new_primary);
 RETURN p_new_primary;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.room_supervision_clearances(uuid, uuid),
  becomuna_auth.room_supervision_blocker(uuid, uuid, uuid, uuid),
  becomuna_auth.end_room_supervision(uuid, uuid),
  becomuna_auth.supervises_learner(uuid, uuid),
  becomuna_auth.approve_room_supervisor(uuid, text, uuid, uuid, uuid, uuid, uuid, timestamptz),
  becomuna_auth.withdraw_room_supervisor(uuid, text, uuid, uuid, uuid, text),
  becomuna_auth.person_room_supervision(uuid, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.approve_room_supervisor(uuid, text, uuid, uuid, uuid, uuid, uuid, timestamptz),
  becomuna_auth.withdraw_room_supervisor(uuid, text, uuid, uuid, uuid, text),
  becomuna_auth.person_room_supervision(uuid, text, uuid, uuid) TO becomuna_app;
