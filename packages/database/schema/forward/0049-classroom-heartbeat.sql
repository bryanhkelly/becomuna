-- Browser transport liveness is not attendance, room presence or verified learning.
ALTER TABLE public.session_device_connections ADD COLUMN IF NOT EXISTS last_contact_at timestamptz;

CREATE OR REPLACE FUNCTION public.guard_device_connection() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $classroom$
DECLARE dr session_delivery_runs%ROWTYPE;
BEGIN
 SELECT * INTO dr FROM session_delivery_runs WHERE id=NEW.run_id FOR SHARE;
 IF TG_OP='UPDATE' THEN
  IF (to_jsonb(NEW)-'disconnected_at'-'last_contact_at') IS DISTINCT FROM (to_jsonb(OLD)-'disconnected_at'-'last_contact_at')
   OR (NEW.last_contact_at IS DISTINCT FROM OLD.last_contact_at AND (
     NEW.last_contact_at IS NULL OR NEW.last_contact_at<COALESCE(OLD.last_contact_at,OLD.connected_at)
     OR NEW.last_contact_at>clock_timestamp() OR OLD.disconnected_at IS NOT NULL
     OR NEW.disconnected_at IS NOT NULL OR dr.state<>'running'))
   OR (OLD.disconnected_at IS NOT NULL AND NEW.disconnected_at IS DISTINCT FROM OLD.disconnected_at)
   OR (NEW.disconnected_at IS NOT NULL AND NEW.disconnected_at<NEW.connected_at)
   OR (dr.ended_at IS NOT NULL AND (NEW.disconnected_at IS NULL OR NEW.disconnected_at>dr.ended_at))
  THEN RAISE EXCEPTION 'invalid device connection closure' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.last_contact_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM session_participants sp WHERE sp.id=NEW.participant_id AND sp.session_id=dr.session_id)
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

CREATE FUNCTION becomuna_auth.instruction_device_heartbeat(p_session uuid,p_digest text,p_connection uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $heartbeat$
DECLARE actor_id uuid; conn session_device_connections%ROWTYPE; r session_delivery_runs%ROWTYPE;
 ce class_enrollments%ROWTYPE; policy site_device_policies%ROWTYPE; at_time timestamptz:=clock_timestamp();
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO conn FROM session_device_connections WHERE id=p_connection;
 SELECT * INTO r FROM session_delivery_runs WHERE id=conn.run_id FOR UPDATE;
 SELECT * INTO conn FROM session_device_connections WHERE id=p_connection FOR UPDATE;
 SELECT enrol.* INTO ce FROM class_enrollments enrol JOIN session_participants sp
  ON sp.class_enrollment_id=enrol.id WHERE sp.id=conn.participant_id AND sp.session_id=r.session_id;
 IF conn.id IS NULL OR conn.disconnected_at IS NOT NULL OR r.state<>'running'
  OR ce.id IS NULL OR ce.person_id<>actor_id OR ce.state<>'active' OR ce.starts_at>at_time
  OR (ce.ends_at IS NOT NULL AND ce.ends_at<=at_time)
  OR NOT EXISTS(SELECT 1 FROM enrollments e WHERE e.id=ce.enrollment_id AND e.state='active'
     AND e.starts_at<=at_time AND (e.ends_at IS NULL OR e.ends_at>at_time))
 THEN RAISE EXCEPTION 'device heartbeat not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_workspace_operation(ce.operation_id);
 SELECT * INTO policy FROM site_device_policies WHERE id=conn.device_policy_id
  AND valid_from<=at_time AND (valid_to IS NULL OR valid_to>at_time);
 IF policy.id IS NULL OR NOT EXISTS(SELECT 1 FROM operation_sites os JOIN sites si ON si.id=os.site_id
    WHERE os.site_id=policy.site_id AND os.operation_id=ce.operation_id AND si.status='active'
     AND os.valid_from<=at_time AND (os.valid_to IS NULL OR os.valid_to>at_time))
  OR policy.id IS DISTINCT FROM (SELECT p.id FROM site_device_policies p WHERE p.site_id=policy.site_id
      AND p.valid_from<=at_time AND (p.valid_to IS NULL OR p.valid_to>at_time) ORDER BY p.revision DESC LIMIT 1)
  OR (conn.registered_device_id IS NULL AND (policy.shared_device_required OR policy.managed_assessments_required))
  OR (conn.registered_device_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM site_device_registrations dev
      WHERE dev.id=conn.registered_device_id AND dev.site_id=policy.site_id AND dev.state='active'
       AND policy.allowed_categories ? dev.category AND (NOT policy.managed_assessments_required OR dev.managed)))
 THEN RAISE EXCEPTION 'device policy rejected heartbeat' USING ERRCODE='check_violation'; END IF;
 IF conn.last_contact_at IS NULL OR conn.last_contact_at<=at_time-interval '10 seconds' THEN
  UPDATE session_device_connections SET last_contact_at=at_time WHERE id=conn.id;
 END IF;
 RETURN conn.id;
