-- Organization events extend the existing interest event record. Recruitment
-- events become one purpose; community and organization events are the others.
-- Existing rows keep reading as published public recruitment events. An event
-- starts as a draft, is published, changed with an expected revision or
-- expected times, and cancelled. Its room is a resource reservation, so the
-- 0097 exclusion constraint applies. Registration, waitlist and attendance
-- commands are separate work; drafts cannot have registrations.

ALTER TABLE public.interest_events
  ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'recruitment'::text,
  ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'public'::text,
  ADD COLUMN IF NOT EXISTS publication_state text NOT NULL DEFAULT 'published'::text,
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS site_id uuid,
  ADD COLUMN IF NOT EXISTS organizer_person_id uuid,
  ADD COLUMN IF NOT EXISTS capacity integer,
  ADD COLUMN IF NOT EXISTS registration_opens_at timestamptz,
  ADD COLUMN IF NOT EXISTS registration_closes_at timestamptz,
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;

DO $$
DECLARE
  wanted record;
BEGIN
  FOR wanted IN
    SELECT * FROM (VALUES
      ('interest_events_purpose_allowed',
       'CHECK (purpose IN (''recruitment'', ''community'', ''organization''))'),
      ('interest_events_visibility_allowed',
       'CHECK (visibility IN (''public'', ''members'', ''invited''))'),
      ('interest_events_publication_state_allowed',
       'CHECK (publication_state IN (''draft'', ''published''))'),
      ('interest_events_description_length',
       'CHECK (description IS NULL OR length(description) <= 4000)'),
      ('interest_events_capacity_nonnegative',
       'CHECK (capacity IS NULL OR capacity >= 0)'),
      ('interest_events_registration_window',
       'CHECK (registration_opens_at IS NULL OR registration_closes_at IS NULL OR registration_closes_at > registration_opens_at)'),
      ('interest_events_revision_positive',
       'CHECK (revision >= 1)'),
      ('interest_events_site_id_fkey',
       'FOREIGN KEY (site_id) REFERENCES public.sites(id)'),
      ('interest_events_organizer_person_id_fkey',
       'FOREIGN KEY (organizer_person_id) REFERENCES public.persons(id)')
    ) AS constraint_list(name, definition)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.interest_events'::regclass
        AND conname = wanted.name
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.interest_events ADD CONSTRAINT %I %s',
        wanted.name, wanted.definition
      );
    END IF;
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS ix_interest_events_site_id
  ON public.interest_events(site_id);
CREATE INDEX IF NOT EXISTS ix_interest_events_organizer_person_id
  ON public.interest_events(organizer_person_id);

COMMENT ON TABLE public.interest_events
  IS 'Organization event, including recruitment events';

-- Organizers hold write_event. Teachers receive it, as they received
-- write_conference. Organization administrators and site leaders organize
-- through manage_organization. Registrars and learners do not organize events.
INSERT INTO public.permissions(id, code)
VALUES (md5('ws-calendar-permission:write_event')::uuid, 'write_event')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permissions(id, role_id, permission_id)
SELECT md5('ws-calendar-role-permission:' || role.code || ':write_event')::uuid,
  role.id, permission.id
FROM public.roles role
JOIN public.permissions permission ON permission.code = 'write_event'
WHERE role.code = 'teacher'
ON CONFLICT DO NOTHING;

-- Organizer authority for one operation in the selected workspace.
CREATE OR REPLACE FUNCTION becomuna_auth.organization_event_authorized(
  p_operation uuid
) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  operator uuid;
  operation_ref uuid;
