-- A class could adopt another organization's completion policy, and repeating an
-- adoption without a start date was refused, because each attempt had a new date.
CREATE OR REPLACE FUNCTION becomuna_auth.adopt_class_completion_policy(p_session uuid, p_digest text, p_adoption uuid, p_class uuid, p_policy uuid, p_valid_from timestamp with time zone)
 RETURNS TABLE(adoption_id uuid, class_id uuid, policy_id uuid, valid_from timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  policy completion_policy_versions%ROWTYPE;
  existing class_completion_policies%ROWTYPE;
  v_operator uuid;
  starts timestamptz;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL OR dep.id IS NULL THEN
    RAISE EXCEPTION 'completion adoption not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF becomuna_auth.class_completion_authority(cls.id) IS DISTINCT FROM 'manage' THEN
    RAISE EXCEPTION 'completion adoption not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO policy FROM completion_policy_versions WHERE id = p_policy FOR SHARE;
  SELECT * INTO existing FROM class_completion_policies WHERE id = p_adoption;
  IF FOUND THEN
    IF existing.class_id IS DISTINCT FROM p_class
       OR existing.policy_version_id IS DISTINCT FROM p_policy
       OR existing.valid_from IS DISTINCT FROM
         COALESCE(p_valid_from, existing.created_at - interval '1 minute') THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.class_id, existing.policy_version_id, existing.valid_from;
    RETURN;
  END IF;
  SELECT o.operator_id INTO v_operator FROM operations o WHERE o.id = dep.operation_id;
  IF policy.id IS NULL OR policy.state <> 'published'
     OR policy.owner_id IS DISTINCT FROM v_operator THEN
    RAISE EXCEPTION 'completion policy unavailable' USING ERRCODE = 'check_violation';
  END IF;
  -- created_at is this same now(), so a repeat can tell an omitted date.
  starts := COALESCE(p_valid_from, now() - interval '1 minute');
  IF EXISTS (
    SELECT 1 FROM class_completion_policies cp
    WHERE cp.class_id=p_class AND cp.valid_from>=starts
  ) THEN
    RAISE EXCEPTION 'completion policy adoption must advance timeline' USING ERRCODE='check_violation';
  END IF;
  UPDATE class_completion_policies
  SET valid_to = starts
  WHERE class_id = p_class AND valid_from < starts
    AND (valid_to IS NULL OR valid_to > starts);
  INSERT INTO class_completion_policies(id, class_id, policy_version_id, valid_from, valid_to)
  VALUES (p_adoption, p_class, p_policy, starts, NULL);
  RETURN QUERY SELECT p_adoption, p_class, p_policy, starts;
END $command$;

-- A repeated release ignored a changed event or request. The release and its
-- event are written together at one time, which links them for older rows too.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_release_activity(
 p_session uuid,p_digest text,p_run uuid,p_release uuid,p_session_activity uuid,
 p_event uuid,p_request uuid,p_prompt jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; r session_delivery_runs%ROWTYPE; s class_sessions%ROWTYPE;
 prior session_activity_releases%ROWTYPE; next_seq bigint; at_time timestamptz;
BEGIN
 v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run FOR UPDATE;
 SELECT * INTO s FROM class_sessions WHERE id=r.session_id;
 PERFORM becomuna_auth.require_session_staff(r.session_id,v_actor);
 IF r.id IS NULL OR r.state<>'running' OR s.state<>'in_progress'
  OR (p_session_activity IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM session_activities sa WHERE sa.id=p_session_activity AND sa.session_id=s.id
  )) THEN RAISE EXCEPTION 'activity release unavailable' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO prior FROM session_activity_releases WHERE id=p_release;
 IF prior.id IS NOT NULL THEN
  IF prior.run_id=r.id AND prior.session_activity_id IS NOT DISTINCT FROM p_session_activity
    AND prior.prompt=p_prompt AND prior.released_by=v_actor
    AND EXISTS(SELECT 1 FROM session_control_events e WHERE e.id=p_event AND e.run_id=r.id
     AND e.request_key=p_request AND e.actor_id=v_actor AND e.command='release'
     AND e.occurred_at=prior.released_at) THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'activity release replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 at_time:=clock_timestamp();
 SELECT COALESCE(max(sequence),0)+1 INTO next_seq FROM session_control_events WHERE run_id=r.id;
 INSERT INTO session_activity_releases(id,run_id,session_activity_id,released_by,prompt,released_at)
 VALUES(p_release,r.id,p_session_activity,v_actor,p_prompt,at_time);
 INSERT INTO session_control_events(id,run_id,actor_id,sequence,command,occurred_at,request_key)
 VALUES(p_event,r.id,v_actor,next_seq,'release',at_time,p_request);
 RETURN p_release;
END $$;
