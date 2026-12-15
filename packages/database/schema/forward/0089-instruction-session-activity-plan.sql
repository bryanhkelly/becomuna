-- Explicit session activity planning for facilitated instruction.

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_read_session_activity_plan(
 p_occurrence uuid
) RETURNS TABLE(
 session_activity_id uuid, activity_id uuid, title text, kind text, "position" integer
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT sa.id,sa.activity_id,a.title,a.kind,sa.position
 FROM class_sessions s
 JOIN classes c ON c.id=s.class_id
 JOIN deployments d ON d.id=c.deployment_id
 JOIN session_activities sa ON sa.session_id=s.id
 JOIN activities a ON a.id=sa.activity_id
 WHERE s.id=p_occurrence
  AND becomuna_auth.actor() IS NOT NULL
  AND (
   EXISTS(
    SELECT 1 FROM session_staff ss
    WHERE ss.session_id=s.id AND ss.person_id=becomuna_auth.actor()
   )
   OR (
    becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'manage_delivery')
    AND EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id)
   )
  )
 ORDER BY sa.position,sa.id;
$$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_read_session_activity_plan(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_read_session_activity_plan(uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_set_session_activity_plan(
 p_session uuid, p_digest text, p_occurrence uuid, p_activity_ids uuid[]
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s class_sessions%ROWTYPE; e calendar_events%ROWTYPE;
 c classes%ROWTYPE; d deployments%ROWTYPE; at_time timestamptz;
 invalid integer; released integer;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO s FROM class_sessions WHERE id=p_occurrence FOR UPDATE;
 SELECT * INTO e FROM calendar_events WHERE id=s.event_id;
 SELECT * INTO c FROM classes WHERE id=s.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 -- Curriculum in effect at delivery: the start, or now once the window opened.
 at_time:=greatest(e.starts_at,clock_timestamp());
 IF s.id IS NULL OR s.state<>'scheduled' OR e.state<>'scheduled'
  OR p_activity_ids IS NULL OR cardinality(p_activity_ids)<1 THEN
  RAISE EXCEPTION 'session activity plan unavailable' USING ERRCODE='check_violation';
 END IF;
 PERFORM becomuna_auth.require_operation_actor(
  p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
 IF cardinality(p_activity_ids)<>(SELECT count(DISTINCT aid) FROM unnest(p_activity_ids) aid) THEN
  RAISE EXCEPTION 'session activity plan duplicates' USING ERRCODE='check_violation';
 END IF;
 SELECT count(*) INTO invalid FROM unnest(p_activity_ids) AS want(activity_id)
 WHERE NOT EXISTS (
  SELECT 1
  FROM class_curriculum_adoptions cca
  JOIN course_adoptions ca ON ca.id=cca.adoption_id AND ca.operation_id=d.operation_id
  JOIN course_versions cv ON cv.id=ca.course_version_id AND cv.state='published'
  JOIN course_units u ON u.course_version_id=cv.id
  JOIN lessons l ON l.unit_id=u.id
  JOIN activities a ON a.lesson_id=l.id AND a.id=want.activity_id
  WHERE cca.class_id=c.id
   AND cca.valid_from<=at_time AND (cca.valid_to IS NULL OR cca.valid_to>=at_time)
   AND ca.valid_from<=at_time AND (ca.valid_to IS NULL OR ca.valid_to>=at_time)
   AND becomuna_auth.curriculum_adoption_accessible(ca.id,d.operation_id)
 );
 IF invalid>0 THEN
  RAISE EXCEPTION 'session activity outside adoption' USING ERRCODE='check_violation';
 END IF;
 SELECT count(*) INTO released FROM session_activities sa
 JOIN session_activity_releases rel ON rel.session_activity_id=sa.id
 WHERE sa.session_id=s.id
  AND NOT (sa.activity_id = ANY(p_activity_ids));
 IF released>0 THEN
  RAISE EXCEPTION 'released session activities cannot change' USING ERRCODE='unique_violation';
 END IF;
 DELETE FROM session_activities sa
 WHERE sa.session_id=s.id
  AND NOT EXISTS (
   SELECT 1 FROM session_activity_releases rel WHERE rel.session_activity_id=sa.id
  );
 INSERT INTO session_activities(id,session_id,activity_id,position)
 SELECT gen_random_uuid(),s.id,planned.activity_id,planned.position
 FROM (
  SELECT u.activity_id, u.ord::integer AS position
  FROM unnest(p_activity_ids) WITH ORDINALITY AS u(activity_id,ord)
 ) planned;
 RETURN s.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_set_session_activity_plan(uuid,text,uuid,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_set_session_activity_plan(uuid,text,uuid,uuid[]) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_sync_session_activity_plan(
 p_session uuid, p_digest text, p_occurrence uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s class_sessions%ROWTYPE; e calendar_events%ROWTYPE;
 c classes%ROWTYPE; d deployments%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO s FROM class_sessions WHERE id=p_occurrence FOR UPDATE;
 SELECT * INTO e FROM calendar_events WHERE id=s.event_id;
 SELECT * INTO c FROM classes WHERE id=s.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF s.id IS NULL OR s.state<>'scheduled' OR e.state<>'scheduled' THEN
  RAISE EXCEPTION 'session activity plan unavailable' USING ERRCODE='check_violation';
 END IF;
 PERFORM becomuna_auth.require_operation_actor(
  p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
 -- Curriculum in effect at delivery: the start, or now once the window opened.
 PERFORM becomuna_auth.instruction_materialize_session_activities(
  s.id,c.id,d.operation_id,greatest(e.starts_at,clock_timestamp())
 );
 RETURN s.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_sync_session_activity_plan(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_sync_session_activity_plan(uuid,text,uuid) TO becomuna_app;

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
   SELECT 1 FROM classes cx JOIN deployments dx ON dx.id=cx.deployment_id
   WHERE cx.id=s.class_id AND cx.state='active' AND dx.state='active'
    AND (cx.ends_at IS NULL OR cx.ends_at>at_time) AND (dx.ends_at IS NULL OR dx.ends_at>at_time)
  ) THEN RAISE EXCEPTION 'scheduled session unavailable' USING ERRCODE='check_violation'; END IF;
 IF NOT EXISTS (SELECT 1 FROM session_activities sa WHERE sa.session_id=s.id) THEN
  RAISE EXCEPTION 'session activity plan required' USING ERRCODE='check_violation';
 END IF;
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