-- Candidate only. No migration slot or runtime route is registered.
-- Keep one canonical authorization and visibility policy for UUID-order
-- history (existing consumers) and chronological history (new consumers).
-- The recent cursor is an explicit (sent_at, id) pair; it remains usable if
-- the anchor is subsequently hidden, and cannot probe another thread's row.
CREATE FUNCTION becomuna_auth.list_internal_thread_message_page(
  p_session uuid, p_digest text, p_thread uuid, p_limit integer,
  p_after uuid, p_before_sent_at timestamptz, p_recent boolean
) RETURNS TABLE(message_id uuid, author_name text, is_own boolean, body text,
  sent_at timestamptz, hidden boolean, unread boolean, reply_to_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  staff boolean := becomuna_auth.internal_thread_access(p_session,p_digest,p_thread);
  fetch_limit integer := greatest(1,least(coalesce(p_limit,50),CASE WHEN p_recent THEN 101 ELSE 100 END));
BEGIN
  IF p_recent IS NULL
    OR (p_recent AND ((p_after IS NULL) <> (p_before_sent_at IS NULL)))
    OR (NOT p_recent AND p_before_sent_at IS NOT NULL) THEN
    RAISE EXCEPTION 'invalid message history cursor' USING ERRCODE='check_violation';
  END IF;

  -- Limit before enrichment; separate index-shaped branches avoid sorting
  -- an entire thread just to select one recent page. The existing
  -- ix_communication_messages_thread_time(thread_id,sent_at,id) supports
  -- both recent scans, including the timestamp/UUID tie-breaker.
  RETURN QUERY WITH selected AS MATERIALIZED (
    (SELECT m.* FROM communication_messages m
     WHERE p_recent AND p_after IS NULL AND m.thread_id=p_thread
       AND (staff OR m.hidden_at IS NULL)
     ORDER BY m.sent_at DESC,m.id DESC LIMIT fetch_limit)
    UNION ALL
    (SELECT m.* FROM communication_messages m
     WHERE p_recent AND p_after IS NOT NULL AND m.thread_id=p_thread
       AND (staff OR m.hidden_at IS NULL)
       AND (m.sent_at,m.id)<(p_before_sent_at,p_after)
     ORDER BY m.sent_at DESC,m.id DESC LIMIT fetch_limit)
    UNION ALL
    (SELECT m.* FROM communication_messages m
     WHERE NOT p_recent AND m.thread_id=p_thread AND (staff OR m.hidden_at IS NULL)
       AND (p_after IS NULL OR m.id>p_after)
     ORDER BY m.id LIMIT fetch_limit)
  )
  SELECT m.id,CASE WHEN c.id IS NULL THEN becomuna_auth.private_message_name(er.organization_id,m.sender_id)
      ELSE coalesce(profile.display_name,'Participant') END,
    m.sender_id=actor_id,m.body,m.sent_at,m.hidden_at IS NOT NULL,
    m.sender_id<>actor_id AND m.hidden_at IS NULL AND NOT EXISTS(
      SELECT 1 FROM communication_read_states r WHERE r.message_id=m.id AND r.person_id=actor_id),
    CASE WHEN parent.hidden_at IS NULL OR staff THEN m.reply_to_id ELSE NULL END
  FROM selected m
  JOIN communication_threads t ON t.id=m.thread_id JOIN entity_refs er ON er.id=t.scope_id
  LEFT JOIN classes c ON c.id=er.class_id LEFT JOIN deployments d ON d.id=c.deployment_id
  LEFT JOIN person_operation_profiles profile ON profile.person_id=m.sender_id AND profile.operation_id=d.operation_id
  LEFT JOIN communication_messages parent ON parent.id=m.reply_to_id AND parent.thread_id=m.thread_id
  ORDER BY CASE WHEN p_recent THEN m.sent_at END DESC,
    CASE WHEN p_recent THEN m.id END DESC, CASE WHEN NOT p_recent THEN m.id END;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.list_internal_thread_message_page(uuid,text,uuid,integer,uuid,timestamptz,boolean)
  FROM PUBLIC, becomuna_app;

-- Retain the existing function signature, access, output and UUID cursor
-- semantics. Existing individual and guardian/discussion reads are not
-- silently switched to a different cursor order.
CREATE OR REPLACE FUNCTION becomuna_auth.list_internal_thread_messages(
  p_session uuid,p_digest text,p_thread uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(message_id uuid,author_name text,is_own boolean,body text,sent_at timestamptz,
  hidden boolean,unread boolean,reply_to_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT l.* FROM becomuna_auth.list_internal_thread_message_page(
    p_session,p_digest,p_thread,p_limit,p_after,NULL,false) l
  ORDER BY l.message_id
$$;

-- A bounded, newest-first history page for an explicit recent-order API
-- query. Keep the existing history projection and author fallback semantics.
CREATE FUNCTION becomuna_auth.list_recent_message_history(
  p_session uuid,p_digest text,p_thread uuid,p_limit integer,
  p_before_sent_at timestamptz,p_before_id uuid
) RETURNS TABLE(message_id uuid,author_name text,is_own boolean,body text,sent_at timestamptz,
  hidden boolean,unread boolean,reply_to_id uuid,author_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT l.message_id,CASE WHEN l.author_name='Participant'
      THEN becomuna_auth.thread_person_name(p_thread,m.sender_id) ELSE l.author_name END,
    l.is_own,l.body,l.sent_at,l.hidden,l.unread,l.reply_to_id,m.sender_id
  FROM becomuna_auth.list_internal_thread_message_page(
    p_session,p_digest,p_thread,p_limit,p_before_id,p_before_sent_at,true) l
  JOIN communication_messages m ON m.id=l.message_id
  ORDER BY l.sent_at DESC,l.message_id DESC
$$;
REVOKE ALL ON FUNCTION becomuna_auth.list_recent_message_history(uuid,text,uuid,integer,timestamptz,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_recent_message_history(uuid,text,uuid,integer,timestamptz,uuid) TO becomuna_app;