END $heartbeat$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_device_heartbeat(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_device_heartbeat(uuid,text,uuid) TO becomuna_app;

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
  'connections',CASE WHEN staff THEN COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'id',dc.id,'participantId',dc.participant_id,'connectedAt',dc.connected_at,
    'lastContactAt',dc.last_contact_at,
    'recentlySeen',dc.last_contact_at IS NOT NULL AND dc.last_contact_at>=now()-interval '45 seconds',
    'deviceType',CASE WHEN dc.registered_device_id IS NULL THEN 'personal' ELSE 'registered' END
   ) ORDER BY dc.connected_at,dc.id) FROM session_device_connections dc
   WHERE dc.run_id=r.id AND dc.disconnected_at IS NULL),'[]'::jsonb) ELSE '[]'::jsonb END,
  'media',CASE WHEN staff THEN COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'assetId',m.asset_id,'title',m.title,'contentType',m.content_type
    ) ORDER BY m.title,m.asset_id) FROM becomuna_auth.instruction_classroom_media(p_run,NULL) m),'[]'::jsonb) ELSE '[]'::jsonb END,
  'playback',(SELECT jsonb_build_object(
    'assetId',ev.asset_id,'title',m.title,'positionSeconds',ev.position_seconds,
    'sequence',ev.sequence,'occurredAt',ev.occurred_at,'serverTime',now(),
    'playing',ev.command='play' OR (ev.command='seek' AND COALESCE((
      SELECT prev.command='play' FROM session_control_events prev WHERE prev.run_id=r.id
       AND prev.asset_id=ev.asset_id AND prev.sequence<ev.sequence AND prev.command IN ('play','pause')
      ORDER BY prev.sequence DESC LIMIT 1),false))
    ) FROM (SELECT e.* FROM session_control_events e WHERE e.run_id=r.id
      AND e.command IN ('play','pause','seek') ORDER BY e.sequence DESC LIMIT 1) ev
    JOIN becomuna_auth.instruction_classroom_media(p_run,NULL) m ON m.asset_id=ev.asset_id),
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
    'options',CASE WHEN a.prompt->>'kind'='poll' THEN a.prompt->'options' ELSE '[]'::jsonb END,
    'pollResults',CASE WHEN staff AND a.prompt->>'kind'='poll' THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('option',opt.value,'count',(
        SELECT count(DISTINCT ar.participant_id) FROM session_activity_responses ar
        WHERE ar.release_id=a.id AND ar.response->>'answer'=opt.value
      )) ORDER BY opt.ordinality)
      FROM jsonb_array_elements_text(a.prompt->'options') WITH ORDINALITY opt(value,ordinality)
    ),'[]'::jsonb) ELSE '[]'::jsonb END,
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
