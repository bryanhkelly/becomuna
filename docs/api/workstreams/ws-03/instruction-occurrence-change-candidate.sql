-- WS-03 candidate; WS-00 integrates after review and isolated verification.
-- A single command changes the scheduled occurrence and its reservations atomically.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_change_occurrence(
 p_session uuid,p_digest text,p_occurrence uuid,p_organization uuid,p_operation uuid,
 p_expected_start timestamptz,p_expected_end timestamptz,
 p_start timestamptz,p_end timestamptz,p_cancel boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c classes%ROWTYPE; d deployments%ROWTYPE; s class_sessions%ROWTYPE;
 e calendar_events%ROWTYPE; class_key uuid;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT class_id INTO class_key FROM class_sessions WHERE id=p_occurrence;
 SELECT * INTO c FROM classes WHERE id=class_key FOR UPDATE;
 SELECT * INTO s FROM class_sessions WHERE id=p_occurrence AND class_id=c.id FOR UPDATE;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF s.id IS NULL OR d.operation_id IS DISTINCT FROM p_operation OR NOT EXISTS(
   SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.operator_id=p_organization
 ) THEN RAISE EXCEPTION 'occurrence not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
 SELECT * INTO e FROM calendar_events WHERE id=s.event_id FOR UPDATE;
 IF p_cancel AND s.state='cancelled' AND e.state='cancelled' AND
    e.starts_at=p_expected_start AND e.ends_at=p_expected_end THEN RETURN s.id; END IF;
 IF NOT p_cancel AND s.state='scheduled' AND e.state='scheduled' AND
    e.starts_at=p_start AND e.ends_at=p_end THEN RETURN s.id; END IF;
 IF s.state<>'scheduled' OR e.state<>'scheduled' OR s.actual_start IS NOT NULL
   OR EXISTS(SELECT 1 FROM session_delivery_runs dr WHERE dr.session_id=s.id)
   OR EXISTS(SELECT 1 FROM supervision_blocks b WHERE b.event_id=e.id)
   OR e.template_period_id IS NOT NULL
 THEN RAISE EXCEPTION 'occurrence cannot be changed' USING ERRCODE='check_violation'; END IF;
 IF e.starts_at IS DISTINCT FROM p_expected_start OR e.ends_at IS DISTINCT FROM p_expected_end
 THEN RAISE EXCEPTION 'schedule changed' USING ERRCODE='serialization_failure'; END IF;
 -- Shared room lock order: ascending space ID, before checking or changing reservations.
 PERFORM sp.id FROM spaces sp WHERE EXISTS(
   SELECT 1 FROM resource_reservations rr WHERE rr.event_id=e.id AND rr.space_id=sp.id
   AND rr.state IN ('held','confirmed')
 ) ORDER BY sp.id FOR UPDATE;
 IF p_cancel THEN
   UPDATE resource_reservations SET state='cancelled' WHERE event_id=e.id AND state IN ('held','confirmed');
   UPDATE calendar_events SET state='cancelled' WHERE id=e.id;
   UPDATE class_sessions SET state='cancelled' WHERE id=s.id;
   RETURN s.id;
 END IF;
 IF p_start IS NULL OR p_end IS NULL OR p_start>=p_end OR p_start<now()
    OR p_start<c.starts_at OR p_end>c.ends_at OR p_start<d.starts_at OR p_end>d.ends_at
 THEN RAISE EXCEPTION 'invalid occurrence interval' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM class_sessions cs JOIN calendar_events ce ON ce.id=cs.event_id
   WHERE cs.class_id=c.id AND cs.id<>s.id AND cs.state IN ('scheduled','in_progress')
   AND ce.state='scheduled' AND ce.starts_at<p_end AND ce.ends_at>p_start)
 THEN RAISE EXCEPTION 'class schedule conflict' USING ERRCODE='unique_violation'; END IF;
 IF EXISTS(SELECT 1 FROM resource_reservations own JOIN spaces sp ON sp.id=own.space_id
   WHERE own.event_id=e.id AND own.state IN ('held','confirmed') AND
   (sp.status<>'active' OR NOT EXISTS(
     SELECT 1 FROM operation_sites os WHERE os.operation_id=d.operation_id AND os.site_id=sp.site_id
     AND os.valid_from<=p_start AND (os.valid_to IS NULL OR os.valid_to>=p_end))))
 THEN RAISE EXCEPTION 'room unavailable for new interval' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM resource_reservations own JOIN resource_reservations other
   ON other.space_id=own.space_id AND other.event_id<>e.id
   WHERE own.event_id=e.id AND own.state IN ('held','confirmed')
   AND other.state IN ('held','confirmed') AND other.starts_at<p_end AND other.ends_at>p_start)
 THEN RAISE EXCEPTION 'room schedule conflict' USING ERRCODE='unique_violation'; END IF;
 IF EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id AND NOT EXISTS(
   SELECT 1 FROM class_staff_assignments a WHERE a.class_id=c.id AND a.person_id=ss.person_id
   AND a.role=ss.role AND a.valid_from<=p_start AND (a.valid_to IS NULL OR a.valid_to>=p_end)))
 THEN RAISE EXCEPTION 'staff assignment unavailable for new interval' USING ERRCODE='check_violation'; END IF;
 UPDATE resource_reservations SET starts_at=p_start,ends_at=p_end
 WHERE event_id=e.id AND state IN ('held','confirmed');
 UPDATE calendar_events SET starts_at=p_start,ends_at=p_end WHERE id=e.id;
 RETURN s.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_change_occurrence(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,timestamptz,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_change_occurrence(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,timestamptz,boolean) TO becomuna_app;
