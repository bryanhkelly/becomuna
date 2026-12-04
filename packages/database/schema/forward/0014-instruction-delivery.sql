-- WS-03 restricted instruction delivery commands and projections.
-- Reuses the canonical Class, calendar, supervision, presence and device model.

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_assign_class_staff(
 p_session uuid,p_digest text,p_class uuid,p_person uuid,p_assignment uuid,
 p_role text,p_from timestamptz,p_to timestamptz,p_organization uuid,p_operation uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c classes%ROWTYPE; d deployments%ROWTYPE; prior class_staff_assignments%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO c FROM classes WHERE id=p_class FOR UPDATE;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF c.id IS NULL OR d.operation_id IS DISTINCT FROM p_operation OR NOT EXISTS(
  SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.operator_id=p_organization
 ) THEN RAISE EXCEPTION 'class not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
 IF c.state NOT IN ('planned','active') OR p_from IS NULL OR
   (p_to IS NOT NULL AND p_to<=p_from) OR p_role NOT IN
   ('teacher','instructor','facilitator','tutor','assistant','grader') THEN
   RAISE EXCEPTION 'staff assignment unavailable' USING ERRCODE='check_violation';
 END IF;
 IF NOT EXISTS(
  SELECT 1 FROM staff_assignments a
  WHERE a.operation_id=d.operation_id AND a.person_id=p_person
   AND a.valid_from<=p_from AND (a.valid_to IS NULL OR (p_to IS NOT NULL AND a.valid_to>=p_to))
 ) THEN RAISE EXCEPTION 'staff placement not valid for assignment' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO prior FROM class_staff_assignments WHERE id=p_assignment;
 IF prior.id IS NOT NULL THEN
  IF prior.class_id=c.id AND prior.person_id=p_person AND prior.role=p_role
    AND prior.valid_from=p_from AND prior.valid_to IS NOT DISTINCT FROM p_to THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'assignment replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from,valid_to)
 VALUES(p_assignment,c.id,p_person,p_role,p_from,p_to);
 RETURN p_assignment;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_schedule_occurrence(
 p_session uuid,p_digest text,p_class uuid,p_occurrence uuid,p_event uuid,p_calendar uuid,
 p_title text,p_start timestamptz,p_end timestamptz,p_organization uuid,p_operation uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c classes%ROWTYPE; d deployments%ROWTYPE; cal calendars%ROWTYPE;
 prior class_sessions%ROWTYPE; ev calendar_events%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO c FROM classes WHERE id=p_class FOR UPDATE;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF c.id IS NULL OR d.operation_id IS DISTINCT FROM p_operation OR NOT EXISTS(
  SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.operator_id=p_organization
 ) THEN RAISE EXCEPTION 'class not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
 SELECT * INTO cal FROM calendars WHERE id=p_calendar AND operation_id=d.operation_id;
 IF cal.id IS NULL THEN RAISE EXCEPTION 'calendar not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF c.state NOT IN ('planned','active') OR c.delivery_mode='self_paced'
   OR d.state NOT IN ('planned','active') OR p_start IS NULL OR p_end IS NULL OR p_end<=p_start
   OR p_title IS NULL OR btrim(p_title)='' OR p_start<c.starts_at OR p_end>c.ends_at
   OR p_start<d.starts_at OR p_end>d.ends_at THEN
   RAISE EXCEPTION 'occurrence unavailable' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO prior FROM class_sessions WHERE id=p_occurrence;
 IF prior.id IS NOT NULL THEN
  SELECT * INTO ev FROM calendar_events WHERE id=prior.event_id;
  IF prior.class_id=c.id AND prior.event_id=p_event AND ev.calendar_id=cal.id
    AND ev.title=p_title AND ev.starts_at=p_start AND ev.ends_at=p_end THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'occurrence replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(
  SELECT 1 FROM class_sessions cs JOIN calendar_events e ON e.id=cs.event_id
  WHERE cs.class_id=c.id AND cs.state IN ('scheduled','in_progress')
   AND e.state='scheduled' AND e.starts_at<p_end AND e.ends_at>p_start
 ) THEN RAISE EXCEPTION 'class occurrence overlaps' USING ERRCODE='unique_violation'; END IF;
 IF NOT EXISTS(
  SELECT 1 FROM class_staff_assignments a WHERE a.class_id=c.id
   AND a.role IN ('teacher','instructor','facilitator')
   AND a.valid_from<=p_start AND (a.valid_to IS NULL OR a.valid_to>=p_end)
 ) THEN RAISE EXCEPTION 'session staffing unavailable' USING ERRCODE='check_violation'; END IF;
 INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
 VALUES(p_event,cal.id,p_title,'instruction',p_start,p_end,'scheduled');
 INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state)
 VALUES(p_occurrence,c.id,c.delivery_mode,p_event,'scheduled');
 INSERT INTO session_staff(id,session_id,person_id,role)
 SELECT gen_random_uuid(),p_occurrence,a.person_id,a.role
 FROM class_staff_assignments a
 WHERE a.class_id=c.id AND a.role IN ('teacher','instructor','facilitator','assistant')
  AND a.valid_from<=p_start AND (a.valid_to IS NULL OR a.valid_to>=p_end)
 ON CONFLICT (session_id,person_id,role) DO NOTHING;
 RETURN p_occurrence;
END $$;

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
 IF s.id IS NULL OR d.operation_id IS DISTINCT FROM p_operation OR NOT EXISTS(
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
  OR s.delivery_mode NOT IN ('onsite','blended','facilitated') OR sp.status<>'active' THEN
  RAISE EXCEPTION 'room reservation unavailable' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO prior FROM resource_reservations WHERE id=p_reservation;
 IF prior.id IS NOT NULL THEN
  IF prior.event_id=e.id AND prior.space_id=sp.id AND prior.starts_at=e.starts_at
    AND prior.ends_at=e.ends_at AND prior.state='confirmed' THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'reservation replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(
  SELECT 1 FROM resource_reservations rr WHERE rr.space_id=sp.id
   AND rr.state IN ('held','confirmed') AND rr.starts_at<e.ends_at AND rr.ends_at>e.starts_at
 ) THEN RAISE EXCEPTION 'room already reserved' USING ERRCODE='unique_violation'; END IF;
 IF sp.capacity IS NOT NULL AND (
  SELECT count(*) FROM class_enrollments ce
  WHERE ce.class_id=c.id AND ce.state='active'
   AND ce.starts_at<e.ends_at AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)
 )>sp.capacity THEN
  RAISE EXCEPTION 'room capacity conflict' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state)
 VALUES(p_reservation,e.id,sp.id,e.starts_at,e.ends_at,'confirmed');
 RETURN p_reservation;
