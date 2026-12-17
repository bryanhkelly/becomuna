-- Session activity planning belongs to the class's assigned instructional
-- staff as well as to catalog administrators. Planning happens before the
-- run, so it does not require the room duty check-in that opening a run does.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_require_session_planner(
 p_session uuid, p_digest text, p_occurrence uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; s class_sessions%ROWTYPE; c classes%ROWTYPE; d deployments%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO s FROM class_sessions WHERE id=p_occurrence;
 SELECT * INTO c FROM classes WHERE id=s.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF s.id IS NULL THEN
  RAISE EXCEPTION 'session activity plan unavailable' USING ERRCODE='check_violation';
 END IF;
 IF becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'manage_delivery')
  AND EXISTS (
   SELECT 1 FROM session_staff st
   WHERE st.session_id=s.id AND st.person_id=actor_id
    AND st.role IN ('teacher','instructor','facilitator')
  ) THEN
  PERFORM becomuna_auth.require_workspace_operation(d.operation_id);
  RETURN actor_id;
 END IF;
 RETURN becomuna_auth.require_operation_actor(
  p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_require_session_planner(uuid,text,uuid) FROM PUBLIC;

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
 PERFORM becomuna_auth.instruction_require_session_planner(
  p_session,p_digest,s.id);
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
 PERFORM becomuna_auth.instruction_require_session_planner(
  p_session,p_digest,s.id);
 -- Curriculum in effect at delivery: the start, or now once the window opened.
 PERFORM becomuna_auth.instruction_materialize_session_activities(
  s.id,c.id,d.operation_id,greatest(e.starts_at,clock_timestamp())
 );
 RETURN s.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_sync_session_activity_plan(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_sync_session_activity_plan(uuid,text,uuid) TO becomuna_app;
