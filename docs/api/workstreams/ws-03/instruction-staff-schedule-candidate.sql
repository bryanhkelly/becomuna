-- WS-03 candidate: integrate via WS-00, never apply independently to primary.
-- Uses existing Class and calendar records, not a parallel scheduling engine.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_assign_class_staff(
 p_session uuid,p_digest text,p_class uuid,p_person uuid,p_assignment uuid,
 p_role text,p_from timestamptz,p_to timestamptz,p_organization uuid,p_operation uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c classes%ROWTYPE; d deployments%ROWTYPE; prior class_staff_assignments%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO c FROM classes WHERE id=p_class FOR UPDATE;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF d.operation_id IS DISTINCT FROM p_operation OR NOT EXISTS(
  SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.operator_id=p_organization
 ) THEN RAISE EXCEPTION 'class not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
 IF c.state NOT IN ('planned','active') OR p_from IS NULL OR
   (p_to IS NOT NULL AND p_to<=p_from) OR p_role NOT IN ('teacher','instructor','facilitator','tutor','assistant','grader')
 THEN RAISE EXCEPTION 'staff assignment unavailable' USING ERRCODE='check_violation'; END IF;
 IF NOT EXISTS(SELECT 1 FROM staff_assignments a WHERE a.operation_id=d.operation_id
   AND a.person_id=p_person AND a.valid_from<=p_from
   AND (a.valid_to IS NULL OR (p_to IS NOT NULL AND a.valid_to>=p_to)))
 THEN RAISE EXCEPTION 'staff placement not valid for assignment' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO prior FROM class_staff_assignments WHERE id=p_assignment;
 IF FOUND THEN
  IF prior.class_id=c.id AND prior.person_id=p_person AND prior.role=p_role
    AND prior.valid_from=p_from AND prior.valid_to IS NOT DISTINCT FROM p_to THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'assignment replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from,valid_to)
 VALUES(p_assignment,c.id,p_person,p_role,p_from,p_to);
 RETURN p_assignment;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_assign_class_staff(uuid,text,uuid,uuid,uuid,text,timestamptz,timestamptz,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_assign_class_staff(uuid,text,uuid,uuid,uuid,text,timestamptz,timestamptz,uuid,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_schedule_occurrence(
 p_session uuid,p_digest text,p_class uuid,p_occurrence uuid,p_event uuid,p_calendar uuid,
 p_title text,p_start timestamptz,p_end timestamptz,p_organization uuid,p_operation uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c classes%ROWTYPE; d deployments%ROWTYPE; cal calendars%ROWTYPE;
 prior class_sessions%ROWTYPE; ev calendar_events%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO c FROM classes WHERE id=p_class FOR UPDATE;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF d.operation_id IS DISTINCT FROM p_operation OR NOT EXISTS(
   SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.operator_id=p_organization
 ) THEN RAISE EXCEPTION 'class not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
 SELECT * INTO cal FROM calendars WHERE id=p_calendar AND operation_id=d.operation_id;
 IF cal.id IS NULL THEN RAISE EXCEPTION 'calendar not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF c.state NOT IN ('planned','active') OR c.delivery_mode='self_paced'
   OR d.state NOT IN ('planned','active') OR p_start IS NULL OR p_end IS NULL OR p_end<=p_start
   OR p_title IS NULL OR btrim(p_title)='' OR p_start<c.starts_at OR p_end>c.ends_at
   OR p_start<d.starts_at OR p_end>d.ends_at
 THEN RAISE EXCEPTION 'occurrence unavailable' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO prior FROM class_sessions WHERE id=p_occurrence;
 IF FOUND THEN
  SELECT * INTO ev FROM calendar_events WHERE id=prior.event_id;
  IF prior.class_id=c.id AND prior.event_id=p_event AND ev.calendar_id=cal.id
    AND ev.title=p_title AND ev.starts_at=p_start AND ev.ends_at=p_end THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'occurrence replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(SELECT 1 FROM class_sessions cs JOIN calendar_events e ON e.id=cs.event_id
   WHERE cs.class_id=c.id AND cs.state IN ('scheduled','in_progress')
   AND e.state='scheduled' AND e.starts_at<p_end AND e.ends_at>p_start)
 THEN RAISE EXCEPTION 'class occurrence overlaps' USING ERRCODE='unique_violation'; END IF;
 INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
 VALUES(p_event,cal.id,p_title,'instruction',p_start,p_end,'scheduled');
 INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state)
 VALUES(p_occurrence,c.id,c.delivery_mode,p_event,'scheduled');
 RETURN p_occurrence;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_schedule_occurrence(uuid,text,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_schedule_occurrence(uuid,text,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz,uuid,uuid) TO becomuna_app;
