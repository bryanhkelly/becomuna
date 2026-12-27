-- 0197-calendar-guests (WS-CALENDAR, product-owner directed, December 27:
-- "Build simpler version").
--
-- An organizer invites anyone by email address to an organization event or a
-- personal appointment, whatever the event's visibility.
--
-- 1. An address that is the verified email of one person the organizer could
--    already invite by name invites that person. Any other address becomes a
--    guest of that one event. A guest is not a person, a prospect or a member:
--    guests never appear in People, recruitment lists or campaigns.
-- 2. Guests are told by email when they are invited, when the title, times or
--    state change, and when they are removed. A draft tells nobody until it is
--    published. Email goes through the same lease, attempt, outcome and
--    receipt contract as notification email.
-- 3. The token in the email is the guest's only authority. It shows that event
--    and records that guest's answer. It never lists other guests and gives no
--    access to hosted video.
-- 4. A guest can stop all invitation email to their address.

CREATE TABLE public.calendar_guests (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  event_id uuid NOT NULL REFERENCES public.calendar_events(id),
  email text NOT NULL,
  access_token uuid NOT NULL UNIQUE,
  invited_by uuid NOT NULL REFERENCES public.persons(id),
  invited_at timestamptz NOT NULL,
  response_state text NOT NULL DEFAULT 'invited',
  responded_at timestamptz,
  removed_at timestamptz,
  UNIQUE (event_id, email),
  CONSTRAINT calendar_guests_email_check CHECK (email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 254),
  CONSTRAINT calendar_guests_response_allowed CHECK (response_state IN ('invited', 'accepted', 'declined', 'tentative')),
  CONSTRAINT calendar_guests_response_timestamp CHECK ((response_state = 'invited') = (responded_at IS NULL))
);
CREATE INDEX calendar_guests_inviter ON public.calendar_guests (invited_by, invited_at);
REVOKE ALL ON public.calendar_guests FROM PUBLIC, becomuna_app;

-- One email to one guest. content is fixed by the first attempt, so a retry
-- under the same idempotency key sends the same message.
CREATE TABLE public.calendar_guest_deliveries (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  guest_id uuid NOT NULL REFERENCES public.calendar_guests(id),
  kind text NOT NULL,
  sequence integer NOT NULL,
  state text NOT NULL,
  content jsonb,
  provider_ref text,
  attempted_at timestamptz,
  UNIQUE (guest_id, sequence),
  CONSTRAINT calendar_guest_deliveries_kind_allowed CHECK (kind IN ('invitation', 'update', 'cancellation', 'removal')),
  CONSTRAINT calendar_guest_deliveries_state_allowed CHECK (state IN ('queued', 'unconfirmed', 'accepted', 'sent', 'delivered', 'failed', 'suppressed', 'bounced', 'complained'))
);
CREATE INDEX calendar_guest_deliveries_queue ON public.calendar_guest_deliveries (created_at, id) WHERE state = 'queued';
REVOKE ALL ON public.calendar_guest_deliveries FROM PUBLIC, becomuna_app;

CREATE TABLE public.calendar_guest_email_blocks (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  email text NOT NULL UNIQUE,
  CONSTRAINT calendar_guest_email_blocks_email_check CHECK (email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 254)
);
REVOKE ALL ON public.calendar_guest_email_blocks FROM PUBLIC, becomuna_app;

CREATE INDEX IF NOT EXISTS calendar_guest_delivery_event_lookup
  ON public.domain_events(aggregate_id, event_kind, occurred_at)
  WHERE aggregate_type = 'calendar_guest_delivery';

-- ---------------------------------------------------------------------------
-- Sending decisions
-- ---------------------------------------------------------------------------

