-- 0322: class tools inside the live meeting.
-- Adds one table, one column and three functions and replaces two functions.
-- Changes no stored row.
--
-- 1. A learner raises a hand on their own place in a running class, online or
--    on a phone in the room. They lower it, or whoever teaches the session
--    does. Leaving the class lowers it. It is not attendance.
-- 2. Whoever teaches the session decides when a question's results are shown to
--    the class. Until then, or until the question closes, learners and the room
--    screen see the question and not the counts.
-- 3. The teacher's read of a running class lists its planned activities.

-- A connection is evidence that only closes, so the hand has its own row,
-- which exists while the hand is up.
CREATE TABLE public.session_raised_hands (
  connection_id uuid PRIMARY KEY REFERENCES public.session_device_connections(id),
  raised_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMENT ON TABLE public.session_raised_hands IS
  'Hands that are up in a running class; not participation or attendance.';
ALTER TABLE public.session_raised_hands ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.session_raised_hands FROM PUBLIC,becomuna_app;
ALTER TABLE public.session_activity_releases ADD COLUMN results_shown_at timestamptz;
COMMENT ON COLUMN public.session_activity_releases.results_shown_at IS
  'When the teacher showed the counts to the class; empty while they are hidden.';

-- Whose hand is up, the longest first. Learners see the hands of people who
-- have joined the video, whose names they already see there; whoever teaches
-- also sees hands in the rooms. The media identity matches a hand to a picture.
CREATE FUNCTION becomuna_auth.classroom_raised_hands(p_run uuid,p_staff boolean)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'connectionId',CASE WHEN p_staff THEN h.id END,
      'name',h.name,'mediaIdentity',h.identity,'raisedAt',h.raised_at
    ) ORDER BY h.raised_at,h.id),'[]'::jsonb)
  FROM (
    SELECT dc.id,rh.raised_at,btrim(p.given_name||' '||p.family_name) AS name,
      (SELECT mc.provider_identity
       FROM public.event_virtual_meetings vm
       JOIN public.native_meeting_room_instances mr ON mr.association_id=vm.id AND mr.closed_at IS NULL
       JOIN public.native_meeting_connections mc ON mc.room_instance_id=mr.id
        AND mc.actor_person_id=p.id AND mc.revoked_at IS NULL
       WHERE vm.event_id=s.event_id
       ORDER BY mc.authorized_at DESC,mc.id DESC LIMIT 1) AS identity
    FROM public.session_raised_hands rh
    JOIN public.session_device_connections dc ON dc.id=rh.connection_id
    JOIN public.session_delivery_runs r ON r.id=dc.run_id AND r.state='running'
    JOIN public.class_sessions s ON s.id=r.session_id
    JOIN public.session_participants sp ON sp.id=dc.participant_id
    JOIN public.class_enrollments ce ON ce.id=sp.class_enrollment_id
    JOIN public.persons p ON p.id=ce.person_id
    WHERE dc.run_id=p_run AND dc.disconnected_at IS NULL
  ) h
  WHERE p_staff OR h.identity IS NOT NULL
