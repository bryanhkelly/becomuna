-- Classroom Connect: learner poll aggregates after explicit activity closure.
-- Staff retain live poll aggregates during an open release.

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
    'pollResults',CASE WHEN a.prompt->>'kind'='poll' AND (staff OR a.closed_at IS NOT NULL) THEN COALESCE((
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