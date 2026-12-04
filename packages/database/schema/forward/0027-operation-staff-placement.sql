-- Canonical effective-dated operational staffing; never grants account authority.
CREATE FUNCTION becomuna_auth.require_staff_placement_manager(
 p_session uuid,p_digest text,p_organization uuid,p_operation uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; operation_ref uuid;
BEGIN
 PERFORM becomuna_auth.require_workspace_operation(p_operation);
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM 1 FROM operations WHERE id=p_operation AND operator_id=p_organization
  AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'operation not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 operation_ref:=becomuna_auth.resolve_scope_ref(p_organization,'operation',p_operation);
 IF NOT becomuna_auth.actor_covers(operation_ref,'manage_organization') THEN
  RAISE EXCEPTION 'staff management not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 RETURN actor_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_staff_placement_manager(uuid,text,uuid,uuid)
 FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.instruction_place_operation_staff(
 p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_assignment uuid,
 p_person uuid,p_role text,p_from timestamptz,p_to timestamptz
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; operation_ref uuid; prior staff_assignments%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_staff_placement_manager(p_session,p_digest,p_organization,p_operation);
 operation_ref:=becomuna_auth.resolve_scope_ref(p_organization,'operation',p_operation);
 SELECT * INTO prior FROM staff_assignments WHERE id=p_assignment;
 IF FOUND THEN
  IF prior.operation_id IS DISTINCT FROM p_operation THEN
   RAISE EXCEPTION 'staff placement not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF prior.person_id=p_person AND prior.role=p_role AND prior.valid_from=p_from
    AND prior.valid_to IS NOT DISTINCT FROM p_to THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'staff placement replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF p_assignment IS NULL OR p_person IS NULL OR p_from IS NULL OR NOT isfinite(p_from)
  OR (p_to IS NOT NULL AND (NOT isfinite(p_to) OR p_to<=p_from OR p_to<=now()))
  OR p_role IS NULL OR p_role NOT IN ('teacher','instructor','facilitator','tutor','assistant','grader')
 THEN RAISE EXCEPTION 'staff placement interval or role invalid' USING ERRCODE='check_violation'; END IF;
 -- Require an accepted, independently granted staff role covering this operation.
 IF NOT EXISTS(
  SELECT 1 FROM persons pe JOIN role_assignments ra ON ra.person_id=pe.id
  JOIN roles r ON r.id=ra.role_id
  WHERE pe.id=p_person AND pe.status='active' AND ra.revoked_at IS NULL
   AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
   AND becomuna_auth.scope_covers(ra.scope_id,operation_ref)
   AND (r.code='teacher' OR (r.code='room_facilitator' AND p_role='facilitator'))
 ) THEN RAISE EXCEPTION 'staff placement not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(
  SELECT 1 FROM staff_assignments a WHERE a.operation_id=p_operation AND a.person_id=p_person
   AND a.role=p_role AND tstzrange(a.valid_from,a.valid_to,'[)') && tstzrange(p_from,p_to,'[)')
 ) THEN RAISE EXCEPTION 'staff placement overlaps' USING ERRCODE='unique_violation'; END IF;
 INSERT INTO staff_assignments(id,operation_id,person_id,role,valid_from,valid_to)
 VALUES(p_assignment,p_operation,p_person,p_role,p_from,p_to);
 INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),actor_id,operation_ref,'staff_placement_created','staff_assignment',p_assignment,
  clock_timestamp(),jsonb_build_object('personId',p_person,'role',p_role,'validFrom',p_from,'validTo',p_to),p_session);
 RETURN p_assignment;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_place_operation_staff(uuid,text,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_place_operation_staff(uuid,text,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz) TO becomuna_app;

CREATE FUNCTION becomuna_auth.instruction_end_operation_staff(
 p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_assignment uuid,p_to timestamptz
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; operation_ref uuid; prior staff_assignments%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_staff_placement_manager(p_session,p_digest,p_organization,p_operation);
 operation_ref:=becomuna_auth.resolve_scope_ref(p_organization,'operation',p_operation);
 SELECT * INTO prior FROM staff_assignments WHERE id=p_assignment AND operation_id=p_operation FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'staff placement not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF prior.valid_to=p_to THEN RETURN prior.id; END IF;
 IF p_to IS NULL OR NOT isfinite(p_to) OR p_to<=prior.valid_from OR p_to<now()
  OR (prior.valid_to IS NOT NULL AND p_to>prior.valid_to)
 THEN RAISE EXCEPTION 'staff placement end invalid' USING ERRCODE='check_violation'; END IF;
 -- Do not silently invalidate staffing or supervision obligations. Resolve coverage first.
 IF EXISTS(
  SELECT 1 FROM class_staff_assignments ca JOIN classes c ON c.id=ca.class_id
  JOIN deployments d ON d.id=c.deployment_id
  WHERE d.operation_id=p_operation AND ca.person_id=prior.person_id
   AND c.state IN ('planned','active')
   AND (ca.valid_to IS NULL OR ca.valid_to>p_to)
   AND NOT EXISTS(
    SELECT 1 FROM staff_assignments other WHERE other.operation_id=p_operation
     AND other.person_id=prior.person_id AND other.id<>prior.id AND other.valid_from<=ca.valid_from
     AND (other.valid_to IS NULL OR (ca.valid_to IS NOT NULL AND other.valid_to>=ca.valid_to))
   )
 ) OR EXISTS(
  SELECT 1 FROM supervision_staff ss JOIN supervision_blocks b ON b.id=ss.block_id
  JOIN calendar_events e ON e.id=b.event_id
  WHERE ss.staff_assignment_id=p_assignment AND ss.released_at IS NULL
   AND e.state='scheduled' AND e.ends_at>p_to
 ) OR EXISTS(
  SELECT 1 FROM room_coverage_rules r WHERE (r.primary_staff_id=p_assignment OR r.backup_staff_id=p_assignment)
   AND (r.valid_to IS NULL OR r.valid_to>p_to)
 ) THEN RAISE EXCEPTION 'staff coverage must be resolved before ending placement' USING ERRCODE='check_violation'; END IF;
 UPDATE staff_assignments SET valid_to=p_to WHERE id=p_assignment;
 INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),actor_id,operation_ref,'staff_placement_ended','staff_assignment',p_assignment,
  clock_timestamp(),jsonb_build_object('previousValidTo',prior.valid_to,'validTo',p_to),p_session);
 RETURN p_assignment;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_end_operation_staff(uuid,text,uuid,uuid,uuid,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_end_operation_staff(uuid,text,uuid,uuid,uuid,timestamptz) TO becomuna_app;

-- Serialize class/supervision placement against operation placement changes.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_assign_class_staff(
 p_session uuid,p_digest text,p_class uuid,p_person uuid,p_assignment uuid,
 p_role text,p_from timestamptz,p_to timestamptz,p_organization uuid,p_operation uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c classes%ROWTYPE; d deployments%ROWTYPE; prior class_staff_assignments%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO c FROM classes WHERE id=p_class FOR UPDATE;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF c.id IS NULL OR d.operation_id IS DISTINCT FROM p_operation OR NOT EXISTS(
  SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.operator_id=p_organization
 ) THEN RAISE EXCEPTION 'class not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
 IF c.state NOT IN ('planned','active') OR p_from IS NULL OR
   (p_to IS NOT NULL AND p_to<=p_from) OR p_role NOT IN
   ('teacher','instructor','facilitator','tutor','assistant','grader') THEN
   RAISE EXCEPTION 'staff assignment unavailable' USING ERRCODE='check_violation';
 END IF;
 PERFORM 1 FROM operations WHERE id=d.operation_id FOR UPDATE;
 IF NOT EXISTS(
  SELECT 1 FROM staff_assignments a
  WHERE a.operation_id=d.operation_id AND a.person_id=p_person
   AND a.valid_from<=p_from AND (a.valid_to IS NULL OR (p_to IS NOT NULL AND a.valid_to>=p_to))
 ) THEN RAISE EXCEPTION 'staff placement not valid for assignment' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO prior FROM class_staff_assignments WHERE id=p_assignment;
 IF prior.id IS NOT NULL THEN
  IF prior.class_id=c.id AND prior.person_id=p_person AND prior.role=p_role
    AND prior.valid_from=p_from AND prior.valid_to IS NOT DISTINCT FROM p_to THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'assignment replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from,valid_to)
 VALUES(p_assignment,c.id,p_person,p_role,p_from,p_to);
 RETURN p_assignment;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_assign_supervision_staff(
 p_session uuid,p_digest text,p_block uuid,p_assignment uuid,p_staff uuid,
 p_supervision_staff uuid,p_role text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; b supervision_blocks%ROWTYPE; ev calendar_events%ROWTYPE;
 sa staff_assignments%ROWTYPE; prior supervision_staff%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO b FROM supervision_blocks WHERE id=p_block FOR UPDATE;
 SELECT * INTO ev FROM calendar_events WHERE id=b.event_id;
 PERFORM 1 FROM operations WHERE id=b.operation_id FOR UPDATE;
 SELECT * INTO sa FROM staff_assignments
 WHERE id=p_assignment AND person_id=p_staff AND operation_id=b.operation_id;
 IF b.id IS NULL OR sa.id IS NULL OR p_role NOT IN ('primary','backup','additional')
  OR NOT becomuna_auth.has_role_permission(b.operation_id,NULL,NULL,'manage_supervision')
  OR sa.valid_from>ev.starts_at OR (sa.valid_to IS NOT NULL AND sa.valid_to<ev.ends_at)
  OR NOT EXISTS(
   SELECT 1 FROM staffing_eligibility_decisions ed
   WHERE ed.staff_assignment_id=sa.id AND ed.is_current AND ed.decision='eligible'
    AND ed.evaluated_at<=ev.starts_at AND (ed.valid_to IS NULL OR ed.valid_to>=ev.ends_at)
  ) THEN RAISE EXCEPTION 'supervision staff not eligible' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO prior FROM supervision_staff WHERE id=p_supervision_staff;
 IF prior.id IS NOT NULL THEN
  IF prior.block_id=b.id AND prior.person_id=p_staff AND prior.role=p_role
    AND prior.staff_assignment_id=p_assignment THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'supervision assignment replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO supervision_staff(
  id,block_id,person_id,role,staff_assignment_id,operation_id,assigned_by,assigned_at
 ) VALUES(p_supervision_staff,b.id,p_staff,p_role,p_assignment,b.operation_id,actor_id,clock_timestamp());
 RETURN p_supervision_staff;
END $$;
