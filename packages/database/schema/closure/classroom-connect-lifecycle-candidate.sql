-- Classroom Connect: scoped readback, personal pairing and explicit activity closure.
-- Candidate for allocation by the serial migration owner. No new Class, run or
-- enrollment table; no device event is evidence of physical presence or attendance.

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_classroom_state(p_run uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $classroom$
DECLARE r session_delivery_runs%ROWTYPE; s class_sessions%ROWTYPE;
 c classes%ROWTYPE; d deployments%ROWTYPE; actor_id uuid:=becomuna_auth.actor();
 own_participant uuid; participant_count integer; staff boolean; result jsonb;
BEGIN
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run;
 SELECT * INTO s FROM class_sessions WHERE id=r.session_id;
 SELECT * INTO c FROM classes WHERE id=s.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF r.id IS NULL OR actor_id IS NULL THEN RETURN NULL; END IF;
 PERFORM becomuna_auth.require_workspace_operation(d.operation_id);
 staff:=becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'manage_delivery')
  AND EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id
   AND ss.person_id=actor_id AND ss.role IN ('teacher','instructor','facilitator'));
 SELECT count(*),min(sp.id::text)::uuid INTO participant_count,own_participant
 FROM session_participants sp JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
 JOIN enrollments e ON e.id=ce.enrollment_id
 WHERE sp.session_id=s.id AND ce.person_id=actor_id AND ce.state='active'
  AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
  AND e.state='active' AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now());
 IF NOT staff AND participant_count<>1 THEN RETURN NULL; END IF;
 IF staff THEN own_participant:=NULL; END IF;
 SELECT jsonb_build_object(
  'runId',r.id,'occurrenceId',s.id,'classId',c.id,'state',r.state,
  'role',CASE WHEN staff THEN 'facilitator' ELSE 'learner' END,
  'participantId',own_participant,
  'connectionId',(SELECT dc.id FROM session_device_connections dc
    WHERE dc.run_id=r.id AND dc.participant_id=own_participant AND dc.disconnected_at IS NULL
    ORDER BY dc.connected_at DESC,dc.id DESC LIMIT 1),
  'openConnectionCount',CASE WHEN staff THEN (SELECT count(DISTINCT dc.participant_id)
    FROM session_device_connections dc WHERE dc.run_id=r.id AND dc.disconnected_at IS NULL) END,
  'pairingExpiresAt',CASE WHEN staff AND r.state='running' THEN r.pairing_expires_at END,
  'activities',COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'id',a.id,'title',CASE WHEN jsonb_typeof(a.prompt->'title')='string' THEN a.prompt->>'title' ELSE 'Instructional activity' END,
    'body',CASE WHEN jsonb_typeof(a.prompt->'body')='string' THEN a.prompt->>'body' ELSE '' END,
    'releasedAt',a.released_at,'closedAt',a.closed_at,
    'responseId',(SELECT ar.id FROM session_activity_responses ar
      WHERE ar.release_id=a.id AND ar.participant_id=own_participant
      ORDER BY ar.submitted_at DESC,ar.id DESC LIMIT 1),
    'responseCount',CASE WHEN staff THEN (SELECT count(DISTINCT ar.participant_id)
      FROM session_activity_responses ar WHERE ar.release_id=a.id) END
   ) ORDER BY a.released_at DESC,a.id DESC) FROM (
    SELECT rel.* FROM session_activity_releases rel WHERE rel.run_id=r.id
     AND (staff OR EXISTS(SELECT 1 FROM session_device_connections dc
        WHERE dc.run_id=r.id AND dc.participant_id=own_participant AND dc.disconnected_at IS NULL)
      OR EXISTS(SELECT 1 FROM session_activity_responses ar WHERE ar.release_id=rel.id AND ar.participant_id=own_participant))
    ORDER BY rel.released_at DESC,rel.id DESC LIMIT 50
   ) a),'[]'::jsonb)
 ) INTO result;
 RETURN result;
END $classroom$;

