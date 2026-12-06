-- Unified read/acknowledgment surface for supported internal conversation kinds.
-- Owning domains keep authority over participants and permissions. No
-- campaign recipient, notification delivery, or external address can grant
-- access to a conversation.

CREATE FUNCTION becomuna_auth.internal_thread_access(
 p_session uuid,p_digest text,p_thread uuid
) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE t communication_threads%ROWTYPE; scoped_class uuid; scoped_operation uuid;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 IF nullif(current_setting('becomuna.workspace_organization_id',true),'') IS NULL
 THEN RAISE EXCEPTION 'communication workspace required' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO t FROM communication_threads WHERE id=p_thread;
 SELECT er.class_id,d.operation_id INTO scoped_class,scoped_operation
 FROM entity_refs er JOIN classes c ON c.id=er.class_id
 JOIN deployments d ON d.id=c.deployment_id WHERE er.id=t.scope_id;
 IF scoped_class IS NULL OR t.id IS NULL
 THEN RAISE EXCEPTION 'conversation unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_workspace_operation(scoped_operation);
 CASE t.thread_kind
 WHEN 'private' THEN
  PERFORM becomuna_auth.class_message_peer(p_session,p_digest,scoped_class,t.id);
  RETURN false;
 WHEN 'class_discussion' THEN
  RETURN becomuna_auth.class_discussion_context(p_session,p_digest,scoped_class,t.id);
 WHEN 'lesson_discussion' THEN
  RETURN becomuna_auth.class_discussion_context(p_session,p_digest,scoped_class,t.id);
 WHEN 'study_group' THEN
  RETURN becomuna_auth.study_group_access(p_session,p_digest,scoped_class,t.study_group_id,false,false);
 WHEN 'session_chat' THEN
  RETURN becomuna_auth.session_chat_access(p_session,p_digest,t.session_run_id,false);
 ELSE
  RAISE EXCEPTION 'conversation unavailable' USING ERRCODE='insufficient_privilege';
 END CASE;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.internal_thread_access(uuid,text,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.list_my_internal_threads(
 p_session uuid,p_digest text,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL,p_run uuid DEFAULT NULL
) RETURNS TABLE(thread_id uuid,subject text,thread_kind text,class_id uuid,lesson_id uuid,
 study_group_id uuid,session_run_id uuid,state text,last_message_at timestamptz,unread_count integer,
 can_post boolean,can_moderate boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 org_id uuid:=nullif(current_setting('becomuna.workspace_organization_id',true),'')::uuid;
 op_ids text:=coalesce(current_setting('becomuna.workspace_operation_ids',true),'');
 org_wide boolean:=coalesce(current_setting('becomuna.workspace_organization_wide',true),'false')='true';
 item record; staff boolean; returned integer:=0;
BEGIN
 IF org_id IS NULL THEN RAISE EXCEPTION 'communication workspace required' USING ERRCODE='insufficient_privilege'; END IF;
 -- Prefilter the selected workspace before invoking domain access checks.
 FOR item IN
  SELECT t.*,er.class_id AS scoped_class FROM communication_threads t
  JOIN entity_refs er ON er.id=t.scope_id JOIN classes c ON c.id=er.class_id
  JOIN deployments d ON d.id=c.deployment_id JOIN operations o ON o.id=d.operation_id
  WHERE o.operator_id=org_id AND o.status='active'
   AND (org_wide OR o.id::text=ANY(string_to_array(op_ids,',')))
   AND t.thread_kind IN ('private','class_discussion','lesson_discussion','study_group','session_chat')
   AND (p_run IS NULL OR t.session_run_id=p_run)
   AND (p_after IS NULL OR t.id>p_after)
   AND (t.thread_kind<>'private' OR EXISTS(
    SELECT 1 FROM communication_participants p WHERE p.thread_id=t.id AND p.person_id=actor_id
     AND p.valid_from<=now() AND p.revoked_at IS NULL))
  ORDER BY t.id
 LOOP
  BEGIN
   staff:=becomuna_auth.internal_thread_access(p_session,p_digest,item.id);
  EXCEPTION WHEN insufficient_privilege THEN CONTINUE;
  END;
  thread_id:=item.id;
  subject:=item.subject;
  thread_kind:=item.thread_kind;
  class_id:=item.scoped_class;
  lesson_id:=item.lesson_id;
  study_group_id:=item.study_group_id;
  session_run_id:=item.session_run_id;
  state:=item.state;
  SELECT max(m.sent_at),count(*) FILTER(WHERE m.sender_id<>actor_id AND m.hidden_at IS NULL
   AND NOT EXISTS(SELECT 1 FROM communication_read_states r WHERE r.message_id=m.id AND r.person_id=actor_id))::integer
  INTO last_message_at,unread_count FROM communication_messages m
  WHERE m.thread_id=item.id AND (staff OR m.hidden_at IS NULL);
  can_post:=item.state='open';
  IF can_post AND item.thread_kind='session_chat' THEN
   BEGIN
    PERFORM becomuna_auth.session_chat_access(p_session,p_digest,item.session_run_id,true);
   EXCEPTION WHEN insufficient_privilege OR check_violation THEN can_post:=false;
   END;
  END IF;
  can_moderate:=staff AND item.thread_kind<>'private';
  RETURN NEXT;
  returned:=returned+1;
  EXIT WHEN returned>=greatest(1,least(coalesce(p_limit,50),100));
 END LOOP;
END $$;

CREATE FUNCTION becomuna_auth.list_internal_thread_messages(
 p_session uuid,p_digest text,p_thread uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(message_id uuid,author_name text,is_own boolean,body text,sent_at timestamptz,
 hidden boolean,unread boolean,reply_to_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 staff boolean:=becomuna_auth.internal_thread_access(p_session,p_digest,p_thread);
BEGIN
 RETURN QUERY SELECT m.id,coalesce(profile.display_name,'Participant'),
  m.sender_id=actor_id,m.body,m.sent_at,m.hidden_at IS NOT NULL,
  m.sender_id<>actor_id AND m.hidden_at IS NULL AND NOT EXISTS(
   SELECT 1 FROM communication_read_states r WHERE r.message_id=m.id AND r.person_id=actor_id),
  CASE WHEN parent.hidden_at IS NULL OR staff THEN m.reply_to_id ELSE NULL END
 FROM communication_messages m
 JOIN communication_threads t ON t.id=m.thread_id JOIN entity_refs er ON er.id=t.scope_id
 JOIN classes c ON c.id=er.class_id JOIN deployments d ON d.id=c.deployment_id
 LEFT JOIN person_operation_profiles profile ON profile.person_id=m.sender_id AND profile.operation_id=d.operation_id
 LEFT JOIN communication_messages parent ON parent.id=m.reply_to_id AND parent.thread_id=m.thread_id
 WHERE m.thread_id=p_thread AND (staff OR m.hidden_at IS NULL)
  AND (p_after IS NULL OR m.id>p_after)
 ORDER BY m.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

CREATE FUNCTION becomuna_auth.mark_internal_message_read(
 p_session uuid,p_digest text,p_thread uuid,p_message uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
BEGIN
 PERFORM becomuna_auth.internal_thread_access(p_session,p_digest,p_thread);
 IF NOT EXISTS(SELECT 1 FROM communication_messages m WHERE m.id=p_message
  AND m.thread_id=p_thread AND m.sender_id<>actor_id AND m.hidden_at IS NULL)
 THEN RAISE EXCEPTION 'message unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.record_internal_message_read(p_message,actor_id);
 RETURN p_message;
END $$;

REVOKE ALL ON FUNCTION
 becomuna_auth.list_my_internal_threads(uuid,text,integer,uuid,uuid),
 becomuna_auth.list_internal_thread_messages(uuid,text,uuid,integer,uuid),
 becomuna_auth.mark_internal_message_read(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
 becomuna_auth.list_my_internal_threads(uuid,text,integer,uuid,uuid),
 becomuna_auth.list_internal_thread_messages(uuid,text,uuid,integer,uuid),
 becomuna_auth.mark_internal_message_read(uuid,text,uuid,uuid) TO becomuna_app;

-- Route generic writes through the owning domain's restricted command. The
-- conversation type and scope are read from persistence, never client input.
CREATE FUNCTION becomuna_auth.post_internal_thread_message(
 p_session uuid,p_digest text,p_thread uuid,p_message uuid,p_event uuid,p_body text,p_reply uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE t communication_threads%ROWTYPE; scoped_class uuid; prior communication_messages%ROWTYPE;
 result_id uuid;
BEGIN
 PERFORM becomuna_auth.internal_thread_access(p_session,p_digest,p_thread);
 SELECT * INTO t FROM communication_threads WHERE id=p_thread;
 -- Match the owning domain's lock order. Group commands serialize on the
 -- group; private and Class discussion commands serialize on their thread.
 IF t.thread_kind='study_group' THEN
  PERFORM 1 FROM study_groups WHERE id=t.study_group_id FOR UPDATE;
 ELSIF t.thread_kind='session_chat' THEN
  PERFORM 1 FROM session_delivery_runs WHERE id=t.session_run_id FOR UPDATE;
 END IF;
 SELECT * INTO t FROM communication_threads WHERE id=p_thread FOR UPDATE;
 PERFORM becomuna_auth.internal_thread_access(p_session,p_digest,p_thread);
 SELECT er.class_id INTO scoped_class FROM entity_refs er WHERE er.id=t.scope_id;
 SELECT * INTO prior FROM communication_messages m WHERE m.id=p_message;
 IF prior.id IS NOT NULL AND (prior.thread_id<>p_thread OR prior.reply_to_id IS DISTINCT FROM p_reply)
 THEN RAISE EXCEPTION 'message reply replay mismatch' USING ERRCODE='unique_violation'; END IF;
 IF prior.id IS NULL AND p_reply IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM communication_messages m WHERE m.id=p_reply AND m.thread_id=p_thread AND m.hidden_at IS NULL
 )
 THEN RAISE EXCEPTION 'reply target unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 CASE t.thread_kind
 WHEN 'private' THEN
  result_id:=becomuna_auth.reply_private_class_thread(p_session,p_digest,scoped_class,t.id,p_message,p_event,p_body);
 WHEN 'class_discussion','lesson_discussion' THEN
  result_id:=becomuna_auth.post_class_discussion(p_session,p_digest,scoped_class,t.id,p_message,p_event,p_body);
 WHEN 'study_group' THEN
  result_id:=becomuna_auth.create_study_group_post(p_session,p_digest,scoped_class,t.study_group_id,p_message,p_event,p_body);
 WHEN 'session_chat' THEN
  result_id:=becomuna_auth.post_session_chat_message(p_session,p_digest,t.id,p_message,p_event,p_body);
 ELSE
  RAISE EXCEPTION 'conversation unavailable' USING ERRCODE='insufficient_privilege';
 END CASE;
 IF prior.id IS NULL AND p_reply IS NOT NULL THEN
  UPDATE communication_messages SET reply_to_id=p_reply WHERE id=result_id AND thread_id=p_thread;
 END IF;
 RETURN result_id;
END $$;

CREATE FUNCTION becomuna_auth.hide_internal_thread_message(
 p_session uuid,p_digest text,p_thread uuid,p_message uuid,p_event uuid,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE t communication_threads%ROWTYPE; scoped_class uuid;
BEGIN
 IF NOT becomuna_auth.internal_thread_access(p_session,p_digest,p_thread)
 THEN RAISE EXCEPTION 'moderation unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO t FROM communication_threads WHERE id=p_thread;
 SELECT er.class_id INTO scoped_class FROM entity_refs er WHERE er.id=t.scope_id;
 CASE t.thread_kind
 WHEN 'class_discussion','lesson_discussion' THEN
  RETURN becomuna_auth.hide_class_discussion_message(p_session,p_digest,scoped_class,p_thread,p_message,p_event,p_reason);
 WHEN 'study_group' THEN
  RETURN becomuna_auth.hide_study_group_post(p_session,p_digest,scoped_class,t.study_group_id,p_message,p_event,p_reason);
 WHEN 'session_chat' THEN
  RETURN becomuna_auth.hide_session_chat_message(p_session,p_digest,t.id,p_message,p_event,p_reason);
 ELSE
  RAISE EXCEPTION 'moderation unavailable' USING ERRCODE='insufficient_privilege';
 END CASE;
END $$;

REVOKE ALL ON FUNCTION
 becomuna_auth.post_internal_thread_message(uuid,text,uuid,uuid,uuid,text,uuid),
 becomuna_auth.hide_internal_thread_message(uuid,text,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
 becomuna_auth.post_internal_thread_message(uuid,text,uuid,uuid,uuid,text,uuid),
 becomuna_auth.hide_internal_thread_message(uuid,text,uuid,uuid,uuid,text) TO becomuna_app;