BEGIN
  SELECT o.operator_id INTO operator FROM public.operations o
  WHERE o.id = p_operation AND o.status = 'active';
  IF operator IS NULL THEN
    RETURN false;
  END IF;
  SELECT r.id INTO operation_ref FROM public.entity_refs r
  WHERE r.operation_id = p_operation AND r.kind = 'operation';
  RETURN becomuna_auth.actor_has_organization_permission(operator, 'manage_organization')
    OR becomuna_auth.actor_has_organization_permission(operator, 'write_event')
    OR (operation_ref IS NOT NULL AND (
      becomuna_auth.actor_covers(operation_ref, 'manage_organization')
      OR becomuna_auth.actor_covers(operation_ref, 'write_event')))
    OR becomuna_auth.has_role_permission(p_operation, NULL, NULL, 'write_event');
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.require_organization_event_actor(
  p_session uuid, p_digest text, p_operation uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  IF NOT becomuna_auth.organization_event_authorized(p_operation) THEN
    RAISE EXCEPTION 'organization event not authorized'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN actor_id;
END $$;

-- One projection for every organizer read and command receipt.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'becomuna_auth' AND t.typname = 'organization_event'
  ) THEN
    CREATE TYPE becomuna_auth.organization_event AS (
      event_id uuid, calendar_event_id uuid, operation_id uuid,
      organization_id uuid, calendar_id uuid,
      purpose text, visibility text, publication_state text, event_state text,
      title text, description text, starts_at timestamptz, ends_at timestamptz,
      timezone text, site_id uuid, space_id uuid, reservation_id uuid,
      capacity integer, registered_count integer,
      registration_opens_at timestamptz, registration_closes_at timestamptz,
      organizer_person_id uuid, revision integer, created_at timestamptz
    );
  END IF;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.organization_event_record(p_event uuid)
RETURNS SETOF becomuna_auth.organization_event
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT i.id, e.id, op.id, op.operator_id, c.id,
         i.purpose, i.visibility, i.publication_state, e.state,
         i.title, i.description, e.starts_at, e.ends_at,
         c.timezone, i.site_id, rr.space_id, rr.id,
         i.capacity,
         (SELECT count(*)::integer FROM public.interest_event_registrations r
           WHERE r.event_id = i.id AND r.state IN ('registered', 'attended')),
         i.registration_opens_at, i.registration_closes_at,
         i.organizer_person_id, i.revision, i.created_at
  FROM public.interest_events i
  JOIN public.calendar_events e ON e.id = i.event_id
  JOIN public.calendars c ON c.id = e.calendar_id
  JOIN public.operations op ON op.id = c.operation_id
  LEFT JOIN LATERAL (
    SELECT r.id, r.space_id FROM public.resource_reservations r
    WHERE r.event_id = e.id AND r.state IN ('held', 'confirmed')
    ORDER BY r.id LIMIT 1
  ) rr ON true
  WHERE i.id = p_event AND c.owner_person_id IS NULL
    AND e.kind = 'community_event'
$$;

-- Lock and validate a room for an event interval. Returns the room's site.
CREATE OR REPLACE FUNCTION becomuna_auth.organization_event_room(
  p_operation uuid, p_space uuid, p_site uuid, p_event uuid,
  p_starts timestamptz, p_ends timestamptz
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  sp public.spaces%ROWTYPE;
BEGIN
  SELECT * INTO sp FROM public.spaces s WHERE s.id = p_space FOR UPDATE;
  IF sp.id IS NULL OR sp.status <> 'active'
    OR (p_site IS NOT NULL AND sp.site_id IS DISTINCT FROM p_site)
    OR NOT EXISTS (
      SELECT 1 FROM public.operation_sites os
      WHERE os.operation_id = p_operation AND os.site_id = sp.site_id
        AND os.valid_from <= p_starts
        AND (os.valid_to IS NULL OR os.valid_to >= p_ends)
    ) THEN
    RAISE EXCEPTION 'room not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.resource_reservations r
    WHERE r.space_id = sp.id AND r.event_id <> p_event
      AND r.state IN ('held', 'confirmed')
      AND r.starts_at < p_ends AND r.ends_at > p_starts
  ) THEN
    RAISE EXCEPTION 'room already reserved' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN sp.site_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.create_organization_event(
  p_session uuid, p_digest text, p_operation uuid, p_event uuid,
  p_purpose text, p_visibility text, p_title text, p_description text,
  p_starts timestamptz, p_ends timestamptz, p_timezone text,
  p_site uuid, p_space uuid, p_capacity integer,
  p_registration_opens timestamptz, p_registration_closes timestamptz
) RETURNS SETOF becomuna_auth.organization_event
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  cleaned_title text := btrim(coalesce(p_title, ''));
  cleaned_description text := nullif(btrim(coalesce(p_description, '')), '');
  existing becomuna_auth.organization_event;
  calendar_key uuid;
  event_site uuid := p_site;
