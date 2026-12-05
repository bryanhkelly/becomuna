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
 staff:=COALESCE(becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'manage_delivery'),false)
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
  'sites',COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'id',si.id,'name',si.name,'personalAllowed',NOT pol.shared_device_required AND NOT pol.managed_assessments_required,
    'allowedCategories',COALESCE((SELECT jsonb_agg(category) FROM jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(pol.allowed_categories)='array' THEN pol.allowed_categories ELSE '[]'::jsonb END
    ) category WHERE category IN ('phone','tablet','laptop','desktop')),'[]'::jsonb)
   ) ORDER BY si.name,si.id)
   FROM operation_sites os JOIN sites si ON si.id=os.site_id
   JOIN LATERAL (SELECT policy.* FROM site_device_policies policy WHERE policy.site_id=si.id
     AND policy.valid_from<=now() AND (policy.valid_to IS NULL OR policy.valid_to>now())
     ORDER BY policy.revision DESC LIMIT 1) pol ON true
   WHERE os.operation_id=d.operation_id AND si.status='active' AND si.kind='physical'
    AND os.valid_from<=now() AND (os.valid_to IS NULL OR os.valid_to>now())
    AND EXISTS(SELECT 1 FROM spaces room JOIN resource_reservations rr ON rr.space_id=room.id
     WHERE room.site_id=si.id AND room.status='active' AND room.kind<>'virtual'
      AND rr.event_id=s.event_id AND rr.state='confirmed' AND rr.starts_at<=now() AND rr.ends_at>now())
  ),'[]'::jsonb),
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

