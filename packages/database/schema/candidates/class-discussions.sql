-- Candidate: Class-wide and lesson discussions use the shared communication
-- records; only explicitly marked discussion threads have dynamic Class access.
-- Private correspondence never becomes a Class-wide discussion.

CREATE FUNCTION becomuna_auth.class_discussion_teacher(p_class uuid,p_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id
 JOIN class_staff_assignments s ON s.class_id=c.id
 WHERE c.id=p_class AND s.person_id=p_actor AND s.role IN ('teacher','instructor')
 AND s.valid_from<=now() AND (s.valid_to IS NULL OR s.valid_to>now())
 AND coalesce(becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'manage_delivery'),false))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_discussion_teacher(uuid,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.class_discussion_actor(p_session uuid,p_digest text,p_class uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_message_actor(p_session,p_digest,p_class);
BEGIN
 IF NOT becomuna_auth.class_discussion_teacher(p_class,actor_id) AND NOT EXISTS(
  SELECT 1 FROM class_enrollments ce JOIN enrollments e ON e.id=ce.enrollment_id
  WHERE ce.class_id=p_class AND ce.person_id=actor_id AND ce.state='active'
   AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
   AND e.state='active' AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
 ) THEN RAISE EXCEPTION 'class discussion unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF NOT EXISTS(SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id WHERE c.id=p_class
  AND c.state='active' AND d.state='active'
  AND (c.starts_at IS NULL OR c.starts_at<=now()) AND (c.ends_at IS NULL OR c.ends_at>now())
  AND (d.starts_at IS NULL OR d.starts_at<=now()) AND (d.ends_at IS NULL OR d.ends_at>now()))
 THEN RAISE EXCEPTION 'class discussion unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN actor_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.class_discussion_actor(uuid,text,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.class_discussion_lesson(p_class uuid,p_lesson uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT p_lesson IS NULL OR EXISTS(
 SELECT 1 FROM class_curriculum_adoptions cca
 JOIN course_adoptions ca ON ca.id=cca.adoption_id
 JOIN course_units u ON u.course_version_id=ca.course_version_id
 JOIN lessons l ON l.unit_id=u.id
 WHERE cca.class_id=p_class AND l.id=p_lesson AND cca.valid_from<=now()
 AND (cca.valid_to IS NULL OR cca.valid_to>now()))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_discussion_lesson(uuid,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.class_discussion_context(
 p_session uuid,p_digest text,p_class uuid,p_thread uuid
) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_discussion_actor(p_session,p_digest,p_class);
BEGIN
 IF NOT EXISTS(SELECT 1 FROM communication_threads t
 JOIN entity_refs er ON er.id=t.scope_id AND er.class_id=p_class
 JOIN domain_events de ON de.aggregate_id=t.id AND de.aggregate_type='communication_thread'
 AND de.event_kind='class_discussion_created'
 WHERE t.id=p_thread AND t.thread_kind IN ('class_discussion','lesson_discussion') AND t.state<>'closed'
 AND becomuna_auth.class_discussion_lesson(p_class,t.lesson_id))
 THEN RAISE EXCEPTION 'class discussion unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN becomuna_auth.class_discussion_teacher(p_class,actor_id);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.class_discussion_context(uuid,text,uuid,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.class_discussion_locked(p_thread uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT coalesce((SELECT t.state='locked' FROM communication_threads t WHERE t.id=p_thread),false)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_discussion_locked(uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.create_class_discussion(
 p_session uuid,p_digest text,p_class uuid,p_lesson uuid,p_thread uuid,p_prompt uuid,p_event uuid,
 p_subject text,p_body text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_discussion_actor(p_session,p_digest,p_class);
 ref_id uuid; prior domain_events%ROWTYPE; payload jsonb;
BEGIN
 PERFORM 1 FROM classes WHERE id=p_class FOR UPDATE;
 IF NOT becomuna_auth.class_discussion_teacher(p_class,actor_id)
 OR NOT becomuna_auth.class_discussion_lesson(p_class,p_lesson)
 THEN RAISE EXCEPTION 'discussion authoring unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_thread IS NULL OR p_prompt IS NULL OR p_event IS NULL OR p_subject IS NULL OR p_body IS NULL
 OR char_length(btrim(p_subject)) NOT BETWEEN 3 AND 160 OR char_length(btrim(p_body)) NOT BETWEEN 3 AND 5000
 THEN RAISE EXCEPTION 'invalid discussion prompt' USING ERRCODE='check_violation'; END IF;
 payload:=jsonb_build_object('classId',p_class,'actorId',actor_id,'lessonId',p_lesson,'promptId',p_prompt);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='communication_thread' AND prior.aggregate_id=p_thread
   AND prior.event_kind='class_discussion_created' AND prior.payload=payload
   AND EXISTS(SELECT 1 FROM communication_threads t JOIN communication_messages m ON m.thread_id=t.id
   WHERE t.id=p_thread AND t.subject=btrim(p_subject) AND m.id=p_prompt AND m.sender_id=actor_id AND m.body=btrim(p_body))
  THEN RETURN p_thread; END IF;
  RAISE EXCEPTION 'discussion replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 SELECT er.id INTO ref_id FROM entity_refs er WHERE er.kind='class' AND er.class_id=p_class;
 IF ref_id IS NULL THEN
  INSERT INTO entity_refs(id,class_id,kind) VALUES(gen_random_uuid(),p_class,'class') RETURNING id INTO ref_id;
 END IF;
 INSERT INTO communication_threads(id,scope_id,subject,thread_kind,created_by,lesson_id)
 VALUES(p_thread,ref_id,btrim(p_subject),CASE WHEN p_lesson IS NULL THEN 'class_discussion' ELSE 'lesson_discussion' END,actor_id,p_lesson);
 INSERT INTO communication_messages(id,thread_id,sender_id,body,sent_at) VALUES(p_prompt,p_thread,actor_id,btrim(p_body),clock_timestamp());
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'class_discussion_created','communication_thread',p_thread,clock_timestamp(),payload);
 RETURN p_thread;