BEGIN
  actor_id := becomuna_auth.require_organization_event_actor(p_session, p_digest, p_operation);
  IF p_event IS NULL OR cleaned_title = '' OR length(cleaned_title) > 200
    OR coalesce(length(cleaned_description), 0) > 4000
    OR p_purpose IS NULL OR p_purpose NOT IN ('recruitment', 'community', 'organization')
    OR p_visibility IS NULL OR p_visibility NOT IN ('public', 'members', 'invited')
    OR p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts
    OR p_ends - p_starts > interval '31 days'
    OR p_timezone IS NULL
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = p_timezone)
    OR (p_capacity IS NOT NULL AND (p_capacity < 0 OR p_capacity > 100000))
    OR (p_registration_opens IS NOT NULL AND p_registration_closes IS NOT NULL
      AND p_registration_closes <= p_registration_opens)
    OR (p_registration_closes IS NOT NULL AND p_registration_closes > p_ends) THEN
    RAISE EXCEPTION 'invalid organization event' USING ERRCODE = 'check_violation';
  END IF;
  IF p_site IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.operation_sites os
    WHERE os.operation_id = p_operation AND os.site_id = p_site
      AND os.valid_from <= p_starts AND (os.valid_to IS NULL OR os.valid_to >= p_ends)
  ) THEN
    RAISE EXCEPTION 'site not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM pg_advisory_xact_lock(198, hashtext(p_event::text));
  SELECT * INTO existing FROM becomuna_auth.organization_event_record(p_event);
  IF existing.event_id IS NOT NULL THEN
    IF existing.operation_id IS DISTINCT FROM p_operation
      OR existing.purpose IS DISTINCT FROM p_purpose
      OR existing.visibility IS DISTINCT FROM p_visibility
      OR existing.title IS DISTINCT FROM cleaned_title
      OR existing.description IS DISTINCT FROM cleaned_description
      OR existing.starts_at IS DISTINCT FROM p_starts
      OR existing.ends_at IS DISTINCT FROM p_ends
      OR existing.timezone IS DISTINCT FROM p_timezone
      OR existing.space_id IS DISTINCT FROM p_space
      OR (p_site IS NOT NULL AND existing.site_id IS DISTINCT FROM p_site)
      OR existing.capacity IS DISTINCT FROM p_capacity
      OR existing.registration_opens_at IS DISTINCT FROM p_registration_opens
      OR existing.registration_closes_at IS DISTINCT FROM p_registration_closes
      OR existing.organizer_person_id IS DISTINCT FROM actor_id THEN
      RAISE EXCEPTION 'organization event idempotency conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT * FROM becomuna_auth.organization_event_record(p_event);
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public.calendar_events e WHERE e.id = p_event)
    OR EXISTS (SELECT 1 FROM public.interest_events i WHERE i.id = p_event) THEN
    RAISE EXCEPTION 'organization event idempotency conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF p_ends <= now() THEN
    RAISE EXCEPTION 'organization event has ended' USING ERRCODE = 'check_violation';
  END IF;
  IF p_space IS NOT NULL THEN
    event_site := becomuna_auth.organization_event_room(
      p_operation, p_space, p_site, p_event, p_starts, p_ends);
  END IF;

  calendar_key := md5('organization-events:' || p_operation::text || ':' || p_timezone)::uuid;
  INSERT INTO public.calendars(id, operation_id, name, timezone, owner_person_id)
  VALUES (calendar_key, p_operation, 'Organization events', p_timezone, NULL)
  ON CONFLICT DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM public.calendars c
    WHERE c.id = calendar_key AND c.operation_id = p_operation
      AND c.timezone = p_timezone AND c.owner_person_id IS NULL
  ) THEN
    RAISE EXCEPTION 'organization event calendar conflict' USING ERRCODE = 'unique_violation';
  END IF;

  INSERT INTO public.calendar_events(id, calendar_id, title, kind, starts_at, ends_at, state)
  VALUES (p_event, calendar_key, cleaned_title, 'community_event', p_starts, p_ends, 'scheduled');
  INSERT INTO public.interest_events(
    id, event_id, title, purpose, visibility, publication_state, description,
    site_id, organizer_person_id, capacity, registration_opens_at,
    registration_closes_at, revision
  ) VALUES (
    p_event, p_event, cleaned_title, p_purpose, p_visibility, 'draft', cleaned_description,
    event_site, actor_id, p_capacity, p_registration_opens, p_registration_closes, 1
  );
  IF p_space IS NOT NULL THEN
    INSERT INTO public.resource_reservations(id, event_id, space_id, starts_at, ends_at, state)
    VALUES (
      md5('organization-event-reservation:' || p_event::text || ':1')::uuid,
      p_event, p_space, p_starts, p_ends, 'confirmed'
    );
  END IF;
  INSERT INTO public.audit_events(
    id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details
  ) VALUES (
    md5('organization-event:created:' || p_event::text)::uuid, actor_id, p_session,
    'organization_event.created', 'interest_event', p_event, clock_timestamp(),
    jsonb_build_object('operationId', p_operation, 'purpose', p_purpose,
      'visibility', p_visibility, 'spaceId', p_space, 'revision', 1)
  );
  RETURN QUERY SELECT * FROM becomuna_auth.organization_event_record(p_event);