-- Personal devices are browser connections, not institutional asset registrations.
-- The current site policy is pinned without inventing a registered device or a
-- physical-presence observation. Legacy unpinned connections remain readable.
CREATE OR REPLACE FUNCTION public.guard_device_connection() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $classroom$
DECLARE dr session_delivery_runs%ROWTYPE;
BEGIN
 SELECT * INTO dr FROM session_delivery_runs WHERE id=NEW.run_id FOR SHARE;
 IF TG_OP='UPDATE' THEN
  IF (to_jsonb(NEW)-'disconnected_at') IS DISTINCT FROM (to_jsonb(OLD)-'disconnected_at')
   OR (OLD.disconnected_at IS NOT NULL AND NEW.disconnected_at IS DISTINCT FROM OLD.disconnected_at)
   OR (NEW.disconnected_at IS NOT NULL AND NEW.disconnected_at<NEW.connected_at)
   OR (dr.ended_at IS NOT NULL AND (NEW.disconnected_at IS NULL OR NEW.disconnected_at>dr.ended_at))
  THEN RAISE EXCEPTION 'invalid device connection closure' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM session_participants sp WHERE sp.id=NEW.participant_id AND sp.session_id=dr.session_id)
  OR NEW.connected_at<dr.started_at OR (NEW.disconnected_at IS NOT NULL AND NEW.disconnected_at<NEW.connected_at)
  OR dr.state<>'running'
  OR (dr.ended_at IS NOT NULL AND (NEW.disconnected_at IS NULL OR NEW.disconnected_at>dr.ended_at))
  OR (NEW.registered_device_id IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM site_device_registrations dev JOIN site_device_policies pol ON pol.site_id=dev.site_id
   JOIN class_sessions cs ON cs.id=dr.session_id JOIN classes c ON c.id=cs.class_id
   JOIN deployments dp ON dp.id=c.deployment_id JOIN operation_sites os ON os.operation_id=dp.operation_id AND os.site_id=dev.site_id
   WHERE dev.id=NEW.registered_device_id AND pol.id=NEW.device_policy_id AND dev.state='active'
    AND pol.valid_from<=NEW.connected_at AND (pol.valid_to IS NULL OR pol.valid_to>NEW.connected_at)
    AND os.valid_from<=NEW.connected_at AND (os.valid_to IS NULL OR os.valid_to>NEW.connected_at)
    AND pol.allowed_categories ? dev.category
  ))
  OR (NEW.registered_device_id IS NULL AND NEW.device_policy_id IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM site_device_policies pol JOIN class_sessions cs ON cs.id=dr.session_id
   JOIN classes c ON c.id=cs.class_id JOIN deployments dp ON dp.id=c.deployment_id
   JOIN operation_sites os ON os.operation_id=dp.operation_id AND os.site_id=pol.site_id
   WHERE pol.id=NEW.device_policy_id AND NOT pol.shared_device_required AND NOT pol.managed_assessments_required
    AND pol.valid_from<=NEW.connected_at AND (pol.valid_to IS NULL OR pol.valid_to>NEW.connected_at)
    AND os.valid_from<=NEW.connected_at AND (os.valid_to IS NULL OR os.valid_to>NEW.connected_at)
  ))
 THEN RAISE EXCEPTION 'invalid delivery device connection' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $classroom$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_pair_personal_device(
 p_session uuid,p_digest text,p_run uuid,p_participant uuid,p_connection uuid,
 p_client uuid,p_site uuid,p_category text,p_pairing_digest text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $classroom$
DECLARE actor_id uuid; r session_delivery_runs%ROWTYPE; s class_sessions%ROWTYPE;
 sp session_participants%ROWTYPE; ce class_enrollments%ROWTYPE;
 policy site_device_policies%ROWTYPE; prior session_device_connections%ROWTYPE;
 at_time timestamptz:=clock_timestamp();
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run FOR UPDATE;
 SELECT * INTO s FROM class_sessions WHERE id=r.session_id;
 SELECT * INTO sp FROM session_participants WHERE id=p_participant AND session_id=r.session_id;
 SELECT * INTO ce FROM class_enrollments WHERE id=sp.class_enrollment_id;
 IF r.id IS NULL OR r.state<>'running' OR s.state<>'in_progress' OR sp.id IS NULL
  OR ce.id IS NULL OR ce.person_id<>actor_id OR ce.state<>'active' OR ce.starts_at>at_time
  OR (ce.ends_at IS NOT NULL AND ce.ends_at<=at_time)
  OR NOT EXISTS(SELECT 1 FROM enrollments e WHERE e.id=ce.enrollment_id AND e.state='active'
   AND e.starts_at<=at_time AND (e.ends_at IS NULL OR e.ends_at>at_time))
  OR r.pairing_digest IS DISTINCT FROM p_pairing_digest
  OR r.pairing_expires_at IS NULL OR r.pairing_expires_at<=at_time
  OR p_site IS NULL OR p_category IS NULL OR p_category NOT IN ('phone','tablet','laptop','desktop')
 THEN RAISE EXCEPTION 'personal pairing not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_workspace_operation(ce.operation_id);
 IF NOT EXISTS(
  SELECT 1 FROM operation_sites os JOIN sites si ON si.id=os.site_id
  WHERE os.operation_id=ce.operation_id AND os.site_id=p_site AND si.status='active' AND si.kind='physical'
   AND os.valid_from<=at_time AND (os.valid_to IS NULL OR os.valid_to>at_time)
 ) OR NOT (
  EXISTS(SELECT 1 FROM spaces room JOIN resource_reservations rr ON rr.space_id=room.id
   WHERE room.site_id=p_site AND room.status='active' AND room.kind<>'virtual' AND rr.event_id=s.event_id
    AND rr.state='confirmed' AND rr.starts_at<=at_time AND rr.ends_at>at_time)
  OR EXISTS(SELECT 1 FROM supervision_blocks b JOIN spaces room ON room.id=b.space_id
   JOIN supervision_staff ss ON ss.block_id=b.id AND ss.role='primary'
   JOIN staff_assignments sa ON sa.id=ss.staff_assignment_id AND sa.operation_id=b.operation_id AND sa.person_id=ss.person_id
   WHERE b.event_id=s.event_id AND b.operation_id=ce.operation_id AND room.site_id=p_site AND room.status='active'
    AND room.kind<>'virtual' AND ss.assigned_at<=at_time AND ss.released_at IS NULL
    AND sa.valid_from<=at_time AND (sa.valid_to IS NULL OR sa.valid_to>at_time)
    AND (SELECT de.kind FROM supervision_duty_events de WHERE de.supervision_staff_id=ss.id
     AND de.occurred_at<=at_time ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1)='check_in')
 ) THEN RAISE EXCEPTION 'device site mismatch' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO policy FROM site_device_policies WHERE site_id=p_site AND valid_from<=at_time
  AND (valid_to IS NULL OR valid_to>at_time) ORDER BY revision DESC LIMIT 1 FOR SHARE;
 -- Unattested personal devices cannot satisfy managed or shared-device mandates.
 IF policy.id IS NULL OR policy.shared_device_required OR policy.managed_assessments_required
  OR NOT (policy.allowed_categories @> jsonb_build_array(p_category))
 THEN RAISE EXCEPTION 'personal device policy rejected pairing' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO prior FROM session_device_connections WHERE id=p_connection;
 IF prior.id IS NOT NULL THEN
  IF prior.run_id=r.id AND prior.participant_id=sp.id AND prior.client_id=p_client
   AND prior.registered_device_id IS NULL AND prior.device_policy_id=policy.id
   AND prior.disconnected_at IS NULL THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'device connection replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(SELECT 1 FROM session_device_connections dc
  WHERE dc.run_id=r.id AND dc.participant_id=sp.id AND dc.disconnected_at IS NULL)
 THEN RAISE EXCEPTION 'participant already paired' USING ERRCODE='unique_violation'; END IF;
 INSERT INTO session_device_connections(id,run_id,participant_id,client_id,connected_at,device_policy_id)
 VALUES(p_connection,r.id,sp.id,p_client,at_time,policy.id);
 RETURN p_connection;
END $classroom$;

REVOKE ALL ON FUNCTION becomuna_auth.instruction_pair_personal_device(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_pair_personal_device(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text) TO becomuna_app;
