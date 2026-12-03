-- WS-07 source candidate for WS-00 review and migration allocation.
-- NOT an applied migration. Never execute this file against primary directly.
-- Uses existing canonical tables; no new queue or notification tables.
-- Narrow self-scoped commands, no direct runtime table grants.

CREATE OR REPLACE FUNCTION becomuna_auth.my_notifications(
  p_limit integer,
  p_after uuid DEFAULT NULL
) RETURNS TABLE (
  id uuid,
  person_id uuid,
  kind text,
  state text,
  payload jsonb,
  created_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE = '42501';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'Invalid page size' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    SELECT n.id, n.person_id, n.kind, n.state, n.payload, n.created_at
    FROM public.notifications AS n
    WHERE n.person_id = becomuna_auth.actor()
      AND (p_after IS NULL OR n.id > p_after)
    ORDER BY n.id
    LIMIT p_limit;
END;
$$;

-- Transactionally creates one feed intent for an existing, still-booked
-- conference. The booking's real booker is the only eligible recipient.
-- No email/SMS send or provider receipt is represented by this command.
CREATE OR REPLACE FUNCTION becomuna_auth.enqueue_conference_booking_notification(
  p_booking uuid,
  p_notification uuid
) RETURNS TABLE (notification_id uuid, notification_state text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_booker uuid;
  v_state text;
  v_existing public.notifications%ROWTYPE;
  v_payload jsonb;
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE = '42501';
  END IF;
  SELECT b.booker_id, b.state INTO v_booker, v_state
  FROM public.conference_bookings AS b WHERE b.id = p_booking;
  IF NOT FOUND OR v_booker IS DISTINCT FROM becomuna_auth.actor() THEN
    RAISE EXCEPTION 'Booking unavailable' USING ERRCODE = '42501';
  END IF;
  IF v_state <> 'booked' THEN
    RAISE EXCEPTION 'Booking is not active' USING ERRCODE = '23514';
  END IF;

  v_payload := jsonb_build_object(
    'source', 'conference_booking',
    'bookingId', p_booking::text
  );
  INSERT INTO public.notifications (id, person_id, kind, payload, state)
    VALUES (p_notification, v_booker, 'reminder', v_payload, 'unread')
    ON CONFLICT (id) DO NOTHING;

  SELECT * INTO v_existing FROM public.notifications WHERE id = p_notification;
  IF NOT FOUND
    OR v_existing.person_id IS DISTINCT FROM v_booker
    OR v_existing.kind IS DISTINCT FROM 'reminder'
    OR v_existing.payload IS DISTINCT FROM v_payload
  THEN
    RAISE EXCEPTION 'Notification replay conflict' USING ERRCODE = '23505';
  END IF;
  RETURN QUERY SELECT n.id, n.state FROM public.notifications n WHERE n.id = p_notification;
END;
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.mark_my_notification_read(
  p_notification uuid
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE = '42501';
  END IF;
  UPDATE public.notifications AS n
    SET state = 'read'
    WHERE n.id = p_notification
      AND n.person_id = becomuna_auth.actor()
      AND n.state IN ('read', 'unread');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Notification unavailable' USING ERRCODE = '42501';
  END IF;
  RETURN p_notification;
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.my_notifications(integer, uuid)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.enqueue_conference_booking_notification(uuid, uuid)
  FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.mark_my_notification_read(uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_notifications(integer, uuid)
  TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.enqueue_conference_booking_notification(uuid, uuid)
  TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.mark_my_notification_read(uuid)
  TO becomuna_app;
