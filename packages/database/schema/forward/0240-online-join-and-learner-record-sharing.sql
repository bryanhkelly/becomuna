-- Online live class join and learner-record sharing.
--
-- An enrolled learner joins a running online session, recording a device
-- connection with no site device or policy; chat and classroom readbacks
-- already key on open connections. A learner, or a guardian whose authority
-- covers instruction, shares their learner record with one of the class's
-- teachers: a current instruction consent scoped to the class and a
-- time-bounded read_learner grant on the teacher's role assignment. Either may
-- revoke it. Existing tables, signatures and grants are unchanged.

CREATE FUNCTION becomuna_auth.instruction_join_online_session(
 p_session uuid,p_digest text,p_run uuid,p_connection uuid,p_client uuid
) RETURNS TABLE(connection_id uuid,participant_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $join$
#variable_conflict use_column
DECLARE actor_id uuid; r session_delivery_runs%ROWTYPE; s class_sessions%ROWTYPE;
 matches integer; own_participant uuid; own_operation uuid;
 prior session_device_connections%ROWTYPE; at_time timestamptz:=clock_timestamp();
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run FOR UPDATE;
 SELECT * INTO s FROM class_sessions WHERE id=r.session_id;
 -- The same participant resolution as the classroom readback.
 SELECT count(*),min(sp.id::text)::uuid,min(ce.operation_id::text)::uuid
  INTO matches,own_participant,own_operation
 FROM session_participants sp JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
 JOIN enrollments e ON e.id=ce.enrollment_id
 WHERE sp.session_id=s.id AND ce.person_id=actor_id AND ce.state='active'
  AND ce.starts_at<=at_time AND (ce.ends_at IS NULL OR ce.ends_at>at_time)
  AND e.state='active' AND e.starts_at<=at_time AND (e.ends_at IS NULL OR e.ends_at>at_time);
 IF r.id IS NULL OR s.id IS NULL OR matches<>1 THEN
  RAISE EXCEPTION 'online join not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 PERFORM becomuna_auth.require_workspace_operation(own_operation);
 IF r.delivery_mode NOT IN ('online_live','blended') THEN
  RAISE EXCEPTION 'session is not delivered online' USING ERRCODE='check_violation';
 END IF;
 IF r.state<>'running' OR s.state<>'in_progress' THEN
  RAISE EXCEPTION 'session is not live' USING ERRCODE='check_violation';
 END IF;
 IF p_connection IS NULL OR p_client IS NULL THEN
  RAISE EXCEPTION 'online join declaration invalid' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO prior FROM session_device_connections WHERE id=p_connection;
 IF prior.id IS NOT NULL THEN
  IF prior.run_id=r.id AND prior.participant_id=own_participant AND prior.client_id=p_client
   AND prior.registered_device_id IS NULL AND prior.device_policy_id IS NULL
   AND prior.disconnected_at IS NULL THEN
   RETURN QUERY SELECT prior.id,prior.participant_id; RETURN;
  END IF;
  RAISE EXCEPTION 'device connection replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(SELECT 1 FROM session_device_connections dc
  WHERE dc.run_id=r.id AND dc.participant_id=own_participant AND dc.disconnected_at IS NULL)
 THEN RAISE EXCEPTION 'participant already connected' USING ERRCODE='unique_violation'; END IF;
 INSERT INTO session_device_connections(id,run_id,participant_id,client_id,connected_at)
 VALUES(p_connection,r.id,own_participant,p_client,at_time);
 RETURN QUERY SELECT p_connection,own_participant;
END $join$;

