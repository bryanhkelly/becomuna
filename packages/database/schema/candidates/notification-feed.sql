-- Candidate for migration 0099-notification-feed (WS-COMMUNICATIONS).
-- 0098 is reserved for LiveKit realtime persistence (#212); this candidate is
-- registered as 0099 only after 0098 is on main, because the 0099 wrapper must
-- name the frozen 0098 ledger row. Not applied anywhere.
--
-- The personal notification feed reads newest first. The original
-- my_notifications orders by notification id; producers derive ids from
-- message ids and digests, so id order is not time order and a recent
-- notification could fall outside the first page. The cursor stays the last
-- notification id returned, and it must belong to the actor.
--
-- The unread count backs the product shell's notification link. Both
-- functions read only the actor's own rows; my_notifications is retained for
-- existing callers.
CREATE OR REPLACE FUNCTION becomuna_auth.my_notification_feed(
  p_limit integer,
  p_before uuid DEFAULT NULL,
  p_unread_only boolean DEFAULT false
) RETURNS TABLE (
  id uuid,
  kind text,
  state text,
  payload jsonb,
  created_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.actor();
  v_before_at timestamptz;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE = '42501';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'Invalid page size' USING ERRCODE = '22023';
  END IF;
  IF p_before IS NOT NULL THEN
    SELECT n.created_at INTO v_before_at
    FROM public.notifications AS n
    WHERE n.id = p_before AND n.person_id = v_actor;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invalid cursor' USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN QUERY
    SELECT n.id, n.kind, n.state, n.payload, n.created_at
    FROM public.notifications AS n
    WHERE n.person_id = v_actor
      AND (NOT COALESCE(p_unread_only, false) OR n.state = 'unread')
      AND (
        p_before IS NULL
        OR (n.created_at, n.id) < (v_before_at, p_before)
      )
    ORDER BY n.created_at DESC, n.id DESC
    LIMIT p_limit;
END;
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.my_unread_notification_count()
RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.actor();
  v_count integer;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE = '42501';
  END IF;
  SELECT count(*)::integer INTO v_count
  FROM public.notifications AS n
  WHERE n.person_id = v_actor AND n.state = 'unread';
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.my_notification_feed(integer, uuid, boolean)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_unread_notification_count()
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_notification_feed(integer, uuid, boolean)
  TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_unread_notification_count()
  TO becomuna_app;