END $$;

CREATE FUNCTION becomuna_auth.post_class_discussion(
 p_session uuid,p_digest text,p_class uuid,p_thread uuid,p_message uuid,p_event uuid,p_body text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_discussion_actor(p_session,p_digest,p_class);
 prior domain_events%ROWTYPE; payload jsonb;
BEGIN
 PERFORM 1 FROM communication_threads WHERE id=p_thread FOR UPDATE;
 PERFORM becomuna_auth.class_discussion_context(p_session,p_digest,p_class,p_thread);
 IF p_message IS NULL OR p_event IS NULL OR p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 4000
 THEN RAISE EXCEPTION 'invalid discussion reply' USING ERRCODE='check_violation'; END IF;
 payload:=jsonb_build_object('classId',p_class,'actorId',actor_id,'threadId',p_thread);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='communication_message' AND prior.aggregate_id=p_message
   AND prior.event_kind='class_discussion_message_sent' AND prior.payload=payload
   AND EXISTS(SELECT 1 FROM communication_messages m WHERE m.id=p_message AND m.thread_id=p_thread
   AND m.sender_id=actor_id AND m.body=btrim(p_body)) THEN RETURN p_message; END IF;
  RAISE EXCEPTION 'discussion reply replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF becomuna_auth.class_discussion_locked(p_thread)
 THEN RAISE EXCEPTION 'discussion locked' USING ERRCODE='check_violation'; END IF;
 INSERT INTO communication_messages(id,thread_id,sender_id,body,sent_at)
 VALUES(p_message,p_thread,actor_id,btrim(p_body),clock_timestamp());
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'class_discussion_message_sent','communication_message',p_message,clock_timestamp(),payload);
 RETURN p_message;
END $$;

CREATE FUNCTION becomuna_auth.set_class_discussion_lock(
 p_session uuid,p_digest text,p_class uuid,p_thread uuid,p_event uuid,p_expected_head uuid,p_locked boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_discussion_actor(p_session,p_digest,p_class);
 prior domain_events%ROWTYPE; payload jsonb; head uuid;
BEGIN
 PERFORM 1 FROM communication_threads WHERE id=p_thread FOR UPDATE;
 IF NOT becomuna_auth.class_discussion_context(p_session,p_digest,p_class,p_thread)
 THEN RAISE EXCEPTION 'discussion moderation unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_event IS NULL OR p_expected_head IS NULL OR p_locked IS NULL
 THEN RAISE EXCEPTION 'invalid lock command' USING ERRCODE='check_violation'; END IF;
 payload:=jsonb_build_object('classId',p_class,'actorId',actor_id,'expectedHead',p_expected_head,'locked',p_locked);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='communication_thread' AND prior.aggregate_id=p_thread
   AND prior.event_kind='class_discussion_lock_changed' AND prior.payload=payload THEN RETURN p_thread; END IF;
  RAISE EXCEPTION 'lock replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 SELECT de.id INTO head FROM domain_events de WHERE de.aggregate_type='communication_thread'
 AND de.aggregate_id=p_thread AND de.event_kind IN ('class_discussion_created','class_discussion_lock_changed')
 ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1;
 IF head IS DISTINCT FROM p_expected_head THEN RAISE EXCEPTION 'discussion revision conflict' USING ERRCODE='serialization_failure'; END IF;
 UPDATE communication_threads SET state=CASE WHEN p_locked THEN 'locked' ELSE 'open' END WHERE id=p_thread;
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'class_discussion_lock_changed','communication_thread',p_thread,clock_timestamp(),payload);
 RETURN p_thread;
END $$;