END $$;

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
 IF p_cancel AND s.state='cancelled' AND e.state='cancelled' THEN RETURN s.id; END IF;
 IF NOT p_cancel AND s.state='scheduled' AND e.state='scheduled'
   AND e.starts_at=p_start AND e.ends_at=p_end THEN RETURN s.id; END IF;
 IF s.state<>'scheduled' OR e.state<>'scheduled' OR s.actual_start IS NOT NULL
  OR EXISTS(SELECT 1 FROM session_delivery_runs dr WHERE dr.session_id=s.id)
  OR EXISTS(SELECT 1 FROM supervision_blocks b WHERE b.event_id=e.id)
  OR e.template_period_id IS NOT NULL THEN
  RAISE EXCEPTION 'occurrence cannot be changed' USING ERRCODE='check_violation';
 END IF;
 IF e.starts_at IS DISTINCT FROM p_expected_start OR e.ends_at IS DISTINCT FROM p_expected_end THEN
  RAISE EXCEPTION 'schedule changed' USING ERRCODE='serialization_failure';
 END IF;
 PERFORM sp.id FROM spaces sp WHERE EXISTS(
  SELECT 1 FROM resource_reservations rr WHERE rr.event_id=e.id AND rr.space_id=sp.id
   AND rr.state IN ('held','confirmed')
 ) ORDER BY sp.id FOR UPDATE;
 IF p_cancel THEN
  UPDATE resource_reservations SET state='cancelled' WHERE event_id=e.id AND state IN ('held','confirmed');
  UPDATE calendar_events SET state='cancelled' WHERE id=e.id;
  UPDATE class_sessions SET state='cancelled' WHERE id=s.id;
  DELETE FROM session_staff WHERE session_id=s.id;
  DELETE FROM session_participants WHERE session_id=s.id;
  RETURN s.id;
 END IF;
 IF p_start IS NULL OR p_end IS NULL OR p_start>=p_end OR p_start<now()
  OR p_start<c.starts_at OR p_end>c.ends_at OR p_start<d.starts_at OR p_end>d.ends_at THEN
  RAISE EXCEPTION 'invalid occurrence interval' USING ERRCODE='check_violation';
 END IF;
 IF EXISTS(
  SELECT 1 FROM class_sessions cs JOIN calendar_events ce ON ce.id=cs.event_id
  WHERE cs.class_id=c.id AND cs.id<>s.id AND cs.state IN ('scheduled','in_progress')
   AND ce.state='scheduled' AND ce.starts_at<p_end AND ce.ends_at>p_start
 ) THEN RAISE EXCEPTION 'class schedule conflict' USING ERRCODE='unique_violation'; END IF;
 IF EXISTS(
  SELECT 1 FROM resource_reservations own JOIN resource_reservations other
   ON other.space_id=own.space_id AND other.event_id<>e.id
  WHERE own.event_id=e.id AND own.state IN ('held','confirmed')
   AND other.state IN ('held','confirmed') AND other.starts_at<p_end AND other.ends_at>p_start
 ) THEN RAISE EXCEPTION 'room schedule conflict' USING ERRCODE='unique_violation'; END IF;
 IF EXISTS(
  SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id AND NOT EXISTS(
   SELECT 1 FROM class_staff_assignments a WHERE a.class_id=c.id
    AND a.person_id=ss.person_id AND a.role=ss.role
    AND a.valid_from<=p_start AND (a.valid_to IS NULL OR a.valid_to>=p_end)
  )
 ) THEN RAISE EXCEPTION 'staff assignment unavailable for new interval' USING ERRCODE='check_violation'; END IF;
 UPDATE resource_reservations SET starts_at=p_start,ends_at=p_end
 WHERE event_id=e.id AND state IN ('held','confirmed');
 UPDATE calendar_events SET starts_at=p_start,ends_at=p_end WHERE id=e.id;
 RETURN s.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_delivery_scope(p_occurrence uuid,p_run uuid)
