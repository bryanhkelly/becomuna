-- WS-04 learning, assessment, gradebook, and completion contracts.
-- Security definer, fixed search path, executable only by becomuna_app.

CREATE OR REPLACE FUNCTION becomuna_auth.my_fixed_assessment_items(
  p_session uuid, p_digest text, p_attempt uuid,
  p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL
)
RETURNS TABLE (
  item_id uuid, item_position integer, max_points numeric,
  prompt jsonb, response_revision integer, response jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; after_position integer;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 IF NOT EXISTS(
  SELECT 1 FROM assessment_attempts a
  JOIN class_enrollments ce ON ce.id=a.class_enrollment_id
  JOIN assessment_administrations ad ON ad.id=a.administration_id
  JOIN classes c ON c.id=ce.class_id
  JOIN deployments d ON d.id=ce.deployment_id
  JOIN enrollments e ON e.id=ce.enrollment_id
  WHERE a.id=p_attempt AND ce.person_id=actor_id AND ce.state='active'
    AND a.state='started' AND c.state='active' AND d.state='active' AND e.state='active'
    AND (c.starts_at IS NULL OR c.starts_at<=now()) AND (c.ends_at IS NULL OR c.ends_at>now())
    AND (d.starts_at IS NULL OR d.starts_at<=now()) AND (d.ends_at IS NULL OR d.ends_at>now())
    AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
    AND ad.state='open' AND ad.opens_at<=now() AND (ad.closes_at IS NULL OR ad.closes_at>now())
    AND (NOT a.requires_access_grant OR EXISTS(
      SELECT 1 FROM assessment_access_grants g
      WHERE g.id=a.access_grant_id AND g.administration_id=ad.id
        AND g.class_enrollment_id=ce.id AND g.revoked_at IS NULL
        AND g.valid_from<=now() AND g.valid_to>now()
    ))
 ) THEN RAISE EXCEPTION 'assessment attempt not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_after IS NOT NULL THEN
  SELECT ai.position INTO after_position FROM assessment_attempt_items ai
  WHERE ai.attempt_id=p_attempt AND ai.id=p_after;
  IF NOT FOUND THEN RAISE EXCEPTION 'assessment cursor not found' USING ERRCODE='no_data_found'; END IF;
 END IF;
 RETURN QUERY
  SELECT ai.id,ai.position,ai.max_points,iv.prompt,COALESCE(r.revision,0),r.response
  FROM assessment_attempt_items ai
  JOIN item_versions iv ON iv.id=ai.item_version_id
  LEFT JOIN LATERAL(
    SELECT ar.revision,ar.response FROM assessment_responses ar
    WHERE ar.attempt_id=p_attempt AND ar.attempt_item_id=ai.id
    ORDER BY ar.revision DESC LIMIT 1
  ) r ON true
  WHERE ai.attempt_id=p_attempt AND (p_after IS NULL OR ai.position>after_position)
  ORDER BY ai.position LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),101);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.my_fixed_assessment_items(uuid,text,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_fixed_assessment_items(uuid,text,uuid,integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.require_learning_staff(p_session uuid,p_digest text,p_class uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; c classes%ROWTYPE; d deployments%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO c FROM classes WHERE id=p_class;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF c.id IS NULL OR c.state NOT IN ('active','planned')
 OR NOT becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_gradebook')
 OR NOT EXISTS(
   SELECT 1 FROM class_staff_assignments ca
   WHERE ca.class_id=c.id AND ca.person_id=actor_id
     AND ca.role IN ('teacher','instructor','grader')
     AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
 )
 THEN RAISE EXCEPTION 'learning authoring not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN actor_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_learning_staff(uuid,text,uuid) FROM PUBLIC,becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.class_assignment_enrollments(p_class uuid)
RETURNS TABLE(class_enrollment_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT ce.id FROM class_enrollments ce
 JOIN classes c ON c.id=ce.class_id JOIN deployments d ON d.id=c.deployment_id
 WHERE ce.class_id=p_class AND ce.state='active' AND ce.starts_at<=now()
   AND (ce.ends_at IS NULL OR ce.ends_at>now())
   AND becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_gradebook')
   AND EXISTS(
    SELECT 1 FROM class_staff_assignments ca
    WHERE ca.class_id=c.id AND ca.person_id=becomuna_auth.actor()
      AND ca.role IN ('teacher','instructor','grader')
      AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
   )
 ORDER BY ce.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_assignment_enrollments(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_assignment_enrollments(uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.assignment_authoring_context(p_assignment uuid)
RETURNS TABLE(
 assignment_id uuid,class_id uuid,state text,revision integer,revision_id uuid,published_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT a.id,a.class_id,a.state,r.revision,r.id,r.published_at
 FROM assignments a
 JOIN LATERAL(
   SELECT ar.* FROM assignment_revisions ar
   WHERE ar.assignment_id=a.id ORDER BY ar.revision DESC LIMIT 1
 ) r ON true
 JOIN classes c ON c.id=a.class_id
 JOIN deployments d ON d.id=c.deployment_id
 WHERE a.id=p_assignment
 AND becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_gradebook')
 AND EXISTS(
   SELECT 1 FROM class_staff_assignments ca
   WHERE ca.class_id=c.id AND ca.person_id=becomuna_auth.actor()
     AND ca.role IN ('teacher','instructor','grader')
     AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
 )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.assignment_authoring_context(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.assignment_authoring_context(uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.create_assignment(
 p_session uuid,p_digest text,p_class uuid,p_assignment uuid,p_revision uuid,
 p_title text,p_instructions text,p_due_at timestamptz
)
RETURNS TABLE(assignment_id uuid,revision_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,p_class);
 IF p_title IS NULL OR btrim(p_title)='' OR p_instructions IS NULL OR btrim(p_instructions)='' THEN
  RAISE EXCEPTION 'assignment content is required' USING ERRCODE='check_violation';
 END IF;
 IF EXISTS(
   SELECT 1 FROM assignments a JOIN assignment_revisions r ON r.assignment_id=a.id
   WHERE a.id=p_assignment AND a.class_id=p_class AND a.title=p_title AND a.state='draft'
     AND r.id=p_revision AND r.revision=1 AND r.instructions=p_instructions
     AND r.due_at IS NOT DISTINCT FROM p_due_at AND r.published_at IS NULL
 ) THEN RETURN QUERY SELECT p_assignment,p_revision; RETURN; END IF;
 INSERT INTO assignments(id,class_id,title,state) VALUES(p_assignment,p_class,p_title,'draft');
 INSERT INTO assignment_revisions(id,assignment_id,revision,instructions,due_at)
 VALUES(p_revision,p_assignment,1,p_instructions,p_due_at);
 RETURN QUERY SELECT p_assignment,p_revision;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.create_assignment(uuid,text,uuid,uuid,uuid,text,text,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_assignment(uuid,text,uuid,uuid,uuid,text,text,timestamptz) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.update_assignment(
 p_session uuid,p_digest text,p_assignment uuid,p_expected_revision integer,
 p_title text,p_instructions text,p_due_at timestamptz
)
RETURNS TABLE(assignment_id uuid,revision_id uuid,revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE a assignments%ROWTYPE; r assignment_revisions%ROWTYPE;
BEGIN
 SELECT * INTO a FROM assignments WHERE id=p_assignment FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'assignment not found' USING ERRCODE='no_data_found'; END IF;
 PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,a.class_id);
 SELECT * INTO r FROM assignment_revisions WHERE assignment_id=a.id ORDER BY revision DESC LIMIT 1 FOR UPDATE;
 IF a.state<>'draft' OR r.published_at IS NOT NULL THEN
  RAISE EXCEPTION 'published assignment is immutable' USING ERRCODE='check_violation';
 END IF;
 IF r.revision<>p_expected_revision THEN
  RAISE EXCEPTION 'assignment revision conflict' USING ERRCODE='serialization_failure';
 END IF;
 IF p_title IS NULL OR btrim(p_title)='' OR p_instructions IS NULL OR btrim(p_instructions)='' THEN
  RAISE EXCEPTION 'assignment content is required' USING ERRCODE='check_violation';
 END IF;
 UPDATE assignments SET title=p_title WHERE id=a.id;
 UPDATE assignment_revisions SET instructions=p_instructions,due_at=p_due_at WHERE id=r.id;
 RETURN QUERY SELECT a.id,r.id,r.revision;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.update_assignment(uuid,text,uuid,integer,text,text,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.update_assignment(uuid,text,uuid,integer,text,text,timestamptz) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.publish_assignment(
 p_session uuid,p_digest text,p_assignment uuid,p_revision uuid,p_gradebook_item uuid,
 p_max_points numeric,p_recipients jsonb
)
RETURNS TABLE(assignment_id uuid,revision_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE a assignments%ROWTYPE; r assignment_revisions%ROWTYPE; ce class_enrollments%ROWTYPE;
        recipient record; recipient_count integer;
BEGIN
 SELECT * INTO a FROM assignments WHERE id=p_assignment FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'assignment not found' USING ERRCODE='no_data_found'; END IF;
 PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,a.class_id);
 SELECT * INTO r FROM assignment_revisions WHERE id=p_revision AND assignment_id=a.id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'assignment revision not found' USING ERRCODE='no_data_found'; END IF;
 IF p_recipients IS NULL OR jsonb_typeof(p_recipients)<>'array' OR jsonb_array_length(p_recipients)=0 THEN
  RAISE EXCEPTION 'assignment recipients are required' USING ERRCODE='check_violation';
 END IF;
 IF a.state='published' THEN
  SELECT count(*) INTO recipient_count FROM jsonb_to_recordset(p_recipients)
   AS rec("recipientId" uuid,"classEnrollmentId" uuid,"evaluationId" uuid)
   JOIN assignment_recipients ar ON ar.id=rec."recipientId"
   JOIN evaluations e ON e.id=rec."evaluationId";
  IF r.published_at IS NOT NULL AND recipient_count=jsonb_array_length(p_recipients)
    AND EXISTS(SELECT 1 FROM gradebook_items i WHERE i.id=p_gradebook_item AND i.class_id=a.class_id
      AND i.assignment_id=a.id AND i.max_points=p_max_points)
  THEN RETURN QUERY SELECT a.id,r.id; RETURN; END IF;
  RAISE EXCEPTION 'published assignment conflict' USING ERRCODE='unique_violation';
 END IF;
 IF a.state<>'draft' OR r.published_at IS NOT NULL OR (r.due_at IS NOT NULL AND r.due_at<=now()) THEN
  RAISE EXCEPTION 'assignment is not publishable' USING ERRCODE='check_violation';
 END IF;
 INSERT INTO gradebook_items(id,class_id,assignment_id,administration_key,title,category,max_points)
 VALUES(p_gradebook_item,a.class_id,a.id,'none',a.title,'assignment',p_max_points);
 FOR recipient IN
  SELECT rec."recipientId" AS recipient_id,rec."classEnrollmentId" AS class_enrollment_id,
         rec."evaluationId" AS evaluation_id
  FROM jsonb_to_recordset(p_recipients)
   AS rec("recipientId" uuid,"classEnrollmentId" uuid,"evaluationId" uuid)
 LOOP
  SELECT * INTO ce FROM class_enrollments WHERE id=recipient.class_enrollment_id;
  IF ce.id IS NULL OR ce.class_id<>a.class_id OR ce.state<>'active'
    OR ce.starts_at>now() OR (ce.ends_at IS NOT NULL AND ce.ends_at<=now())
    OR recipient.recipient_id IS NULL OR recipient.evaluation_id IS NULL
  THEN RAISE EXCEPTION 'assignment recipient is invalid' USING ERRCODE='check_violation'; END IF;
  INSERT INTO assignment_recipients(id,assignment_revision_id,class_enrollment_id)
  VALUES(recipient.recipient_id,r.id,ce.id);
  INSERT INTO evaluations(id,item_id,administration_key,class_enrollment_id,class_id)
  VALUES(recipient.evaluation_id,p_gradebook_item,'none',ce.id,a.class_id);
 END LOOP;
 UPDATE assignment_revisions SET published_at=clock_timestamp() WHERE id=r.id;
 UPDATE assignments SET state='published' WHERE id=a.id;
 RETURN QUERY SELECT a.id,r.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.publish_assignment(uuid,text,uuid,uuid,uuid,numeric,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_assignment(uuid,text,uuid,uuid,uuid,numeric,jsonb) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.require_active_study_enrollment(
  p_session uuid,p_digest text,p_enrollment uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 IF NOT EXISTS(
   SELECT 1 FROM class_enrollments ce
   JOIN classes c ON c.id=ce.class_id JOIN deployments d ON d.id=ce.deployment_id
   JOIN enrollments e ON e.id=ce.enrollment_id
   WHERE ce.id=p_enrollment AND ce.person_id=actor_id AND ce.state='active'
     AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
     AND c.state='active' AND d.state='active' AND e.state='active'
     AND (c.starts_at IS NULL OR c.starts_at<=now()) AND (c.ends_at IS NULL OR c.ends_at>now())
     AND (d.starts_at IS NULL OR d.starts_at<=now()) AND (d.ends_at IS NULL OR d.ends_at>now())
     AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
 ) THEN RAISE EXCEPTION 'study enrollment not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN actor_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_active_study_enrollment(uuid,text,uuid) FROM PUBLIC,becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.start_learner_study(
 p_session uuid,p_digest text,p_enrollment uuid,p_study uuid,p_client uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.require_active_study_enrollment(p_session,p_digest,p_enrollment);
 IF EXISTS(SELECT 1 FROM learner_study_sessions WHERE id=p_study
   AND class_enrollment_id=p_enrollment AND auth_session_id=p_session AND client_instance_id=p_client)
 THEN RETURN p_study; END IF;
 INSERT INTO learner_study_sessions(
   id,class_enrollment_id,auth_session_id,client_instance_id,started_at,last_activity_at,state
 ) VALUES(p_study,p_enrollment,p_session,p_client,clock_timestamp(),clock_timestamp(),'active');
 RETURN p_study;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.record_learner_activity(
 p_session uuid,p_digest text,p_study uuid,p_event uuid,p_activity uuid,
 p_key text,p_kind text,p_occurred timestamptz,p_payload jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE st learner_study_sessions%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO st FROM learner_study_sessions WHERE id=p_study FOR UPDATE;
 IF st.id IS NULL OR st.auth_session_id IS DISTINCT FROM p_session THEN
  RAISE EXCEPTION 'study session not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 PERFORM becomuna_auth.require_active_study_enrollment(p_session,p_digest,st.class_enrollment_id);
 IF EXISTS(SELECT 1 FROM learner_activity_events WHERE id=p_event
   AND study_session_id=p_study AND activity_id=p_activity AND client_event_key=p_key
   AND event_kind=p_kind AND occurred_at=p_occurred AND payload=p_payload)
 THEN RETURN p_event; END IF;
 IF st.state<>'active' OR p_occurred IS NULL OR p_occurred<st.last_activity_at
   OR p_occurred>clock_timestamp() OR p_key IS NULL OR btrim(p_key)=''
   OR p_kind IS NULL OR btrim(p_kind)='' OR p_payload IS NULL
 THEN RAISE EXCEPTION 'invalid study activity' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM learner_activity_events WHERE id=p_event
   OR (study_session_id=p_study AND client_event_key=p_key))
 THEN RAISE EXCEPTION 'activity idempotency conflict' USING ERRCODE='unique_violation'; END IF;
 INSERT INTO learner_activity_events(
   id,class_enrollment_id,study_session_id,activity_id,client_event_key,event_kind,occurred_at,payload
 ) VALUES(p_event,st.class_enrollment_id,p_study,p_activity,p_key,p_kind,p_occurred,p_payload);
 RETURN p_event;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.end_learner_study(
 p_session uuid,p_digest text,p_study uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; st learner_study_sessions%ROWTYPE; ce class_enrollments%ROWTYPE; ended timestamptz;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO st FROM learner_study_sessions WHERE id=p_study FOR UPDATE;
 SELECT * INTO ce FROM class_enrollments WHERE id=st.class_enrollment_id;
 IF st.id IS NULL OR st.auth_session_id IS DISTINCT FROM p_session OR ce.person_id IS DISTINCT FROM actor_id THEN
  RAISE EXCEPTION 'study session not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF st.state='ended' THEN RETURN p_study; END IF;
 IF st.state<>'active' THEN RAISE EXCEPTION 'study session is closed' USING ERRCODE='check_violation'; END IF;
 ended:=clock_timestamp();
 UPDATE learner_study_sessions
 SET state='ended',ended_at=ended,last_activity_at=GREATEST(last_activity_at,LEAST(ended,ended))
 WHERE id=p_study;
 RETURN p_study;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.complete_learner_activity(
 p_session uuid,p_digest text,p_study uuid,p_activity uuid,p_completion uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; st learner_study_sessions%ROWTYPE; ce class_enrollments%ROWTYPE;
        completed timestamptz; events jsonb;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO st FROM learner_study_sessions WHERE id=p_study FOR SHARE;
 SELECT * INTO ce FROM class_enrollments WHERE id=st.class_enrollment_id;
 IF st.id IS NULL OR st.auth_session_id IS DISTINCT FROM p_session OR ce.person_id IS DISTINCT FROM actor_id THEN
  RAISE EXCEPTION 'study completion not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT max(e.occurred_at),jsonb_agg(e.id ORDER BY e.occurred_at,e.id)
 INTO completed,events
 FROM learner_activity_events e
 WHERE e.study_session_id=st.id AND e.activity_id=p_activity AND e.event_kind='completed';
 IF completed IS NULL THEN RAISE EXCEPTION 'completion event is required' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM activity_completions WHERE id=p_completion
   AND class_enrollment_id=ce.id AND activity_id=p_activity)
 THEN RETURN p_completion; END IF;
 INSERT INTO activity_completions(id,class_enrollment_id,activity_id,completed_at,basis)
 VALUES(p_completion,ce.id,p_activity,completed,jsonb_build_object(
   'source','authenticated_study','studySessionId',st.id,'eventIds',events
 ));
 RETURN p_completion;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.start_learner_study(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.record_learner_activity(uuid,text,uuid,uuid,uuid,text,text,timestamptz,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.end_learner_study(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.complete_learner_activity(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.start_learner_study(uuid,text,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_learner_activity(uuid,text,uuid,uuid,uuid,text,text,timestamptz,jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.end_learner_study(uuid,text,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.complete_learner_activity(uuid,text,uuid,uuid,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_class_curriculum(
 p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
)
RETURNS TABLE(
 activity_id uuid,lesson_id uuid,lesson_title text,unit_id uuid,unit_title text,
 activity_title text,kind text,configuration jsonb,lesson_position integer,
 activity_position integer,completed_at timestamptz,asset_ids uuid[]
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT a.id,l.id,l.title,u.id,u.title,a.title,a.kind,a.configuration,l.position,a.position,
        (SELECT min(ac.completed_at) FROM activity_completions ac JOIN class_enrollments own
          ON own.id=ac.class_enrollment_id
         WHERE own.class_id=p_class AND own.person_id=becomuna_auth.actor() AND ac.activity_id=a.id),
        COALESCE((SELECT array_agg(aa.asset_id ORDER BY aa.position,aa.id)
          FROM activity_assets aa WHERE aa.activity_id=a.id),ARRAY[]::uuid[])
 FROM classes c
 JOIN class_curriculum_adoptions cca ON cca.class_id=c.id
  AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
 JOIN course_adoptions ca ON ca.id=cca.adoption_id
 JOIN course_units u ON u.course_version_id=ca.course_version_id
 JOIN lessons l ON l.unit_id=u.id
 JOIN activities a ON a.lesson_id=l.id
 WHERE c.id=p_class AND (p_after IS NULL OR a.id>p_after)
 AND (
   EXISTS(SELECT 1 FROM class_enrollments ce WHERE ce.class_id=c.id
     AND ce.person_id=becomuna_auth.actor() AND ce.state='active'
     AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now()))
   OR EXISTS(SELECT 1 FROM class_staff_assignments ca2 WHERE ca2.class_id=c.id
     AND ca2.person_id=becomuna_auth.actor()
     AND ca2.valid_from<=now() AND (ca2.valid_to IS NULL OR ca2.valid_to>now()))
 )
 ORDER BY a.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),100)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_class_curriculum(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_class_curriculum(uuid,integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_learning_progress(p_class uuid)
RETURNS TABLE(
 class_enrollment_id uuid,completed_activity_count integer,activity_count integer,
 active_study_seconds integer,verified_learning_minutes numeric
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH own AS (
  SELECT ce.* FROM class_enrollments ce
  WHERE ce.class_id=p_class AND ce.person_id=becomuna_auth.actor() AND ce.state='active'
 )
 SELECT own.id,
  (SELECT count(DISTINCT ac.activity_id)::integer FROM activity_completions ac
   WHERE ac.class_enrollment_id=own.id),
  (SELECT count(*)::integer FROM class_curriculum_adoptions cca
    JOIN course_adoptions ca ON ca.id=cca.adoption_id
    JOIN course_units u ON u.course_version_id=ca.course_version_id
    JOIN lessons l ON l.unit_id=u.id JOIN activities a ON a.lesson_id=l.id
    WHERE cca.class_id=p_class AND cca.valid_from<=now()
      AND (cca.valid_to IS NULL OR cca.valid_to>now())),
  (SELECT COALESCE(sum(EXTRACT(EPOCH FROM (
      COALESCE(st.ended_at,st.last_activity_at)-st.started_at
    ))::integer),0)::integer FROM learner_study_sessions st
    WHERE st.class_enrollment_id=own.id),
  (SELECT COALESCE(sum(v.minutes),0) FROM verified_learning_time v
    WHERE v.class_enrollment_id=own.id AND v.is_current AND v.decision='verified')
 FROM own
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_learning_progress(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_learning_progress(uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_lesson_notes(
 p_class uuid,p_lesson uuid DEFAULT NULL,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
)
RETURNS TABLE(note_id uuid,lesson_id uuid,body text,revision integer,updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT n.id,n.lesson_id,n.body,n.revision,n.updated_at
 FROM learner_lesson_notes n JOIN class_enrollments ce ON ce.id=n.class_enrollment_id
 WHERE ce.class_id=p_class AND ce.person_id=becomuna_auth.actor()
   AND (p_lesson IS NULL OR n.lesson_id=p_lesson)
   AND (p_after IS NULL OR n.id>p_after)
 ORDER BY n.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),100)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_lesson_notes(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_lesson_notes(uuid,uuid,integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.save_lesson_note(
 p_session uuid,p_digest text,p_enrollment uuid,p_lesson uuid,p_note uuid,
 p_expected_revision integer,p_body text
)
RETURNS TABLE(note_id uuid,revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; ce class_enrollments%ROWTYPE; n learner_lesson_notes%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO ce FROM class_enrollments WHERE id=p_enrollment;
 IF ce.id IS NULL OR ce.person_id IS DISTINCT FROM actor_id OR ce.state<>'active' THEN
  RAISE EXCEPTION 'lesson note not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF NOT EXISTS(
  SELECT 1 FROM class_curriculum_adoptions cca
  JOIN course_adoptions ca ON ca.id=cca.adoption_id
  JOIN course_units u ON u.course_version_id=ca.course_version_id
  JOIN lessons l ON l.unit_id=u.id
  WHERE cca.class_id=ce.class_id AND l.id=p_lesson
    AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
 ) THEN RAISE EXCEPTION 'lesson is not in class curriculum' USING ERRCODE='check_violation'; END IF;
 IF p_body IS NULL OR btrim(p_body)='' THEN
  RAISE EXCEPTION 'lesson note is required' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO n FROM learner_lesson_notes
 WHERE class_enrollment_id=p_enrollment AND lesson_id=p_lesson FOR UPDATE;
 IF n.id IS NOT NULL THEN
  IF n.id=p_note AND n.body=p_body THEN RETURN QUERY SELECT n.id,n.revision; RETURN; END IF;
  IF n.revision<>p_expected_revision THEN
   RAISE EXCEPTION 'lesson note revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  UPDATE learner_lesson_notes SET body=p_body,revision=revision+1,updated_at=clock_timestamp()
  WHERE id=n.id RETURNING id,revision INTO n.id,n.revision;
  RETURN QUERY SELECT n.id,n.revision; RETURN;
 END IF;
 IF p_expected_revision<>0 THEN RAISE EXCEPTION 'lesson note revision conflict' USING ERRCODE='serialization_failure'; END IF;
 INSERT INTO learner_lesson_notes(id,class_enrollment_id,lesson_id,body)
 VALUES(p_note,p_enrollment,p_lesson,p_body) RETURNING id,revision INTO n.id,n.revision;
 RETURN QUERY SELECT n.id,n.revision;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.save_lesson_note(uuid,text,uuid,uuid,uuid,integer,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.save_lesson_note(uuid,text,uuid,uuid,uuid,integer,text) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.authorized_class_gradebook(
 p_learner uuid,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
)
RETURNS TABLE(
 evaluation_id uuid,item_id uuid,title text,max_points numeric,revision_id uuid,
 points numeric,level text,feedback text,released_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT e.id,i.id,i.title,i.max_points,v.id,v.points,v.level,v.feedback,v.released_at
 FROM evaluations e JOIN gradebook_items i ON i.id=e.item_id
 JOIN class_enrollments ce ON ce.id=e.class_enrollment_id
 JOIN LATERAL(
  SELECT x.* FROM evaluation_revisions x
  WHERE x.evaluation_id=e.id AND x.released_at<=now()
  ORDER BY x.revision DESC LIMIT 1
 ) v ON true
 WHERE ce.person_id=p_learner AND ce.class_id=p_class
  AND (p_learner=becomuna_auth.actor()
   OR becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_gradebook'))
  AND (p_after IS NULL OR e.id>p_after)
 ORDER BY e.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),100)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.authorized_class_gradebook(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.authorized_class_gradebook(uuid,uuid,integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.assessment_scoring_responses(
 p_scoring_assignment uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
)
RETURNS TABLE(
 response_id uuid,attempt_id uuid,attempt_item_id uuid,response_revision integer,
 response jsonb,item_version_id uuid,item_position integer,max_points numeric,
 prompt jsonb,scoring_key jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT r.id,r.attempt_id,r.attempt_item_id,r.revision,r.response,ai.item_version_id,
        ai.position,ai.max_points,iv.prompt,k.scoring_key
 FROM assessment_scoring_assignments sa
 JOIN assessment_attempts a ON a.administration_id=sa.administration_id
 JOIN assessment_attempt_items ai ON ai.attempt_id=a.id
 JOIN LATERAL(
   SELECT ar.* FROM assessment_responses ar
   WHERE ar.attempt_item_id=ai.id ORDER BY ar.revision DESC LIMIT 1
 ) r ON true
 JOIN item_versions iv ON iv.id=ai.item_version_id
 LEFT JOIN item_secure_keys k ON k.item_version_id=iv.id
 WHERE sa.id=p_scoring_assignment AND sa.scorer_id=becomuna_auth.actor()
   AND sa.revoked_at IS NULL AND sa.valid_from<=now()
   AND (sa.valid_to IS NULL OR sa.valid_to>now()) AND a.state IN ('submitted','evaluated')
   AND (p_after IS NULL OR r.id>p_after)
   AND EXISTS(
     SELECT 1 FROM role_assignments ra
     WHERE ra.id=sa.role_assignment_id AND ra.person_id=sa.scorer_id
       AND ra.revoked_at IS NULL AND ra.valid_from<=now()
       AND (ra.valid_to IS NULL OR ra.valid_to>now())
       AND becomuna_auth.scope_matches(
         ra.scope_id,
         (SELECT d.operation_id FROM classes c JOIN deployments d ON d.id=c.deployment_id
          WHERE c.id=a.class_id),
         (SELECT c.deployment_id FROM classes c WHERE c.id=a.class_id),
         a.class_id
       )
   )
 ORDER BY r.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),100)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.assessment_scoring_responses(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.assessment_scoring_responses(uuid,integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.score_assessment_response(
 p_session uuid,p_digest text,p_scoring_assignment uuid,p_response uuid,p_score uuid,
 p_expected_revision integer,p_points numeric
)
RETURNS TABLE(score_id uuid,revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; sa assessment_scoring_assignments%ROWTYPE;
        r assessment_responses%ROWTYPE; a assessment_attempts%ROWTYPE;
        c classes%ROWTYPE; d deployments%ROWTYPE; head integer;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO sa FROM assessment_scoring_assignments WHERE id=p_scoring_assignment FOR SHARE;
 SELECT * INTO r FROM assessment_responses WHERE id=p_response FOR SHARE;
 SELECT * INTO a FROM assessment_attempts WHERE id=r.attempt_id FOR SHARE;
 SELECT * INTO c FROM classes WHERE id=a.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF sa.id IS NULL OR sa.scorer_id IS DISTINCT FROM actor_id OR sa.administration_id IS DISTINCT FROM a.administration_id
   OR sa.revoked_at IS NOT NULL OR sa.valid_from>now() OR (sa.valid_to IS NOT NULL AND sa.valid_to<=now())
   OR NOT EXISTS(
    SELECT 1 FROM role_assignments ra
    WHERE ra.id=sa.role_assignment_id AND ra.person_id=actor_id
      AND ra.revoked_at IS NULL AND ra.valid_from<=now()
      AND (ra.valid_to IS NULL OR ra.valid_to>now())
      AND becomuna_auth.scope_matches(ra.scope_id,d.operation_id,d.id,c.id)
   )
 THEN RAISE EXCEPTION 'assessment scorer not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF a.state NOT IN ('submitted','evaluated') OR EXISTS(
   SELECT 1 FROM assessment_responses newer
   WHERE newer.attempt_item_id=r.attempt_item_id AND newer.revision>r.revision
 ) THEN RAISE EXCEPTION 'assessment response is not scorable' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM assessment_item_scores s WHERE s.id=p_score
   AND s.response_id=r.id AND s.evaluator_id=actor_id
   AND s.scoring_assignment_id=sa.id AND s.points=p_points)
 THEN RETURN QUERY SELECT p_score,(SELECT s.revision FROM assessment_item_scores s WHERE s.id=p_score); RETURN; END IF;
 SELECT COALESCE(max(revision),0) INTO head FROM assessment_item_scores WHERE response_id=r.id;
 IF head<>p_expected_revision THEN
  RAISE EXCEPTION 'assessment score revision conflict' USING ERRCODE='serialization_failure';
 END IF;
 INSERT INTO assessment_item_scores(
   id,response_id,attempt_id,attempt_item_id,evaluator_id,points,revision,scored_at,scoring_assignment_id
 ) VALUES(p_score,r.id,r.attempt_id,r.attempt_item_id,actor_id,p_points,head+1,clock_timestamp(),sa.id);
 RETURN QUERY SELECT p_score,head+1;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.score_assessment_response(uuid,text,uuid,uuid,uuid,integer,numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.score_assessment_response(uuid,text,uuid,uuid,uuid,integer,numeric) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.finalize_assessment_result(
 p_session uuid,p_digest text,p_attempt uuid,p_result uuid,p_expected_revision integer
)
RETURNS TABLE(result_id uuid,revision integer,points numeric,max_points numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; a assessment_attempts%ROWTYPE; c classes%ROWTYPE; d deployments%ROWTYPE;
        head integer; total numeric; maximum numeric; missing integer;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO a FROM assessment_attempts WHERE id=p_attempt FOR UPDATE;
 SELECT * INTO c FROM classes WHERE id=a.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF a.id IS NULL OR a.state NOT IN ('submitted','evaluated')
 OR NOT EXISTS(
  SELECT 1 FROM assessment_scoring_assignments sa JOIN role_assignments ra
   ON ra.id=sa.role_assignment_id AND ra.person_id=actor_id
  WHERE sa.administration_id=a.administration_id AND sa.scorer_id=actor_id
    AND sa.revoked_at IS NULL AND sa.valid_from<=now()
    AND (sa.valid_to IS NULL OR sa.valid_to>now())
    AND ra.revoked_at IS NULL AND ra.valid_from<=now()
    AND (ra.valid_to IS NULL OR ra.valid_to>now())
    AND becomuna_auth.scope_matches(ra.scope_id,d.operation_id,d.id,c.id)
 )
 THEN RAISE EXCEPTION 'assessment finalization not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(SELECT 1 FROM assessment_results r WHERE r.id=p_result AND r.attempt_id=a.id)
 THEN RETURN QUERY SELECT r.id,r.revision,r.points,r.max_points
  FROM assessment_results r WHERE r.id=p_result; RETURN; END IF;
 SELECT COALESCE(max(revision),0) INTO head FROM assessment_results WHERE attempt_id=a.id;
 IF head<>p_expected_revision THEN
  RAISE EXCEPTION 'assessment result revision conflict' USING ERRCODE='serialization_failure';
 END IF;
 SELECT count(*) INTO missing
 FROM assessment_attempt_items ai
 WHERE ai.attempt_id=a.id AND NOT EXISTS(
   SELECT 1 FROM assessment_responses r
   JOIN assessment_item_scores s ON s.response_id=r.id
   WHERE r.attempt_id=a.id AND r.attempt_item_id=ai.id
     AND NOT EXISTS(
       SELECT 1 FROM assessment_responses newer WHERE newer.attempt_item_id=r.attempt_item_id
        AND newer.revision>r.revision
     )
 );
 IF missing<>0 THEN RAISE EXCEPTION 'all responses require current scores' USING ERRCODE='check_violation'; END IF;
 SELECT sum(s.points),sum(ai.max_points) INTO total,maximum
 FROM assessment_attempt_items ai
 JOIN LATERAL(
   SELECT r.* FROM assessment_responses r
   WHERE r.attempt_item_id=ai.id ORDER BY r.revision DESC LIMIT 1
 ) r ON true
 JOIN LATERAL(
   SELECT s.* FROM assessment_item_scores s
   WHERE s.response_id=r.id ORDER BY s.revision DESC LIMIT 1
 ) s ON true
 WHERE ai.attempt_id=a.id;
 INSERT INTO assessment_results(id,attempt_id,revision,points,max_points,finalized_at,evaluator_id)
 VALUES(p_result,a.id,head+1,total,maximum,clock_timestamp(),actor_id);
 INSERT INTO assessment_result_score_pins(id,result_id,attempt_id,attempt_item_id,item_score_id)
 SELECT gen_random_uuid(),p_result,a.id,ai.id,s.id
 FROM assessment_attempt_items ai
 JOIN LATERAL(
  SELECT r.* FROM assessment_responses r
  WHERE r.attempt_item_id=ai.id ORDER BY r.revision DESC LIMIT 1
 ) r ON true
 JOIN LATERAL(
  SELECT s.* FROM assessment_item_scores s
  WHERE s.response_id=r.id ORDER BY s.revision DESC LIMIT 1
 ) s ON true
 WHERE ai.attempt_id=a.id;
 UPDATE assessment_attempts SET state='evaluated' WHERE id=a.id;
 RETURN QUERY SELECT p_result,head+1,total,maximum;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.finalize_assessment_result(uuid,text,uuid,uuid,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.finalize_assessment_result(uuid,text,uuid,uuid,integer) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.review_assessment_result(
 p_session uuid,p_digest text,p_result uuid,p_review uuid,p_role_assignment uuid,
 p_decision text,p_reason text,p_evidence uuid
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; r assessment_results%ROWTYPE; a assessment_attempts%ROWTYPE;
        c classes%ROWTYPE; d deployments%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM assessment_results WHERE id=p_result;
 SELECT * INTO a FROM assessment_attempts WHERE id=r.attempt_id;
 SELECT * INTO c FROM classes WHERE id=a.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF r.id IS NULL OR NOT EXISTS(
   SELECT 1 FROM role_assignments ra
   WHERE ra.id=p_role_assignment AND ra.person_id=actor_id
     AND ra.revoked_at IS NULL AND ra.valid_from<=now()
     AND (ra.valid_to IS NULL OR ra.valid_to>now())
     AND becomuna_auth.scope_matches(ra.scope_id,d.operation_id,d.id,c.id)
 ) OR NOT becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_gradebook')
 OR NOT EXISTS(
   SELECT 1 FROM class_staff_assignments ca
   WHERE ca.class_id=c.id AND ca.person_id=actor_id
    AND ca.role IN ('teacher','instructor','grader')
    AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
 )
 THEN RAISE EXCEPTION 'assessment review not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(SELECT 1 FROM assessment_result_reviews v WHERE v.id=p_review
   AND v.result_id=r.id AND v.reviewer_id=actor_id AND v.reviewer_role_id=p_role_assignment
   AND v.decision=p_decision AND v.reason IS NOT DISTINCT FROM p_reason
   AND v.evidence_id IS NOT DISTINCT FROM p_evidence)
 THEN RETURN p_review; END IF;
 IF p_decision NOT IN ('accepted','returned','rejected') OR (p_decision<>'accepted' AND (p_reason IS NULL OR btrim(p_reason)='')) THEN
  RAISE EXCEPTION 'assessment review decision is invalid' USING ERRCODE='check_violation';
 END IF;
 INSERT INTO assessment_result_reviews(
   id,result_id,reviewer_id,reviewer_role_id,decision,reason,evidence_id,decided_at
 ) VALUES(p_review,r.id,actor_id,p_role_assignment,p_decision,p_reason,p_evidence,clock_timestamp());
 RETURN p_review;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.review_assessment_result(uuid,text,uuid,uuid,uuid,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.review_assessment_result(uuid,text,uuid,uuid,uuid,text,text,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.assessment_result_authoring_context(p_result uuid)
RETURNS TABLE(
 result_id uuid,attempt_id uuid,administration_id uuid,class_enrollment_id uuid,class_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT r.id,a.id,a.administration_id,a.class_enrollment_id,a.class_id
 FROM assessment_results r JOIN assessment_attempts a ON a.id=r.attempt_id
 JOIN classes c ON c.id=a.class_id JOIN deployments d ON d.id=c.deployment_id
 WHERE r.id=p_result
 AND becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_gradebook')
 AND EXISTS(
   SELECT 1 FROM class_staff_assignments ca
   WHERE ca.class_id=c.id AND ca.person_id=becomuna_auth.actor()
     AND ca.role IN ('teacher','instructor','grader')
     AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
 )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.assessment_result_authoring_context(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.assessment_result_authoring_context(uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.adopt_assessment_result(
 p_session uuid,p_digest text,p_result uuid,p_review uuid,p_gradebook_item uuid,
 p_evaluation uuid,p_revision uuid,p_expected_head integer,p_feedback text
)
RETURNS TABLE(evaluation_id uuid,revision_id uuid,revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; result assessment_results%ROWTYPE; a assessment_attempts%ROWTYPE;
        ad assessment_administrations%ROWTYPE; review assessment_result_reviews%ROWTYPE;
        ce class_enrollments%ROWTYPE; item gradebook_items%ROWTYPE; eval evaluations%ROWTYPE;
        prior evaluation_revisions%ROWTYPE; head integer;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO result FROM assessment_results WHERE id=p_result;
 SELECT * INTO a FROM assessment_attempts WHERE id=result.attempt_id;
 SELECT * INTO ad FROM assessment_administrations WHERE id=a.administration_id;
 SELECT * INTO review FROM assessment_result_reviews WHERE id=p_review;
 SELECT * INTO ce FROM class_enrollments WHERE id=a.class_enrollment_id;
 PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,a.class_id);
 IF ad.purpose<>'assessed' OR review.id IS NULL OR review.result_id<>result.id
   OR review.decision<>'accepted' OR (ad.requires_result_review AND review.decision<>'accepted')
 THEN RAISE EXCEPTION 'assessment result is not adopted' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO item FROM gradebook_items WHERE id=p_gradebook_item;
 IF item.id IS NULL THEN
  INSERT INTO gradebook_items(
   id,class_id,administration_id,administration_purpose,administration_key,title,category,max_points
  ) VALUES(
   p_gradebook_item,a.class_id,ad.id,'assessed',ad.id::text,
   (SELECT av.configuration->>'title' FROM assessment_versions av
    WHERE av.id=ad.assessment_version_id),'assessment',result.max_points
  );
  SELECT * INTO item FROM gradebook_items WHERE id=p_gradebook_item;
 ELSIF item.class_id IS DISTINCT FROM a.class_id OR item.administration_id IS DISTINCT FROM ad.id THEN
  RAISE EXCEPTION 'assessment gradebook item conflict' USING ERRCODE='unique_violation';
 END IF;
 SELECT * INTO eval FROM evaluations WHERE id=p_evaluation;
 IF eval.id IS NULL THEN
  INSERT INTO evaluations(id,item_id,administration_key,class_enrollment_id,class_id)
  VALUES(p_evaluation,item.id,ad.id::text,ce.id,ce.class_id);
  SELECT * INTO eval FROM evaluations WHERE id=p_evaluation;
 ELSIF eval.item_id<>item.id OR eval.class_enrollment_id<>ce.id THEN
  RAISE EXCEPTION 'assessment evaluation conflict' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(SELECT 1 FROM evaluation_revisions v WHERE v.id=p_revision
   AND v.evaluation_id=eval.id AND v.assessment_result_id=result.id AND v.review_id=review.id)
 THEN RETURN QUERY SELECT eval.id,p_revision,
  (SELECT v.revision FROM evaluation_revisions v WHERE v.id=p_revision); RETURN; END IF;
 SELECT * INTO prior FROM evaluation_revisions WHERE evaluation_id=eval.id
 ORDER BY revision DESC LIMIT 1;
 head:=COALESCE(prior.revision,0);
 IF head<>p_expected_head THEN
  RAISE EXCEPTION 'grade revision conflict' USING ERRCODE='serialization_failure';
 END IF;
 INSERT INTO evaluation_revisions(
  id,evaluation_id,class_enrollment_id,class_id,administration_key,administration_id,
  revision,assessment_result_id,assessment_attempt_id,assessment_purpose,review_id,
  review_decision,points,state,evaluator_id,recorded_at,disposition,feedback
 ) VALUES(
  p_revision,eval.id,ce.id,ce.class_id,ad.id::text,ad.id,head+1,result.id,a.id,'assessed',
  review.id,'accepted',result.points,'finalized',actor_id,clock_timestamp(),'scored',p_feedback
 );
 RETURN QUERY SELECT eval.id,p_revision,head+1;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.adopt_assessment_result(uuid,text,uuid,uuid,uuid,uuid,uuid,integer,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.adopt_assessment_result(uuid,text,uuid,uuid,uuid,uuid,uuid,integer,text) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.author_assessment_item(
 p_session uuid,p_digest text,p_bank uuid,p_item uuid,p_version uuid,p_key uuid,
 p_kind text,p_prompt jsonb,p_max_points numeric,p_scoring_key jsonb
)
RETURNS TABLE(item_id uuid,version_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE bank item_banks%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO bank FROM item_banks WHERE id=p_bank;
 IF bank.id IS NULL OR NOT becomuna_auth.actor_has_organization_permission(bank.owner_id,'write_catalog') THEN
  RAISE EXCEPTION 'assessment item authoring not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF EXISTS(SELECT 1 FROM assessment_items i JOIN item_versions v ON v.item_id=i.id
   JOIN item_secure_keys k ON k.item_version_id=v.id
   WHERE i.id=p_item AND i.bank_id=p_bank AND i.kind=p_kind AND v.id=p_version
     AND v.prompt=p_prompt AND v.max_points=p_max_points AND v.state='draft'
     AND k.id=p_key AND k.scoring_key=p_scoring_key)
 THEN RETURN QUERY SELECT p_item,p_version; RETURN; END IF;
 INSERT INTO assessment_items(id,bank_id,kind) VALUES(p_item,p_bank,p_kind);
 INSERT INTO item_versions(id,item_id,revision,prompt,max_points,state)
 VALUES(p_version,p_item,1,p_prompt,p_max_points,'draft');
 INSERT INTO item_secure_keys(id,item_version_id,scoring_key)
 VALUES(p_key,p_version,p_scoring_key);
 RETURN QUERY SELECT p_item,p_version;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.author_assessment_item(uuid,text,uuid,uuid,uuid,uuid,text,jsonb,numeric,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.author_assessment_item(uuid,text,uuid,uuid,uuid,uuid,text,jsonb,numeric,jsonb) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.publish_assessment_item(
 p_session uuid,p_digest text,p_version uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v item_versions%ROWTYPE; bank item_banks%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO v FROM item_versions WHERE id=p_version FOR UPDATE;
 SELECT b.* INTO bank FROM item_banks b
 JOIN assessment_items i ON i.bank_id=b.id WHERE i.id=v.item_id;
 IF bank.id IS NULL OR NOT becomuna_auth.actor_has_organization_permission(bank.owner_id,'write_catalog') THEN
  RAISE EXCEPTION 'assessment item publication not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF v.state='published' THEN RETURN v.id; END IF;
 IF v.state<>'draft' OR NOT EXISTS(SELECT 1 FROM item_secure_keys k WHERE k.item_version_id=v.id) THEN
  RAISE EXCEPTION 'assessment item is not publishable' USING ERRCODE='check_violation';
 END IF;
 UPDATE item_versions SET state='published' WHERE id=v.id;
 RETURN v.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.publish_assessment_item(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_assessment_item(uuid,text,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.author_assessment_form(
 p_session uuid,p_digest text,p_owner uuid,p_assessment uuid,p_version uuid,
 p_title text,p_configuration jsonb,p_items jsonb
)
RETURNS TABLE(assessment_id uuid,version_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE item record; item_count integer;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 IF NOT becomuna_auth.actor_has_organization_permission(p_owner,'write_catalog') THEN
  RAISE EXCEPTION 'assessment authoring not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF p_title IS NULL OR btrim(p_title)='' OR p_configuration IS NULL
   OR jsonb_typeof(p_items)<>'array' OR jsonb_array_length(p_items)=0
 THEN RAISE EXCEPTION 'assessment form is incomplete' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM assessments a JOIN assessment_versions v ON v.assessment_id=a.id
   WHERE a.id=p_assessment AND a.owner_id=p_owner AND a.title=p_title
     AND v.id=p_version AND v.configuration=p_configuration AND v.state='draft')
 THEN RETURN QUERY SELECT p_assessment,p_version; RETURN; END IF;
 INSERT INTO assessments(id,owner_id,title) VALUES(p_assessment,p_owner,p_title);
 INSERT INTO assessment_versions(id,assessment_id,revision,configuration,state)
 VALUES(p_version,p_assessment,1,p_configuration,'draft');
 FOR item IN
  SELECT x."versionItemId" AS version_item_id,x."itemVersionId" AS item_version_id,x.position
  FROM jsonb_to_recordset(p_items)
   AS x("versionItemId" uuid,"itemVersionId" uuid,position integer)
  ORDER BY x.position
 LOOP
  IF item.position<1 OR item.version_item_id IS NULL OR item.item_version_id IS NULL OR NOT EXISTS(
   SELECT 1 FROM item_versions iv JOIN assessment_items i ON i.id=iv.item_id
   JOIN item_banks b ON b.id=i.bank_id
   WHERE iv.id=item.item_version_id AND iv.state='published' AND b.owner_id=p_owner
  ) THEN RAISE EXCEPTION 'assessment item is not available' USING ERRCODE='check_violation'; END IF;
  INSERT INTO assessment_version_items(
   id,assessment_version_id,item_version_id,position
  ) VALUES(item.version_item_id,p_version,item.item_version_id,item.position);
 END LOOP;
 SELECT count(*) INTO item_count FROM assessment_version_items WHERE assessment_version_id=p_version;
 IF item_count<>jsonb_array_length(p_items) THEN
  RAISE EXCEPTION 'assessment item positions are invalid' USING ERRCODE='check_violation';
 END IF;
 RETURN QUERY SELECT p_assessment,p_version;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.author_assessment_form(uuid,text,uuid,uuid,uuid,text,jsonb,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.author_assessment_form(uuid,text,uuid,uuid,uuid,text,jsonb,jsonb) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.publish_assessment_form(
 p_session uuid,p_digest text,p_version uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v assessment_versions%ROWTYPE; a assessments%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO v FROM assessment_versions WHERE id=p_version FOR UPDATE;
 SELECT * INTO a FROM assessments WHERE id=v.assessment_id;
 IF a.id IS NULL OR NOT becomuna_auth.actor_has_organization_permission(a.owner_id,'write_catalog') THEN
  RAISE EXCEPTION 'assessment publication not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF v.state='published' THEN RETURN v.id; END IF;
 IF v.state<>'draft' OR NOT EXISTS(SELECT 1 FROM assessment_version_items i
   JOIN item_versions iv ON iv.id=i.item_version_id
   WHERE i.assessment_version_id=v.id AND iv.state='published')
 THEN RAISE EXCEPTION 'assessment form is not publishable' USING ERRCODE='check_violation'; END IF;
 UPDATE assessment_versions SET state='published',published_at=clock_timestamp() WHERE id=v.id;
 RETURN v.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.publish_assessment_form(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_assessment_form(uuid,text,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.create_assessment_administration(
 p_session uuid,p_digest text,p_class uuid,p_version uuid,p_administration uuid,
 p_opens_at timestamptz,p_closes_at timestamptz,p_purpose text,
 p_requires_grant boolean,p_requires_review boolean
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE av assessment_versions%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,p_class);
 SELECT * INTO av FROM assessment_versions WHERE id=p_version;
 IF av.id IS NULL OR av.state<>'published'
   OR p_opens_at IS NULL OR (p_closes_at IS NOT NULL AND p_closes_at<=p_opens_at)
 THEN RAISE EXCEPTION 'assessment administration is not available' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM assessment_administrations a WHERE a.id=p_administration
  AND a.assessment_version_id=p_version AND a.class_id=p_class
  AND a.opens_at=p_opens_at AND a.closes_at IS NOT DISTINCT FROM p_closes_at
  AND a.purpose=p_purpose AND a.requires_access_grant=p_requires_grant
  AND a.requires_result_review=p_requires_review)
 THEN RETURN p_administration; END IF;
 INSERT INTO assessment_administrations(
  id,assessment_version_id,class_id,opens_at,closes_at,state,purpose,
  requires_access_grant,requires_result_review
 ) VALUES(
  p_administration,p_version,p_class,p_opens_at,p_closes_at,'draft',p_purpose,
  p_requires_grant,p_requires_review
 );
 RETURN p_administration;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.create_assessment_administration(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz,text,boolean,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_assessment_administration(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz,text,boolean,boolean) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.assessment_administration_authoring_context(
 p_administration uuid
)
RETURNS TABLE(administration_id uuid,class_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT ad.id,ad.class_id
 FROM assessment_administrations ad JOIN classes c ON c.id=ad.class_id
 JOIN deployments d ON d.id=c.deployment_id
 WHERE ad.id=p_administration
 AND becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_gradebook')
 AND EXISTS(
   SELECT 1 FROM class_staff_assignments ca
   WHERE ca.class_id=c.id AND ca.person_id=becomuna_auth.actor()
     AND ca.role IN ('teacher','instructor','grader')
     AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
 )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.assessment_administration_authoring_context(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.assessment_administration_authoring_context(uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.open_assessment_administration(
 p_session uuid,p_digest text,p_administration uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE ad assessment_administrations%ROWTYPE;
BEGIN
 SELECT * INTO ad FROM assessment_administrations WHERE id=p_administration FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'assessment administration not found' USING ERRCODE='no_data_found'; END IF;
 PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,ad.class_id);
 IF ad.state='open' THEN RETURN ad.id; END IF;
 IF ad.state<>'draft' OR (ad.closes_at IS NOT NULL AND ad.closes_at<=now()) THEN
  RAISE EXCEPTION 'assessment administration cannot open' USING ERRCODE='check_violation';
 END IF;
 UPDATE assessment_administrations SET state='open' WHERE id=ad.id;
 RETURN ad.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.open_assessment_administration(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.open_assessment_administration(uuid,text,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.appoint_assessment_scorer(
 p_session uuid,p_digest text,p_administration uuid,p_assignment uuid,p_scorer uuid,
 p_role_assignment uuid,p_valid_from timestamptz,p_valid_to timestamptz
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; ad assessment_administrations%ROWTYPE; c classes%ROWTYPE;
        d deployments%ROWTYPE; op operations%ROWTYPE; role_assignment role_assignments%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO ad FROM assessment_administrations WHERE id=p_administration;
 IF NOT FOUND THEN RAISE EXCEPTION 'assessment administration not found' USING ERRCODE='no_data_found'; END IF;
 PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,ad.class_id);
 SELECT * INTO c FROM classes WHERE id=ad.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 SELECT * INTO op FROM operations WHERE id=d.operation_id;
 SELECT * INTO role_assignment FROM role_assignments WHERE id=p_role_assignment;
 IF role_assignment.id IS NULL OR role_assignment.person_id IS DISTINCT FROM p_scorer
   OR role_assignment.revoked_at IS NOT NULL OR role_assignment.valid_from>now()
   OR (role_assignment.valid_to IS NOT NULL AND role_assignment.valid_to<=now())
   OR NOT becomuna_auth.scope_matches(
     role_assignment.scope_id,d.operation_id,d.id,c.id
   )
   OR p_valid_from IS NULL OR (p_valid_to IS NOT NULL AND p_valid_to<=p_valid_from)
 THEN RAISE EXCEPTION 'assessment scorer appointment is invalid' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM assessment_scoring_assignments a
   WHERE a.id=p_assignment AND a.administration_id=ad.id AND a.scorer_id=p_scorer
     AND a.role_assignment_id=p_role_assignment AND a.valid_from=p_valid_from
     AND a.valid_to IS NOT DISTINCT FROM p_valid_to)
 THEN RETURN p_assignment; END IF;
 INSERT INTO assessment_scoring_assignments(
   id,administration_id,scorer_id,appointing_organization_id,appointed_by,
   role_assignment_id,valid_from,valid_to
 ) VALUES(
   p_assignment,ad.id,p_scorer,op.operator_id,actor_id,p_role_assignment,p_valid_from,p_valid_to
 );
 RETURN p_assignment;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.appoint_assessment_scorer(uuid,text,uuid,uuid,uuid,uuid,timestamptz,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.appoint_assessment_scorer(uuid,text,uuid,uuid,uuid,uuid,timestamptz,timestamptz) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.grant_assessment_access(
 p_session uuid,p_digest text,p_administration uuid,p_grant uuid,p_enrollment uuid,
 p_valid_from timestamptz,p_valid_to timestamptz,p_evidence uuid
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; ad assessment_administrations%ROWTYPE; ce class_enrollments%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO ad FROM assessment_administrations WHERE id=p_administration;
 IF ad.id IS NULL THEN RAISE EXCEPTION 'assessment administration not found' USING ERRCODE='no_data_found'; END IF;
 PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,ad.class_id);
 SELECT * INTO ce FROM class_enrollments WHERE id=p_enrollment;
 IF ce.id IS NULL OR ce.class_id<>ad.class_id OR ce.state<>'active'
   OR NOT ad.requires_access_grant OR p_valid_from IS NULL OR p_valid_to IS NULL
   OR p_valid_to<=p_valid_from
 THEN RAISE EXCEPTION 'assessment access grant is invalid' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM assessment_access_grants g WHERE g.id=p_grant
   AND g.administration_id=ad.id AND g.class_enrollment_id=ce.id
   AND g.valid_from=p_valid_from AND g.valid_to=p_valid_to)
 THEN RETURN p_grant; END IF;
 INSERT INTO assessment_access_grants(
  id,administration_id,class_enrollment_id,class_id,granted_by,evidence_id,valid_from,valid_to
 ) VALUES(p_grant,ad.id,ce.id,ce.class_id,actor_id,p_evidence,p_valid_from,p_valid_to);
 RETURN p_grant;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.grant_assessment_access(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.grant_assessment_access(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz,uuid) TO becomuna_app;


-- Release authorization is shared by assignment-backed and assessment-backed grades.
CREATE OR REPLACE FUNCTION becomuna_auth.release_grade(p_session uuid,p_digest text,p_revision uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; rev evaluation_revisions%ROWTYPE; e evaluations%ROWTYPE;
        c classes%ROWTYPE; d deployments%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO rev FROM evaluation_revisions WHERE id=p_revision;
 SELECT * INTO e FROM evaluations WHERE id=rev.evaluation_id;
 IF rev.assessment_result_id IS NULL THEN
  PERFORM becomuna_auth.require_grading_context(rev.evaluation_id,actor_id);
 ELSE
  SELECT * INTO c FROM classes WHERE id=e.class_id;
  SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
  IF NOT becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_gradebook')
    OR NOT EXISTS(
     SELECT 1 FROM class_staff_assignments ca
     WHERE ca.class_id=c.id AND ca.person_id=actor_id
       AND ca.role IN ('teacher','instructor','grader')
       AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
    )
  THEN RAISE EXCEPTION 'assessment grade release not authorized'
   USING ERRCODE='insufficient_privilege'; END IF;
 END IF;
 IF rev.state<>'finalized' OR EXISTS(SELECT 1 FROM evaluation_revisions n
 WHERE n.evaluation_id=rev.evaluation_id AND n.revision>rev.revision) THEN
 RAISE EXCEPTION 'grade release requires current finalized revision' USING ERRCODE='check_violation'; END IF;
 IF rev.released_at IS NULL THEN UPDATE evaluation_revisions SET released_at=now() WHERE id=rev.id; END IF;
 RETURN rev.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_grading_context(uuid,uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.grade_submission(uuid,text,uuid,uuid,uuid,integer,numeric,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.release_grade(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.grade_submission(uuid,text,uuid,uuid,uuid,integer,numeric,text,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.release_grade(uuid,text,uuid) TO becomuna_app;
