-- Candidate: relationship-authorized private Class correspondence.
-- Reuses the canonical communication tables. Not allocated or deployed.
-- Existing unmanaged threads are not implicitly promoted to this protocol.

-- Use the current native Class, deployment, effective enrollment, and scoped
-- staff authority. Contacts are not a directory. A guardian conversation
-- is pinned to the exact purpose-bound authority, not merely a person pair.
CREATE FUNCTION becomuna_auth.class_message_active(p_class uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id
  JOIN operations o ON o.id=d.operation_id WHERE c.id=p_class AND c.state='active'
  AND d.state='active' AND o.status='active'
  AND (c.starts_at IS NULL OR c.starts_at<=now()) AND (c.ends_at IS NULL OR c.ends_at>now())
  AND (d.starts_at IS NULL OR d.starts_at<=now()) AND (d.ends_at IS NULL OR d.ends_at>now()))
$$;

CREATE FUNCTION becomuna_auth.class_message_learner(p_class uuid,p_person uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM class_enrollments ce JOIN enrollments e ON e.id=ce.enrollment_id
  JOIN persons p ON p.id=ce.person_id AND p.status='active'
  WHERE ce.class_id=p_class AND ce.person_id=p_person AND ce.state='active'
  AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
  AND e.state='active' AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now()))
$$;

CREATE FUNCTION becomuna_auth.class_message_staff(p_class uuid,p_person uuid,p_kind text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id
  JOIN role_assignments ra ON ra.person_id=p_person
  JOIN roles r ON r.id=ra.role_id JOIN role_permissions rp ON rp.role_id=r.id
  JOIN permissions perm ON perm.id=rp.permission_id
  JOIN persons p ON p.id=ra.person_id AND p.status='active'
  JOIN entity_refs er ON er.id=ra.scope_id
  WHERE c.id=p_class AND ra.revoked_at IS NULL AND ra.valid_from<=now()
  AND (ra.valid_to IS NULL OR ra.valid_to>now())
  AND (becomuna_auth.scope_matches(ra.scope_id,d.operation_id,d.id,c.id)
   OR (er.kind='site' AND EXISTS(SELECT 1 FROM deployment_sites ds
     JOIN operation_sites os ON os.site_id=ds.site_id AND os.operation_id=d.operation_id
     JOIN sites si ON si.id=ds.site_id AND si.status='active'
     WHERE ds.deployment_id=d.id AND ds.site_id=er.site_id
     AND os.valid_from<=now() AND (os.valid_to IS NULL OR os.valid_to>now()))
    -- With multiple sites, an operation-wide Class is not a site-local roster.
    AND (SELECT count(*) FROM deployment_sites ds WHERE ds.deployment_id=d.id)=1))
  AND ((p_kind='teacher' AND perm.code IN ('manage_delivery','read_learner')
   AND EXISTS(SELECT 1 FROM class_staff_assignments s WHERE s.class_id=c.id AND s.person_id=p_person
    AND s.role IN ('teacher','instructor') AND s.valid_from<=now()
    AND (s.valid_to IS NULL OR s.valid_to>now())))
   OR (p_kind='registrar' AND r.code='registrar' AND perm.code='write_enrollment')))
$$;

CREATE FUNCTION becomuna_auth.class_message_guardian_link(p_class uuid,p_authority uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM guardian_authorities ga
  JOIN persons guardian ON guardian.id=ga.guardian_id AND guardian.status='active'
  WHERE ga.id=p_authority AND ga.revoked_at IS NULL AND ga.valid_from<=now()
  AND (ga.valid_to IS NULL OR ga.valid_to>now())
  AND (ga.scope->'instruction'='true'::jsonb OR ga.scope->'learning'='true'::jsonb
   OR ga.scope->'enrollment'='true'::jsonb OR ga.scope->'custody'='true'::jsonb)
  AND becomuna_auth.class_message_learner(p_class,ga.dependent_id))
$$;

