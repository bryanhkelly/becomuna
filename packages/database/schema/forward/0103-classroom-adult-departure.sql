-- WS-CLASSROOM-CONNECT adult voluntary departure.
-- Adults may leave voluntarily: an adult's open room presence never prevents
-- the primary from ending room duty or the facilitator from finishing the run.
-- Adulthood is the canonical operation-scoped birth date at least 18 years
-- before the session's local calendar date. A learner with no recorded birth
-- date, a minor, or a session whose calendar time zone cannot be resolved
-- still requires supervision until staff record departure, so no existing
-- safeguard is weakened. Authorized pickup is unchanged. Adults still present
-- at closure have their presence closed at the closure time.

-- Internal: true while a block holds an open presence that is not a verified
-- adult on the session's local date. Invoked only by the owner-defined
-- commands below; not executable by PUBLIC or the application role.
CREATE FUNCTION becomuna_auth.instruction_block_requires_supervision(
 p_block uuid,p_at timestamptz
) RETURNS boolean LANGUAGE plpgsql STABLE SET search_path=public,pg_temp AS $$
DECLARE local_date date; v_operation uuid;
BEGIN
 BEGIN
  SELECT (p_at AT TIME ZONE cal.timezone)::date,b.operation_id INTO local_date,v_operation
  FROM supervision_blocks b JOIN calendar_events ev ON ev.id=b.event_id
  JOIN calendars cal ON cal.id=ev.calendar_id
  WHERE b.id=p_block;
 EXCEPTION WHEN invalid_parameter_value THEN local_date:=NULL;
 END;
 RETURN EXISTS(
  SELECT 1 FROM physical_presence pp
  WHERE pp.block_id=p_block AND pp.departed_at IS NULL
   AND NOT EXISTS(
    SELECT 1 FROM person_operation_profiles pop
    WHERE pop.person_id=pp.person_id AND pop.operation_id=v_operation
     AND local_date IS NOT NULL AND pop.birth_date IS NOT NULL
     AND pop.birth_date<=local_date-interval '18 years'
   )
 );
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.instruction_block_requires_supervision(uuid,timestamptz) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.finish_instructional_session(
 p_session uuid,p_digest text,p_run uuid,p_event uuid,p_request uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; r session_delivery_runs%ROWTYPE; s class_sessions%ROWTYPE;
 c classes%ROWTYPE; d deployments%ROWTYPE; at_time timestamptz; next_seq bigint;
BEGIN
 v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run FOR UPDATE;
 IF r.id IS NULL THEN RAISE EXCEPTION 'delivery not found' USING ERRCODE='no_data_found'; END IF;
 SELECT * INTO s FROM class_sessions WHERE id=r.session_id FOR UPDATE;
 SELECT * INTO c FROM classes WHERE id=s.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF NOT EXISTS(
  SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id AND ss.person_id=v_actor
 ) OR NOT becomuna_auth.has_role_permission(
  d.operation_id,d.id,c.id,'manage_delivery'
 ) OR (
  s.delivery_mode='facilitated' AND NOT EXISTS(
   SELECT 1 FROM supervision_blocks b
   JOIN supervision_staff ss ON ss.block_id=b.id AND ss.person_id=v_actor
   WHERE b.event_id=s.event_id AND (
    SELECT de.kind FROM supervision_duty_events de
    WHERE de.supervision_staff_id=ss.id ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1
   ) IN ('check_in','check_out')
  )
 ) THEN RAISE EXCEPTION 'session management not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF r.state='ended' AND EXISTS(
  SELECT 1 FROM session_control_events ev WHERE ev.id=p_event AND ev.run_id=r.id
   AND ev.request_key=p_request AND ev.actor_id=v_actor AND ev.command='end'
 ) THEN RETURN r.id; END IF;
 IF r.state<>'running' OR s.state<>'in_progress' THEN
  RAISE EXCEPTION 'delivery is not running' USING ERRCODE='check_violation';
 END IF;
 at_time:=clock_timestamp();
 IF EXISTS(
  SELECT 1 FROM supervision_blocks b
  WHERE b.event_id=s.event_id
   AND becomuna_auth.instruction_block_requires_supervision(b.id,at_time)
 ) THEN RAISE EXCEPTION 'room has learners still checked in' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(
  SELECT 1 FROM supervision_blocks b JOIN supervision_duty_events de ON de.block_id=b.id
  JOIN supervision_staff ss ON ss.id=de.supervision_staff_id
  WHERE b.event_id=s.event_id AND de.kind='check_in'
   AND ss.released_at IS NULL
   AND NOT EXISTS(
    SELECT 1 FROM supervision_duty_events closed
    WHERE closed.supervision_staff_id=de.supervision_staff_id
     AND closed.kind IN ('check_out','handoff')
     AND closed.occurred_at>de.occurred_at
   )
 ) THEN RAISE EXCEPTION 'session still has open supervision duty' USING ERRCODE='check_violation'; END IF;
 -- Only adults can remain open here; their voluntary departure is recorded at
 -- closure.
 UPDATE physical_presence pp SET departed_at=at_time
 FROM supervision_blocks b
 WHERE pp.block_id=b.id AND b.event_id=s.event_id AND pp.departed_at IS NULL;
 SELECT COALESCE(max(sequence),0)+1 INTO next_seq FROM session_control_events WHERE run_id=r.id;
 INSERT INTO session_control_events(id,run_id,actor_id,sequence,command,occurred_at,request_key)
 VALUES(p_event,r.id,v_actor,next_seq,'end',at_time,p_request);
 UPDATE session_activity_releases SET closed_at=at_time WHERE run_id=r.id AND closed_at IS NULL;
 UPDATE session_device_connections SET disconnected_at=at_time
 WHERE run_id=r.id AND disconnected_at IS NULL;
 UPDATE session_delivery_runs
 SET state='ended',ended_at=at_time,pairing_digest=NULL,pairing_expires_at=NULL WHERE id=r.id;
 UPDATE class_sessions SET state='completed',actual_end=at_time WHERE id=s.id;
 UPDATE calendar_events SET state='completed' WHERE id=s.event_id;
 UPDATE resource_reservations SET state='released' WHERE event_id=s.event_id AND state IN ('held','confirmed');
 RETURN r.id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.finish_instructional_session(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.finish_instructional_session(uuid,text,uuid,uuid,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_record_supervision_duty(
 p_session uuid,p_digest text,p_supervision_staff uuid,p_event uuid,p_request uuid,p_action text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; ss supervision_staff%ROWTYPE; b supervision_blocks%ROWTYPE;
 ev calendar_events%ROWTYPE; last_kind text; decision_id uuid; at_time timestamptz;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO ss FROM supervision_staff WHERE id=p_supervision_staff FOR UPDATE;
 SELECT * INTO b FROM supervision_blocks WHERE id=ss.block_id FOR UPDATE;
 SELECT * INTO ev FROM calendar_events WHERE id=b.event_id;
 IF ss.id IS NULL OR ss.person_id<>actor_id
  OR p_action NOT IN ('check_in','check_out') THEN
  RAISE EXCEPTION 'supervision duty not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF EXISTS(SELECT 1 FROM supervision_duty_events de WHERE de.id=p_event) THEN
  IF EXISTS(
   SELECT 1 FROM supervision_duty_events de WHERE de.id=p_event
    AND de.supervision_staff_id=ss.id AND de.request_key=p_request
    AND de.kind=p_action AND de.person_id=actor_id
  ) THEN RETURN p_event; END IF;
  RAISE EXCEPTION 'supervision duty replay mismatch'
    USING ERRCODE='unique_violation';
 END IF;
 IF ss.released_at IS NOT NULL THEN
  RAISE EXCEPTION 'supervision duty not authorized'
    USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT de.kind INTO last_kind FROM supervision_duty_events de
 WHERE de.supervision_staff_id=ss.id ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1;
 IF ev.state<>'scheduled' OR clock_timestamp()<ev.starts_at OR clock_timestamp()>=ev.ends_at
  OR (p_action='check_in' AND last_kind='check_in')
  OR (p_action='check_out' AND last_kind IS DISTINCT FROM 'check_in') THEN
  RAISE EXCEPTION 'supervision duty transition unavailable' USING ERRCODE='check_violation';
 END IF;
 IF p_action='check_in' THEN
  SELECT ed.id INTO decision_id FROM staffing_eligibility_decisions ed
  WHERE ed.staff_assignment_id=ss.staff_assignment_id AND ed.is_current AND ed.decision='eligible'
   AND ed.evaluated_at<=clock_timestamp() AND (ed.valid_to IS NULL OR ed.valid_to>clock_timestamp())
  ORDER BY ed.evaluated_at DESC,ed.id DESC LIMIT 1;
  IF decision_id IS NULL THEN RAISE EXCEPTION 'staff eligibility unavailable' USING ERRCODE='check_violation'; END IF;
 ELSIF ss.role='primary' AND becomuna_auth.instruction_block_requires_supervision(
  b.id,clock_timestamp()
 ) THEN RAISE EXCEPTION 'primary cannot leave learners unattended' USING ERRCODE='check_violation'; END IF;
 at_time:=clock_timestamp();
 INSERT INTO supervision_duty_events(
  id,block_id,person_id,kind,occurred_at,recorded_by,
  supervision_staff_id,staff_assignment_id,request_key
 ) VALUES(p_event,b.id,actor_id,p_action,at_time,actor_id,ss.id,ss.staff_assignment_id,p_request);
 IF p_action='check_in' THEN
  INSERT INTO supervision_duty_eligibility_pins(
   id,duty_event_id,decision_id,staff_assignment_id,decision
  ) VALUES(gen_random_uuid(),p_event,decision_id,ss.staff_assignment_id,'eligible');
 ELSE
  UPDATE supervision_staff SET released_at=at_time WHERE id=ss.id;
 END IF;
 RETURN p_event;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.instruction_record_supervision_duty(uuid,text,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_record_supervision_duty(uuid,text,uuid,uuid,uuid,text) TO becomuna_app;