$$;
REVOKE ALL ON FUNCTION becomuna_auth.classroom_raised_hands(uuid,boolean) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.instruction_raise_hand(
 p_session uuid,p_digest text,p_connection uuid,p_raised boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $hand$
DECLARE actor_id uuid; conn session_device_connections%ROWTYPE; r session_delivery_runs%ROWTYPE;
 ce class_enrollments%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO conn FROM session_device_connections WHERE id=p_connection;
 -- The run before the connection, as the heartbeats lock them.
 SELECT * INTO r FROM session_delivery_runs WHERE id=conn.run_id FOR UPDATE;
 SELECT * INTO conn FROM session_device_connections WHERE id=p_connection FOR UPDATE;
 SELECT enrol.* INTO ce FROM class_enrollments enrol JOIN session_participants sp
  ON sp.class_enrollment_id=enrol.id WHERE sp.id=conn.participant_id AND sp.session_id=r.session_id;
 IF ce.id IS NULL OR p_raised IS NULL OR r.state<>'running' OR conn.disconnected_at IS NOT NULL
 THEN RAISE EXCEPTION 'the class is not open to this hand' USING ERRCODE='check_violation'; END IF;
 IF ce.person_id=actor_id THEN
  IF ce.state<>'active' OR ce.starts_at>clock_timestamp()
   OR (ce.ends_at IS NOT NULL AND ce.ends_at<=clock_timestamp())
   OR NOT EXISTS(SELECT 1 FROM enrollments e WHERE e.id=ce.enrollment_id AND e.state='active'
      AND e.starts_at<=clock_timestamp() AND (e.ends_at IS NULL OR e.ends_at>clock_timestamp()))
  THEN RAISE EXCEPTION 'raising a hand is not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  PERFORM becomuna_auth.require_workspace_operation(ce.operation_id);
 ELSE
  -- A teacher answers a hand; nobody raises one for somebody else.
  PERFORM becomuna_auth.require_session_staff(r.session_id,actor_id);
  IF p_raised THEN
   RAISE EXCEPTION 'raising a hand is not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 END IF;
 -- Raising it again keeps its turn.
 IF p_raised THEN
  INSERT INTO session_raised_hands(connection_id) VALUES(conn.id) ON CONFLICT (connection_id) DO NOTHING;
 ELSE
  DELETE FROM session_raised_hands WHERE connection_id=conn.id;
 END IF;
 RETURN conn.id;
END $hand$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_raise_hand(uuid,text,uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_raise_hand(uuid,text,uuid,boolean) TO becomuna_app;

CREATE FUNCTION becomuna_auth.instruction_show_results(
 p_session uuid,p_digest text,p_release uuid,p_shown boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $results$
DECLARE actor_id uuid; r session_delivery_runs%ROWTYPE; rel session_activity_releases%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO rel FROM session_activity_releases WHERE id=p_release;
 SELECT * INTO r FROM session_delivery_runs WHERE id=rel.run_id FOR UPDATE;
 IF r.id IS NULL THEN RAISE EXCEPTION 'activity not found' USING ERRCODE='no_data_found'; END IF;
 PERFORM becomuna_auth.require_session_staff(r.session_id,actor_id);
 IF p_shown IS NULL OR r.state<>'running' OR rel.prompt->>'kind' IS DISTINCT FROM 'poll'
 THEN RAISE EXCEPTION 'this activity has no results to show' USING ERRCODE='check_violation'; END IF;
 UPDATE session_activity_releases
  SET results_shown_at=CASE WHEN p_shown THEN COALESCE(results_shown_at,clock_timestamp()) END
  WHERE id=rel.id;
 RETURN rel.id;
END $results$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_show_results(uuid,text,uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_show_results(uuid,text,uuid,boolean) TO becomuna_app;

-- As in 0082, with raised hands, planned activities and shown results.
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
  'handRaisedAt',(SELECT rh.raised_at FROM session_device_connections dc
    LEFT JOIN session_raised_hands rh ON rh.connection_id=dc.id
    WHERE dc.run_id=r.id AND dc.participant_id=own_participant AND dc.disconnected_at IS NULL
    ORDER BY dc.connected_at DESC,dc.id DESC LIMIT 1),
  'raisedHands',becomuna_auth.classroom_raised_hands(r.id,staff),
  'planned',CASE WHEN staff THEN COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'sessionActivityId',sa.id,'title',a.title,'kind',a.kind,
    'instructions',COALESCE(CASE WHEN jsonb_typeof(a.configuration)='object'
      THEN a.configuration->>'instructions' END,''),
    'assetId',(SELECT m.asset_id FROM activity_assets aa
      JOIN becomuna_auth.instruction_classroom_media(p_run,NULL) m ON m.asset_id=aa.asset_id
      WHERE aa.activity_id=a.id ORDER BY m.title,m.asset_id LIMIT 1),
    'releasedAt',(SELECT max(rel.released_at) FROM session_activity_releases rel
      WHERE rel.run_id=r.id AND rel.session_activity_id=sa.id)
   ) ORDER BY sa.position,sa.id)
   FROM session_activities sa JOIN activities a ON a.id=sa.activity_id
   WHERE sa.session_id=s.id),'[]'::jsonb) ELSE '[]'::jsonb END,
  'openConnectionCount',CASE WHEN staff THEN (SELECT count(DISTINCT dc.participant_id)
    FROM session_device_connections dc WHERE dc.run_id=r.id AND dc.disconnected_at IS NULL) END,
  'connections',CASE WHEN staff THEN COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'id',dc.id,'participantId',dc.participant_id,'connectedAt',dc.connected_at,
    'lastContactAt',dc.last_contact_at,
    'recentlySeen',dc.last_contact_at IS NOT NULL AND dc.last_contact_at>=now()-interval '45 seconds',
    'handRaisedAt',(SELECT rh.raised_at FROM session_raised_hands rh WHERE rh.connection_id=dc.id),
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
    'pollResults',CASE WHEN a.prompt->>'kind'='poll' AND (staff OR a.closed_at IS NOT NULL OR a.results_shown_at IS NOT NULL) THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('option',opt.value,'count',(
        SELECT count(DISTINCT ar.participant_id) FROM session_activity_responses ar
        WHERE ar.release_id=a.id AND ar.response->>'answer'=opt.value
      )) ORDER BY opt.ordinality)
      FROM jsonb_array_elements_text(a.prompt->'options') WITH ORDINALITY opt(value,ordinality)
    ),'[]'::jsonb) ELSE '[]'::jsonb END,
    'releasedAt',a.released_at,'closedAt',a.closed_at,'resultsShown',a.results_shown_at IS NOT NULL,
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

-- As in 0086, without the counts until the teacher shows them.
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
   'handRaisedAt',NULL,'raisedHands','[]'::jsonb,'planned','[]'::jsonb,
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
  'handRaisedAt',NULL,'raisedHands','[]'::jsonb,'planned','[]'::jsonb,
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
    'pollResults',CASE WHEN a.prompt->>'kind'='poll' AND a.results_shown_at IS NOT NULL THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('option',opt.value,'count',(
        SELECT count(DISTINCT ar.participant_id) FROM session_activity_responses ar
        WHERE ar.release_id=a.id AND ar.response->>'answer'=opt.value
      )) ORDER BY opt.ordinality)
      FROM jsonb_array_elements_text(a.prompt->'options') WITH ORDINALITY opt(value,ordinality)
    ),'[]'::jsonb) ELSE '[]'::jsonb END,
    'releasedAt',a.released_at,'closedAt',a.closed_at,'resultsShown',a.results_shown_at IS NOT NULL,
    'responseId',NULL,'responseCount',NULL
   ) ORDER BY a.released_at DESC,a.id DESC) FROM (
    SELECT rel.* FROM session_activity_releases rel WHERE rel.run_id=r.id
    ORDER BY rel.released_at DESC,rel.id DESC LIMIT 50
   ) a),'[]'::jsonb)
 ) INTO result;
 RETURN result;
END $presentation$;
