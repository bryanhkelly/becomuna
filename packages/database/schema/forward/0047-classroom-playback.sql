-- Native classroom playback shares the immutable session control event sequence.
-- Only scheduled, adopted, published, rights-cleared, verified video may be used.
CREATE FUNCTION becomuna_auth.instruction_classroom_media(p_run uuid,p_asset uuid)
RETURNS TABLE(asset_id uuid,upload_id uuid,activity_id uuid,title text,content_type text,
 byte_size integer,organization_id uuid,class_organization_id uuid,operation_id uuid,sha256 text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $media$
DECLARE v_actor uuid:=becomuna_auth.actor();
BEGIN
  IF v_actor IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT DISTINCT ON (asset.id) asset.id,f.id,a.id,a.title,f.content_type,f.byte_size,f.organization_id,
    op.operator_id,op.id,f.sha256
  FROM session_delivery_runs r
  JOIN class_sessions session_row ON session_row.id=r.session_id
  JOIN classes c ON c.id=session_row.class_id
  JOIN deployments d ON d.id=c.deployment_id
  JOIN operations op ON op.id=d.operation_id AND op.status='active'
  JOIN class_curriculum_adoptions cca ON cca.class_id=c.id
    AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
  JOIN course_adoptions ca ON ca.id=cca.adoption_id AND ca.operation_id=op.id
    AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
  JOIN course_versions cv ON cv.id=ca.course_version_id AND cv.state='published'
  JOIN course_units u ON u.course_version_id=cv.id
  JOIN lessons l ON l.unit_id=u.id
  JOIN activities a ON a.lesson_id=l.id
  JOIN session_activities sa ON sa.session_id=session_row.id AND sa.activity_id=a.id
  JOIN activity_assets aa ON aa.activity_id=a.id
  JOIN assets asset ON asset.id=aa.asset_id
  JOIN file_upload_intents f ON f.activated_asset_id=asset.id
    AND f.organization_id=asset.owner_id AND f.sha256=asset.digest
    AND f.content_type=asset.mime_type AND f.state='verified'
    AND f.recipient_id IS NULL AND f.assignment_revision_id IS NULL
  JOIN LATERAL (
    SELECT m.id FROM content_manifests m WHERE m.course_version_id=cv.id
      AND m.published_at<=now() ORDER BY m.published_at DESC,m.id DESC LIMIT 1
  ) manifest ON true
  JOIN content_manifest_items item ON item.manifest_id=manifest.id
    AND item.asset_id=asset.id AND item.digest=asset.digest AND item.usage_kind='instruction'
  JOIN asset_rights_grants pinned ON pinned.id=item.rights_grant_id
    AND pinned.asset_id=asset.id AND pinned.purpose=item.usage_kind
    AND pinned.revoked_at IS NULL AND pinned.valid_from<=now()
    AND (pinned.valid_to IS NULL OR pinned.valid_to>now())
  WHERE r.id=p_run AND r.state='running' AND session_row.state='in_progress'
    AND c.state='active' AND d.state='active'
    AND (p_asset IS NULL OR asset.id=p_asset)
    AND f.content_type IN ('video/mp4','video/webm')
    AND becomuna_auth.require_workspace_operation(op.id)=op.id
    AND (
      (becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'manage_delivery')
       AND EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=session_row.id
        AND ss.person_id=v_actor AND ss.role IN ('teacher','instructor','facilitator')))
      OR (
        asset.id=(SELECT ev.asset_id FROM session_control_events ev WHERE ev.run_id=r.id
          AND ev.command IN ('play','pause','seek') ORDER BY ev.sequence DESC LIMIT 1)
        AND EXISTS(SELECT 1 FROM session_participants sp
         JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
         JOIN enrollments e ON e.id=ce.enrollment_id
         JOIN session_device_connections dc ON dc.participant_id=sp.id AND dc.run_id=r.id AND dc.disconnected_at IS NULL
         WHERE sp.session_id=session_row.id AND ce.person_id=v_actor AND ce.state='active'
          AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
          AND e.state='active' AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now()))
      )
    )
    AND (SELECT review.decision FROM publication_review_decisions review
      WHERE review.course_version_id=cv.id
      ORDER BY review.decided_at DESC,review.id DESC LIMIT 1)='approved'
    AND EXISTS (
      SELECT 1 FROM asset_rights_grants applicable
      WHERE applicable.asset_id=asset.id AND applicable.grantee_id=op.operator_id
        AND applicable.purpose=item.usage_kind AND applicable.revoked_at IS NULL
        AND applicable.valid_from<=now()
        AND (applicable.valid_to IS NULL OR applicable.valid_to>now())
    )
    AND (ca.license_id IS NULL OR EXISTS (
      SELECT 1 FROM content_licenses license
      WHERE license.id=ca.license_id AND license.course_version_id=cv.id
        AND license.licensee_id=op.operator_id AND license.status='active'
        AND license.valid_from<=now()
        AND (license.valid_to IS NULL OR license.valid_to>now())
    ))
    AND NOT EXISTS (
      SELECT 1 FROM content_withdrawals w
      JOIN content_manifests wm ON wm.id=w.manifest_id
      WHERE wm.course_version_id=cv.id AND w.effective_at<=now()
        AND (w.item_id IS NULL OR EXISTS (
          SELECT 1 FROM content_manifest_items wi
          WHERE wi.id=w.item_id AND wi.asset_id=asset.id
        ))
    ) ORDER BY asset.id,sa.position,a.id,f.id;