REVOKE ALL ON FUNCTION becomuna_auth.instruction_join_online_session(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_join_online_session(uuid,text,uuid,uuid,uuid) TO becomuna_app;

-- The learner, or a guardian whose current authority covers instruction.
CREATE FUNCTION becomuna_auth.may_share_learner_record(p_actor uuid,p_person uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT p_actor IS NOT NULL AND p_person IS NOT NULL AND (p_actor=p_person OR EXISTS(
  SELECT 1 FROM guardian_authorities ga
  WHERE ga.guardian_id=p_actor AND ga.dependent_id=p_person AND ga.revoked_at IS NULL
   AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now())
   AND ga.scope @> '{"instruction":true}'::jsonb))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.may_share_learner_record(uuid,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.share_learner_record(
 p_session uuid,p_digest text,p_grant uuid,p_class_enrollment uuid,p_grantee uuid,p_valid_to timestamptz
) RETURNS TABLE(grant_id uuid,consent_id uuid,subject_id uuid,grantee_id uuid,
 class_id uuid,valid_from timestamptz,valid_to timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $share$
#variable_conflict use_column
DECLARE v_actor uuid; ce class_enrollments%ROWTYPE; op operations%ROWTYPE;
 v_class_ref uuid; v_permission uuid; v_role_assignment uuid; v_scope uuid;
 v_current consents%ROWTYPE; v_consent uuid; prior individual_access_grants%ROWTYPE;
 v_now timestamptz:=clock_timestamp();
BEGIN
 v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO ce FROM class_enrollments WHERE id=p_class_enrollment;
 IF ce.id IS NULL OR NOT becomuna_auth.may_share_learner_record(v_actor,ce.person_id) THEN
  RAISE EXCEPTION 'learner record sharing not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 -- A personal decision of the learner or guardian, as enrollment consent is;
 -- it is not bound to a staff workspace selection.
 SELECT * INTO op FROM operations WHERE id=ce.operation_id;
 v_class_ref:=becomuna_auth.resolve_scope_ref(op.operator_id,'class',ce.class_id);
 SELECT id INTO STRICT v_permission FROM permissions WHERE code='read_learner';
 SELECT * INTO prior FROM individual_access_grants WHERE id=p_grant;
 IF FOUND THEN
  IF prior.subject_id=ce.person_id AND prior.grantee_id=p_grantee AND prior.scope_id=v_class_ref
   AND prior.permission_id=v_permission AND prior.granted_by=v_actor AND prior.purpose='instruction'
   AND prior.basis='consent' AND prior.valid_to=p_valid_to THEN
   RETURN QUERY SELECT prior.id,prior.consent_id,prior.subject_id,prior.grantee_id,ce.class_id,
    prior.valid_from,prior.valid_to;
   RETURN;
  END IF;
  RAISE EXCEPTION 'learner record grant replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF p_grant IS NULL OR v_class_ref IS NULL OR p_valid_to IS NULL OR NOT isfinite(p_valid_to)
  OR p_valid_to<=v_now OR p_valid_to>v_now+interval '366 days' THEN
  RAISE EXCEPTION 'learner record grant declaration invalid' USING ERRCODE='check_violation';
 END IF;
 -- Sharing lasts no longer than an active enrollment in the class.
 IF ce.state<>'active' OR ce.starts_at>v_now OR (ce.ends_at IS NOT NULL AND ce.ends_at<p_valid_to)
  OR NOT EXISTS(SELECT 1 FROM enrollments e WHERE e.id=ce.enrollment_id AND e.state='active'
   AND e.starts_at<=v_now AND (e.ends_at IS NULL OR e.ends_at>=p_valid_to)) THEN
  RAISE EXCEPTION 'learner record grant interval unavailable' USING ERRCODE='check_violation';
 END IF;
 -- Only one of the class's own teachers, through a role that reads learners there.
 IF p_grantee IS NULL OR p_grantee=ce.person_id OR NOT EXISTS(
  SELECT 1 FROM class_staff_assignments ca
  WHERE ca.class_id=ce.class_id AND ca.person_id=p_grantee
   AND ca.role IN ('teacher','instructor','grader') AND ca.valid_from<=v_now
   AND (ca.valid_to IS NULL OR ca.valid_to>=p_valid_to)) THEN
  RAISE EXCEPTION 'grantee is not a teacher of this class' USING ERRCODE='check_violation';
 END IF;
 SELECT ra.id INTO v_role_assignment FROM role_assignments ra
 JOIN role_permissions rp ON rp.role_id=ra.role_id AND rp.permission_id=v_permission
 JOIN persons p ON p.id=ra.person_id
 WHERE ra.person_id=p_grantee AND p.status='active' AND ra.revoked_at IS NULL
  AND ra.valid_from<=v_now AND (ra.valid_to IS NULL OR ra.valid_to>=p_valid_to)
  AND becomuna_auth.scope_matches(ra.scope_id,ce.operation_id,ce.deployment_id,ce.class_id)
 ORDER BY ra.valid_from,ra.id LIMIT 1;
 IF v_role_assignment IS NULL THEN
  RAISE EXCEPTION 'grantee is not a teacher of this class' USING ERRCODE='check_violation';
 END IF;
 -- Serialize all sharing decisions for this learner.
 PERFORM 1 FROM persons WHERE id=ce.person_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM individual_access_grants g
  WHERE g.subject_id=ce.person_id AND g.grantee_id=p_grantee AND g.scope_id=v_class_ref
   AND g.permission_id=v_permission AND g.purpose='instruction' AND g.basis='consent'
   AND g.revoked_at IS NULL AND g.valid_to>v_now) THEN
  RAISE EXCEPTION 'learner record already shared with this teacher' USING ERRCODE='unique_violation';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('learner-record-scope:'||v_class_ref::text,0));
 SELECT cs.id INTO v_scope FROM consent_scopes cs
 WHERE cs.controller_id=op.operator_id AND cs.purpose='instruction' AND cs.scope_id=v_class_ref
  AND cs.recipient_id IS NULL AND cs.policy_version='learner-record-sharing/1'
 ORDER BY cs.created_at,cs.id LIMIT 1;
 IF v_scope IS NULL THEN
  v_scope:=gen_random_uuid();
  INSERT INTO consent_scopes(id,controller_id,scope_id,purpose,policy_version)
  VALUES(v_scope,op.operator_id,v_class_ref,'instruction','learner-record-sharing/1');
 END IF;
 SELECT * INTO v_current FROM consents c
 WHERE c.subject_id=ce.person_id AND c.consent_scope_id=v_scope AND c.is_current FOR UPDATE;
 IF v_current.id IS NOT NULL AND v_current.decision='granted'
  AND (v_current.expires_at IS NULL OR v_current.expires_at>v_now) THEN
  v_consent:=v_current.id;
 ELSE
  v_consent:=gen_random_uuid();
  UPDATE consents SET is_current=false WHERE id=v_current.id;
  INSERT INTO consents(id,subject_id,actor_id,purpose,policy_revision,decision,
   recorded_at,is_current,consent_scope_id,supersedes_id)
  VALUES(v_consent,ce.person_id,v_actor,'instruction','learner-record-sharing/1','granted',
   v_now,true,v_scope,v_current.id);
 END IF;
 INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,
  permission_id,granted_by,purpose,basis,consent_id,valid_from,valid_to)
 VALUES(p_grant,ce.person_id,p_grantee,v_class_ref,v_role_assignment,v_permission,v_actor,
  'instruction','consent',v_consent,v_now,p_valid_to);
 INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),v_actor,v_class_ref,'learner_record_shared','individual_access_grant',p_grant,
  v_now,jsonb_build_object('classEnrollmentId',ce.id,'granteeId',p_grantee,'consentId',v_consent),p_session);
 RETURN QUERY SELECT p_grant,v_consent,ce.person_id,p_grantee,ce.class_id,v_now,p_valid_to;
