-- WS-COMMUNICATIONS notification quiet hours (migration
-- 0126-notification-quiet-hours). Applied after 0123-learning-workspace-reads.
-- A person may set one daily quiet period in their own time zone. While it
-- lasts, notification email waits; it is sent when the period ends. Security
-- and emergency email is never held (notification channel standard). In-app
-- notifications are never held. Push will follow the same rule.

CREATE TABLE public.notification_quiet_hours (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  person_id uuid NOT NULL UNIQUE REFERENCES public.persons(id),
  starts_at time NOT NULL,
  ends_at time NOT NULL,
  time_zone text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_quiet_hours_span_check CHECK (starts_at <> ends_at)
);
REVOKE ALL ON public.notification_quiet_hours FROM PUBLIC, becomuna_app;

-- Whether a person's quiet period covers a moment. A period whose start is
-- after its end runs overnight.
CREATE FUNCTION becomuna_auth.in_quiet_hours(p_person uuid,p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT COALESCE((
    SELECT CASE WHEN q.starts_at<q.ends_at
      THEN (p_at AT TIME ZONE q.time_zone)::time>=q.starts_at
        AND (p_at AT TIME ZONE q.time_zone)::time<q.ends_at
      ELSE (p_at AT TIME ZONE q.time_zone)::time>=q.starts_at
        OR (p_at AT TIME ZONE q.time_zone)::time<q.ends_at
    END
    FROM public.notification_quiet_hours q WHERE q.person_id=p_person),false)
$$;

CREATE FUNCTION becomuna_auth.my_notification_quiet_hours()
RETURNS TABLE(starts_at text,ends_at text,time_zone text,updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT to_char(q.starts_at,'HH24:MI'),to_char(q.ends_at,'HH24:MI'),q.time_zone,q.updated_at
  FROM public.notification_quiet_hours q
  WHERE q.person_id=becomuna_auth.actor()
$$;

CREATE FUNCTION becomuna_auth.set_my_notification_quiet_hours(
  p_starts time,p_ends time,p_time_zone text
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_actor uuid:=becomuna_auth.actor(); v_id uuid;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE='42501';
  END IF;
  IF p_starts IS NULL OR p_ends IS NULL OR p_starts=p_ends
     OR p_time_zone IS NULL OR NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name=p_time_zone) THEN
    RAISE EXCEPTION 'Invalid quiet hours' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.notification_quiet_hours(id,person_id,starts_at,ends_at,time_zone)
  VALUES(gen_random_uuid(),v_actor,date_trunc('minute',p_starts)::time,
    date_trunc('minute',p_ends)::time,p_time_zone)
  ON CONFLICT (person_id) DO UPDATE SET starts_at=EXCLUDED.starts_at,
    ends_at=EXCLUDED.ends_at,time_zone=EXCLUDED.time_zone,updated_at=now()
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE FUNCTION becomuna_auth.clear_my_notification_quiet_hours()
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_actor uuid:=becomuna_auth.actor();
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE='42501';
  END IF;
  DELETE FROM public.notification_quiet_hours WHERE person_id=v_actor;
  RETURN true;
END $$;

-- The 0122 claim, also holding email during the person's quiet hours.
CREATE OR REPLACE FUNCTION becomuna_auth.claim_notification_delivery(p_claim uuid,p_provider text)
RETURNS TABLE(delivery_id uuid,claim_id uuid,expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_delivery uuid; v_expires timestamptz;
BEGIN
  IF p_claim IS NULL OR p_provider IS NULL OR p_provider !~ '^[a-z][a-z0-9_-]{0,63}$' THEN
    RAISE EXCEPTION 'Invalid dispatch claim' USING ERRCODE='22023';
  END IF;
  SELECT d.id INTO v_delivery FROM public.notification_deliveries d
  WHERE d.state='queued' AND d.channel='email'
    AND NOT EXISTS (
      SELECT 1 FROM public.domain_events e WHERE e.aggregate_type='notification_delivery'
      AND e.aggregate_id=d.id AND (
        (e.event_kind='notification.delivery.claimed' AND (e.payload->>'expiresAt')::timestamptz>now())
        OR (e.event_kind='notification.delivery.outcome_recorded' AND (e.payload->>'retryAfter')::timestamptz>now())
        OR (e.event_kind='notification.delivery.attempt_started' AND e.payload->>'provider'<>p_provider)
      )
    )
    -- Quiet hours hold email for every class except security and emergency.
    AND NOT EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.id=d.notification_id
        AND COALESCE(becomuna_auth.notification_class(n.kind,n.payload),'activity')
          NOT IN ('security','emergency')
        AND becomuna_auth.in_quiet_hours(n.person_id,now())
    )
    -- Activity email waits ten minutes so reading it in the app first skips it.
    AND NOT EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.id=d.notification_id AND d.created_at>now()-interval '10 minutes'
        AND becomuna_auth.notification_class(n.kind,n.payload)='activity'
    )
  ORDER BY d.created_at,d.id LIMIT 1 FOR UPDATE OF d SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  v_expires:=now()+interval '2 minutes';
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(p_claim,'notification.delivery.claimed','notification_delivery',v_delivery,now(),
    jsonb_build_object('provider',p_provider,'expiresAt',v_expires));
  RETURN QUERY SELECT v_delivery,p_claim,v_expires;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.in_quiet_hours(uuid,timestamptz),
  becomuna_auth.my_notification_quiet_hours(),
  becomuna_auth.set_my_notification_quiet_hours(time,time,text),
  becomuna_auth.clear_my_notification_quiet_hours()
FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_notification_quiet_hours(),
  becomuna_auth.set_my_notification_quiet_hours(time,time,text),
  becomuna_auth.clear_my_notification_quiet_hours()
TO becomuna_app;