CREATE FUNCTION becomuna_auth.class_message_relationship(
 p_class uuid,p_first uuid,p_second uuid,p_guardian_authority uuid DEFAULT NULL
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT p_first IS NOT NULL AND p_second IS NOT NULL AND p_first<>p_second
 AND becomuna_auth.class_message_active(p_class)
 AND CASE WHEN p_guardian_authority IS NULL THEN
  ((becomuna_auth.class_message_learner(p_class,p_first)
    AND (becomuna_auth.class_message_staff(p_class,p_second,'teacher')
     OR becomuna_auth.class_message_staff(p_class,p_second,'registrar')))
   OR (becomuna_auth.class_message_learner(p_class,p_second)
    AND (becomuna_auth.class_message_staff(p_class,p_first,'teacher')
     OR becomuna_auth.class_message_staff(p_class,p_first,'registrar')))
   OR (becomuna_auth.class_message_staff(p_class,p_first,'registrar')
    AND becomuna_auth.class_message_staff(p_class,p_second,'teacher'))
   OR (becomuna_auth.class_message_staff(p_class,p_second,'registrar')
    AND becomuna_auth.class_message_staff(p_class,p_first,'teacher')))
 ELSE EXISTS(SELECT 1 FROM guardian_authorities ga
  CROSS JOIN LATERAL (SELECT CASE WHEN ga.guardian_id=p_first THEN p_second ELSE p_first END AS peer) other
  WHERE ga.id=p_guardian_authority AND ga.guardian_id IN (p_first,p_second)
  AND becomuna_auth.class_message_guardian_link(p_class,ga.id)
  AND ((other.peer=ga.dependent_id AND (ga.scope->'custody'='true'::jsonb
     OR ga.scope->'instruction'='true'::jsonb OR ga.scope->'learning'='true'::jsonb
     OR ga.scope->'enrollment'='true'::jsonb))
   OR ((ga.scope->'instruction'='true'::jsonb OR ga.scope->'learning'='true'::jsonb)
     AND becomuna_auth.class_message_staff(p_class,other.peer,'teacher'))
   OR (ga.scope->'enrollment'='true'::jsonb
     AND becomuna_auth.class_message_staff(p_class,other.peer,'registrar'))))
 END
$$;
REVOKE ALL ON FUNCTION
 becomuna_auth.class_message_active(uuid),
 becomuna_auth.class_message_learner(uuid,uuid),
 becomuna_auth.class_message_staff(uuid,uuid,text),
 becomuna_auth.class_message_guardian_link(uuid,uuid),
 becomuna_auth.class_message_relationship(uuid,uuid,uuid,uuid)
 FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.class_message_actor(p_session uuid,p_digest text,p_class uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest); op uuid;
BEGIN
 IF NOT becomuna_auth.class_message_active(p_class)
 THEN RAISE EXCEPTION 'class correspondence unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF nullif(current_setting('becomuna.workspace_organization_id',true),'') IS NULL
 THEN RAISE EXCEPTION 'communication workspace required' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT d.operation_id INTO op FROM classes c JOIN deployments d ON d.id=c.deployment_id WHERE c.id=p_class;
 PERFORM becomuna_auth.require_workspace_operation(op);
 IF NOT (becomuna_auth.class_message_staff(p_class,actor_id,'teacher')
  OR becomuna_auth.class_message_staff(p_class,actor_id,'registrar')
  OR becomuna_auth.class_message_learner(p_class,actor_id)
  OR EXISTS(SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=actor_id
    AND becomuna_auth.class_message_guardian_link(p_class,ga.id)))
 THEN RAISE EXCEPTION 'class correspondence unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN actor_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.class_message_actor(uuid,text,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.class_message_contacts(
 p_session uuid,p_digest text,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(person_id uuid,display_name text,direct_allowed boolean,guardian_contexts jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_message_actor(p_session,p_digest,p_class);
BEGIN
 RETURN QUERY SELECT p.id,coalesce(prof.display_name,p.given_name||' '||p.family_name),
  direct.allowed,links.contexts
 FROM persons p JOIN classes c ON c.id=p_class JOIN deployments d ON d.id=c.deployment_id
 LEFT JOIN person_operation_profiles prof ON prof.person_id=p.id AND prof.operation_id=d.operation_id
 CROSS JOIN LATERAL (SELECT becomuna_auth.class_message_relationship(c.id,actor_id,p.id,NULL) AS allowed) direct
 CROSS JOIN LATERAL (
  SELECT coalesce(jsonb_agg(jsonb_build_object('guardianAuthorityId',ga.id,
   'dependentName',coalesce(dp.display_name,child.given_name||' '||child.family_name)) ORDER BY ga.id),'[]'::jsonb) AS contexts
  FROM guardian_authorities ga JOIN persons child ON child.id=ga.dependent_id
  LEFT JOIN person_operation_profiles dp ON dp.person_id=ga.dependent_id AND dp.operation_id=d.operation_id
  WHERE ga.guardian_id IN (actor_id,p.id)
   AND becomuna_auth.class_message_relationship(c.id,actor_id,p.id,ga.id)
 ) links
 WHERE p.id<>actor_id AND p.status='active' AND (direct.allowed OR jsonb_array_length(links.contexts)>0)
 AND (p_after IS NULL OR p.id>p_after)
 ORDER BY p.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

-- Restrict access to an explicitly created private thread with exactly two
-- participants. Membership alone never survives loss of the Class relationship.
CREATE FUNCTION becomuna_auth.class_message_peer(
 p_session uuid,p_digest text,p_class uuid,p_thread uuid
) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_message_actor(p_session,p_digest,p_class);
 peer_id uuid; authority_id uuid;
BEGIN
 SELECT cp.person_id,t.guardian_authority_id INTO peer_id,authority_id
 FROM communication_threads t JOIN entity_refs er ON er.id=t.scope_id AND er.class_id=p_class
 JOIN communication_participants cp ON cp.thread_id=t.id AND cp.person_id<>actor_id AND cp.revoked_at IS NULL AND cp.valid_from<=now()
 WHERE t.id=p_thread AND t.thread_kind='private' AND t.state='open'
 AND EXISTS(SELECT 1 FROM communication_participants own WHERE own.thread_id=t.id AND own.person_id=actor_id AND own.revoked_at IS NULL AND own.valid_from<=now())
 AND (SELECT count(*) FROM communication_participants member WHERE member.thread_id=t.id)=2
 AND EXISTS(SELECT 1 FROM domain_events de WHERE de.aggregate_type='communication_thread'
  AND de.aggregate_id=t.id AND de.event_kind='private_class_thread_created');
 IF peer_id IS NULL OR NOT becomuna_auth.class_message_relationship(p_class,actor_id,peer_id,authority_id)
 THEN RAISE EXCEPTION 'private correspondence unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN peer_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.class_message_peer(uuid,text,uuid,uuid) FROM PUBLIC,becomuna_app;

-- In-app notifications are independent of explicit message read receipts.
-- Never copy message body, subject, sender name or sensitive context into the feed.
CREATE FUNCTION becomuna_auth.record_private_message_notification(
 p_recipient uuid,p_class uuid,p_thread uuid,p_message uuid
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 INSERT INTO notifications(id,person_id,kind,payload,state)
 VALUES(p_message,p_recipient,'message',jsonb_build_object(
  'source','private_class_message','classId',p_class,'threadId',p_thread,'messageId',p_message),'unread');
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.record_private_message_notification(uuid,uuid,uuid,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.start_private_class_thread(
 p_session uuid,p_digest text,p_class uuid,p_recipient uuid,p_thread uuid,p_message uuid,
 p_actor_member uuid,p_peer_member uuid,p_event uuid,p_subject text,p_body text,
 p_guardian_authority uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_message_actor(p_session,p_digest,p_class);
 ref_id uuid; prior domain_events%ROWTYPE; payload jsonb;
BEGIN
 PERFORM 1 FROM classes WHERE id=p_class FOR UPDATE;
 IF NOT becomuna_auth.class_message_relationship(p_class,actor_id,p_recipient,p_guardian_authority)
 THEN RAISE EXCEPTION 'recipient unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_thread IS NULL OR p_message IS NULL OR p_actor_member IS NULL OR p_peer_member IS NULL OR p_event IS NULL
 OR p_subject IS NULL OR char_length(btrim(p_subject)) NOT BETWEEN 1 AND 120
 OR p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 4000
 THEN RAISE EXCEPTION 'invalid correspondence' USING ERRCODE='check_violation'; END IF;
 payload:=jsonb_build_object('classId',p_class,'actorId',actor_id,'recipientId',p_recipient,'messageId',p_message,'guardianAuthorityId',p_guardian_authority);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='communication_thread' AND prior.aggregate_id=p_thread
   AND prior.event_kind='private_class_thread_created' AND prior.payload=payload
   AND EXISTS(SELECT 1 FROM communication_threads t JOIN communication_messages m ON m.thread_id=t.id
    WHERE t.id=p_thread AND t.subject=btrim(p_subject) AND m.id=p_message AND m.sender_id=actor_id AND m.body=btrim(p_body))
  THEN PERFORM becomuna_auth.class_message_peer(p_session,p_digest,p_class,p_thread); RETURN p_thread; END IF;
  RAISE EXCEPTION 'thread replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 SELECT er.id INTO ref_id FROM entity_refs er WHERE er.class_id=p_class AND er.kind='class';
 IF ref_id IS NULL THEN
  INSERT INTO entity_refs(id,class_id,kind) VALUES(gen_random_uuid(),p_class,'class')
  ON CONFLICT (class_id) WHERE class_id IS NOT NULL DO NOTHING;
  SELECT er.id INTO ref_id FROM entity_refs er WHERE er.class_id=p_class AND er.kind='class';
 END IF;
 INSERT INTO communication_threads(id,scope_id,subject,thread_kind,created_by,guardian_authority_id)
 VALUES(p_thread,ref_id,btrim(p_subject),'private',actor_id,p_guardian_authority);
 INSERT INTO communication_participants(id,thread_id,person_id)
 VALUES(p_actor_member,p_thread,actor_id),(p_peer_member,p_thread,p_recipient);
 INSERT INTO communication_messages(id,thread_id,sender_id,body,sent_at)
 VALUES(p_message,p_thread,actor_id,btrim(p_body),clock_timestamp());
 PERFORM becomuna_auth.record_private_message_notification(p_recipient,p_class,p_thread,p_message);
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'private_class_thread_created','communication_thread',p_thread,clock_timestamp(),payload);
 RETURN p_thread;
END $$;

CREATE FUNCTION becomuna_auth.reply_private_class_thread(
 p_session uuid,p_digest text,p_class uuid,p_thread uuid,p_message uuid,p_event uuid,p_body text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_message_actor(p_session,p_digest,p_class);
 prior domain_events%ROWTYPE; payload jsonb; peer_id uuid;
BEGIN
 PERFORM 1 FROM communication_threads WHERE id=p_thread FOR UPDATE;
 peer_id:=becomuna_auth.class_message_peer(p_session,p_digest,p_class,p_thread);
 IF p_message IS NULL OR p_event IS NULL OR p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 4000
 THEN RAISE EXCEPTION 'invalid message' USING ERRCODE='check_violation'; END IF;
 payload:=jsonb_build_object('classId',p_class,'actorId',actor_id,'threadId',p_thread);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='communication_message' AND prior.aggregate_id=p_message
   AND prior.event_kind='private_class_message_sent' AND prior.payload=payload
   AND EXISTS(SELECT 1 FROM communication_messages m WHERE m.id=p_message AND m.thread_id=p_thread
    AND m.sender_id=actor_id AND m.body=btrim(p_body)) THEN RETURN p_message; END IF;
  RAISE EXCEPTION 'message replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO communication_messages(id,thread_id,sender_id,body,sent_at)
 VALUES(p_message,p_thread,actor_id,btrim(p_body),clock_timestamp());
 PERFORM becomuna_auth.record_private_message_notification(peer_id,p_class,p_thread,p_message);
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'private_class_message_sent','communication_message',p_message,clock_timestamp(),payload);
 RETURN p_message;
END $$;

CREATE FUNCTION becomuna_auth.list_private_class_threads(
 p_session uuid,p_digest text,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(thread_id uuid,subject text,peer_id uuid,last_message_at timestamptz,unread_count integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_message_actor(p_session,p_digest,p_class);
BEGIN
 RETURN QUERY SELECT t.id,t.subject,cp.person_id,
  (SELECT max(m.sent_at) FROM communication_messages m WHERE m.thread_id=t.id),
  (SELECT count(*)::integer FROM communication_messages m
   WHERE m.thread_id=t.id AND m.sender_id<>actor_id AND m.hidden_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM communication_read_states rs WHERE rs.message_id=m.id AND rs.person_id=actor_id))
 FROM communication_threads t JOIN entity_refs er ON er.id=t.scope_id AND er.class_id=p_class
 JOIN communication_participants cp ON cp.thread_id=t.id AND cp.person_id<>actor_id AND cp.revoked_at IS NULL AND cp.valid_from<=now()
 WHERE t.thread_kind='private' AND t.state='open' AND EXISTS(SELECT 1 FROM communication_participants own WHERE own.thread_id=t.id AND own.person_id=actor_id AND own.revoked_at IS NULL AND own.valid_from<=now())
 AND (SELECT count(*) FROM communication_participants member WHERE member.thread_id=t.id)=2
 AND EXISTS(SELECT 1 FROM domain_events de WHERE de.aggregate_type='communication_thread'
  AND de.aggregate_id=t.id AND de.event_kind='private_class_thread_created')
 AND becomuna_auth.class_message_relationship(p_class,actor_id,cp.person_id,t.guardian_authority_id)
 AND (p_after IS NULL OR t.id>p_after)
 ORDER BY t.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

CREATE FUNCTION becomuna_auth.list_private_class_messages(
 p_session uuid,p_digest text,p_class uuid,p_thread uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(message_id uuid,sender_id uuid,is_own boolean,body text,sent_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.class_message_peer(p_session,p_digest,p_class,p_thread);
 RETURN QUERY SELECT m.id,m.sender_id,m.sender_id=becomuna_auth.actor(),m.body,m.sent_at
 FROM communication_messages m WHERE m.thread_id=p_thread AND (p_after IS NULL OR m.id>p_after)
 ORDER BY m.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

REVOKE ALL ON FUNCTION
 becomuna_auth.class_message_contacts(uuid,text,uuid,integer,uuid),
 becomuna_auth.start_private_class_thread(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,uuid),
 becomuna_auth.reply_private_class_thread(uuid,text,uuid,uuid,uuid,uuid,text),
 becomuna_auth.list_private_class_threads(uuid,text,uuid,integer,uuid),
 becomuna_auth.list_private_class_messages(uuid,text,uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
 becomuna_auth.class_message_contacts(uuid,text,uuid,integer,uuid),
 becomuna_auth.start_private_class_thread(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,uuid),
 becomuna_auth.reply_private_class_thread(uuid,text,uuid,uuid,uuid,uuid,text),
 becomuna_auth.list_private_class_threads(uuid,text,uuid,integer,uuid),
 becomuna_auth.list_private_class_messages(uuid,text,uuid,uuid,integer,uuid) TO becomuna_app;

-- Acknowledge only messages returned to this recipient, not unseen future replies.
CREATE FUNCTION becomuna_auth.mark_private_class_message_read(
 p_session uuid,p_digest text,p_class uuid,p_thread uuid,p_message uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_message_actor(p_session,p_digest,p_class);
BEGIN
 PERFORM becomuna_auth.class_message_peer(p_session,p_digest,p_class,p_thread);
 IF NOT EXISTS(SELECT 1 FROM communication_messages m WHERE m.id=p_message
  AND m.thread_id=p_thread AND m.sender_id<>actor_id)
 THEN RAISE EXCEPTION 'message unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.record_internal_message_read(p_message,actor_id);
 RETURN p_message;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.mark_private_class_message_read(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.mark_private_class_message_read(uuid,text,uuid,uuid,uuid) TO becomuna_app;