END $$;

-- Lock one organizer-owned event for change and check its expected revision.
CREATE OR REPLACE FUNCTION becomuna_auth.lock_organization_event(
  p_session uuid, p_digest text, p_event uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  event_operation uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT c.operation_id INTO event_operation
  FROM public.interest_events i
  JOIN public.calendar_events e ON e.id = i.event_id
  JOIN public.calendars c ON c.id = e.calendar_id
  WHERE i.id = p_event AND c.owner_person_id IS NULL AND e.kind = 'community_event';
  IF event_operation IS NULL THEN
    RAISE EXCEPTION 'organization event not found' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_organization_event_actor(p_session, p_digest, event_operation);
  PERFORM 1 FROM public.interest_events i WHERE i.id = p_event FOR UPDATE;
  PERFORM 1 FROM public.calendar_events e
  WHERE e.id = (SELECT i.event_id FROM public.interest_events i WHERE i.id = p_event)
  FOR UPDATE;
  RETURN actor_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.audit_organization_event(
  p_actor uuid, p_session uuid, p_event uuid, p_action text, p_revision integer,
  p_details jsonb
) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  INSERT INTO public.audit_events(
    id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details
  ) VALUES (
    md5('organization-event:' || p_action || ':' || p_event::text || ':' || p_revision::text)::uuid,
    p_actor, p_session, 'organization_event.' || p_action, 'interest_event', p_event,
    clock_timestamp(), p_details || jsonb_build_object('revision', p_revision)
  )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.revise_organization_event(
  p_session uuid, p_digest text, p_event uuid, p_expected_revision integer,
  p_title text, p_description text, p_visibility text, p_capacity integer,
  p_registration_opens timestamptz, p_registration_closes timestamptz
) RETURNS SETOF becomuna_auth.organization_event
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  ev becomuna_auth.organization_event;
  cleaned_title text := btrim(coalesce(p_title, ''));
  cleaned_description text := nullif(btrim(coalesce(p_description, '')), '');
BEGIN
  actor_id := becomuna_auth.lock_organization_event(p_session, p_digest, p_event);
  SELECT * INTO ev FROM becomuna_auth.organization_event_record(p_event);
  IF ev.revision = p_expected_revision + 1
    AND ev.title = cleaned_title
    AND ev.description IS NOT DISTINCT FROM cleaned_description
    AND ev.visibility = p_visibility
    AND ev.capacity IS NOT DISTINCT FROM p_capacity
    AND ev.registration_opens_at IS NOT DISTINCT FROM p_registration_opens
    AND ev.registration_closes_at IS NOT DISTINCT FROM p_registration_closes THEN
    RETURN QUERY SELECT * FROM becomuna_auth.organization_event_record(p_event);
    RETURN;
  END IF;
  IF ev.revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'organization event revision conflict' USING ERRCODE = 'serialization_failure';
  END IF;
  IF ev.event_state <> 'scheduled' THEN
    RAISE EXCEPTION 'organization event cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  IF cleaned_title = '' OR length(cleaned_title) > 200
    OR coalesce(length(cleaned_description), 0) > 4000
    OR p_visibility IS NULL OR p_visibility NOT IN ('public', 'members', 'invited')
    OR (p_capacity IS NOT NULL AND (p_capacity < 0 OR p_capacity > 100000))
    OR (p_registration_opens IS NOT NULL AND p_registration_closes IS NOT NULL
      AND p_registration_closes <= p_registration_opens)
    OR (p_registration_closes IS NOT NULL AND p_registration_closes > ev.ends_at) THEN
    RAISE EXCEPTION 'invalid organization event' USING ERRCODE = 'check_violation';
  END IF;
  IF p_capacity IS NOT NULL AND p_capacity < ev.registered_count THEN
    RAISE EXCEPTION 'organization event capacity below registrations' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.interest_events SET
    title = cleaned_title, description = cleaned_description,
    visibility = p_visibility, capacity = p_capacity,
    registration_opens_at = p_registration_opens,
    registration_closes_at = p_registration_closes,
    revision = revision + 1
  WHERE id = p_event;
  UPDATE public.calendar_events SET title = cleaned_title WHERE id = ev.calendar_event_id;
  PERFORM becomuna_auth.audit_organization_event(
    actor_id, p_session, p_event, 'revised', p_expected_revision + 1,
    jsonb_build_object('visibility', p_visibility, 'capacity', p_capacity));
  RETURN QUERY SELECT * FROM becomuna_auth.organization_event_record(p_event);
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.reschedule_organization_event(
  p_session uuid, p_digest text, p_event uuid,
  p_expected_start timestamptz, p_expected_end timestamptz,
  p_starts timestamptz, p_ends timestamptz, p_space uuid
) RETURNS SETOF becomuna_auth.organization_event
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  ev becomuna_auth.organization_event;
  next_revision integer;
  event_site uuid;
BEGIN
  actor_id := becomuna_auth.lock_organization_event(p_session, p_digest, p_event);
  SELECT * INTO ev FROM becomuna_auth.organization_event_record(p_event);
  IF ev.event_state = 'scheduled' AND ev.starts_at = p_starts
    AND ev.ends_at = p_ends AND ev.space_id IS NOT DISTINCT FROM p_space THEN
    RETURN QUERY SELECT * FROM becomuna_auth.organization_event_record(p_event);
    RETURN;
  END IF;
  IF ev.event_state <> 'scheduled' THEN
    RAISE EXCEPTION 'organization event cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  IF ev.starts_at IS DISTINCT FROM p_expected_start
    OR ev.ends_at IS DISTINCT FROM p_expected_end THEN
    RAISE EXCEPTION 'schedule changed' USING ERRCODE = 'serialization_failure';
  END IF;
  IF p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts
    OR p_ends - p_starts > interval '31 days' OR p_ends <= now()
    OR (ev.registration_closes_at IS NOT NULL AND ev.registration_closes_at > p_ends) THEN
    RAISE EXCEPTION 'invalid organization event interval' USING ERRCODE = 'check_violation';
  END IF;
  next_revision := ev.revision + 1;
  IF p_space IS NOT NULL THEN
    event_site := becomuna_auth.organization_event_room(
      ev.operation_id, p_space, NULL, ev.calendar_event_id, p_starts, p_ends);
    IF ev.site_id IS NOT NULL AND event_site IS DISTINCT FROM ev.site_id THEN
      RAISE EXCEPTION 'room is at another site' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF ev.space_id IS NOT NULL AND ev.space_id IS NOT DISTINCT FROM p_space THEN
    UPDATE public.resource_reservations SET starts_at = p_starts, ends_at = p_ends
    WHERE id = ev.reservation_id;
  ELSE
    UPDATE public.resource_reservations SET state = 'released'
    WHERE event_id = ev.calendar_event_id AND state IN ('held', 'confirmed');
    IF p_space IS NOT NULL THEN
      INSERT INTO public.resource_reservations(id, event_id, space_id, starts_at, ends_at, state)
      VALUES (
        md5('organization-event-reservation:' || p_event::text || ':' || next_revision::text)::uuid,
        ev.calendar_event_id, p_space, p_starts, p_ends, 'confirmed'
      );
    END IF;
  END IF;
  UPDATE public.calendar_events SET starts_at = p_starts, ends_at = p_ends WHERE id = ev.calendar_event_id;
  UPDATE public.interest_events SET
    site_id = coalesce(event_site, site_id), revision = next_revision
  WHERE id = p_event;
  PERFORM becomuna_auth.audit_organization_event(
    actor_id, p_session, p_event, 'rescheduled', next_revision,
    jsonb_build_object('previousStartsAt', ev.starts_at,
      'previousEndsAt', ev.ends_at, 'startsAt', p_starts,
      'endsAt', p_ends, 'spaceId', p_space));
  RETURN QUERY SELECT * FROM becomuna_auth.organization_event_record(p_event);
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.publish_organization_event(
  p_session uuid, p_digest text, p_event uuid, p_expected_revision integer
) RETURNS SETOF becomuna_auth.organization_event
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  ev becomuna_auth.organization_event;
BEGIN
  actor_id := becomuna_auth.lock_organization_event(p_session, p_digest, p_event);
  SELECT * INTO ev FROM becomuna_auth.organization_event_record(p_event);
  IF ev.publication_state = 'published' AND ev.revision = p_expected_revision + 1 THEN
    RETURN QUERY SELECT * FROM becomuna_auth.organization_event_record(p_event);
    RETURN;
  END IF;
  IF ev.revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'organization event revision conflict' USING ERRCODE = 'serialization_failure';
  END IF;
  IF ev.publication_state <> 'draft' OR ev.event_state <> 'scheduled'
    OR ev.ends_at <= now() THEN
    RAISE EXCEPTION 'organization event cannot be published' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.interest_events SET publication_state = 'published', revision = revision + 1
  WHERE id = p_event;
  PERFORM becomuna_auth.audit_organization_event(
    actor_id, p_session, p_event, 'published', p_expected_revision + 1, '{}'::jsonb);
  RETURN QUERY SELECT * FROM becomuna_auth.organization_event_record(p_event);
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.cancel_organization_event(
  p_session uuid, p_digest text, p_event uuid, p_expected_revision integer
) RETURNS SETOF becomuna_auth.organization_event
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  ev becomuna_auth.organization_event;
BEGIN
  actor_id := becomuna_auth.lock_organization_event(p_session, p_digest, p_event);
  SELECT * INTO ev FROM becomuna_auth.organization_event_record(p_event);
  IF ev.event_state = 'cancelled' AND ev.revision = p_expected_revision + 1 THEN
    RETURN QUERY SELECT * FROM becomuna_auth.organization_event_record(p_event);
    RETURN;
  END IF;
  IF ev.revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'organization event revision conflict' USING ERRCODE = 'serialization_failure';
  END IF;
  IF ev.event_state <> 'scheduled' THEN
    RAISE EXCEPTION 'organization event cannot be cancelled' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.resource_reservations SET state = 'cancelled'
  WHERE event_id = ev.calendar_event_id AND state IN ('held', 'confirmed');
  UPDATE public.calendar_events SET state = 'cancelled' WHERE id = ev.calendar_event_id;
  UPDATE public.interest_events SET revision = revision + 1 WHERE id = p_event;
  PERFORM becomuna_auth.audit_organization_event(
    actor_id, p_session, p_event, 'cancelled', p_expected_revision + 1, '{}'::jsonb);
  RETURN QUERY SELECT * FROM becomuna_auth.organization_event_record(p_event);
END $$;

-- Organizer reads. Events of operations the actor cannot organize are absent.
CREATE OR REPLACE FUNCTION becomuna_auth.list_organization_events(
  p_operation uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid
) RETURNS SETOF becomuna_auth.organization_event
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  IF NOT becomuna_auth.organization_event_authorized(p_operation) THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT found.*
  FROM public.interest_events i
  JOIN public.calendar_events e ON e.id = i.event_id
  JOIN public.calendars c ON c.id = e.calendar_id
  CROSS JOIN LATERAL becomuna_auth.organization_event_record(i.id) found
  WHERE c.operation_id = p_operation AND c.owner_person_id IS NULL
    AND e.kind = 'community_event'
    AND (p_after IS NULL OR i.id > p_after)
  ORDER BY i.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.get_organization_event(p_event uuid)
RETURNS SETOF becomuna_auth.organization_event
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  found_event becomuna_auth.organization_event;
BEGIN
  SELECT * INTO found_event FROM becomuna_auth.organization_event_record(p_event);
  IF found_event.event_id IS NULL THEN
    RETURN;
  END IF;
  PERFORM becomuna_auth.require_workspace_operation(found_event.operation_id);
  IF NOT becomuna_auth.organization_event_authorized(found_event.operation_id) THEN
    RETURN;
  END IF;
  RETURN QUERY SELECT * FROM becomuna_auth.organization_event_record(p_event);
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.organization_event_authorized(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.require_organization_event_actor(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_event_record(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_event_room(uuid,uuid,uuid,uuid,timestamptz,timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.create_organization_event(uuid,text,uuid,uuid,text,text,text,text,timestamptz,timestamptz,text,uuid,uuid,integer,timestamptz,timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.lock_organization_event(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.audit_organization_event(uuid,uuid,uuid,text,integer,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.revise_organization_event(uuid,text,uuid,integer,text,text,text,integer,timestamptz,timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.reschedule_organization_event(uuid,text,uuid,timestamptz,timestamptz,timestamptz,timestamptz,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.publish_organization_event(uuid,text,uuid,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.cancel_organization_event(uuid,text,uuid,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_organization_events(uuid,integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.get_organization_event(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION becomuna_auth.create_organization_event(uuid,text,uuid,uuid,text,text,text,text,timestamptz,timestamptz,text,uuid,uuid,integer,timestamptz,timestamptz) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.revise_organization_event(uuid,text,uuid,integer,text,text,text,integer,timestamptz,timestamptz) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.reschedule_organization_event(uuid,text,uuid,timestamptz,timestamptz,timestamptz,timestamptz,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_organization_event(uuid,text,uuid,integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.cancel_organization_event(uuid,text,uuid,integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_organization_events(uuid,integer,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.get_organization_event(uuid) TO becomuna_app;
