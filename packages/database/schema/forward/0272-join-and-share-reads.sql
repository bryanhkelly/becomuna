-- Reads for the online class and learner-record sharing screens.
--
-- 0270 added the commands. These functions answer what a person may do with
-- them: which teachers a learner's record can be shared with now, which shares
-- a teacher holds in a class, and which running online session a learner can
-- join. The last one lets a connection made by joining online report contact;
-- it has no classroom device, so the device heartbeat refuses it. Existing
-- tables, functions and grants are unchanged.

-- Every teacher share_learner_record would accept for this learner now, with
-- the latest end it would accept. The conditions are the command's own; a pair
-- it would refuse as already shared is left out.
CREATE FUNCTION becomuna_auth.learner_record_share_options(
 p_session uuid,p_digest text,p_person uuid
) RETURNS TABLE(class_enrollment_id uuid,class_id uuid,class_title text,grantee_id uuid,
 grantee_given_name text,grantee_family_name text,latest_valid_to timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $options$
#variable_conflict use_column
DECLARE v_actor uuid; v_permission uuid; v_now timestamptz:=now();
BEGIN
 v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
 IF NOT becomuna_auth.may_share_learner_record(v_actor,p_person) THEN
  RAISE EXCEPTION 'learner record sharing not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT id INTO STRICT v_permission FROM permissions WHERE code='read_learner';
 RETURN QUERY
 SELECT ce.id,c.id,c.title,p.id,p.given_name,p.family_name,
  least(v_now+interval '366 days',ce.ends_at,e.ends_at,
   nullif(staff.until,'infinity'),nullif(held.until,'infinity'))
 FROM class_enrollments ce
 JOIN enrollments e ON e.id=ce.enrollment_id
 JOIN classes c ON c.id=ce.class_id
 JOIN entity_refs er ON er.class_id=c.id AND er.kind='class'
 -- A teacher may hold several assignments; the longest one decides.
 JOIN LATERAL (
  SELECT ca.person_id,max(coalesce(ca.valid_to,'infinity')) AS until
  FROM class_staff_assignments ca
  WHERE ca.class_id=ce.class_id AND ca.role IN ('teacher','instructor','grader')
   AND ca.valid_from<=v_now AND (ca.valid_to IS NULL OR ca.valid_to>v_now)
  GROUP BY ca.person_id
 ) staff ON staff.person_id<>ce.person_id
 JOIN persons p ON p.id=staff.person_id AND p.status='active'
 JOIN LATERAL (
  SELECT max(coalesce(ra.valid_to,'infinity')) AS until
  FROM role_assignments ra
  JOIN role_permissions rp ON rp.role_id=ra.role_id AND rp.permission_id=v_permission
  WHERE ra.person_id=staff.person_id AND ra.revoked_at IS NULL
   AND ra.valid_from<=v_now AND (ra.valid_to IS NULL OR ra.valid_to>v_now)
   AND becomuna_auth.scope_matches(ra.scope_id,ce.operation_id,ce.deployment_id,ce.class_id)
 ) held ON held.until IS NOT NULL
 WHERE ce.person_id=p_person
  AND ce.state='active' AND ce.starts_at<=v_now AND (ce.ends_at IS NULL OR ce.ends_at>v_now)
  AND e.state='active' AND e.starts_at<=v_now AND (e.ends_at IS NULL OR e.ends_at>v_now)
  AND NOT EXISTS(SELECT 1 FROM individual_access_grants g
   WHERE g.subject_id=ce.person_id AND g.grantee_id=staff.person_id AND g.scope_id=er.id
    AND g.permission_id=v_permission AND g.purpose='instruction' AND g.basis='consent'
    AND g.revoked_at IS NULL AND g.valid_to>v_now)
 ORDER BY c.title,p.family_name,p.given_name,ce.id,p.id;
END $options$;

REVOKE ALL ON FUNCTION becomuna_auth.learner_record_share_options(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.learner_record_share_options(uuid,text,uuid) TO becomuna_app;

-- The shares in force that learners of one class gave the reader. Nobody
-- else's, and none that no longer opens the record.
CREATE FUNCTION becomuna_auth.my_class_record_shares(
 p_session uuid,p_digest text,p_class uuid
) RETURNS TABLE(grant_id uuid,learner_id uuid,valid_from timestamptz,valid_to timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $mine$
#variable_conflict use_column
DECLARE v_actor uuid;
BEGIN
 v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
 RETURN QUERY
 SELECT g.id,g.subject_id,g.valid_from,g.valid_to
 FROM individual_access_grants g
 JOIN consents con ON con.id=g.consent_id
 JOIN consent_scopes cs ON cs.id=con.consent_scope_id AND cs.policy_version='learner-record-sharing/1'
 JOIN entity_refs er ON er.id=g.scope_id AND er.class_id=p_class
 JOIN classes c ON c.id=er.class_id
 JOIN deployments d ON d.id=c.deployment_id
 WHERE g.grantee_id=v_actor AND g.purpose='instruction' AND g.basis='consent'
  AND g.revoked_at IS NULL AND g.valid_from<=now() AND g.valid_to>now()
  AND becomuna_auth.effective_grant(g.subject_id,d.operation_id,d.id,c.id,'read_learner')
 ORDER BY g.valid_to,g.id;
END $mine$;

REVOKE ALL ON FUNCTION becomuna_auth.my_class_record_shares(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_class_record_shares(uuid,text,uuid) TO becomuna_app;

-- The running online session instruction_join_online_session would let this
-- learner into, with their open connection when they have already joined. No
-- row for anyone else.
CREATE FUNCTION becomuna_auth.instruction_joinable_online_run(
 p_session uuid,p_digest text,p_occurrence uuid
) RETURNS TABLE(run_id uuid,delivery_mode text,connection_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $run$
#variable_conflict use_column
DECLARE v_actor uuid; matches integer; own_participant uuid; own_operation uuid;
 v_now timestamptz:=now();
BEGIN
 v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT count(*),min(sp.id::text)::uuid,min(ce.operation_id::text)::uuid
  INTO matches,own_participant,own_operation
 FROM session_participants sp JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
 JOIN enrollments e ON e.id=ce.enrollment_id
 WHERE sp.session_id=p_occurrence AND ce.person_id=v_actor AND ce.state='active'
  AND ce.starts_at<=v_now AND (ce.ends_at IS NULL OR ce.ends_at>v_now)
  AND e.state='active' AND e.starts_at<=v_now AND (e.ends_at IS NULL OR e.ends_at>v_now);
 IF matches<>1 THEN RETURN; END IF;
 PERFORM becomuna_auth.require_workspace_operation(own_operation);
 RETURN QUERY
 SELECT r.id,r.delivery_mode,(SELECT dc.id FROM session_device_connections dc
   WHERE dc.run_id=r.id AND dc.participant_id=own_participant AND dc.disconnected_at IS NULL
   ORDER BY dc.connected_at DESC,dc.id DESC LIMIT 1)
 FROM session_delivery_runs r JOIN class_sessions s ON s.id=r.session_id
 WHERE s.id=p_occurrence AND s.state='in_progress' AND r.state='running'
  AND r.delivery_mode IN ('online_live','blended');
END $run$;

REVOKE ALL ON FUNCTION becomuna_auth.instruction_joinable_online_run(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_joinable_online_run(uuid,text,uuid) TO becomuna_app;

-- Contact from a connection made by joining online. Returns null for a
-- connection with a classroom device or policy, which keeps its own heartbeat
-- and device checks.
CREATE FUNCTION becomuna_auth.instruction_online_heartbeat(
 p_session uuid,p_digest text,p_connection uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $heartbeat$
DECLARE actor_id uuid; conn session_device_connections%ROWTYPE; r session_delivery_runs%ROWTYPE;
 ce class_enrollments%ROWTYPE; at_time timestamptz;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO conn FROM session_device_connections WHERE id=p_connection;
 IF conn.id IS NULL OR conn.registered_device_id IS NOT NULL OR conn.device_policy_id IS NOT NULL THEN
  RETURN NULL;
 END IF;
 -- The run before the connection, as the device heartbeat locks them.
 SELECT * INTO r FROM session_delivery_runs WHERE id=conn.run_id FOR UPDATE;
 SELECT * INTO conn FROM session_device_connections WHERE id=p_connection FOR UPDATE;
 at_time:=clock_timestamp();
 SELECT enrol.* INTO ce FROM class_enrollments enrol JOIN session_participants sp
  ON sp.class_enrollment_id=enrol.id WHERE sp.id=conn.participant_id AND sp.session_id=r.session_id;
 IF conn.disconnected_at IS NOT NULL OR r.state<>'running'
  OR r.delivery_mode NOT IN ('online_live','blended')
  OR ce.id IS NULL OR ce.person_id<>actor_id OR ce.state<>'active' OR ce.starts_at>at_time
  OR (ce.ends_at IS NOT NULL AND ce.ends_at<=at_time)
  OR NOT EXISTS(SELECT 1 FROM enrollments e WHERE e.id=ce.enrollment_id AND e.state='active'
     AND e.starts_at<=at_time AND (e.ends_at IS NULL OR e.ends_at>at_time))
 THEN RAISE EXCEPTION 'online heartbeat not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_workspace_operation(ce.operation_id);
 IF conn.last_contact_at IS NULL OR conn.last_contact_at<=at_time-interval '10 seconds' THEN
  UPDATE session_device_connections SET last_contact_at=at_time WHERE id=conn.id;
 END IF;
 RETURN conn.id;
END $heartbeat$;

REVOKE ALL ON FUNCTION becomuna_auth.instruction_online_heartbeat(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_online_heartbeat(uuid,text,uuid) TO becomuna_app;
