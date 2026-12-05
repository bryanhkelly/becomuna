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
 ELSE
  RAISE EXCEPTION 'conversation unavailable' USING ERRCODE='insufficient_privilege';
 END CASE;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.internal_thread_access(uuid,text,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.list_my_internal_threads(
 p_session uuid,p_digest text,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(thread_id uuid,subject text,thread_kind text,class_id uuid,lesson_id uuid,
 study_group_id uuid,state text,last_message_at timestamptz,unread_count integer,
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
   AND t.thread_kind IN ('private','class_discussion','lesson_discussion','study_group')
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
  state:=item.state;
  SELECT max(m.sent_at),count(*) FILTER(WHERE m.sender_id<>actor_id AND m.hidden_at IS NULL
   AND NOT EXISTS(SELECT 1 FROM communication_read_states r WHERE r.message_id=m.id AND r.person_id=actor_id))::integer
  INTO last_message_at,unread_count FROM communication_messages m
  WHERE m.thread_id=item.id AND (staff OR m.hidden_at IS NULL);
  can_post:=item.state='open';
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
 becomuna_auth.list_my_internal_threads(uuid,text,integer,uuid),
 becomuna_auth.list_internal_thread_messages(uuid,text,uuid,integer,uuid),
 becomuna_auth.mark_internal_message_read(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
 becomuna_auth.list_my_internal_threads(uuid,text,integer,uuid),
 becomuna_auth.list_internal_thread_messages(uuid,text,uuid,integer,uuid),
 becomuna_auth.mark_internal_message_read(uuid,text,uuid,uuid) TO becomuna_app;
