-- WS-03 candidate: coordinator must integrate into canonical security inputs and
-- an allocated forward migration. Not an applied migration.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_supervision_scope(p_block uuid)
RETURNS TABLE(organization_id uuid, operation_id uuid, site_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT o.operator_id,b.operation_id,sp.site_id
 FROM supervision_blocks b JOIN operations o ON o.id=b.operation_id
 JOIN spaces sp ON sp.id=b.space_id
 WHERE b.id=p_block AND EXISTS (
   SELECT 1 FROM supervision_staff ss WHERE ss.block_id=b.id
   AND ss.person_id=becomuna_auth.actor()
 )
 AND EXISTS (SELECT 1 FROM operation_sites os WHERE os.operation_id=b.operation_id
   AND os.site_id=sp.site_id AND os.valid_from<=now()
   AND (os.valid_to IS NULL OR os.valid_to>now()))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_delivery_scope(p_occurrence uuid,p_run uuid)
RETURNS TABLE(class_id uuid,organization_id uuid,operation_id uuid,site_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT c.id,o.operator_id,o.id,location.site_id
 FROM class_sessions s JOIN classes c ON c.id=s.class_id
 JOIN deployments d ON d.id=c.deployment_id JOIN operations o ON o.id=d.operation_id
 LEFT JOIN LATERAL (
   SELECT CASE WHEN count(DISTINCT sp.site_id)=1 THEN (array_agg(DISTINCT sp.site_id))[1] END AS site_id
   FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
   WHERE rr.event_id=s.event_id AND rr.state IN ('confirmed','held','released')
 ) location ON true
 WHERE s.id=p_occurrence AND (p_run IS NULL OR EXISTS (
   SELECT 1 FROM session_delivery_runs r WHERE r.id=p_run AND r.session_id=s.id))
 AND EXISTS (SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id
   AND ss.person_id=becomuna_auth.actor() AND ss.role IN ('teacher','instructor','facilitator'))
 AND becomuna_auth.has_role_permission(o.id,d.id,c.id,'manage_delivery')
$$;

REVOKE ALL ON FUNCTION becomuna_auth.instruction_supervision_scope(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_delivery_scope(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_supervision_scope(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_delivery_scope(uuid,uuid) TO becomuna_app;

-- Reserve a room as part of an existing authorized scheduled event.
-- All room writers must take the same space lock (including WS-05).
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_reserve_room(
 p_session uuid,p_digest text,p_occurrence uuid,p_space uuid,p_reservation uuid,
 p_organization uuid,p_operation uuid,p_site uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s class_sessions%ROWTYPE; c classes%ROWTYPE; d deployments%ROWTYPE;
 e calendar_events%ROWTYPE; sp spaces%ROWTYPE; prior resource_reservations%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO s FROM class_sessions WHERE id=p_occurrence FOR UPDATE;
 SELECT * INTO c FROM classes WHERE id=s.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF d.operation_id IS DISTINCT FROM p_operation OR NOT EXISTS(
   SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.operator_id=p_organization
 ) THEN RAISE EXCEPTION 'resource not found' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
 SELECT * INTO e FROM calendar_events WHERE id=s.event_id FOR UPDATE;
 SELECT * INTO sp FROM spaces WHERE id=p_space FOR UPDATE;
 IF sp.id IS NULL OR sp.site_id IS DISTINCT FROM p_site OR NOT EXISTS(
   SELECT 1 FROM operation_sites os WHERE os.operation_id=d.operation_id AND os.site_id=sp.site_id
    AND os.valid_from<=e.starts_at AND (os.valid_to IS NULL OR os.valid_to>=e.ends_at)
 ) THEN RAISE EXCEPTION 'room not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF s.state<>'scheduled' OR e.state<>'scheduled' OR e.ends_at<=e.starts_at
   OR s.delivery_mode NOT IN ('onsite','blended','facilitated')
 THEN RAISE EXCEPTION 'room reservation unavailable' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO prior FROM resource_reservations WHERE id=p_reservation;
 IF FOUND THEN
   IF prior.event_id=e.id AND prior.space_id=sp.id AND prior.starts_at=e.starts_at
     AND prior.ends_at=e.ends_at AND prior.state='confirmed' THEN RETURN prior.id; END IF;
   RAISE EXCEPTION 'reservation replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(SELECT 1 FROM resource_reservations rr WHERE rr.space_id=sp.id
   AND rr.state IN ('held','confirmed') AND rr.starts_at<e.ends_at AND rr.ends_at>e.starts_at)
 THEN RAISE EXCEPTION 'room already reserved' USING ERRCODE='unique_violation'; END IF;
 INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state)
 VALUES(p_reservation,e.id,sp.id,e.starts_at,e.ends_at,'confirmed');
 RETURN p_reservation;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_reserve_room(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_reserve_room(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;
