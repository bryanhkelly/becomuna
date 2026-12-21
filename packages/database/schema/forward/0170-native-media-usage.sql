-- 0170-native-media-usage (WS-REALTIME).
-- How much Becomuna-hosted video an organization uses, and a monthly cap.
-- Usage is participant time in the organization's native rooms (Class
-- Sessions and organization events alike), measured from authenticated
-- provider observations: each join until the participant's next leave or
-- aborted connection, or until now while they are still connected. Months
-- are UTC calendar months.
--
-- An organization manager sets or clears a monthly cap in participant
-- minutes. Reads report the usage state: no cap, within it, a warning from
-- 80%, or reached. A reached cap refuses new joins: the API checks the
-- connection it has just authorized, in the same transaction, before it
-- issues a credential, so a refused join leaves nothing behind. People
-- already connected are not disconnected.
--
-- Only adds, so it may be applied before the API release that uses it.

CREATE TABLE public.native_media_usage_caps (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id),
  monthly_participant_minutes integer NOT NULL
    CHECK (monthly_participant_minutes BETWEEN 1 AND 100000000),
  updated_by uuid NOT NULL REFERENCES public.persons(id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1)
);
COMMENT ON TABLE public.native_media_usage_caps IS
  'An organization''s monthly limit on Becomuna-hosted video participant minutes; absent means no limit.';
REVOKE ALL ON TABLE public.native_media_usage_caps FROM PUBLIC,becomuna_app;

-- Participant seconds in the organization's native rooms between p_from
-- and p_to, counted up to p_now. Each join opens a span that the
-- connection's next leave, aborted connection or join closes; a span still
-- open runs to p_now.
CREATE FUNCTION becomuna_auth.native_media_usage_seconds(
  p_owner uuid,p_from timestamptz,p_to timestamptz,p_now timestamptz
) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH observations AS (
    SELECT o.event_kind,o.occurred_at,
      lead(o.occurred_at) OVER w AS next_at,
      lead(o.event_kind) OVER w AS next_kind
      FROM public.native_meeting_room_instances mr
      JOIN public.native_media_observations o ON o.room_instance_id=mr.id
     WHERE mr.owner_id=p_owner AND o.connection_id IS NOT NULL
       AND mr.created_at<p_to
    WINDOW w AS (PARTITION BY o.connection_id ORDER BY o.occurred_at,o.id)
  ), spans AS (
    SELECT occurred_at AS started_at,
      CASE WHEN next_kind IN ('participant_left','participant_connection_aborted')
        THEN next_at
        WHEN next_kind='participant_joined' THEN next_at
        ELSE p_now END AS ended_at
      FROM observations WHERE event_kind='participant_joined'
  )
  SELECT COALESCE(sum(GREATEST(0,
      extract(epoch FROM LEAST(ended_at,p_to,p_now)-GREATEST(started_at,p_from))
    ))::bigint,0)
    FROM spans
   WHERE started_at<p_to AND ended_at>p_from;
$$;

