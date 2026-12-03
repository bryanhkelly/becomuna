-- WS-04 candidate; WS-00 owns migration allocation and integration.
-- Server clock is authoritative. Session start/end alone do not prove activity.
CREATE FUNCTION becomuna_auth.require_active_study_enrollment(
  p_session uuid, p_digest text, p_enrollment uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM 1 FROM class_enrollments ce
  JOIN classes c ON c.id=ce.class_id
  JOIN deployments d ON d.id=ce.deployment_id
  JOIN enrollments e ON e.id=ce.enrollment_id
  WHERE ce.id=p_enrollment AND ce.person_id=actor_id
    AND ce.state='active' AND ce.starts_at<=now()
    AND (ce.ends_at IS NULL OR ce.ends_at>now())
    AND c.state='active' AND d.state='active' AND e.state='active'
    AND (c.starts_at IS NULL OR c.starts_at<=now())
    AND (c.ends_at IS NULL OR c.ends_at>now())
    AND (d.starts_at IS NULL OR d.starts_at<=now())
    AND (d.ends_at IS NULL OR d.ends_at>now())
    AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
  FOR UPDATE OF ce;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'study enrollment not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN actor_id;
END $$;

CREATE FUNCTION becomuna_auth.start_learner_study(
  p_session uuid,p_digest text,p_enrollment uuid,p_study uuid,p_client uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_active_study_enrollment(p_session,p_digest,p_enrollment);
  IF EXISTS(SELECT 1 FROM learner_study_sessions
    WHERE id=p_study AND class_enrollment_id=p_enrollment
      AND auth_session_id=p_session AND client_instance_id=p_client) THEN
    RETURN p_study;
  END IF;
  INSERT INTO learner_study_sessions(
    id,class_enrollment_id,auth_session_id,client_instance_id,
    started_at,last_activity_at,state
  ) VALUES(p_study,p_enrollment,p_session,p_client,now(),now(),'active');
  RETURN p_study;
END $$;

CREATE FUNCTION becomuna_auth.record_learner_activity(
  p_session uuid,p_digest text,p_study uuid,p_event uuid,p_activity uuid,
  p_key text,p_kind text,p_occurred timestamptz,p_payload jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE st learner_study_sessions%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT * INTO st FROM learner_study_sessions WHERE id=p_study;
  IF st.id IS NULL OR st.auth_session_id IS DISTINCT FROM p_session THEN
    RAISE EXCEPTION 'study session not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_active_study_enrollment(p_session,p_digest,st.class_enrollment_id);
  SELECT * INTO st FROM learner_study_sessions WHERE id=p_study FOR UPDATE;
  IF EXISTS(SELECT 1 FROM learner_activity_events
    WHERE id=p_event AND study_session_id=p_study AND activity_id=p_activity
      AND client_event_key=p_key AND event_kind=p_kind
      AND occurred_at=p_occurred AND payload=p_payload) THEN
    RETURN p_event;
  END IF;
  IF EXISTS(SELECT 1 FROM learner_activity_events
    WHERE id=p_event OR (study_session_id=p_study AND client_event_key=p_key)) THEN
    RAISE EXCEPTION 'activity idempotency conflict' USING ERRCODE='unique_violation';
  END IF;
  IF st.state<>'active' OR p_occurred IS NULL
    OR p_occurred<st.last_activity_at OR p_occurred>now()
    OR p_key IS NULL OR btrim(p_key)='' OR p_kind IS NULL OR btrim(p_kind)=''
    OR p_payload IS NULL THEN
    RAISE EXCEPTION 'invalid study activity' USING ERRCODE='check_violation';
  END IF;
  -- Existing triggers check pinned curriculum and authenticated interval,
  -- then advance activity clocks. Do not infer verified time from client events.
  INSERT INTO learner_activity_events(
    id,class_enrollment_id,study_session_id,activity_id,client_event_key,
    event_kind,occurred_at,payload
  ) VALUES(p_event,st.class_enrollment_id,p_study,p_activity,p_key,p_kind,p_occurred,p_payload);
  RETURN p_event;
END $$;

CREATE FUNCTION becomuna_auth.end_learner_study(
  p_session uuid,p_digest text,p_study uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE st learner_study_sessions%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT * INTO st FROM learner_study_sessions WHERE id=p_study;
  IF st.id IS NULL OR st.auth_session_id IS DISTINCT FROM p_session THEN
    RAISE EXCEPTION 'study session not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_active_study_enrollment(p_session,p_digest,st.class_enrollment_id);
  SELECT * INTO st FROM learner_study_sessions WHERE id=p_study FOR UPDATE;
  IF st.state='ended' THEN RETURN p_study; END IF;
  IF st.state<>'active' THEN
    RAISE EXCEPTION 'study session is closed' USING ERRCODE='check_violation';
  END IF;
  UPDATE learner_study_sessions SET state='ended',ended_at=now() WHERE id=p_study;
  RETURN p_study;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.require_active_study_enrollment(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.start_learner_study(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.record_learner_activity(uuid,text,uuid,uuid,uuid,text,text,timestamptz,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.end_learner_study(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.start_learner_study(uuid,text,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_learner_activity(uuid,text,uuid,uuid,uuid,text,text,timestamptz,jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.end_learner_study(uuid,text,uuid) TO becomuna_app;
