-- WS-07 integration candidate. WS-00 must incorporate into canonical support SQL
-- and allocate a forward migration; this file is not a migration runner input.
-- Conference lifecycle events are written in the originating transaction.
CREATE FUNCTION becomuna_auth.ws07_conference_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE event_type text; operation_ref uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'booked' THEN RETURN NEW; END IF;
    event_type := 'conference.booked';
  ELSE
    IF OLD.state <> 'booked' OR NEW.state <> 'cancelled' THEN RETURN NEW; END IF;
    event_type := 'conference.cancelled';
  END IF;
  SELECT er.id INTO operation_ref
  FROM public.conference_slots sl
  JOIN public.conference_series cs ON cs.id=sl.series_id
  JOIN public.entity_refs er ON er.operation_id=cs.operation_id
  WHERE sl.id=NEW.slot_id
  ORDER BY er.id LIMIT 1;
  IF operation_ref IS NULL THEN
    RAISE EXCEPTION 'conference operation scope missing' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO public.domain_events(id,scope_id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES (md5('ws07:' || event_type || ':' || NEW.id::text)::uuid,
    operation_ref,event_type,'conference_booking',NEW.id,clock_timestamp(),
    jsonb_build_object('recipientId',NEW.booker_id))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.ws07_conference_event() FROM PUBLIC;
CREATE TRIGGER ws07_conference_event
AFTER INSERT OR UPDATE OF state ON public.conference_bookings
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.ws07_conference_event();

-- Current authorization, not the historic payload, controls visibility.
CREATE FUNCTION becomuna_auth.ws07_booking_visible(p_booking uuid,p_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.conference_bookings b
    JOIN public.conference_slots sl ON sl.id=b.slot_id
    JOIN public.conference_series cs ON cs.id=sl.series_id
    WHERE b.id=p_booking AND b.booker_id=p_actor
      AND (b.learner_id=p_actor OR EXISTS (
        SELECT 1 FROM public.guardian_authorities ga
        WHERE ga.guardian_id=p_actor AND ga.dependent_id=b.learner_id
          AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now())
          AND ga.revoked_at IS NULL AND ga.scope @> '{"conference":true}'::jsonb))
      AND EXISTS (SELECT 1 FROM public.enrollments e
        JOIN public.deployments d ON d.id=e.deployment_id
        WHERE e.person_id=b.learner_id AND d.operation_id=cs.operation_id
          AND e.state='active' AND e.starts_at<=now()
          AND (e.ends_at IS NULL OR e.ends_at>now()))
  )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.ws07_booking_visible(uuid,uuid) FROM PUBLIC;