CREATE FUNCTION becomuna_auth.native_media_usage_period(
  p_owner uuid,p_now timestamptz
) RETURNS TABLE(period_start timestamptz,period_end timestamptz,used_minutes integer,
  cap_minutes integer,state text,revision integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH period AS (
    SELECT date_trunc('month',p_now AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS starts
  ), usage AS (
    SELECT p.starts,(p.starts AT TIME ZONE 'UTC'+interval '1 month') AT TIME ZONE 'UTC' AS ends
      FROM period p
  ), measured AS (
    SELECT u.starts,u.ends,
      (becomuna_auth.native_media_usage_seconds(p_owner,u.starts,u.ends,p_now)/60)::integer AS used
      FROM usage u
  )
  SELECT m.starts,m.ends,m.used,c.monthly_participant_minutes,
    CASE WHEN c.organization_id IS NULL THEN 'none'
      WHEN m.used>=c.monthly_participant_minutes THEN 'reached'
      WHEN m.used*5>=c.monthly_participant_minutes*4 THEN 'warning'
      ELSE 'within' END,
    COALESCE(c.revision,0)
    FROM measured m
    LEFT JOIN public.native_media_usage_caps c ON c.organization_id=p_owner;
$$;

-- An organization manager reads this month's usage and cap.
CREATE FUNCTION becomuna_auth.read_native_media_usage(
  p_session uuid,p_digest text,p_owner uuid
) RETURNS TABLE(period_start timestamptz,period_end timestamptz,used_minutes integer,
  cap_minutes integer,state text,revision integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  IF NOT becomuna_auth.actor_has_organization_permission(p_owner,'manage_organization') THEN
    RAISE EXCEPTION 'Native media unavailable' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT * FROM becomuna_auth.native_media_usage_period(p_owner,clock_timestamp());
END $$;

-- An organization manager sets the monthly cap, or clears it with NULL.
-- p_revision is the revision the manager read (0 when there was no cap).
CREATE FUNCTION becomuna_auth.set_native_media_usage_cap(
  p_session uuid,p_digest text,p_owner uuid,p_minutes integer,p_revision integer
) RETURNS TABLE(period_start timestamptz,period_end timestamptz,used_minutes integer,
  cap_minutes integer,state text,revision integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_now timestamptz := clock_timestamp();
  v_before public.native_media_usage_caps%ROWTYPE;
BEGIN
  IF NOT becomuna_auth.actor_has_organization_permission(p_owner,'manage_organization') THEN
    RAISE EXCEPTION 'Native media unavailable' USING ERRCODE='42501';
  END IF;
  IF (p_minutes IS NOT NULL AND p_minutes NOT BETWEEN 1 AND 100000000)
     OR p_revision IS NULL OR p_revision<0 THEN
    RAISE EXCEPTION 'Invalid usage cap' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('native-media-usage-cap:'||p_owner::text,0));
  SELECT * INTO v_before FROM public.native_media_usage_caps c WHERE c.organization_id=p_owner;
  IF COALESCE(v_before.revision,0)<>p_revision THEN
    RAISE EXCEPTION 'revision conflict' USING ERRCODE='40001';
  END IF;
  IF p_minutes IS NULL THEN
    DELETE FROM public.native_media_usage_caps c WHERE c.organization_id=p_owner;
  ELSIF v_before.organization_id IS NULL THEN
    INSERT INTO public.native_media_usage_caps(organization_id,monthly_participant_minutes,updated_by,updated_at)
      VALUES(p_owner,p_minutes,v_actor,v_now);
  ELSIF v_before.monthly_participant_minutes<>p_minutes THEN
    UPDATE public.native_media_usage_caps c
       SET monthly_participant_minutes=p_minutes,updated_by=v_actor,updated_at=v_now,revision=c.revision+1
     WHERE c.organization_id=p_owner;
  END IF;
  IF v_before.monthly_participant_minutes IS DISTINCT FROM p_minutes THEN
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
      VALUES(gen_random_uuid(),v_actor,p_session,'meeting.native.usage_cap.configured','organization',
        p_owner,v_now,jsonb_build_object('monthlyParticipantMinutes',p_minutes,
          'previousMonthlyParticipantMinutes',v_before.monthly_participant_minutes));
  END IF;
  RETURN QUERY SELECT * FROM becomuna_auth.native_media_usage_period(p_owner,v_now);
END $$;

-- The API calls this for a connection it has just authorized for the
-- caller, before issuing a credential. A reached cap refuses the join; the
-- caller's transaction then rolls the connection back.
CREATE FUNCTION becomuna_auth.require_native_media_usage_available(
  p_session uuid,p_digest text,p_connection uuid
) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_owner uuid;
  v_state text;
BEGIN
  SELECT mr.owner_id INTO v_owner
    FROM public.native_meeting_connections mc
    JOIN public.native_meeting_room_instances mr ON mr.id=mc.room_instance_id
   WHERE mc.id=p_connection AND mc.actor_person_id=v_actor
     AND mc.auth_session_id=p_session AND mc.revoked_at IS NULL;
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'Native media unavailable' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.native_media_usage_caps c WHERE c.organization_id=v_owner) THEN
    RETURN;
  END IF;
  SELECT u.state INTO v_state FROM becomuna_auth.native_media_usage_period(v_owner,clock_timestamp()) u;
  IF v_state='reached' THEN
    RAISE EXCEPTION 'native media usage limit reached' USING ERRCODE='P0001';
  END IF;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.native_media_usage_seconds(uuid,timestamptz,timestamptz,timestamptz),
  becomuna_auth.native_media_usage_period(uuid,timestamptz)
  FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.read_native_media_usage(uuid,text,uuid),
  becomuna_auth.set_native_media_usage_cap(uuid,text,uuid,integer,integer),
  becomuna_auth.require_native_media_usage_available(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_native_media_usage(uuid,text,uuid),
  becomuna_auth.set_native_media_usage_cap(uuid,text,uuid,integer,integer),
  becomuna_auth.require_native_media_usage_available(uuid,text,uuid) TO becomuna_app;