RETURNS TABLE(class_id uuid,organization_id uuid,operation_id uuid,site_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT c.id,o.operator_id,o.id,location.site_id
 FROM class_sessions s JOIN classes c ON c.id=s.class_id
 JOIN deployments d ON d.id=c.deployment_id JOIN operations o ON o.id=d.operation_id
 LEFT JOIN LATERAL (
  SELECT CASE WHEN count(DISTINCT sp.site_id)=1 THEN min(sp.site_id::text)::uuid END AS site_id
  FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
  WHERE rr.event_id=s.event_id AND rr.state IN ('confirmed','released')
 ) location ON true
 WHERE (p_occurrence IS NULL OR s.id=p_occurrence) AND (p_run IS NULL OR EXISTS(
  SELECT 1 FROM session_delivery_runs r WHERE r.id=p_run AND r.session_id=s.id
 )) AND EXISTS(
  SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id
   AND ss.person_id=becomuna_auth.actor()
   AND ss.role IN ('teacher','instructor','facilitator')
 ) AND becomuna_auth.has_role_permission(o.id,d.id,c.id,'manage_delivery')
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_resource_scope(
  p_kind text, p_resource uuid
) RETURNS TABLE(organization_id uuid,operation_id uuid,site_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT o.operator_id,o.id,location.site_id
 FROM session_delivery_runs r
 JOIN class_sessions s ON s.id=r.session_id
 JOIN classes c ON c.id=s.class_id
 JOIN deployments d ON d.id=c.deployment_id
 JOIN operations o ON o.id=d.operation_id
 LEFT JOIN LATERAL (
  SELECT CASE WHEN count(DISTINCT sp.site_id)=1 THEN min(sp.site_id::text)::uuid END AS site_id
  FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
  WHERE rr.event_id=s.event_id AND rr.state IN ('confirmed','released')
 ) location ON true
 WHERE p_kind='run' AND r.id=p_resource AND EXISTS(
   SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id
     AND ss.person_id=becomuna_auth.actor()
   UNION ALL
   SELECT 1 FROM session_participants sp
   JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
   WHERE sp.session_id=s.id AND ce.person_id=becomuna_auth.actor()
 )
 UNION ALL
 SELECT o.operator_id,o.id,location.site_id
 FROM session_activity_releases release
 JOIN session_delivery_runs r ON r.id=release.run_id
 JOIN class_sessions s ON s.id=r.session_id
 JOIN classes c ON c.id=s.class_id
 JOIN deployments d ON d.id=c.deployment_id
 JOIN operations o ON o.id=d.operation_id
 LEFT JOIN LATERAL (
  SELECT CASE WHEN count(DISTINCT sp.site_id)=1 THEN min(sp.site_id::text)::uuid END AS site_id
  FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
  WHERE rr.event_id=s.event_id AND rr.state IN ('confirmed','released')
 ) location ON true
 WHERE p_kind='release' AND release.id=p_resource AND EXISTS(
   SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id
     AND ss.person_id=becomuna_auth.actor()
   UNION ALL
   SELECT 1 FROM session_participants sp
   JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
   WHERE sp.session_id=s.id AND ce.person_id=becomuna_auth.actor()
 )
 UNION ALL
 SELECT o.operator_id,o.id,location.site_id
 FROM session_participants participant
 JOIN session_delivery_runs r ON r.session_id=participant.session_id
 JOIN class_sessions s ON s.id=r.session_id
 JOIN classes c ON c.id=s.class_id
 JOIN deployments d ON d.id=c.deployment_id
 JOIN operations o ON o.id=d.operation_id
 LEFT JOIN LATERAL (
  SELECT CASE WHEN count(DISTINCT sp.site_id)=1 THEN min(sp.site_id::text)::uuid END AS site_id
  FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
  WHERE rr.event_id=s.event_id AND rr.state IN ('confirmed','released')
 ) location ON true
 WHERE p_kind='participant' AND participant.id=p_resource AND EXISTS(
   SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id
     AND ss.person_id=becomuna_auth.actor()
   UNION ALL
   SELECT 1 FROM class_enrollments ce
   WHERE ce.id=participant.class_enrollment_id AND ce.person_id=becomuna_auth.actor()
 )
 UNION ALL
 SELECT o.operator_id,o.id,location.site_id
 FROM session_device_connections connection
 JOIN session_delivery_runs r ON r.id=connection.run_id
 JOIN class_sessions s ON s.id=r.session_id
 JOIN classes c ON c.id=s.class_id
 JOIN deployments d ON d.id=c.deployment_id
 JOIN operations o ON o.id=d.operation_id
 LEFT JOIN LATERAL (
  SELECT CASE WHEN count(DISTINCT sp.site_id)=1 THEN min(sp.site_id::text)::uuid END AS site_id
  FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
  WHERE rr.event_id=s.event_id AND rr.state IN ('confirmed','released')
 ) location ON true
 WHERE p_kind='connection' AND connection.id=p_resource AND EXISTS(
   SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id
     AND ss.person_id=becomuna_auth.actor()
   UNION ALL
   SELECT 1 FROM session_participants sp
   JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
   WHERE sp.id=connection.participant_id AND ce.person_id=becomuna_auth.actor()
 )
 UNION ALL
 SELECT o.operator_id,b.operation_id,sp.site_id
 FROM supervision_staff ss
 JOIN supervision_blocks b ON b.id=ss.block_id
 JOIN operations o ON o.id=b.operation_id
 JOIN spaces sp ON sp.id=b.space_id
 WHERE p_kind='supervision_staff' AND ss.id=p_resource
   AND ss.person_id=becomuna_auth.actor()
 UNION ALL
 SELECT o.operator_id,b.operation_id,sp.site_id
 FROM supervision_blocks b
 JOIN operations o ON o.id=b.operation_id
 JOIN spaces sp ON sp.id=b.space_id
 WHERE (
   p_kind='block' AND b.id=p_resource
   OR p_kind='presence' AND EXISTS(
     SELECT 1 FROM physical_presence pp
     WHERE pp.id=p_resource AND pp.block_id=b.id
   )
 )
   AND EXISTS(
     SELECT 1 FROM supervision_staff ss
     WHERE ss.block_id=b.id AND ss.person_id=becomuna_auth.actor()
   )
 UNION ALL
 SELECT o.operator_id,o.id,location.site_id
 FROM class_sessions s
 JOIN classes c ON c.id=s.class_id
 JOIN deployments d ON d.id=c.deployment_id
 JOIN operations o ON o.id=d.operation_id
 LEFT JOIN LATERAL (
  SELECT CASE WHEN count(DISTINCT sp.site_id)=1 THEN min(sp.site_id::text)::uuid END AS site_id
  FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
  WHERE rr.event_id=s.event_id AND rr.state IN ('confirmed','released')
 ) location ON true
 WHERE p_kind='occurrence' AND s.id=p_resource AND EXISTS(
   SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id
     AND ss.person_id=becomuna_auth.actor()
 )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_resource_scope(text,uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_resource_scope(text,uuid)
  TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_supervision_scope(p_block uuid)
RETURNS TABLE(organization_id uuid,operation_id uuid,site_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT o.operator_id,b.operation_id,sp.site_id
 FROM supervision_blocks b JOIN operations o ON o.id=b.operation_id
 JOIN spaces sp ON sp.id=b.space_id
 WHERE b.id=p_block AND EXISTS(
  SELECT 1 FROM supervision_staff ss WHERE ss.block_id=b.id
   AND ss.person_id=becomuna_auth.actor() AND ss.released_at IS NULL
 ) AND EXISTS(
  SELECT 1 FROM operation_sites os WHERE os.operation_id=b.operation_id
   AND os.site_id=sp.site_id AND os.valid_from<=now()
   AND (os.valid_to IS NULL OR os.valid_to>now())
 )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_create_supervision_block(
 p_session uuid,p_digest text,p_block uuid,p_event uuid,p_space uuid,
 p_organization uuid,p_operation uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; ev calendar_events%ROWTYPE; sp spaces%ROWTYPE; prior supervision_blocks%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO ev FROM calendar_events WHERE id=p_event FOR UPDATE;
 SELECT * INTO sp FROM spaces WHERE id=p_space FOR UPDATE;
 IF ev.id IS NULL OR sp.id IS NULL OR ev.state<>'scheduled'
  OR NOT EXISTS(
   SELECT 1 FROM operations o JOIN operation_sites os ON os.operation_id=o.id
   WHERE o.id=p_operation AND o.operator_id=p_organization AND os.site_id=sp.site_id
    AND os.valid_from<=ev.starts_at AND (os.valid_to IS NULL OR os.valid_to>=ev.ends_at)
  ) THEN RAISE EXCEPTION 'supervision block not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,p_operation,NULL,NULL,'manage_supervision');
 IF NOT EXISTS(
  SELECT 1 FROM resource_reservations rr WHERE rr.event_id=ev.id AND rr.space_id=sp.id
   AND rr.state='confirmed' AND rr.starts_at=ev.starts_at AND rr.ends_at=ev.ends_at
 ) THEN RAISE EXCEPTION 'supervision requires a confirmed room' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO prior FROM supervision_blocks WHERE id=p_block;
 IF prior.id IS NOT NULL THEN
  IF prior.operation_id=p_operation AND prior.event_id=ev.id AND prior.space_id=sp.id THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'supervision block replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO supervision_blocks(id,operation_id,event_id,space_id)
 VALUES(p_block,p_operation,ev.id,sp.id);
 RETURN p_block;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_assign_supervision_staff(
 p_session uuid,p_digest text,p_block uuid,p_assignment uuid,p_staff uuid,
 p_supervision_staff uuid,p_role text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; b supervision_blocks%ROWTYPE; ev calendar_events%ROWTYPE;
 sa staff_assignments%ROWTYPE; prior supervision_staff%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO b FROM supervision_blocks WHERE id=p_block FOR UPDATE;
 SELECT * INTO ev FROM calendar_events WHERE id=b.event_id;
 SELECT * INTO sa FROM staff_assignments
 WHERE id=p_assignment AND person_id=p_staff AND operation_id=b.operation_id;
 IF b.id IS NULL OR sa.id IS NULL OR p_role NOT IN ('primary','backup','additional')
  OR NOT becomuna_auth.has_role_permission(b.operation_id,NULL,NULL,'manage_supervision')
  OR sa.valid_from>ev.starts_at OR (sa.valid_to IS NOT NULL AND sa.valid_to<ev.ends_at)
  OR NOT EXISTS(
   SELECT 1 FROM staffing_eligibility_decisions ed
   WHERE ed.staff_assignment_id=sa.id AND ed.is_current AND ed.decision='eligible'
    AND ed.evaluated_at<=ev.starts_at AND (ed.valid_to IS NULL OR ed.valid_to>=ev.ends_at)
  ) THEN RAISE EXCEPTION 'supervision staff not eligible' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO prior FROM supervision_staff WHERE id=p_supervision_staff;
 IF prior.id IS NOT NULL THEN
  IF prior.block_id=b.id AND prior.person_id=p_staff AND prior.role=p_role
    AND prior.staff_assignment_id=p_assignment THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'supervision assignment replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO supervision_staff(
  id,block_id,person_id,role,staff_assignment_id,operation_id,assigned_by,assigned_at
 ) VALUES(p_supervision_staff,b.id,p_staff,p_role,p_assignment,b.operation_id,actor_id,clock_timestamp());
 RETURN p_supervision_staff;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_record_supervision_duty(
 p_session uuid,p_digest text,p_supervision_staff uuid,p_event uuid,p_request uuid,p_action text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; ss supervision_staff%ROWTYPE; b supervision_blocks%ROWTYPE;
 ev calendar_events%ROWTYPE; last_kind text; decision_id uuid; at_time timestamptz;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO ss FROM supervision_staff WHERE id=p_supervision_staff FOR UPDATE;
 SELECT * INTO b FROM supervision_blocks WHERE id=ss.block_id FOR UPDATE;
 SELECT * INTO ev FROM calendar_events WHERE id=b.event_id;
 IF ss.id IS NULL OR ss.person_id<>actor_id
  OR p_action NOT IN ('check_in','check_out') THEN
  RAISE EXCEPTION 'supervision duty not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF EXISTS(SELECT 1 FROM supervision_duty_events de WHERE de.id=p_event) THEN
  IF EXISTS(
   SELECT 1 FROM supervision_duty_events de WHERE de.id=p_event
    AND de.supervision_staff_id=ss.id AND de.request_key=p_request
    AND de.kind=p_action AND de.person_id=actor_id
  ) THEN RETURN p_event; END IF;
  RAISE EXCEPTION 'supervision duty replay mismatch'
    USING ERRCODE='unique_violation';
 END IF;
 IF ss.released_at IS NOT NULL THEN
  RAISE EXCEPTION 'supervision duty not authorized'
    USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT de.kind INTO last_kind FROM supervision_duty_events de
 WHERE de.supervision_staff_id=ss.id ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1;
 IF ev.state<>'scheduled' OR clock_timestamp()<ev.starts_at OR clock_timestamp()>=ev.ends_at
  OR (p_action='check_in' AND last_kind='check_in')
  OR (p_action='check_out' AND last_kind IS DISTINCT FROM 'check_in') THEN
  RAISE EXCEPTION 'supervision duty transition unavailable' USING ERRCODE='check_violation';
 END IF;
 IF p_action='check_in' THEN
  SELECT ed.id INTO decision_id FROM staffing_eligibility_decisions ed
  WHERE ed.staff_assignment_id=ss.staff_assignment_id AND ed.is_current AND ed.decision='eligible'
   AND ed.evaluated_at<=clock_timestamp() AND (ed.valid_to IS NULL OR ed.valid_to>clock_timestamp())
  ORDER BY ed.evaluated_at DESC,ed.id DESC LIMIT 1;
  IF decision_id IS NULL THEN RAISE EXCEPTION 'staff eligibility unavailable' USING ERRCODE='check_violation'; END IF;
 ELSIF ss.role='primary' AND EXISTS(
  SELECT 1 FROM physical_presence pp WHERE pp.block_id=b.id AND pp.departed_at IS NULL
 ) THEN RAISE EXCEPTION 'primary cannot leave learners unattended' USING ERRCODE='check_violation'; END IF;
 at_time:=clock_timestamp();
 INSERT INTO supervision_duty_events(
  id,block_id,person_id,kind,occurred_at,recorded_by,
  supervision_staff_id,staff_assignment_id,request_key
 ) VALUES(p_event,b.id,actor_id,p_action,at_time,actor_id,ss.id,ss.staff_assignment_id,p_request);
 IF p_action='check_in' THEN
  INSERT INTO supervision_duty_eligibility_pins(
   id,duty_event_id,decision_id,staff_assignment_id,decision
  ) VALUES(gen_random_uuid(),p_event,decision_id,ss.staff_assignment_id,'eligible');
 ELSE
  UPDATE supervision_staff SET released_at=at_time WHERE id=ss.id;
 END IF;
 RETURN p_event;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_release_activity(
 p_session uuid,p_digest text,p_run uuid,p_release uuid,p_session_activity uuid,
 p_event uuid,p_request uuid,p_prompt jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; r session_delivery_runs%ROWTYPE; s class_sessions%ROWTYPE;
 prior session_activity_releases%ROWTYPE; next_seq bigint; at_time timestamptz;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run FOR UPDATE;
 SELECT * INTO s FROM class_sessions WHERE id=r.session_id;
 PERFORM becomuna_auth.require_session_staff(r.session_id,actor_id);
 IF r.id IS NULL OR r.state<>'running' OR s.state<>'in_progress'
  OR (p_session_activity IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM session_activities sa WHERE sa.id=p_session_activity AND sa.session_id=s.id
  )) THEN RAISE EXCEPTION 'activity release unavailable' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO prior FROM session_activity_releases WHERE id=p_release;
 IF prior.id IS NOT NULL THEN
  IF prior.run_id=r.id AND prior.session_activity_id IS NOT DISTINCT FROM p_session_activity
    AND prior.prompt=p_prompt AND prior.released_by=actor_id THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'activity release replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 at_time:=clock_timestamp();
 SELECT COALESCE(max(sequence),0)+1 INTO next_seq FROM session_control_events WHERE run_id=r.id;
 INSERT INTO session_activity_releases(id,run_id,session_activity_id,released_by,prompt,released_at)
 VALUES(p_release,r.id,p_session_activity,actor_id,p_prompt,at_time);
 INSERT INTO session_control_events(id,run_id,actor_id,sequence,command,occurred_at,request_key)
 VALUES(p_event,r.id,actor_id,next_seq,'release',at_time,p_request);
 RETURN p_release;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_record_activity_response(
 p_session uuid,p_digest text,p_release uuid,p_participant uuid,p_response_id uuid,
 p_submission uuid,p_response jsonb,p_assisted boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; rel session_activity_releases%ROWTYPE; r session_delivery_runs%ROWTYPE;
 sp session_participants%ROWTYPE; ce class_enrollments%ROWTYPE; prior session_activity_responses%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO rel FROM session_activity_releases WHERE id=p_release;
 SELECT * INTO r FROM session_delivery_runs WHERE id=rel.run_id;
 SELECT * INTO sp FROM session_participants WHERE id=p_participant;
 SELECT * INTO ce FROM class_enrollments WHERE id=sp.class_enrollment_id;
 IF rel.id IS NULL OR sp.id IS NULL OR sp.session_id<>r.session_id OR r.state<>'running'
  OR rel.closed_at IS NOT NULL OR p_response IS NULL
  OR NOT (
   (p_assisted=false AND ce.person_id=actor_id)
   OR (p_assisted=true AND EXISTS(
    SELECT 1 FROM session_staff ss WHERE ss.session_id=r.session_id AND ss.person_id=actor_id
   ))
  ) THEN RAISE EXCEPTION 'activity response not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO prior FROM session_activity_responses WHERE id=p_response_id;
 IF prior.id IS NOT NULL THEN
  IF prior.release_id=rel.id AND prior.participant_id=sp.id
    AND prior.client_submission_id=p_submission AND prior.response=p_response
    AND prior.recorded_by=actor_id AND prior.assisted=p_assisted THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'activity response replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO session_activity_responses(
  id,release_id,participant_id,recorded_by,client_submission_id,response,assisted,submitted_at
 ) VALUES(p_response_id,rel.id,sp.id,actor_id,p_submission,p_response,p_assisted,clock_timestamp());
 RETURN p_response_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_record_participation(
 p_session uuid,p_digest text,p_run uuid,p_participant uuid,p_evidence uuid,p_kind text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; r session_delivery_runs%ROWTYPE; sp session_participants%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run;
 SELECT * INTO sp FROM session_participants WHERE id=p_participant;
 IF r.id IS NULL OR r.state<>'running' OR sp.session_id<>r.session_id
  OR p_kind NOT IN ('observed','check_in','check_out','assisted')
  OR NOT EXISTS(
   SELECT 1 FROM session_staff ss WHERE ss.session_id=r.session_id AND ss.person_id=actor_id
  ) THEN RAISE EXCEPTION 'participation evidence not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(
  SELECT 1 FROM session_presence_evidence pe WHERE pe.id=p_evidence
   AND pe.run_id=r.id AND pe.participant_id=sp.id AND pe.asserted_by=actor_id AND pe.kind=p_kind
 ) THEN RETURN p_evidence; END IF;
 INSERT INTO session_presence_evidence(id,run_id,participant_id,asserted_by,kind,occurred_at)
 VALUES(p_evidence,r.id,sp.id,actor_id,p_kind,clock_timestamp());
 RETURN p_evidence;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_register_device(
 p_session uuid,p_digest text,p_device uuid,p_site uuid,p_operation uuid,
 p_organization uuid,p_device_digest text,p_label text,p_category text,p_managed boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE prior site_device_registrations%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,p_operation,NULL,NULL,'manage_devices');
 IF p_device_digest IS NULL OR length(p_device_digest)<32 OR p_label IS NULL OR btrim(p_label)=''
  OR NOT EXISTS(
   SELECT 1 FROM sites s JOIN operation_sites os ON os.site_id=s.id
   JOIN operations o ON o.id=os.operation_id
   WHERE s.id=p_site AND o.id=p_operation AND o.operator_id=p_organization
    AND os.valid_from<=now() AND (os.valid_to IS NULL OR os.valid_to>now())
    AND s.status='active'
  ) THEN RAISE EXCEPTION 'device registration not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO prior FROM site_device_registrations WHERE id=p_device;
 IF prior.id IS NOT NULL THEN
  IF prior.site_id=p_site AND prior.device_key_digest=p_device_digest AND prior.label=p_label
    AND prior.category=p_category AND prior.managed=p_managed AND prior.state='active' THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'device registration replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO site_device_registrations(
  id,site_id,device_key_digest,label,category,managed,state,registered_at
 ) VALUES(p_device,p_site,p_device_digest,p_label,p_category,p_managed,'active',clock_timestamp());
 RETURN p_device;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_set_pairing(
 p_session uuid,p_digest text,p_run uuid,p_pairing_digest text,p_ttl_seconds integer
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; r session_delivery_runs%ROWTYPE; expires_at timestamptz;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run FOR UPDATE;
 PERFORM becomuna_auth.require_session_staff(r.session_id,actor_id);
 IF r.state<>'running' OR p_pairing_digest IS NULL OR length(p_pairing_digest)<32
  OR p_ttl_seconds NOT BETWEEN 30 AND 3600 THEN
  RAISE EXCEPTION 'pairing unavailable' USING ERRCODE='check_violation';
 END IF;
 expires_at:=clock_timestamp()+make_interval(secs=>p_ttl_seconds);
 UPDATE session_delivery_runs SET pairing_digest=p_pairing_digest,pairing_expires_at=expires_at WHERE id=r.id;
 RETURN r.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_pair_device(
 p_session uuid,p_digest text,p_run uuid,p_participant uuid,p_connection uuid,
 p_client uuid,p_device uuid,p_pairing_digest text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; r session_delivery_runs%ROWTYPE; sp session_participants%ROWTYPE;
 ce class_enrollments%ROWTYPE; s class_sessions%ROWTYPE; dev site_device_registrations%ROWTYPE;
 policy site_device_policies%ROWTYPE; site_key uuid; prior session_device_connections%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run FOR UPDATE;
 SELECT * INTO s FROM class_sessions WHERE id=r.session_id;
 SELECT * INTO sp FROM session_participants WHERE id=p_participant AND session_id=r.session_id;
 SELECT * INTO ce FROM class_enrollments WHERE id=sp.class_enrollment_id;
 SELECT * INTO dev FROM site_device_registrations WHERE id=p_device FOR SHARE;
 IF r.id IS NULL OR r.state<>'running' OR sp.id IS NULL OR dev.id IS NULL OR dev.state<>'active'
  OR r.pairing_digest IS DISTINCT FROM p_pairing_digest
  OR r.pairing_expires_at IS NULL OR r.pairing_expires_at<=clock_timestamp()
  OR NOT (
   ce.person_id=actor_id OR EXISTS(
    SELECT 1 FROM session_staff ss WHERE ss.session_id=r.session_id AND ss.person_id=actor_id
   )
  ) THEN RAISE EXCEPTION 'device pairing not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT CASE WHEN count(DISTINCT sp2.site_id)=1
             THEN min(sp2.site_id::text)::uuid
        END INTO site_key
 FROM spaces sp2
 JOIN resource_reservations rr ON rr.space_id=sp2.id
 WHERE rr.event_id=s.event_id AND rr.state IN ('confirmed','released');
 IF site_key IS NULL OR dev.site_id<>site_key THEN
  RAISE EXCEPTION 'device site mismatch' USING ERRCODE='insufficient_privilege';
 END IF;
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
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_disconnect_device(
 p_session uuid,p_digest text,p_connection uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; conn session_device_connections%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO conn FROM session_device_connections WHERE id=p_connection FOR UPDATE;
 IF conn.id IS NULL OR NOT (
  EXISTS(SELECT 1 FROM session_staff ss JOIN session_delivery_runs r ON r.session_id=ss.session_id
   WHERE r.id=conn.run_id AND ss.person_id=actor_id)
  OR EXISTS(
   SELECT 1 FROM session_participants sp JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
   WHERE sp.id=conn.participant_id AND ce.person_id=actor_id
  )
 ) THEN RAISE EXCEPTION 'device cleanup not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF conn.disconnected_at IS NULL THEN
  UPDATE session_device_connections SET disconnected_at=clock_timestamp() WHERE id=conn.id;
 END IF;
 RETURN conn.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_checkout_presence(
 p_session uuid,p_digest text,p_presence uuid,p_collector uuid,p_authorization uuid,p_event uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; pp physical_presence%ROWTYPE; b supervision_blocks%ROWTYPE;
 auth pickup_authorizations%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO pp FROM physical_presence WHERE id=p_presence FOR UPDATE;
 SELECT * INTO b FROM supervision_blocks WHERE id=pp.block_id;
 IF pp.id IS NULL THEN
  RAISE EXCEPTION 'presence checkout not authorized'
    USING ERRCODE='insufficient_privilege';
 END IF;
 IF EXISTS(SELECT 1 FROM pickup_events pe WHERE pe.id=p_event) THEN
  IF EXISTS(
   SELECT 1 FROM pickup_events pe WHERE pe.id=p_event
    AND pe.presence_id=pp.id AND pe.collector_id=p_collector
    AND pe.authorization_id=p_authorization AND pe.decision='released'
    AND pe.actor_id=actor_id
  ) THEN RETURN pp.id; END IF;
  RAISE EXCEPTION 'presence checkout replay mismatch'
    USING ERRCODE='unique_violation';
 END IF;
 IF pp.departed_at IS NOT NULL OR NOT EXISTS(
  SELECT 1 FROM supervision_staff ss JOIN staff_assignments sa ON sa.id=ss.staff_assignment_id
  WHERE ss.block_id=b.id AND ss.person_id=actor_id AND ss.role='primary'
   AND ss.released_at IS NULL AND sa.valid_from<=clock_timestamp()
   AND (sa.valid_to IS NULL OR sa.valid_to>clock_timestamp())
   AND (
    SELECT de.kind FROM supervision_duty_events de
    WHERE de.supervision_staff_id=ss.id ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1
   )='check_in'
 ) THEN RAISE EXCEPTION 'presence checkout not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO auth FROM pickup_authorizations pa
 WHERE pa.id=p_authorization AND pa.dependent_id=pp.person_id AND pa.collector_id=p_collector
  AND pa.valid_from<=clock_timestamp() AND (pa.valid_to IS NULL OR pa.valid_to>clock_timestamp())
  AND pa.revoked_at IS NULL
  AND EXISTS(
   SELECT 1 FROM guardian_authorities ga WHERE ga.id=pa.guardian_authority_id
    AND ga.guardian_id<>pp.person_id AND ga.dependent_id=pp.person_id
    AND ga.valid_from<=clock_timestamp() AND (ga.valid_to IS NULL OR ga.valid_to>clock_timestamp())
    AND ga.revoked_at IS NULL
  );
 IF auth.id IS NULL OR EXISTS(
  SELECT 1 FROM custody_holds ch WHERE ch.dependent_id=pp.person_id
   AND ch.valid_from<=clock_timestamp() AND (ch.valid_to IS NULL OR ch.valid_to>clock_timestamp())
 ) THEN RAISE EXCEPTION 'pickup authority unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 INSERT INTO pickup_events(
  id,presence_id,dependent_person_id,collector_id,authorization_id,actor_id,decision,occurred_at
 ) VALUES(p_event,pp.id,pp.person_id,p_collector,auth.id,actor_id,'released',clock_timestamp());
 UPDATE physical_presence SET departed_at=clock_timestamp() WHERE id=pp.id;
 RETURN pp.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_presence_state(p_presence uuid)
RETURNS TABLE(id uuid,block_id uuid,enrollment_id uuid,departed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT pp.id,pp.block_id,pp.enrollment_id,pp.departed_at
 FROM physical_presence pp
 WHERE pp.id=p_presence AND EXISTS(
  SELECT 1 FROM supervision_staff ss WHERE ss.block_id=pp.block_id
   AND ss.person_id=becomuna_auth.actor() AND ss.released_at IS NULL
 )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_session_participants(
 p_occurrence uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(participant_id uuid,enrollment_id uuid,person_id uuid,given_name text,family_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT sp.id,ce.id,ce.person_id,p.given_name,p.family_name
 FROM session_participants sp
 JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
 JOIN persons p ON p.id=ce.person_id
 WHERE sp.session_id=p_occurrence AND (p_after IS NULL OR sp.id>p_after)
  AND (
   ce.person_id=becomuna_auth.actor() OR EXISTS(
    SELECT 1 FROM session_staff ss WHERE ss.session_id=sp.session_id
     AND ss.person_id=becomuna_auth.actor()
   )
  )
 ORDER BY sp.id
 LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.my_facilitated_sessions(
 p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(
 session_id uuid,class_id uuid,run_id uuid,state text,title text,
 starts_at timestamptz,ends_at timestamptz,actual_start timestamptz,actual_end timestamptz,
 operation_id uuid,site_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT s.id,s.class_id,r.id,s.state,e.title,e.starts_at,e.ends_at,
  s.actual_start,s.actual_end,d.operation_id,location.site_id
 FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id
 JOIN classes c ON c.id=s.class_id JOIN deployments d ON d.id=c.deployment_id
 LEFT JOIN LATERAL (
  SELECT rr.id AS run_id FROM session_delivery_runs rr
  WHERE rr.session_id=s.id ORDER BY rr.started_at DESC NULLS LAST,rr.id DESC LIMIT 1
 ) r0 ON true
 LEFT JOIN session_delivery_runs r ON r.id=r0.run_id
 LEFT JOIN LATERAL (
  SELECT CASE WHEN count(DISTINCT sp.site_id)=1 THEN min(sp.site_id::text)::uuid END AS site_id
  FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
  WHERE rr.event_id=e.id AND rr.state IN ('confirmed','released')
 ) location ON true
 WHERE EXISTS(
  SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id
   AND ss.person_id=becomuna_auth.actor() AND ss.role='facilitator'
 ) AND (p_after IS NULL OR s.id>p_after)
 ORDER BY s.id
 LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.open_instructional_session(
 p_session uuid,p_digest text,p_occurrence uuid,p_run uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; s class_sessions%ROWTYPE; ev calendar_events%ROWTYPE; prior session_delivery_runs%ROWTYPE;
 at_time timestamptz:=clock_timestamp();
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_session_staff(p_occurrence,actor_id);
 SELECT * INTO s FROM class_sessions WHERE id=p_occurrence FOR UPDATE;
 SELECT * INTO ev FROM calendar_events WHERE id=s.event_id;
 SELECT * INTO prior FROM session_delivery_runs WHERE id=p_run;
 IF prior.id IS NOT NULL THEN
  IF prior.session_id=s.id AND prior.facilitator_id=actor_id AND prior.state='running' THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'run replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF s.state<>'scheduled' OR ev.state<>'scheduled' OR at_time<ev.starts_at OR at_time>=ev.ends_at
  OR NOT EXISTS(
   SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id
   WHERE c.id=s.class_id AND c.state='active' AND d.state='active'
    AND (c.ends_at IS NULL OR c.ends_at>at_time) AND (d.ends_at IS NULL OR d.ends_at>at_time)
  ) THEN RAISE EXCEPTION 'scheduled session unavailable' USING ERRCODE='check_violation'; END IF;
 INSERT INTO session_participants(id,session_id,class_enrollment_id)
 SELECT gen_random_uuid(),s.id,ce.id FROM class_enrollments ce
 WHERE ce.class_id=s.class_id AND ce.state='active'
  AND ce.starts_at<=at_time AND (ce.ends_at IS NULL OR ce.ends_at>at_time)
 ON CONFLICT (session_id,class_enrollment_id) DO NOTHING;
 UPDATE class_sessions SET state='in_progress',actual_start=at_time WHERE id=s.id;
 INSERT INTO session_delivery_runs(id,session_id,delivery_mode,facilitator_id,state,started_at)
 VALUES(p_run,s.id,s.delivery_mode,actor_id,'running',at_time);
 RETURN p_run;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.finish_instructional_session(
 p_session uuid,p_digest text,p_run uuid,p_event uuid,p_request uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; r session_delivery_runs%ROWTYPE; s class_sessions%ROWTYPE;
 c classes%ROWTYPE; d deployments%ROWTYPE; at_time timestamptz; next_seq bigint;
BEGIN
 v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run FOR UPDATE;
 IF r.id IS NULL THEN RAISE EXCEPTION 'delivery not found' USING ERRCODE='no_data_found'; END IF;
 SELECT * INTO s FROM class_sessions WHERE id=r.session_id FOR UPDATE;
 SELECT * INTO c FROM classes WHERE id=s.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF NOT EXISTS(
  SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id AND ss.person_id=v_actor
 ) OR NOT becomuna_auth.has_role_permission(
  d.operation_id,d.id,c.id,'manage_delivery'
 ) OR (
  s.delivery_mode='facilitated' AND NOT EXISTS(
   SELECT 1 FROM supervision_blocks b
   JOIN supervision_staff ss ON ss.block_id=b.id AND ss.person_id=v_actor
   WHERE b.event_id=s.event_id AND (
    SELECT de.kind FROM supervision_duty_events de
    WHERE de.supervision_staff_id=ss.id ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1
   ) IN ('check_in','check_out')
  )
 ) THEN RAISE EXCEPTION 'session management not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF r.state='ended' AND EXISTS(
  SELECT 1 FROM session_control_events ev WHERE ev.id=p_event AND ev.run_id=r.id
   AND ev.request_key=p_request AND ev.actor_id=v_actor AND ev.command='end'
 ) THEN RETURN r.id; END IF;
 IF r.state<>'running' OR s.state<>'in_progress' THEN
  RAISE EXCEPTION 'delivery is not running' USING ERRCODE='check_violation';
 END IF;
 IF EXISTS(
  SELECT 1 FROM supervision_blocks b JOIN physical_presence pp ON pp.block_id=b.id
  WHERE b.event_id=s.event_id AND pp.departed_at IS NULL
 ) THEN RAISE EXCEPTION 'room has learners still checked in' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(
  SELECT 1 FROM supervision_blocks b JOIN supervision_duty_events de ON de.block_id=b.id
  JOIN supervision_staff ss ON ss.id=de.supervision_staff_id
  WHERE b.event_id=s.event_id AND de.kind='check_in'
   AND ss.released_at IS NULL
   AND NOT EXISTS(
    SELECT 1 FROM supervision_duty_events closed
    WHERE closed.supervision_staff_id=de.supervision_staff_id
     AND closed.kind IN ('check_out','handoff')
     AND closed.occurred_at>de.occurred_at
   )
 ) THEN RAISE EXCEPTION 'session still has open supervision duty' USING ERRCODE='check_violation'; END IF;
 at_time:=clock_timestamp();
 SELECT COALESCE(max(sequence),0)+1 INTO next_seq FROM session_control_events WHERE run_id=r.id;
 INSERT INTO session_control_events(id,run_id,actor_id,sequence,command,occurred_at,request_key)
 VALUES(p_event,r.id,v_actor,next_seq,'end',at_time,p_request);
 UPDATE session_activity_releases SET closed_at=at_time WHERE run_id=r.id AND closed_at IS NULL;
 UPDATE session_device_connections SET disconnected_at=at_time
 WHERE run_id=r.id AND disconnected_at IS NULL;
 UPDATE session_delivery_runs
 SET state='ended',ended_at=at_time,pairing_digest=NULL,pairing_expires_at=NULL WHERE id=r.id;
 UPDATE class_sessions SET state='completed',actual_end=at_time WHERE id=s.id;
 UPDATE calendar_events SET state='completed' WHERE id=s.event_id;
 UPDATE resource_reservations SET state='released' WHERE event_id=s.event_id AND state IN ('held','confirmed');
 RETURN r.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.record_room_presence(
 p_session uuid,p_digest text,p_block uuid,p_enrollment uuid,p_presence uuid,p_depart boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; b supervision_blocks%ROWTYPE; e enrollments%ROWTYPE; d deployments%ROWTYPE;
 ev calendar_events%ROWTYPE; presence physical_presence%ROWTYPE; last_kind text;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO b FROM supervision_blocks WHERE id=p_block FOR UPDATE;
 SELECT * INTO e FROM enrollments WHERE id=p_enrollment;
 SELECT * INTO d FROM deployments WHERE id=e.deployment_id;
 SELECT * INTO ev FROM calendar_events WHERE id=b.event_id;
 SELECT de.kind INTO last_kind FROM supervision_staff ss
 JOIN supervision_duty_events de ON de.supervision_staff_id=ss.id
 WHERE ss.block_id=b.id AND ss.person_id=actor_id AND ss.role='primary'
  AND ss.released_at IS NULL
 ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1;
 IF b.id IS NULL OR e.id IS NULL OR d.operation_id<>b.operation_id
  OR NOT becomuna_auth.effective_grant(e.person_id,b.operation_id,d.id,NULL,'write_presence')
  OR last_kind IS DISTINCT FROM 'check_in'
  OR NOT EXISTS(
   SELECT 1 FROM supervision_staff ss JOIN staff_assignments sa ON sa.id=ss.staff_assignment_id
   WHERE ss.block_id=b.id AND ss.person_id=actor_id AND ss.role='primary'
    AND ss.released_at IS NULL AND ss.assigned_at<=clock_timestamp()
    AND sa.valid_from<=clock_timestamp() AND (sa.valid_to IS NULL OR sa.valid_to>clock_timestamp())
  ) THEN RAISE EXCEPTION 'room presence not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO presence FROM physical_presence WHERE id=p_presence FOR UPDATE;
 IF presence.id IS NOT NULL THEN
  IF presence.block_id<>b.id OR presence.enrollment_id<>e.id THEN
   RAISE EXCEPTION 'presence record mismatch' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_depart AND presence.departed_at IS NULL THEN
   UPDATE physical_presence SET departed_at=clock_timestamp() WHERE id=presence.id;
  END IF;
  RETURN presence.id;
 END IF;
 IF p_depart OR ev.state<>'scheduled' OR clock_timestamp()<ev.starts_at OR clock_timestamp()>=ev.ends_at
  OR e.state<>'active' THEN
  RAISE EXCEPTION 'room check-in unavailable' USING ERRCODE='check_violation';
 END IF;
 PERFORM id FROM persons WHERE id=e.person_id FOR UPDATE;
 INSERT INTO physical_presence(id,block_id,enrollment_id,person_id,recorded_by,arrived_at)
 VALUES(p_presence,b.id,e.id,e.person_id,actor_id,clock_timestamp());
 RETURN p_presence;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.instruction_assign_class_staff(uuid,text,uuid,uuid,uuid,text,timestamptz,timestamptz,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_schedule_occurrence(uuid,text,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_reserve_room(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_change_occurrence(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,timestamptz,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_delivery_scope(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_supervision_scope(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_create_supervision_block(uuid,text,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_assign_supervision_staff(uuid,text,uuid,uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_record_supervision_duty(uuid,text,uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_release_activity(uuid,text,uuid,uuid,uuid,uuid,uuid,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_record_activity_response(uuid,text,uuid,uuid,uuid,uuid,jsonb,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_record_participation(uuid,text,uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_register_device(uuid,text,uuid,uuid,uuid,uuid,text,text,text,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_set_pairing(uuid,text,uuid,text,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_pair_device(uuid,text,uuid,uuid,uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_disconnect_device(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_checkout_presence(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_presence_state(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_session_participants(uuid,integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_facilitated_sessions(integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.open_instructional_session(uuid,text,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.finish_instructional_session(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.record_room_presence(uuid,text,uuid,uuid,uuid,boolean) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_assign_class_staff(uuid,text,uuid,uuid,uuid,text,timestamptz,timestamptz,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_schedule_occurrence(uuid,text,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_reserve_room(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_change_occurrence(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,timestamptz,boolean) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_delivery_scope(uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_supervision_scope(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_create_supervision_block(uuid,text,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_assign_supervision_staff(uuid,text,uuid,uuid,uuid,uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_record_supervision_duty(uuid,text,uuid,uuid,uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_release_activity(uuid,text,uuid,uuid,uuid,uuid,uuid,jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_record_activity_response(uuid,text,uuid,uuid,uuid,uuid,jsonb,boolean) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_record_participation(uuid,text,uuid,uuid,uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_register_device(uuid,text,uuid,uuid,uuid,uuid,text,text,text,boolean) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_set_pairing(uuid,text,uuid,text,integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_pair_device(uuid,text,uuid,uuid,uuid,uuid,uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_disconnect_device(uuid,text,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_checkout_presence(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_presence_state(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_session_participants(uuid,integer,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_facilitated_sessions(integer,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.open_instructional_session(uuid,text,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.finish_instructional_session(uuid,text,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_room_presence(uuid,text,uuid,uuid,uuid,boolean) TO becomuna_app;