-- Process the authenticated recipient's bounded pending batch. No provider send
-- is performed or claimed. An email row represents intent only, or suppression.
CREATE FUNCTION becomuna_auth.ws07_process_conference_notifications(
  p_session uuid,p_digest text,p_limit integer
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; ev record; n_id uuid; processed integer:=0; eligible boolean;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 99 THEN
    RAISE EXCEPTION 'invalid batch size' USING ERRCODE='check_violation';
  END IF;
  FOR ev IN
    SELECT de.id,de.aggregate_id,de.event_kind
    FROM public.domain_events de
    JOIN public.conference_bookings b ON b.id=de.aggregate_id
    WHERE de.aggregate_type='conference_booking'
      AND de.event_kind IN ('conference.booked','conference.cancelled')
      AND de.published_at IS NULL AND b.booker_id=actor_id
    ORDER BY de.occurred_at,de.id LIMIT p_limit FOR UPDATE OF de SKIP LOCKED
  LOOP
    n_id:=md5('ws07:notification:' || ev.id::text)::uuid;
    eligible:=becomuna_auth.ws07_booking_visible(ev.aggregate_id,actor_id);
    IF eligible AND (ev.event_kind='conference.cancelled' OR EXISTS (
      SELECT 1 FROM public.conference_bookings b
      JOIN public.conference_slots sl ON sl.id=b.slot_id
      JOIN public.calendar_events ce ON ce.id=sl.event_id
      WHERE b.id=ev.aggregate_id AND b.state='booked'
        AND ce.state='scheduled' AND ce.starts_at>now()
    )) THEN
      INSERT INTO public.notifications(id,person_id,kind,payload,state)
      VALUES(n_id,actor_id,'reminder',
        jsonb_build_object('eventId',ev.id,'eventKind',ev.event_kind,'bookingId',ev.aggregate_id),
        'unread') ON CONFLICT(id) DO NOTHING;
      INSERT INTO public.notification_deliveries(id,notification_id,channel,state,attempted_at)
      VALUES(md5('ws07:email:' || n_id::text)::uuid,n_id,'email',
        CASE WHEN EXISTS (SELECT 1 FROM public.communication_preferences cp
          WHERE cp.person_id=actor_id AND cp.channel='email'
            AND cp.purpose='conference' AND cp.state='opted_in')
          THEN 'queued' ELSE 'suppressed' END,clock_timestamp())
      ON CONFLICT(id) DO NOTHING;
    END IF;
    IF ev.event_kind='conference.cancelled' OR NOT eligible THEN
      UPDATE public.notification_deliveries d SET state='suppressed'
      FROM public.notifications n
      WHERE d.notification_id=n.id AND n.person_id=actor_id AND d.state='queued'
        AND n.payload->>'bookingId'=ev.aggregate_id::text
        AND (NOT eligible OR n.payload->>'eventKind'='conference.booked');
      UPDATE public.notifications n SET state='archived'
      WHERE n.person_id=actor_id AND n.payload->>'bookingId'=ev.aggregate_id::text
        AND (NOT eligible OR n.payload->>'eventKind'='conference.booked');
    END IF;
    UPDATE public.domain_events SET published_at=clock_timestamp() WHERE id=ev.id;
    processed:=processed+1;
  END LOOP;
  RETURN processed;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.ws07_process_conference_notifications(uuid,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws07_process_conference_notifications(uuid,text,integer) TO becomuna_app;

CREATE FUNCTION becomuna_auth.ws07_my_conference_notifications(p_limit integer,p_after uuid)
RETURNS TABLE(id uuid,event_kind text,booking_id uuid,state text,created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT n.id,de.event_kind,de.aggregate_id,n.state,n.created_at
  FROM public.notifications n
  JOIN public.domain_events de ON n.id=md5('ws07:notification:' || de.id::text)::uuid
  WHERE n.person_id=becomuna_auth.actor()
    AND de.aggregate_type='conference_booking'
    AND de.event_kind IN ('conference.booked','conference.cancelled')
    AND n.state<>'archived'
    AND becomuna_auth.ws07_booking_visible(de.aggregate_id,becomuna_auth.actor())
    AND (de.event_kind='conference.cancelled' OR EXISTS (
      SELECT 1 FROM public.conference_bookings b WHERE b.id=de.aggregate_id AND b.state='booked'))
    AND (p_after IS NULL OR n.id>p_after)
  ORDER BY n.id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.ws07_my_conference_notifications(integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws07_my_conference_notifications(integer,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.ws07_read_conference_notification(p_session uuid,p_digest text,p_notification uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  UPDATE public.notifications n SET state='read'
  FROM public.domain_events de
  WHERE n.id=p_notification AND n.person_id=actor_id AND n.state IN ('unread','read')
    AND n.id=md5('ws07:notification:' || de.id::text)::uuid
    AND de.aggregate_type='conference_booking'
    AND de.event_kind IN ('conference.booked','conference.cancelled')
    AND becomuna_auth.ws07_booking_visible(de.aggregate_id,actor_id)
    AND (de.event_kind='conference.cancelled' OR EXISTS (
      SELECT 1 FROM public.conference_bookings b WHERE b.id=de.aggregate_id AND b.state='booked'));
  IF NOT FOUND THEN RAISE EXCEPTION 'notification not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  RETURN p_notification;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.ws07_read_conference_notification(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws07_read_conference_notification(uuid,text,uuid) TO becomuna_app;