CREATE FUNCTION becomuna_auth.hide_class_discussion_message(
 p_session uuid,p_digest text,p_class uuid,p_thread uuid,p_message uuid,p_event uuid,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_discussion_actor(p_session,p_digest,p_class);
 prior domain_events%ROWTYPE; payload jsonb;
BEGIN
 PERFORM 1 FROM communication_threads WHERE id=p_thread FOR UPDATE;
 IF NOT becomuna_auth.class_discussion_context(p_session,p_digest,p_class,p_thread)
 THEN RAISE EXCEPTION 'discussion moderation unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF NOT EXISTS(SELECT 1 FROM communication_messages m WHERE m.id=p_message AND m.thread_id=p_thread)
 THEN RAISE EXCEPTION 'discussion message unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_event IS NULL OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 1000
 THEN RAISE EXCEPTION 'moderation reason required' USING ERRCODE='check_violation'; END IF;
 payload:=jsonb_build_object('classId',p_class,'actorId',actor_id,'threadId',p_thread,'reason',btrim(p_reason));
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='communication_message' AND prior.aggregate_id=p_message
   AND prior.event_kind='class_discussion_message_hidden' AND prior.payload=payload THEN RETURN p_message; END IF;
  RAISE EXCEPTION 'moderation replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(SELECT 1 FROM domain_events de WHERE de.aggregate_type='communication_message'
 AND de.aggregate_id=p_message AND de.event_kind='class_discussion_message_hidden')
 THEN RAISE EXCEPTION 'message already hidden' USING ERRCODE='check_violation'; END IF;
 UPDATE communication_messages SET hidden_at=clock_timestamp(),hidden_by=actor_id,hidden_reason=btrim(p_reason) WHERE id=p_message;
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'class_discussion_message_hidden','communication_message',p_message,clock_timestamp(),payload);
 RETURN p_message;
END $$;

CREATE FUNCTION becomuna_auth.list_class_discussions(
 p_session uuid,p_digest text,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(thread_id uuid,subject text,lesson_id uuid,locked boolean,head_event_id uuid,can_manage boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_discussion_actor(p_session,p_digest,p_class);
BEGIN
 RETURN QUERY SELECT t.id,t.subject,t.lesson_id,becomuna_auth.class_discussion_locked(t.id),
 (SELECT ev.id FROM domain_events ev WHERE ev.aggregate_type='communication_thread' AND ev.aggregate_id=t.id
 AND ev.event_kind IN ('class_discussion_created','class_discussion_lock_changed')
 ORDER BY ev.occurred_at DESC,ev.id DESC LIMIT 1),becomuna_auth.class_discussion_teacher(p_class,actor_id)
 FROM communication_threads t JOIN entity_refs er ON er.id=t.scope_id AND er.class_id=p_class
 JOIN domain_events de ON de.aggregate_type='communication_thread' AND de.aggregate_id=t.id AND de.event_kind='class_discussion_created'
 WHERE t.thread_kind IN ('class_discussion','lesson_discussion') AND t.state<>'closed' AND becomuna_auth.class_discussion_lesson(p_class,t.lesson_id)
 AND (p_after IS NULL OR t.id>p_after)
 ORDER BY t.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

CREATE FUNCTION becomuna_auth.list_class_discussion_messages(
 p_session uuid,p_digest text,p_class uuid,p_thread uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(message_id uuid,sender_name text,is_own boolean,body text,sent_at timestamptz,hidden boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE staff boolean:=becomuna_auth.class_discussion_context(p_session,p_digest,p_class,p_thread);
BEGIN
 RETURN QUERY SELECT m.id,coalesce(prof.display_name,p.given_name||' '||p.family_name),
 m.sender_id=becomuna_auth.actor(),m.body,m.sent_at,m.hidden_at IS NOT NULL
 FROM communication_messages m JOIN persons p ON p.id=m.sender_id
 JOIN classes c ON c.id=p_class JOIN deployments d ON d.id=c.deployment_id
 LEFT JOIN person_operation_profiles prof ON prof.person_id=m.sender_id AND prof.operation_id=d.operation_id
 WHERE m.thread_id=p_thread AND (staff OR m.hidden_at IS NULL) AND (p_after IS NULL OR m.id>p_after)
 ORDER BY m.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

REVOKE ALL ON FUNCTION
 becomuna_auth.create_class_discussion(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text),
 becomuna_auth.post_class_discussion(uuid,text,uuid,uuid,uuid,uuid,text),
 becomuna_auth.set_class_discussion_lock(uuid,text,uuid,uuid,uuid,uuid,boolean),
 becomuna_auth.hide_class_discussion_message(uuid,text,uuid,uuid,uuid,uuid,text),
 becomuna_auth.list_class_discussions(uuid,text,uuid,integer,uuid),
 becomuna_auth.list_class_discussion_messages(uuid,text,uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
 becomuna_auth.create_class_discussion(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text),
 becomuna_auth.post_class_discussion(uuid,text,uuid,uuid,uuid,uuid,text),
 becomuna_auth.set_class_discussion_lock(uuid,text,uuid,uuid,uuid,uuid,boolean),
 becomuna_auth.hide_class_discussion_message(uuid,text,uuid,uuid,uuid,uuid,text),
 becomuna_auth.list_class_discussions(uuid,text,uuid,integer,uuid),
 becomuna_auth.list_class_discussion_messages(uuid,text,uuid,uuid,integer,uuid) TO becomuna_app;