REVOKE ALL ON FUNCTION becomuna_auth.instruction_classroom_state(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_classroom_state(uuid) TO becomuna_app;

-- A close event shares the existing run lock/sequence and immutable request key.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_close_activity(
 p_session uuid,p_digest text,p_release uuid,p_event uuid,p_request uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $classroom$
DECLARE actor_id uuid; r session_delivery_runs%ROWTYPE; rel session_activity_releases%ROWTYPE;
 prior session_control_events%ROWTYPE; at_time timestamptz; next_seq bigint;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO rel FROM session_activity_releases WHERE id=p_release;
 SELECT * INTO r FROM session_delivery_runs WHERE id=rel.run_id FOR UPDATE;
 IF r.id IS NULL THEN RAISE EXCEPTION 'activity not found' USING ERRCODE='no_data_found'; END IF;
 PERFORM becomuna_auth.require_session_staff(r.session_id,actor_id);
 SELECT * INTO rel FROM session_activity_releases WHERE id=p_release FOR UPDATE;
 SELECT * INTO prior FROM session_control_events WHERE id=p_event OR (run_id=r.id AND request_key=p_request);
 IF prior.id IS NOT NULL THEN
  IF prior.id=p_event AND prior.run_id=r.id AND prior.actor_id=actor_id
   AND prior.command='close' AND prior.request_key=p_request AND rel.closed_at=prior.occurred_at
  THEN RETURN rel.id; END IF;
  RAISE EXCEPTION 'activity closure replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF r.state<>'running' OR rel.closed_at IS NOT NULL
 THEN RAISE EXCEPTION 'activity is not open' USING ERRCODE='check_violation'; END IF;
 at_time:=clock_timestamp();
 SELECT COALESCE(max(sequence),0)+1 INTO next_seq FROM session_control_events WHERE run_id=r.id;
 UPDATE session_activity_releases SET closed_at=at_time WHERE id=rel.id;
 INSERT INTO session_control_events(id,run_id,actor_id,sequence,command,occurred_at,request_key)
 VALUES(p_event,r.id,actor_id,next_seq,'close',at_time,p_request);
 RETURN rel.id;
END $classroom$;

REVOKE ALL ON FUNCTION becomuna_auth.instruction_close_activity(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_close_activity(uuid,text,uuid,uuid,uuid) TO becomuna_app;

-- Serialize response acceptance with run/individual release closure. Keep
-- prior request evidence immutable and permit an exact authorized replay.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_record_activity_response(
 p_session uuid,p_digest text,p_release uuid,p_participant uuid,p_response_id uuid,
 p_submission uuid,p_response jsonb,p_assisted boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $classroom$
DECLARE actor_id uuid; rel session_activity_releases%ROWTYPE; r session_delivery_runs%ROWTYPE;
 sp session_participants%ROWTYPE; ce class_enrollments%ROWTYPE; prior session_activity_responses%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO rel FROM session_activity_releases WHERE id=p_release;
 SELECT * INTO r FROM session_delivery_runs WHERE id=rel.run_id FOR UPDATE;
 SELECT * INTO rel FROM session_activity_releases WHERE id=p_release FOR UPDATE;
 SELECT * INTO sp FROM session_participants WHERE id=p_participant;
 SELECT * INTO ce FROM class_enrollments WHERE id=sp.class_enrollment_id;
 IF rel.id IS NULL OR r.id IS NULL OR sp.id IS NULL OR sp.session_id<>r.session_id OR ce.id IS NULL
  OR ce.state<>'active' OR ce.starts_at>clock_timestamp()
  OR (ce.ends_at IS NOT NULL AND ce.ends_at<=clock_timestamp())
  OR NOT EXISTS(SELECT 1 FROM enrollments e WHERE e.id=ce.enrollment_id AND e.state='active'
     AND e.starts_at<=clock_timestamp() AND (e.ends_at IS NULL OR e.ends_at>clock_timestamp()))
  OR p_response IS NULL OR p_assisted IS NULL
  OR NOT (p_assisted=false AND ce.person_id=actor_id OR p_assisted=true AND EXISTS(
    SELECT 1 FROM session_staff ss WHERE ss.session_id=r.session_id AND ss.person_id=actor_id
    AND ss.role IN ('teacher','instructor','facilitator')))
 THEN RAISE EXCEPTION 'activity response not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_workspace_operation(ce.operation_id);
 IF p_assisted THEN PERFORM becomuna_auth.require_session_staff(r.session_id,actor_id); END IF;
 SELECT * INTO prior FROM session_activity_responses WHERE id=p_response_id;
 IF prior.id IS NOT NULL THEN
  IF prior.release_id=rel.id AND prior.participant_id=sp.id
    AND prior.client_submission_id=p_submission AND prior.response=p_response
    AND prior.recorded_by=actor_id AND prior.assisted=p_assisted THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'activity response replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF r.state<>'running' OR rel.closed_at IS NOT NULL
 THEN RAISE EXCEPTION 'activity response not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 INSERT INTO session_activity_responses(id,release_id,participant_id,recorded_by,client_submission_id,response,assisted,submitted_at)
 VALUES(p_response_id,rel.id,sp.id,actor_id,p_submission,p_response,p_assisted,clock_timestamp());
 RETURN p_response_id;
END $classroom$;