-- False for an address that asked for no invitations, bounced or complained.
CREATE FUNCTION becomuna_auth.calendar_guest_reachable(p_email text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT p_email NOT LIKE '%.demo'
    AND NOT EXISTS (SELECT 1 FROM public.calendar_guest_email_blocks b WHERE b.email = p_email)
    AND NOT EXISTS (
      SELECT 1 FROM public.contact_suppressions s
      WHERE s.channel = 'email' AND s.reason <> 'unsubscribed'
        AND lower(btrim(s.address)) = p_email)
    AND NOT EXISTS (
      SELECT 1 FROM public.calendar_guests g
      JOIN public.calendar_guest_deliveries d ON d.guest_id = g.id
      WHERE g.email = p_email AND d.state IN ('bounced', 'complained'))
$$;

-- Queues one email for one guest. An email that has not been attempted reads
-- the event when it is sent, so a later change needs no second message, and a
-- cancellation or removal before anything was sent sends nothing.
CREATE FUNCTION becomuna_auth.queue_calendar_guest_email(p_guest uuid, p_kind text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_sequence integer; v_told boolean;
BEGIN
  PERFORM 1 FROM calendar_guests g WHERE g.id = p_guest FOR UPDATE;
  IF p_kind IN ('invitation', 'update') AND EXISTS (
    SELECT 1 FROM calendar_guest_deliveries d
    WHERE d.guest_id = p_guest AND d.state = 'queued' AND d.content IS NULL
      AND d.kind IN ('invitation', 'update')) THEN
    RETURN;
  END IF;
  -- Anything still waiting is replaced by this message.
  UPDATE calendar_guest_deliveries d SET state = 'suppressed'
  WHERE d.guest_id = p_guest AND d.state = 'queued';
  SELECT coalesce(max(d.sequence) + 1, 0), coalesce(bool_or(d.content IS NOT NULL), false)
    INTO v_sequence, v_told
  FROM calendar_guest_deliveries d WHERE d.guest_id = p_guest;
  IF p_kind IN ('cancellation', 'removal') AND NOT v_told THEN RETURN; END IF;
  INSERT INTO calendar_guest_deliveries(id, guest_id, kind, sequence, state)
  VALUES (gen_random_uuid(), p_guest,
    CASE WHEN p_kind = 'update' AND NOT v_told THEN 'invitation' ELSE p_kind END,
    v_sequence, 'queued');
END $$;

-- True when guests of the event are told about it: an appointment always, an
-- organization event once it is published.
CREATE FUNCTION becomuna_auth.calendar_guests_informed(p_calendar_event uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM calendar_events e JOIN calendars c ON c.id = e.calendar_id
    WHERE e.id = p_calendar_event AND (c.owner_person_id IS NOT NULL OR EXISTS (
      SELECT 1 FROM interest_events i
      WHERE i.event_id = e.id AND i.publication_state = 'published')))
$$;

-- Every command that retitles, moves or cancels an event, series edits
-- included, updates calendar_events, so guests are told from here. New times
-- ask the guest again, as they do for the invitees of an appointment.
CREATE FUNCTION becomuna_auth.notify_calendar_guests_of_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_guest uuid; v_moved boolean;
BEGIN
  IF NEW.ends_at <= clock_timestamp() OR OLD.state <> 'scheduled'
    OR NOT EXISTS (SELECT 1 FROM calendar_guests g WHERE g.event_id = NEW.id AND g.removed_at IS NULL)
    OR NOT becomuna_auth.calendar_guests_informed(NEW.id) THEN
    RETURN NEW;
  END IF;
  v_moved := NEW.starts_at <> OLD.starts_at OR NEW.ends_at <> OLD.ends_at;
  IF NEW.state = 'scheduled' AND NOT v_moved AND NEW.title = OLD.title THEN RETURN NEW; END IF;
  IF NEW.state NOT IN ('scheduled', 'cancelled') THEN RETURN NEW; END IF;
  FOR v_guest IN
    SELECT g.id FROM calendar_guests g
    WHERE g.event_id = NEW.id AND g.removed_at IS NULL ORDER BY g.id
  LOOP
    PERFORM becomuna_auth.queue_calendar_guest_email(v_guest,
      CASE WHEN NEW.state = 'cancelled' THEN 'cancellation' ELSE 'update' END);
  END LOOP;
  IF v_moved AND NEW.state = 'scheduled' THEN
    UPDATE calendar_guests g SET response_state = 'invited', responded_at = NULL
    WHERE g.event_id = NEW.id AND g.removed_at IS NULL AND g.response_state <> 'invited';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_calendar_guests_of_change
AFTER UPDATE OF title, starts_at, ends_at, state ON public.calendar_events
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_calendar_guests_of_change();

CREATE FUNCTION becomuna_auth.notify_calendar_guests_of_publication()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_guest uuid;
BEGIN
  IF NEW.publication_state = 'published' AND OLD.publication_state <> 'published' THEN
    FOR v_guest IN
      SELECT g.id FROM calendar_guests g
      JOIN calendar_events e ON e.id = g.event_id
      WHERE g.event_id = NEW.event_id AND g.removed_at IS NULL
        AND e.state = 'scheduled' AND e.ends_at > clock_timestamp() ORDER BY g.id
    LOOP
      PERFORM becomuna_auth.queue_calendar_guest_email(v_guest, 'invitation');
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_calendar_guests_of_publication
AFTER UPDATE OF publication_state ON public.interest_events
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_calendar_guests_of_publication();

-- ---------------------------------------------------------------------------
-- Organizer reads and commands
-- ---------------------------------------------------------------------------

-- The calendar event behind an id the actor organizes: their own appointment,
-- or an organization event they are authorized for. Null for anyone else.
CREATE FUNCTION becomuna_auth.calendar_guest_event(p_event uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_event uuid; ev becomuna_auth.organization_event;
BEGIN
  IF becomuna_auth.actor() IS NULL THEN RETURN NULL; END IF;
  SELECT e.id INTO v_event FROM calendar_events e JOIN calendars c ON c.id = e.calendar_id
  WHERE e.id = p_event AND c.owner_person_id = becomuna_auth.actor();
  IF FOUND THEN RETURN v_event; END IF;
  SELECT * INTO ev FROM becomuna_auth.organization_event_record(p_event);
  IF ev.event_id IS NULL THEN RETURN NULL; END IF;
  PERFORM becomuna_auth.require_workspace_operation(ev.operation_id);
  IF becomuna_auth.organization_event_authorized(ev.operation_id) IS NOT TRUE THEN
    RETURN NULL;
  END IF;
  RETURN ev.calendar_event_id;
END $$;

-- email_state is what the organizer can act on: nothing sent yet, on its way,
-- sent, or not delivered.
CREATE FUNCTION becomuna_auth.calendar_event_guests(p_event uuid)
RETURNS TABLE(guest_id uuid, email text, response_state text, responded_at timestamptz, email_state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT g.id, g.email, g.response_state, g.responded_at,
    CASE
      -- An address that refuses this email will not get the next one.
      WHEN (last_email.id IS NULL OR last_email.state = 'queued')
        AND NOT becomuna_auth.calendar_guest_reachable(g.email) THEN 'not_delivered'
      WHEN last_email.id IS NULL THEN 'waiting'
      WHEN last_email.state = 'queued' THEN 'queued'
      WHEN last_email.state IN ('unconfirmed', 'accepted', 'sent', 'delivered') THEN 'sent'
      ELSE 'not_delivered'
    END
  FROM calendar_guests g
  LEFT JOIN LATERAL (
    SELECT d.id, d.state FROM calendar_guest_deliveries d
    WHERE d.guest_id = g.id ORDER BY d.sequence DESC LIMIT 1
  ) last_email ON true
  WHERE g.event_id = becomuna_auth.calendar_guest_event(p_event) AND g.removed_at IS NULL
  ORDER BY g.email
$$;

-- Invites an email address. Returns the person invited when the address
-- belongs to someone the organizer could invite by name, and otherwise the
-- guest. Repeating it changes nothing.
CREATE FUNCTION becomuna_auth.invite_calendar_guest(
  p_session uuid, p_digest text, p_event uuid, p_email text
) RETURNS TABLE(invited_person_id uuid, invited_guest_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid; v_event uuid; v_email text := lower(btrim(p_email));
  v_personal boolean; v_operation uuid; v_person uuid; v_matches integer;
  v_guest calendar_guests%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  v_event := becomuna_auth.calendar_guest_event(p_event);
  IF v_event IS NULL THEN
    RAISE EXCEPTION 'calendar event not found' USING ERRCODE = '02000';
  END IF;
  IF v_email IS NULL OR length(v_email) > 254
    OR v_email !~ '^[a-z0-9.!#$%&''*+/=?^_{|}~-]+@[a-z0-9-]+([.][a-z0-9-]+)*[.][a-z]{2,63}$' THEN
    RAISE EXCEPTION 'guest email address is not valid' USING ERRCODE = '23514';
  END IF;
  SELECT c.owner_person_id IS NOT NULL, c.operation_id INTO v_personal, v_operation
  FROM calendar_events e JOIN calendars c ON c.id = e.calendar_id WHERE e.id = v_event;
  -- The lock order of the appointment and organization event commands.
  IF v_personal THEN
    PERFORM pg_advisory_xact_lock(173, hashtext(v_event::text));
  ELSE
    PERFORM becomuna_auth.lock_organization_event(p_session, p_digest, p_event);
  END IF;
  PERFORM 1 FROM calendar_events e
  WHERE e.id = v_event AND e.state = 'scheduled' AND e.ends_at > clock_timestamp() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'calendar event is closed' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM person_contacts pc WHERE pc.person_id = actor_id AND pc.kind = 'email'
      AND pc.verified_at IS NOT NULL AND lower(btrim(pc.value)) = v_email) THEN
    RAISE EXCEPTION 'guest email address is the organizer' USING ERRCODE = '23514';
  END IF;

  SELECT count(*), min(match.person_id::text)::uuid INTO v_matches, v_person FROM (
    SELECT DISTINCT pc.person_id FROM person_contacts pc
    JOIN persons p ON p.id = pc.person_id AND p.status = 'active'
    WHERE pc.kind = 'email' AND pc.verified_at IS NOT NULL AND lower(btrim(pc.value)) = v_email
      AND CASE WHEN v_operation IS NULL THEN becomuna_auth.calendar_colleague(pc.person_id)
        ELSE becomuna_auth.personal_calendar_operation_person(v_operation, pc.person_id) END
  ) match;
  IF v_matches = 1 THEN
    IF v_personal THEN
      PERFORM becomuna_auth.invite_my_calendar_event_person(p_session, p_digest, p_event, v_person);
    ELSE
      PERFORM becomuna_auth.invite_organization_event_person(p_session, p_digest, p_event, v_person);
    END IF;
    RETURN QUERY SELECT v_person, NULL::uuid;
    RETURN;
  END IF;

  -- A learner who is not a verified adult does not email people outside
  -- Becomuna from a personal appointment.
  IF v_personal AND EXISTS (SELECT 1 FROM class_enrollments en
      WHERE en.person_id = actor_id AND en.state IN ('active', 'pending'))
    AND NOT EXISTS (SELECT 1 FROM person_operation_profiles pop
      WHERE pop.person_id = actor_id AND pop.birth_date <= current_date - interval '18 years') THEN
    RAISE EXCEPTION 'outside guests need an adult organizer' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_guest FROM calendar_guests g WHERE g.event_id = v_event AND g.email = v_email FOR UPDATE;
  IF v_guest.id IS NULL OR v_guest.removed_at IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(197, hashtext(actor_id::text));
    IF (SELECT count(*) FROM calendar_guests g WHERE g.event_id = v_event AND g.removed_at IS NULL)
        >= (CASE WHEN v_personal THEN 25 ELSE 100 END) THEN
      RAISE EXCEPTION 'calendar guest limit reached' USING ERRCODE = '23514';
    END IF;
    IF (SELECT count(*) FROM calendar_guests g WHERE g.invited_by = actor_id
        AND g.invited_at > clock_timestamp() - interval '1 day') >= 200 THEN
      RAISE EXCEPTION 'calendar guest daily limit reached' USING ERRCODE = '23514';
    END IF;
    IF v_guest.id IS NULL THEN
      INSERT INTO calendar_guests(id, event_id, email, access_token, invited_by, invited_at)
      VALUES (gen_random_uuid(), v_event, v_email, gen_random_uuid(), actor_id, clock_timestamp())
      RETURNING * INTO v_guest;
    ELSE
      -- Inviting again issues a new link; the removed one stays dead.
      UPDATE calendar_guests g SET access_token = gen_random_uuid(), invited_by = actor_id,
        invited_at = clock_timestamp(), response_state = 'invited', responded_at = NULL, removed_at = NULL
      WHERE g.id = v_guest.id;
    END IF;
    IF becomuna_auth.calendar_guests_informed(v_event) THEN
      PERFORM becomuna_auth.queue_calendar_guest_email(v_guest.id, 'invitation');
    END IF;
    INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
    VALUES (gen_random_uuid(), actor_id, p_session, 'calendar_event.guest_invited',
      'calendar_event', v_event, clock_timestamp(), jsonb_build_object('guestId', v_guest.id));
  END IF;
  RETURN QUERY SELECT NULL::uuid, v_guest.id;
END $$;

CREATE FUNCTION becomuna_auth.remove_calendar_guest(
  p_session uuid, p_digest text, p_event uuid, p_guest uuid
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; v_event uuid; v_open boolean;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  v_event := becomuna_auth.calendar_guest_event(p_event);
  IF v_event IS NULL THEN
    RAISE EXCEPTION 'calendar event not found' USING ERRCODE = '02000';
  END IF;
  SELECT e.state = 'scheduled' AND e.ends_at > clock_timestamp() INTO v_open
  FROM calendar_events e WHERE e.id = v_event FOR UPDATE;
  UPDATE calendar_guests g SET removed_at = clock_timestamp()
  WHERE g.id = p_guest AND g.event_id = v_event AND g.removed_at IS NULL;
  IF NOT FOUND THEN RETURN; END IF;
  IF v_open THEN
    PERFORM becomuna_auth.queue_calendar_guest_email(p_guest, 'removal');
  END IF;
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'calendar_event.guest_removed',
    'calendar_event', v_event, clock_timestamp(), jsonb_build_object('guestId', p_guest));
END $$;

-- ---------------------------------------------------------------------------
-- What the emailed link can do
-- ---------------------------------------------------------------------------

-- The event as one guest sees it. The link works until 30 days after the end.
CREATE FUNCTION becomuna_auth.calendar_guest_invitation(p_token uuid)
RETURNS TABLE(
  event_id uuid, title text, description text, event_state text,
  starts_at timestamptz, ends_at timestamptz, timezone text,
  organizer_name text, organization_name text, location_name text,
  meeting_url text, response_state text, can_respond boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT e.id, e.title, i.description, e.state, e.starts_at, e.ends_at, c.timezone,
    becomuna_auth.calendar_person_name(coalesce(c.owner_person_id, i.organizer_person_id, g.invited_by), c.operation_id),
    o.name, nullif(concat_ws(', ', room.name, site.name), ''),
    CASE WHEN e.state = 'scheduled' AND e.ends_at > now() THEN link.url END,
    g.response_state, e.state = 'scheduled' AND e.ends_at > now()
  FROM calendar_guests g
  JOIN calendar_events e ON e.id = g.event_id
  JOIN calendars c ON c.id = e.calendar_id
  LEFT JOIN operations op ON op.id = c.operation_id AND c.owner_person_id IS NULL
  LEFT JOIN organizations o ON o.id = op.operator_id
  LEFT JOIN interest_events i ON i.event_id = e.id
  LEFT JOIN calendar_event_links link ON link.event_id = e.id
  LEFT JOIN LATERAL (
    SELECT s.name, s.site_id FROM resource_reservations r JOIN spaces s ON s.id = r.space_id
    WHERE r.event_id = e.id AND r.state IN ('held', 'confirmed') ORDER BY r.id LIMIT 1
  ) room ON true
  LEFT JOIN sites site ON site.id = coalesce(room.site_id, i.site_id)
  WHERE g.access_token = p_token AND g.removed_at IS NULL
    AND e.ends_at > now() - interval '30 days'
    AND becomuna_auth.calendar_guests_informed(e.id)
$$;

CREATE FUNCTION becomuna_auth.answer_calendar_guest_invitation(p_token uuid, p_response text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_invitation record;
BEGIN
  IF p_response IS NULL OR p_response NOT IN ('accepted', 'declined', 'tentative') THEN
    RAISE EXCEPTION 'invalid invitation response' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_invitation FROM becomuna_auth.calendar_guest_invitation(p_token);
  IF NOT FOUND THEN RETURN false; END IF;
  IF NOT v_invitation.can_respond THEN
    RAISE EXCEPTION 'calendar event is closed' USING ERRCODE = '23514';
  END IF;
  UPDATE calendar_guests g SET response_state = p_response, responded_at = clock_timestamp()
  WHERE g.access_token = p_token AND g.removed_at IS NULL AND g.response_state <> p_response;
  RETURN true;
END $$;

-- Stops invitation email from every organizer to the address. It works after
-- the event or the invitation is gone.
CREATE FUNCTION becomuna_auth.block_calendar_guest_email(p_token uuid)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_email text;
BEGIN
  SELECT g.email INTO v_email FROM calendar_guests g WHERE g.access_token = p_token;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO calendar_guest_email_blocks(id, email) VALUES (gen_random_uuid(), v_email)
  ON CONFLICT (email) DO NOTHING;
  RETURN true;
END $$;

-- ---------------------------------------------------------------------------
-- Delivery, for the communications worker only
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.claim_calendar_guest_delivery(p_claim uuid, p_provider text)
RETURNS TABLE(delivery_id uuid, claim_id uuid, expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_delivery uuid; v_expires timestamptz;
BEGIN
  IF p_claim IS NULL OR p_provider IS NULL OR p_provider !~ '^[a-z][a-z0-9_-]{0,63}$' THEN
    RAISE EXCEPTION 'Invalid dispatch claim' USING ERRCODE = '22023';
  END IF;
  SELECT d.id INTO v_delivery FROM calendar_guest_deliveries d
  WHERE d.state = 'queued' AND NOT EXISTS (
    SELECT 1 FROM domain_events e
    WHERE e.aggregate_type = 'calendar_guest_delivery' AND e.aggregate_id = d.id AND (
      (e.event_kind = 'calendar.guest_delivery.claimed' AND (e.payload->>'expiresAt')::timestamptz > now())
      OR (e.event_kind = 'calendar.guest_delivery.outcome_recorded' AND (e.payload->>'retryAfter')::timestamptz > now())
      OR (e.event_kind = 'calendar.guest_delivery.attempt_started' AND e.payload->>'provider' <> p_provider)))
  ORDER BY d.created_at, d.id LIMIT 1 FOR UPDATE OF d SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  v_expires := now() + interval '2 minutes';
  INSERT INTO domain_events(id, event_kind, aggregate_type, aggregate_id, occurred_at, payload)
  VALUES (p_claim, 'calendar.guest_delivery.claimed', 'calendar_guest_delivery', v_delivery, now(),
    jsonb_build_object('provider', p_provider, 'expiresAt', v_expires));
  RETURN QUERY SELECT v_delivery, p_claim, v_expires;
END $$;

CREATE FUNCTION becomuna_auth.begin_calendar_guest_delivery(p_delivery uuid, p_claim uuid, p_provider text)
RETURNS TABLE(attempt_id uuid, provider text, destination text, kind text, sequence integer,
  access_token uuid, content jsonb, idempotency_key text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_delivery calendar_guest_deliveries%ROWTYPE; v_guest calendar_guests%ROWTYPE;
  v_count integer; v_first timestamptz; v_attempt uuid; v_reason text; v_content jsonb;
BEGIN
  -- Guest first, as the commands that replace a waiting email lock it.
  SELECT g.* INTO v_guest FROM calendar_guests g
  JOIN calendar_guest_deliveries d ON d.guest_id = g.id WHERE d.id = p_delivery FOR UPDATE OF g;
  SELECT d.* INTO v_delivery FROM calendar_guest_deliveries d WHERE d.id = p_delivery FOR UPDATE;
  IF NOT FOUND OR v_delivery.state <> 'queued' OR NOT EXISTS (
    SELECT 1 FROM domain_events e WHERE e.id = p_claim
      AND e.aggregate_type = 'calendar_guest_delivery' AND e.aggregate_id = p_delivery
      AND e.event_kind = 'calendar.guest_delivery.claimed' AND e.payload->>'provider' = p_provider
      AND (e.payload->>'expiresAt')::timestamptz >= clock_timestamp() + interval '35 seconds')
    OR EXISTS (
      SELECT 1 FROM domain_events e WHERE e.aggregate_type = 'calendar_guest_delivery'
        AND e.aggregate_id = p_delivery AND e.event_kind = 'calendar.guest_delivery.attempt_started'
        AND (e.payload->>'provider' <> p_provider OR e.payload->>'claimId' = p_claim::text)) THEN
    RETURN;
  END IF;
  SELECT count(*)::integer, min(e.occurred_at) INTO v_count, v_first
  FROM domain_events e WHERE e.aggregate_type = 'calendar_guest_delivery'
    AND e.aggregate_id = p_delivery AND e.event_kind = 'calendar.guest_delivery.attempt_started';
  v_content := v_delivery.content;
  IF v_content IS NULL THEN
    SELECT jsonb_build_object('eventId', e.id, 'title', e.title,
        'preparedAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'startsAt', to_char(e.starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'endsAt', to_char(e.ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'timezone', c.timezone, 'organizationName', o.name,
        'organizerName', becomuna_auth.calendar_person_name(
          coalesce(c.owner_person_id, i.organizer_person_id, v_guest.invited_by), c.operation_id))
      INTO v_content
    FROM calendar_events e JOIN calendars c ON c.id = e.calendar_id
    LEFT JOIN operations op ON op.id = c.operation_id AND c.owner_person_id IS NULL
    LEFT JOIN organizations o ON o.id = op.operator_id
    LEFT JOIN interest_events i ON i.event_id = e.id
    WHERE e.id = v_guest.event_id;
  END IF;
  v_reason := CASE
    WHEN NOT becomuna_auth.calendar_guest_reachable(v_guest.email) THEN 'no_destination'
    WHEN (v_content->>'endsAt')::timestamptz <= now() THEN 'event_ended'
  END;
  IF v_reason IS NOT NULL OR v_count >= 4 OR v_first <= now() - interval '20 hours' THEN
    UPDATE calendar_guest_deliveries d
      SET state = CASE WHEN v_reason IS NULL THEN 'failed' ELSE 'suppressed' END WHERE d.id = p_delivery;
    INSERT INTO domain_events(id, event_kind, aggregate_type, aggregate_id, occurred_at, payload)
    VALUES (gen_random_uuid(), 'calendar.guest_delivery.invalidated', 'calendar_guest_delivery', p_delivery, now(),
      jsonb_build_object('claimId', p_claim::text, 'reason', coalesce(v_reason, 'retry_exhausted')));
    RETURN;
  END IF;
  v_attempt := gen_random_uuid();
  -- Commit uncertainty BEFORE releasing the content. A crash cannot requeue it.
  UPDATE calendar_guest_deliveries d SET state = 'unconfirmed', attempted_at = now(), content = v_content
  WHERE d.id = p_delivery;
  INSERT INTO domain_events(id, event_kind, aggregate_type, aggregate_id, occurred_at, payload)
  VALUES (v_attempt, 'calendar.guest_delivery.attempt_started', 'calendar_guest_delivery', p_delivery, now(),
    jsonb_build_object('claimId', p_claim::text, 'provider', p_provider, 'attemptNo', v_count + 1));
  RETURN QUERY SELECT v_attempt, p_provider, v_guest.email, v_delivery.kind, v_delivery.sequence,
    v_guest.access_token, v_content, 'calendar-guest/' || p_delivery::text;
END $$;

CREATE FUNCTION becomuna_auth.record_calendar_guest_delivery_outcome(
  p_delivery uuid, p_claim uuid, p_attempt uuid, p_provider text, p_state text, p_reference text, p_retryable boolean
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_current calendar_guest_deliveries%ROWTYPE; v_started jsonb; v_prior jsonb;
  v_payload jsonb; v_retry_after timestamptz; v_first timestamptz;
BEGIN
  IF p_state IS NULL OR p_state NOT IN ('accepted', 'rejected', 'unconfirmed')
    OR p_retryable IS NULL
    OR (p_state = 'accepted' AND (p_reference IS NULL OR p_reference !~ '^[A-Za-z0-9_-]{1,128}$'))
    OR (p_state <> 'accepted' AND p_reference IS NOT NULL) THEN
    RAISE EXCEPTION 'Invalid dispatch outcome' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM calendar_guests g JOIN calendar_guest_deliveries d ON d.guest_id = g.id
  WHERE d.id = p_delivery FOR UPDATE OF g;
  SELECT d.* INTO v_current FROM calendar_guest_deliveries d WHERE d.id = p_delivery FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT e.payload, e.occurred_at INTO v_started, v_first FROM domain_events e WHERE e.id = p_attempt
    AND e.aggregate_type = 'calendar_guest_delivery' AND e.aggregate_id = p_delivery
    AND e.event_kind = 'calendar.guest_delivery.attempt_started' AND e.payload->>'claimId' = p_claim::text
    AND e.payload->>'provider' = p_provider;
  IF NOT FOUND THEN RETURN false; END IF;
  v_payload := jsonb_build_object('attemptId', p_attempt::text, 'provider', p_provider,
    'state', p_state, 'reference', p_reference, 'retryable', p_retryable);
  SELECT e.payload INTO v_prior FROM domain_events e
  WHERE e.aggregate_type = 'calendar_guest_delivery' AND e.aggregate_id = p_delivery
    AND e.event_kind = 'calendar.guest_delivery.outcome_recorded' AND e.payload->>'attemptId' = p_attempt::text;
  IF FOUND THEN RETURN (v_prior - 'retryAfter') = v_payload; END IF;
  IF p_state = 'accepted' THEN
    IF v_current.provider_ref IS NOT NULL AND v_current.provider_ref <> p_reference THEN RETURN false; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('calendar-guest-reference/' || p_provider || '/' || p_reference, 0));
    IF EXISTS (SELECT 1 FROM calendar_guest_deliveries d WHERE d.id <> p_delivery AND d.provider_ref = p_reference) THEN
      RETURN false;
    END IF;
    UPDATE calendar_guest_deliveries d SET provider_ref = p_reference,
      state = CASE WHEN d.state = 'unconfirmed' THEN 'accepted' ELSE d.state END WHERE d.id = p_delivery;
  ELSIF p_state = 'rejected' AND v_current.state = 'unconfirmed' THEN
    SELECT min(e.occurred_at) INTO v_first FROM domain_events e
    WHERE e.aggregate_type = 'calendar_guest_delivery' AND e.aggregate_id = p_delivery
      AND e.event_kind = 'calendar.guest_delivery.attempt_started';
    IF EXISTS (SELECT 1 FROM calendar_guest_deliveries d
        WHERE d.guest_id = v_current.guest_id AND d.sequence > v_current.sequence) THEN
      -- A newer message has replaced this one.
      UPDATE calendar_guest_deliveries d SET state = 'suppressed' WHERE d.id = p_delivery;
    ELSIF p_retryable AND (v_started->>'attemptNo')::integer < 4 AND v_first > now() - interval '20 hours' THEN
      v_retry_after := now() + interval '2 minutes';
      UPDATE calendar_guest_deliveries d SET state = 'queued' WHERE d.id = p_delivery;
    ELSE
      UPDATE calendar_guest_deliveries d SET state = 'failed' WHERE d.id = p_delivery;
    END IF;
  END IF;
  INSERT INTO domain_events(id, event_kind, aggregate_type, aggregate_id, occurred_at, payload)
  VALUES (gen_random_uuid(), 'calendar.guest_delivery.outcome_recorded', 'calendar_guest_delivery', p_delivery, now(),
    v_payload || jsonb_build_object('retryAfter', v_retry_after));
  RETURN true;
END $$;

CREATE FUNCTION becomuna_auth.record_calendar_guest_delivery_receipt(
  p_delivery uuid, p_provider text, p_event text, p_reference text, p_occurred timestamptz, p_state text
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_delivery calendar_guest_deliveries%ROWTYPE; v_prior domain_events%ROWTYPE;
  v_first timestamptz; v_payload jsonb; v_next text;
BEGIN
  IF p_delivery IS NULL OR p_provider IS NULL OR p_provider !~ '^[a-z][a-z0-9_-]{0,63}$'
    OR p_event IS NULL OR p_event !~ '^[A-Za-z0-9_-]{1,128}$'
    OR p_reference IS NULL OR p_reference !~ '^[A-Za-z0-9_-]{1,128}$'
    OR p_occurred IS NULL OR NOT isfinite(p_occurred)
    OR p_occurred > clock_timestamp() + interval '5 minutes'
    OR p_state IS NULL OR p_state NOT IN ('accepted', 'sent', 'delivered', 'bounced', 'complained', 'failed', 'suppressed') THEN
    RAISE EXCEPTION 'Invalid calendar guest receipt' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('calendar-guest-receipt/' || p_provider || '/' || p_event, 0));
  SELECT d.* INTO v_delivery FROM calendar_guest_deliveries d WHERE d.id = p_delivery FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  v_payload := jsonb_build_object('provider', p_provider, 'eventId', p_event, 'reference', p_reference, 'state', p_state);
  SELECT e.* INTO v_prior FROM domain_events e
  WHERE e.aggregate_type = 'calendar_guest_delivery' AND e.event_kind = 'calendar.guest_delivery.receipt_recorded'
    AND e.payload->>'provider' = p_provider AND e.payload->>'eventId' = p_event;
  IF FOUND THEN
    RETURN v_prior.aggregate_id = p_delivery AND v_prior.payload = v_payload AND v_prior.occurred_at = p_occurred;
  END IF;
  SELECT min(e.occurred_at) INTO v_first FROM domain_events e
  WHERE e.aggregate_type = 'calendar_guest_delivery' AND e.aggregate_id = p_delivery
    AND e.event_kind = 'calendar.guest_delivery.attempt_started' AND e.payload->>'provider' = p_provider;
  IF v_first IS NULL OR p_occurred < v_first - interval '5 minutes'
    OR (v_delivery.provider_ref IS NOT NULL AND v_delivery.provider_ref <> p_reference)
    OR (v_delivery.provider_ref IS NULL AND v_delivery.state <> 'unconfirmed') THEN
    RETURN false;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('calendar-guest-reference/' || p_provider || '/' || p_reference, 0));
  IF EXISTS (SELECT 1 FROM calendar_guest_deliveries d WHERE d.id <> p_delivery AND d.provider_ref = p_reference) THEN
    RETURN false;
  END IF;
  v_next := (SELECT rank.state FROM unnest(
      ARRAY['complained', 'bounced', 'delivered', 'suppressed', 'failed', 'sent', 'accepted'])
      WITH ORDINALITY AS rank(state, place)
    WHERE rank.state IN (v_delivery.state, p_state) ORDER BY rank.place LIMIT 1);
  UPDATE calendar_guest_deliveries d SET provider_ref = p_reference, state = v_next WHERE d.id = p_delivery;
  INSERT INTO domain_events(id, created_at, event_kind, aggregate_type, aggregate_id, occurred_at, payload)
  VALUES (gen_random_uuid(), clock_timestamp(), 'calendar.guest_delivery.receipt_recorded',
    'calendar_guest_delivery', p_delivery, p_occurred, v_payload);
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.calendar_guest_reachable(text),
  becomuna_auth.queue_calendar_guest_email(uuid, text),
  becomuna_auth.calendar_guests_informed(uuid),
  becomuna_auth.notify_calendar_guests_of_change(),
  becomuna_auth.notify_calendar_guests_of_publication(),
  becomuna_auth.calendar_guest_event(uuid),
  becomuna_auth.calendar_event_guests(uuid),
  becomuna_auth.invite_calendar_guest(uuid, text, uuid, text),
  becomuna_auth.remove_calendar_guest(uuid, text, uuid, uuid),
  becomuna_auth.calendar_guest_invitation(uuid),
  becomuna_auth.answer_calendar_guest_invitation(uuid, text),
  becomuna_auth.block_calendar_guest_email(uuid),
  becomuna_auth.claim_calendar_guest_delivery(uuid, text),
  becomuna_auth.begin_calendar_guest_delivery(uuid, uuid, text),
  becomuna_auth.record_calendar_guest_delivery_outcome(uuid, uuid, uuid, text, text, text, boolean),
  becomuna_auth.record_calendar_guest_delivery_receipt(uuid, text, text, text, timestamptz, text)
FROM PUBLIC, becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.calendar_guest_event(uuid),
  becomuna_auth.calendar_event_guests(uuid),
  becomuna_auth.invite_calendar_guest(uuid, text, uuid, text),
  becomuna_auth.remove_calendar_guest(uuid, text, uuid, uuid),
  becomuna_auth.calendar_guest_invitation(uuid),
  becomuna_auth.answer_calendar_guest_invitation(uuid, text),
  becomuna_auth.block_calendar_guest_email(uuid)
TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.claim_calendar_guest_delivery(uuid, text),
  becomuna_auth.begin_calendar_guest_delivery(uuid, uuid, text),
  becomuna_auth.record_calendar_guest_delivery_outcome(uuid, uuid, uuid, text, text, text, boolean),
  becomuna_auth.record_calendar_guest_delivery_receipt(uuid, text, text, text, timestamptz, text)
TO becomuna_communications_worker;
