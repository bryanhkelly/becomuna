-- Planned session activities come from the class adoption at schedule or first open.

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_materialize_session_activities(
 p_session uuid, p_class uuid, p_operation uuid, p_at timestamptz
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $plan$
BEGIN
 INSERT INTO session_activities(id,session_id,activity_id,position)
 SELECT gen_random_uuid(),p_session,ranked.activity_id,ranked.position
 FROM (
  SELECT a.id AS activity_id,
   row_number() OVER (ORDER BY u.position,l.position,a.position)::integer AS position
  FROM class_curriculum_adoptions cca
  JOIN course_adoptions ca ON ca.id=cca.adoption_id AND ca.operation_id=p_operation
  JOIN course_versions cv ON cv.id=ca.course_version_id AND cv.state='published'
  JOIN course_units u ON u.course_version_id=cv.id
  JOIN lessons l ON l.unit_id=u.id
  JOIN activities a ON a.lesson_id=l.id
  WHERE cca.class_id=p_class
   AND cca.valid_from<=p_at AND (cca.valid_to IS NULL OR cca.valid_to>=p_at)
   AND ca.valid_from<=p_at AND (ca.valid_to IS NULL OR ca.valid_to>=p_at)
   AND becomuna_auth.curriculum_adoption_accessible(ca.id,p_operation)
 ) ranked
 WHERE NOT EXISTS (
  SELECT 1 FROM session_activities sa
  WHERE sa.session_id=p_session AND sa.activity_id=ranked.activity_id
 );
END $plan$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_materialize_session_activities(uuid,uuid,uuid,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_materialize_session_activities(uuid,uuid,uuid,timestamptz) TO becomuna_app;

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
 IF c.id IS NULL OR d.operation_id IS DISTINCT FROM p_operation OR NOT EXISTS(
  SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.operator_id=p_organization
 ) THEN RAISE EXCEPTION 'class not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
 SELECT * INTO cal FROM calendars WHERE id=p_calendar AND operation_id=d.operation_id;
 IF cal.id IS NULL THEN RAISE EXCEPTION 'calendar not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF c.state NOT IN ('planned','active') OR c.delivery_mode='self_paced'
   OR d.state NOT IN ('planned','active') OR p_start IS NULL OR p_end IS NULL OR p_end<=p_start
   OR p_title IS NULL OR btrim(p_title)='' OR p_start<c.starts_at OR p_end>c.ends_at
   OR p_start<d.starts_at OR p_end>d.ends_at THEN
   RAISE EXCEPTION 'occurrence unavailable' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO prior FROM class_sessions WHERE id=p_occurrence;
 IF prior.id IS NOT NULL THEN
  SELECT * INTO ev FROM calendar_events WHERE id=prior.event_id;
  IF prior.class_id=c.id AND prior.event_id=p_event AND ev.calendar_id=cal.id
    AND ev.title=p_title AND ev.starts_at=p_start AND ev.ends_at=p_end THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'occurrence replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(
  SELECT 1 FROM class_sessions cs JOIN calendar_events e ON e.id=cs.event_id
  WHERE cs.class_id=c.id AND cs.state IN ('scheduled','in_progress')
   AND e.state='scheduled' AND e.starts_at<p_end AND e.ends_at>p_start
 ) THEN RAISE EXCEPTION 'class occurrence overlaps' USING ERRCODE='unique_violation'; END IF;
 IF NOT EXISTS(
  SELECT 1 FROM class_staff_assignments a WHERE a.class_id=c.id
   AND a.role IN ('teacher','instructor','facilitator')
   AND a.valid_from<=p_start AND (a.valid_to IS NULL OR a.valid_to>=p_end)
 ) THEN RAISE EXCEPTION 'session staffing unavailable' USING ERRCODE='check_violation'; END IF;
 INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
 VALUES(p_event,cal.id,p_title,'instruction',p_start,p_end,'scheduled');
 INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state)
 VALUES(p_occurrence,c.id,c.delivery_mode,p_event,'scheduled');
 INSERT INTO session_staff(id,session_id,person_id,role)
 SELECT gen_random_uuid(),p_occurrence,a.person_id,a.role
 FROM class_staff_assignments a
 WHERE a.class_id=c.id AND a.role IN ('teacher','instructor','facilitator','assistant')
  AND a.valid_from<=p_start AND (a.valid_to IS NULL OR a.valid_to>=p_end)
 ON CONFLICT (session_id,person_id,role) DO NOTHING;
 PERFORM becomuna_auth.instruction_materialize_session_activities(
  p_occurrence,c.id,d.operation_id,p_start
 );
 RETURN p_occurrence;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.open_instructional_session(
 p_session uuid,p_digest text,p_occurrence uuid,p_run uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; s class_sessions%ROWTYPE; ev calendar_events%ROWTYPE; prior session_delivery_runs%ROWTYPE;
 c classes%ROWTYPE; d deployments%ROWTYPE; at_time timestamptz:=clock_timestamp();
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_session_staff(p_occurrence,actor_id);
 SELECT * INTO s FROM class_sessions WHERE id=p_occurrence FOR UPDATE;
 SELECT * INTO c FROM classes WHERE id=s.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 SELECT * INTO ev FROM calendar_events WHERE id=s.event_id;
 SELECT * INTO prior FROM session_delivery_runs WHERE id=p_run;
 IF prior.id IS NOT NULL THEN
  IF prior.session_id=s.id AND prior.facilitator_id=actor_id AND prior.state='running' THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'run replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF s.state<>'scheduled' OR ev.state<>'scheduled' OR at_time<ev.starts_at OR at_time>=ev.ends_at
  OR NOT EXISTS(
   SELECT 1 FROM classes cx JOIN deployments dx ON dx.id=cx.deployment_id
   WHERE cx.id=s.class_id AND cx.state='active' AND dx.state='active'
    AND (cx.ends_at IS NULL OR cx.ends_at>at_time) AND (dx.ends_at IS NULL OR dx.ends_at>at_time)
  ) THEN RAISE EXCEPTION 'scheduled session unavailable' USING ERRCODE='check_violation'; END IF;
 IF NOT EXISTS (SELECT 1 FROM session_activities sa WHERE sa.session_id=s.id) THEN
  PERFORM becomuna_auth.instruction_materialize_session_activities(
   s.id,c.id,d.operation_id,at_time
  );
 END IF;
 INSERT INTO session_participants(id,session_id,class_enrollment_id)
 SELECT gen_random_uuid(),s.id,ce.id FROM class_enrollments ce
 WHERE ce.class_id=s.class_id AND ce.state='active'
  AND ce.starts_at<=at_time AND (ce.ends_at IS NULL OR ce.ends_at>at_time)
 ON CONFLICT (session_id,class_enrollment_id) DO NOTHING;
 UPDATE class_sessions SET state='in_progress',actual_start=at_time WHERE id=s.id;
 INSERT INTO session_delivery_runs(id,session_id,delivery_mode,facilitator_id,state,started_at)
 VALUES(p_run,s.id,s.delivery_mode,actor_id,'running',at_time);
 RETURN p_run;
END $$;