END $share$;

REVOKE ALL ON FUNCTION becomuna_auth.share_learner_record(uuid,text,uuid,uuid,uuid,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.share_learner_record(uuid,text,uuid,uuid,uuid,timestamptz) TO becomuna_app;

CREATE FUNCTION becomuna_auth.revoke_learner_record_share(
 p_session uuid,p_digest text,p_grant uuid
) RETURNS TABLE(grant_id uuid,revoked_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $revoke$
#variable_conflict use_column
DECLARE v_actor uuid; g individual_access_grants%ROWTYPE; v_at timestamptz;
BEGIN
 v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT a.* INTO g FROM individual_access_grants a
 WHERE a.id=p_grant AND a.purpose='instruction' AND a.basis='consent'
  AND EXISTS(SELECT 1 FROM consent_scopes cs JOIN consents c ON c.consent_scope_id=cs.id
   WHERE c.id=a.consent_id AND cs.policy_version='learner-record-sharing/1')
 FOR UPDATE OF a;
 IF g.id IS NULL OR NOT (becomuna_auth.may_share_learner_record(v_actor,g.subject_id) OR v_actor=g.granted_by) THEN
  RAISE EXCEPTION 'learner record share unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 IF g.revoked_at IS NOT NULL THEN RETURN QUERY SELECT g.id,g.revoked_at; RETURN; END IF;
 v_at:=clock_timestamp();
 UPDATE individual_access_grants SET revoked_at=v_at,revoked_by=v_actor WHERE id=g.id;
 INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),v_actor,g.scope_id,'learner_record_share_revoked','individual_access_grant',g.id,
  v_at,jsonb_build_object('granteeId',g.grantee_id),p_session);
 RETURN QUERY SELECT g.id,v_at;
END $revoke$;

REVOKE ALL ON FUNCTION becomuna_auth.revoke_learner_record_share(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_learner_record_share(uuid,text,uuid) TO becomuna_app;

-- Who can currently, or could once, read this learner's record by their sharing.
CREATE FUNCTION becomuna_auth.list_learner_record_shares(
 p_session uuid,p_digest text,p_person uuid
) RETURNS TABLE(grant_id uuid,class_id uuid,class_title text,grantee_id uuid,
 grantee_given_name text,grantee_family_name text,valid_from timestamptz,
 valid_to timestamptz,revoked_at timestamptz,state text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $list$
#variable_conflict use_column
DECLARE v_actor uuid;
BEGIN
 v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
 IF NOT becomuna_auth.may_share_learner_record(v_actor,p_person) THEN
  RAISE EXCEPTION 'learner record sharing not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 RETURN QUERY
 SELECT g.id,c.id,c.title,g.grantee_id,p.given_name,p.family_name,g.valid_from,g.valid_to,g.revoked_at,
  CASE WHEN g.revoked_at IS NOT NULL THEN 'revoked' WHEN g.valid_to<=now() THEN 'expired' ELSE 'active' END
 FROM individual_access_grants g
 JOIN consents con ON con.id=g.consent_id
 JOIN consent_scopes cs ON cs.id=con.consent_scope_id AND cs.policy_version='learner-record-sharing/1'
 JOIN entity_refs er ON er.id=g.scope_id JOIN classes c ON c.id=er.class_id
 JOIN persons p ON p.id=g.grantee_id
 WHERE g.subject_id=p_person AND g.purpose='instruction' AND g.basis='consent'
 ORDER BY g.valid_from DESC,g.id DESC LIMIT 100;
END $list$;

REVOKE ALL ON FUNCTION becomuna_auth.list_learner_record_shares(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_learner_record_shares(uuid,text,uuid) TO becomuna_app;