END $media$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_classroom_media(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_classroom_media(uuid,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.instruction_control_media(
 p_session uuid,p_digest text,p_run uuid,p_asset uuid,p_command text,
 p_position numeric,p_event uuid,p_request uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $media$
DECLARE actor_id uuid; r session_delivery_runs%ROWTYPE; prior session_control_events%ROWTYPE;
 last_event session_control_events%ROWTYPE; next_seq bigint;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run FOR UPDATE;
 IF r.id IS NULL THEN RAISE EXCEPTION 'run unavailable' USING ERRCODE='no_data_found'; END IF;
 PERFORM becomuna_auth.require_session_staff(r.session_id,actor_id);
 IF p_command IS NULL OR p_command NOT IN ('play','pause','seek')
  OR p_position IS NULL OR NOT (p_position BETWEEN 0 AND 86400)
  OR NOT EXISTS(SELECT 1 FROM becomuna_auth.instruction_classroom_media(p_run,p_asset))
 THEN RAISE EXCEPTION 'classroom playback not authorized' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO prior FROM session_control_events WHERE id=p_event OR (run_id=r.id AND request_key=p_request);
 IF prior.id IS NOT NULL THEN
  IF prior.id=p_event AND prior.run_id=r.id AND prior.actor_id=actor_id
   AND prior.asset_id=p_asset AND prior.command=p_command AND prior.position_seconds=p_position
   AND prior.request_key=p_request THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'playback request replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 SELECT * INTO last_event FROM session_control_events WHERE run_id=r.id
  AND command IN ('play','pause','seek') ORDER BY sequence DESC LIMIT 1;
 IF p_command IN ('play','seek') AND last_event.asset_id IS DISTINCT FROM p_asset
 THEN RAISE EXCEPTION 'select video before playback' USING ERRCODE='check_violation'; END IF;
 IF r.state<>'running' THEN RAISE EXCEPTION 'run is not running' USING ERRCODE='check_violation'; END IF;
 SELECT COALESCE(max(sequence),0)+1 INTO next_seq FROM session_control_events WHERE run_id=r.id;
 INSERT INTO session_control_events(id,run_id,actor_id,sequence,command,asset_id,position_seconds,occurred_at,request_key)
 VALUES(p_event,r.id,actor_id,next_seq,p_command,p_asset,p_position,clock_timestamp(),p_request);
 RETURN p_event;
END $media$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_control_media(uuid,text,uuid,uuid,text,numeric,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_control_media(uuid,text,uuid,uuid,text,numeric,uuid,uuid) TO becomuna_app;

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
