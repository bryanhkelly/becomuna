-- V1 focused multi-site pairing; use existing event reservations and checked-in supervision.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_pair_device(p_session uuid, p_digest text, p_run uuid, p_participant uuid, p_connection uuid, p_client uuid, p_device uuid, p_pairing_digest text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
DECLARE actor_id uuid; r session_delivery_runs%ROWTYPE; sp session_participants%ROWTYPE;
 ce class_enrollments%ROWTYPE; s class_sessions%ROWTYPE; dev site_device_registrations%ROWTYPE;
 policy site_device_policies%ROWTYPE; site_key uuid; prior session_device_connections%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run FOR UPDATE;
 SELECT * INTO s FROM class_sessions WHERE id=r.session_id;
 SELECT * INTO sp FROM session_participants WHERE id=p_participant AND session_id=r.session_id;
 SELECT * INTO ce FROM class_enrollments WHERE id=sp.class_enrollment_id;
 PERFORM becomuna_auth.require_workspace_operation(ce.operation_id);
 SELECT * INTO dev FROM site_device_registrations WHERE id=p_device FOR SHARE;
 IF r.id IS NULL OR r.state<>'running' OR sp.id IS NULL OR dev.id IS NULL OR dev.state<>'active'
  OR ce.state<>'active' OR ce.starts_at>clock_timestamp() OR (ce.ends_at IS NOT NULL AND ce.ends_at<=clock_timestamp())
  OR NOT EXISTS(SELECT 1 FROM enrollments e WHERE e.id=ce.enrollment_id AND e.state='active' AND e.starts_at<=clock_timestamp() AND (e.ends_at IS NULL OR e.ends_at>clock_timestamp()))
  OR r.pairing_digest IS DISTINCT FROM p_pairing_digest
  OR r.pairing_expires_at IS NULL OR r.pairing_expires_at<=clock_timestamp()
  OR NOT (
   ce.person_id=actor_id OR EXISTS(
    SELECT 1 FROM session_staff ss WHERE ss.session_id=r.session_id AND ss.person_id=actor_id
   )
  ) THEN RAISE EXCEPTION 'device pairing not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 -- Authorize each device's own site, not an arbitrary single reservation.
 -- A site must be in the operation and explicitly scheduled or supervised for this event.
 site_key:=dev.site_id;
 IF NOT EXISTS(
  SELECT 1 FROM operation_sites os JOIN sites si ON si.id=os.site_id
  WHERE os.operation_id=ce.operation_id AND os.site_id=site_key AND si.status='active' AND si.kind='physical'
   AND os.valid_from<=clock_timestamp() AND (os.valid_to IS NULL OR os.valid_to>clock_timestamp())
 ) OR NOT (
  EXISTS(SELECT 1 FROM spaces room JOIN resource_reservations rr ON rr.space_id=room.id
   WHERE room.site_id=site_key AND room.status='active' AND room.kind<>'virtual' AND rr.event_id=s.event_id AND rr.state='confirmed'
   AND rr.starts_at<=clock_timestamp() AND rr.ends_at>clock_timestamp())
  OR EXISTS(SELECT 1 FROM supervision_blocks b JOIN spaces room ON room.id=b.space_id
   JOIN supervision_staff ss ON ss.block_id=b.id AND ss.role='primary'
   JOIN staff_assignments sa ON sa.id=ss.staff_assignment_id AND sa.operation_id=b.operation_id AND sa.person_id=ss.person_id
   WHERE b.event_id=s.event_id AND b.operation_id=ce.operation_id AND room.site_id=site_key AND room.status='active' AND room.kind<>'virtual'
    AND ss.assigned_at<=clock_timestamp() AND ss.released_at IS NULL
    AND sa.valid_from<=clock_timestamp() AND (sa.valid_to IS NULL OR sa.valid_to>clock_timestamp())
    AND (SELECT de.kind FROM supervision_duty_events de WHERE de.supervision_staff_id=ss.id
         AND de.occurred_at<=clock_timestamp() ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1)='check_in')
 ) THEN RAISE EXCEPTION 'device site mismatch' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO policy FROM site_device_policies
 WHERE site_id=site_key AND valid_from<=clock_timestamp()
  AND (valid_to IS NULL OR valid_to>clock_timestamp())
 ORDER BY revision DESC LIMIT 1;
 IF policy.id IS NULL OR NOT (
  policy.allowed_categories @> jsonb_build_array(dev.category)
 ) OR (policy.managed_assessments_required AND NOT dev.managed) THEN
  RAISE EXCEPTION 'device policy rejected pairing' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO prior FROM session_device_connections WHERE id=p_connection;
 IF prior.id IS NOT NULL THEN
  IF prior.run_id=r.id AND prior.participant_id=sp.id AND prior.client_id=p_client
    AND prior.registered_device_id=dev.id AND prior.device_policy_id=policy.id
    AND prior.disconnected_at IS NULL THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'device connection replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(
  SELECT 1 FROM session_device_connections dc
  WHERE dc.run_id=r.id AND dc.participant_id=sp.id AND dc.disconnected_at IS NULL
 ) THEN RAISE EXCEPTION 'participant already paired' USING ERRCODE='unique_violation'; END IF;
 INSERT INTO session_device_connections(
  id,run_id,participant_id,client_id,connected_at,registered_device_id,device_policy_id
 ) VALUES(p_connection,r.id,sp.id,p_client,clock_timestamp(),dev.id,policy.id);
 UPDATE site_device_registrations SET last_seen_at=clock_timestamp() WHERE id=dev.id;
 RETURN p_connection;
END $command$;
