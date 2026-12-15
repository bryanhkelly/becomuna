-- Classroom Connect: pairing-scoped presentation readback for shared displays.

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_classroom_presentation_state(
 p_run uuid, p_pairing_digest text
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $presentation$
DECLARE r session_delivery_runs%ROWTYPE; s class_sessions%ROWTYPE;
 c classes%ROWTYPE; d deployments%ROWTYPE; result jsonb;
BEGIN
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run;
 SELECT * INTO s FROM class_sessions WHERE id=r.session_id;
 SELECT * INTO c FROM classes WHERE id=s.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF r.id IS NULL THEN RETURN NULL; END IF;
 PERFORM becomuna_auth.require_workspace_operation(d.operation_id);
 IF r.state='ended' THEN
  SELECT jsonb_build_object(
   'runId',r.id,'occurrenceId',s.id,'classId',c.id,'state',r.state,
   'role','presentation','participantId',NULL,'connectionId',NULL,
   'openConnectionCount',NULL,'connections','[]'::jsonb,'sites','[]'::jsonb,
   'media','[]'::jsonb,'pairingExpiresAt',NULL,'playback',NULL,'activities','[]'::jsonb
  ) INTO result;
  RETURN result;
 END IF;
 IF r.state<>'running' OR p_pairing_digest IS NULL OR length(p_pairing_digest)<32
  OR r.pairing_digest IS DISTINCT FROM p_pairing_digest
  OR r.pairing_expires_at IS NULL OR r.pairing_expires_at<=now()
 THEN RETURN NULL; END IF;
 SELECT jsonb_build_object(
  'runId',r.id,'occurrenceId',s.id,'classId',c.id,'state',r.state,
  'role','presentation','participantId',NULL,'connectionId',NULL,
  'openConnectionCount',NULL,'connections','[]'::jsonb,'sites','[]'::jsonb,
  'media','[]'::jsonb,
  'pairingExpiresAt',r.pairing_expires_at,
  'playback',(SELECT jsonb_build_object(
    'assetId',ev.asset_id,'title',m.title,'positionSeconds',ev.position_seconds,
    'sequence',ev.sequence,'occurredAt',ev.occurred_at,'serverTime',now(),
    'playing',ev.command='play' OR (ev.command='seek' AND COALESCE((
      SELECT prev.command='play' FROM session_control_events prev WHERE prev.run_id=r.id
       AND prev.asset_id=ev.asset_id AND prev.sequence<ev.sequence AND prev.command IN ('play','pause')
      ORDER BY prev.sequence DESC LIMIT 1),false))
    ) FROM (SELECT e.* FROM session_control_events e WHERE e.run_id=r.id
      AND e.command IN ('play','pause','seek') ORDER BY e.sequence DESC LIMIT 1) ev
    JOIN becomuna_auth.instruction_classroom_eligible_media(s.id,NULL) m ON m.asset_id=ev.asset_id),
  'activities',COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'id',a.id,'title',CASE WHEN jsonb_typeof(a.prompt->'title')='string' THEN a.prompt->>'title' ELSE 'Instructional activity' END,
    'body',CASE WHEN jsonb_typeof(a.prompt->'body')='string' THEN a.prompt->>'body' ELSE '' END,
    'options',CASE WHEN a.prompt->>'kind'='poll' THEN a.prompt->'options' ELSE '[]'::jsonb END,
    'pollResults',CASE WHEN a.prompt->>'kind'='poll' THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('option',opt.value,'count',(
        SELECT count(DISTINCT ar.participant_id) FROM session_activity_responses ar
        WHERE ar.release_id=a.id AND ar.response->>'answer'=opt.value
      )) ORDER BY opt.ordinality)
      FROM jsonb_array_elements_text(a.prompt->'options') WITH ORDINALITY opt(value,ordinality)
    ),'[]'::jsonb) ELSE '[]'::jsonb END,
    'releasedAt',a.released_at,'closedAt',a.closed_at,
    'responseId',NULL,'responseCount',NULL
   ) ORDER BY a.released_at DESC,a.id DESC) FROM (
    SELECT rel.* FROM session_activity_releases rel WHERE rel.run_id=r.id
    ORDER BY rel.released_at DESC,rel.id DESC LIMIT 50
   ) a),'[]'::jsonb)
 ) INTO result;
 RETURN result;
END $presentation$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_classroom_presentation_state(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_classroom_presentation_state(uuid,text) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_classroom_presentation_media(
 p_run uuid, p_pairing_digest text, p_asset uuid
) RETURNS TABLE(asset_id uuid,upload_id uuid,activity_id uuid,title text,content_type text,
 byte_size integer,organization_id uuid,class_organization_id uuid,operation_id uuid,sha256 text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $presentation$
DECLARE v_scope record;
BEGIN
 IF p_pairing_digest IS NULL OR length(p_pairing_digest)<32 OR p_asset IS NULL THEN RETURN; END IF;
 SELECT r.id AS run_id,s.id AS occurrence_id,d.operation_id
   INTO v_scope
 FROM session_delivery_runs r
 JOIN class_sessions s ON s.id=r.session_id
 JOIN classes c ON c.id=s.class_id
 JOIN deployments d ON d.id=c.deployment_id
 WHERE r.id=p_run AND r.state='running' AND s.state='in_progress'
  AND r.pairing_digest IS NOT DISTINCT FROM p_pairing_digest
  AND r.pairing_expires_at IS NOT NULL AND r.pairing_expires_at>now();
 IF NOT FOUND THEN RETURN; END IF;
 PERFORM becomuna_auth.require_workspace_operation(v_scope.operation_id);
 RETURN QUERY SELECT m.* FROM becomuna_auth.instruction_classroom_eligible_media(v_scope.occurrence_id,p_asset) m;
END $presentation$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_classroom_presentation_media(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_classroom_presentation_media(uuid,text,uuid) TO becomuna_app;