-- 0303-prospect-follow-up: a stranger finds a program, asks about it and hears
-- back, and staff see where they came from and what to do next.
-- 1. What someone asked or registered interest in from a program's public page,
--    or an event they signed up for, without an account. It belongs to the
--    prospect the website form already creates.
-- 2. What staff did about it, and the day to look again.
-- 3. Where visits to a public program page came from: a count for each day and
--    source, with nothing about the visitor. And where a signed-in person
--    came from when they opened an offering.
-- 4. Three emails, only to people who asked, through the delivery, retry and
--    stop path of guest email: we have your question, places are open, places
--    close soon.
-- Nothing already recorded changes. Emails are queued only by the
-- communications worker and by sign-ups through the new commands.

CREATE TABLE public.prospect_inquiries (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  prospect_id uuid NOT NULL REFERENCES public.prospects(id),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  program_id uuid REFERENCES public.programs(id),
  deployment_id uuid REFERENCES public.deployments(id),
  guest_id uuid REFERENCES public.calendar_guests(id),
  name text NOT NULL,
  message text,
  consent_text text,
  places_open boolean NOT NULL,
  source text NOT NULL DEFAULT '',
  medium text NOT NULL DEFAULT '',
  campaign text NOT NULL DEFAULT '',
  access_token uuid NOT NULL,
  updates_stopped_at timestamptz,
  CONSTRAINT prospect_inquiries_guest_id_key UNIQUE (guest_id),
  CONSTRAINT prospect_inquiries_access_token_key UNIQUE (access_token),
  CONSTRAINT prospect_inquiries_subject_check CHECK (program_id IS NOT NULL OR guest_id IS NOT NULL),
  CONSTRAINT prospect_inquiries_asked_check CHECK (message IS NOT NULL OR consent_text IS NOT NULL OR guest_id IS NOT NULL),
  CONSTRAINT prospect_inquiries_text_check CHECK (length(btrim(name)) BETWEEN 1 AND 160 AND (message IS NULL OR length(btrim(message)) BETWEEN 1 AND 4000)),
  CONSTRAINT prospect_inquiries_origin_check CHECK (length(source) <= 80 AND length(medium) <= 80 AND length(campaign) <= 80)
);
COMMENT ON TABLE public.prospect_inquiries IS 'A question, an interest or an event sign-up from a public page';
CREATE INDEX prospect_inquiries_prospect_idx ON public.prospect_inquiries (prospect_id, created_at);
CREATE INDEX prospect_inquiries_program_idx ON public.prospect_inquiries (program_id, created_at);
CREATE INDEX prospect_inquiries_operation_idx ON public.prospect_inquiries (operation_id, created_at);
CREATE INDEX prospect_inquiries_deployment_idx ON public.prospect_inquiries (deployment_id);
CREATE INDEX prospect_inquiries_created_idx ON public.prospect_inquiries (created_at);

CREATE TABLE public.prospect_follow_ups (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  prospect_id uuid NOT NULL REFERENCES public.prospects(id),
  author_id uuid NOT NULL REFERENCES public.persons(id),
  kind text NOT NULL,
  note text NOT NULL,
  status text NOT NULL,
  next_on date,
  CONSTRAINT prospect_follow_ups_kind_check CHECK (kind IN ('email', 'call', 'conversation', 'note')),
  CONSTRAINT prospect_follow_ups_note_check CHECK (length(btrim(note)) BETWEEN 1 AND 2000),
  CONSTRAINT prospect_follow_ups_status_check CHECK (status IN ('contacted', 'qualified', 'closed')),
  CONSTRAINT prospect_follow_ups_next_check CHECK (next_on IS NULL OR status <> 'closed')
);
COMMENT ON TABLE public.prospect_follow_ups IS 'What staff did about a prospect and when to look again';
CREATE INDEX prospect_follow_ups_prospect_idx ON public.prospect_follow_ups (prospect_id, created_at);
CREATE INDEX prospect_follow_ups_author_idx ON public.prospect_follow_ups (author_id);

CREATE TABLE public.program_page_visits (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  program_id uuid NOT NULL REFERENCES public.programs(id),
  visited_on date NOT NULL,
  source text NOT NULL,
  medium text NOT NULL,
  campaign text NOT NULL,
  visits integer NOT NULL,
  CONSTRAINT program_page_visits_day_key UNIQUE (program_id, visited_on, source, medium, campaign),
  CONSTRAINT program_page_visits_count_check CHECK (visits > 0),
  CONSTRAINT program_page_visits_origin_check CHECK (length(source) <= 80 AND length(medium) <= 80 AND length(campaign) <= 80)
);
COMMENT ON TABLE public.program_page_visits IS 'How often a public program page was opened, by day and source';

CREATE TABLE public.program_arrivals (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  deployment_id uuid NOT NULL REFERENCES public.deployments(id),
  source text NOT NULL,
  medium text NOT NULL,
  campaign text NOT NULL,
  CONSTRAINT program_arrivals_person_deployment_key UNIQUE (person_id, deployment_id),
  CONSTRAINT program_arrivals_origin_check CHECK (length(source) <= 80 AND length(medium) <= 80 AND length(campaign) <= 80)
);
COMMENT ON TABLE public.program_arrivals IS 'Where a signed-in person came from when they first opened an offering';
CREATE INDEX program_arrivals_deployment_idx ON public.program_arrivals (deployment_id);

ALTER TABLE public.prospect_inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prospect_follow_ups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.program_page_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.program_arrivals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.prospect_inquiries, public.prospect_follow_ups, public.program_page_visits, public.program_arrivals FROM PUBLIC, becomuna_app;

-- Matching a prospect's address to the person who later applied with it.
CREATE INDEX person_contacts_verified_email_idx ON public.person_contacts (lower(btrim(value))) WHERE kind = 'email' AND verified_at IS NOT NULL;

ALTER TABLE public.calendar_guest_deliveries
  ADD COLUMN inquiry_id uuid REFERENCES public.prospect_inquiries(id),
  DROP CONSTRAINT calendar_guest_deliveries_recipient_check,
  ADD CONSTRAINT calendar_guest_deliveries_recipient_check CHECK (num_nonnulls(guest_id, reference_id, inquiry_id) = 1),
  ADD CONSTRAINT calendar_guest_deliveries_inquiry_id_sequence_key UNIQUE (inquiry_id, sequence),
  DROP CONSTRAINT calendar_guest_deliveries_kind_allowed,
  ADD CONSTRAINT calendar_guest_deliveries_kind_allowed CHECK (
    kind IN ('invitation', 'update', 'cancellation', 'removal', 'reference_request', 'reference_reminder', 'inquiry_received', 'program_opened', 'program_closing')
    AND (kind IN ('reference_request', 'reference_reminder')) = (reference_id IS NOT NULL)
    AND (kind IN ('inquiry_received', 'program_opened', 'program_closing')) = (inquiry_id IS NOT NULL));

-- 1. What the public may read ------------------------------------------------------

-- The offerings a public program page lists, and whether someone can apply or
-- join now. closes_at is when that ends, and empty when no end is set.
CREATE FUNCTION becomuna_auth.program_public_deployments(p_program uuid)
RETURNS TABLE (deployment_id uuid, operation_id uuid, starts_at timestamptz, open_now boolean, closes_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT d.id, d.operation_id, d.starts_at, applying.open OR coalesce(w.open_windows, 0) > 0,
    CASE WHEN applying.open THEN (SELECT aw.closes_at FROM application_windows aw WHERE aw.deployment_id = d.id) ELSE w.closes_at END
  FROM (SELECT v.id FROM programs p
      JOIN program_versions v ON v.program_id = p.id AND v.state = 'published'
      JOIN program_version_releases r ON r.program_version_id = v.id AND r.page_live AND r.registration_open
      WHERE p.id = p_program AND p.status = 'active' ORDER BY v.revision DESC LIMIT 1) version
  JOIN offering_versions ov ON ov.program_version_id = version.id AND ov.state = 'published'
  JOIN offerings f ON f.id = ov.offering_id AND f.status = 'available'
  JOIN deployments d ON d.offering_version_id = ov.id AND d.state = 'active' AND (d.ends_at IS NULL OR d.ends_at > now())
  JOIN operations op ON op.id = d.operation_id AND op.status = 'active'
  JOIN organizations org ON org.id = op.operator_id AND org.status = 'active'
  CROSS JOIN LATERAL (SELECT becomuna_auth.deployment_applications_open(d.id) AS open) applying
  LEFT JOIN LATERAL (
    SELECT count(*) AS open_windows, CASE WHEN bool_or(c.closes_at IS NULL) THEN NULL ELSE max(c.closes_at) END AS closes_at
    FROM registration_windows c
    WHERE c.deployment_id = d.id AND c.state = 'open' AND c.audience = 'open'
      AND c.opens_at <= now() AND (c.closes_at IS NULL OR c.closes_at > now())
  ) w ON true
  WHERE coalesce(w.open_windows, 0) > 0 OR becomuna_auth.deployment_announced(d.id)
$$;

-- Every program with a live public page, by title.
CREATE FUNCTION becomuna_auth.public_programs(p_search text, p_limit integer, p_after uuid)
RETURNS TABLE (program_id uuid, title text, organization_name text, summary text, next_starts_at timestamptz, open_now boolean, closes_at timestamptz, time_zone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH live AS MATERIALIZED (
    SELECT p.id, p.title, o.name AS organization_name, coalesce(nullif(btrim(s.page_summary), ''), nullif(btrim(s.page_headline), '')) AS summary
    FROM programs p JOIN organizations o ON o.id = p.publisher_id
    JOIN LATERAL (SELECT v.id FROM program_versions v JOIN program_version_releases r ON r.program_version_id = v.id AND r.page_live
      WHERE v.program_id = p.id AND v.state = 'published' ORDER BY v.revision DESC LIMIT 1) version ON true
    LEFT JOIN program_version_settings s ON s.program_version_id = version.id
    WHERE p.status = 'active'
      AND (nullif(btrim(p_search), '') IS NULL OR position(lower(btrim(p_search)) IN lower(concat_ws(' ', p.title, o.name, s.page_headline, s.page_summary))) > 0)
  ), page AS MATERIALIZED (
    SELECT l.* FROM live l
    WHERE p_after IS NULL OR (lower(l.title), l.id) > (SELECT lower(x.title), x.id FROM programs x WHERE x.id = p_after)
    ORDER BY lower(l.title), l.id LIMIT greatest(1, least(coalesce(p_limit, 25), 1001))
  )
  SELECT page.id, page.title, page.organization_name, page.summary, dates.next_starts_at, coalesce(dates.open_now, false), dates.closes_at,
    becomuna_auth.school_office_timezone(dates.operation_id)
  FROM page LEFT JOIN LATERAL (
    SELECT (array_agg(d.starts_at ORDER BY d.starts_at, d.deployment_id) FILTER (WHERE d.starts_at > now()))[1] AS next_starts_at,
      bool_or(d.open_now) AS open_now,
      CASE WHEN NOT coalesce(bool_or(d.open_now AND d.closes_at IS NULL), false) THEN max(d.closes_at) FILTER (WHERE d.open_now) END AS closes_at,
      (array_agg(d.operation_id ORDER BY d.starts_at, d.deployment_id))[1] AS operation_id
    FROM becomuna_auth.program_public_deployments(page.id) d) dates ON true
  ORDER BY lower(page.title), page.id
$$;

-- The live public page an offering is listed on, so a link to the offering
-- opens for someone who has not signed in.
CREATE FUNCTION becomuna_auth.public_deployment_program(p_deployment uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT f.program_id FROM deployments d JOIN offering_versions ov ON ov.id = d.offering_version_id JOIN offerings f ON f.id = ov.offering_id
  WHERE d.id = p_deployment AND EXISTS (SELECT 1 FROM becomuna_auth.program_public_deployments(f.program_id) x WHERE x.deployment_id = d.id)
$$;

-- Whose enrollment staff answer a question: those of the offering asked about,
-- then of the first offering, then of the organization that publishes the
-- program. Nothing when nobody there does enrollment.
CREATE FUNCTION becomuna_auth.program_inquiry_operation(p_program uuid, p_deployment uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT x.operation_id FROM (
    SELECT d.operation_id, CASE WHEN d.deployment_id = p_deployment THEN 0 ELSE 1 END AS place, d.starts_at, d.deployment_id AS id
    FROM becomuna_auth.program_public_deployments(p_program) d
    UNION ALL
    SELECT o.id, 2, NULL, o.id FROM programs p JOIN organizations org ON org.id = p.publisher_id AND org.status = 'active'
    JOIN operations o ON o.operator_id = org.id AND o.status = 'active' WHERE p.id = p_program) x
  WHERE EXISTS (SELECT 1 FROM becomuna_auth.notification_enrollment_staff(x.operation_id))
  ORDER BY x.place, x.starts_at NULLS LAST, x.id LIMIT 1
$$;

CREATE FUNCTION becomuna_auth.program_updates_consent(p_organization_name text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT 'Email me about this program: when places open and before they close. '||p_organization_name||' uses my address only for this, and I can stop these emails at any time.'
$$;

-- An event anyone may come to that has not ended.
CREATE FUNCTION becomuna_auth.open_public_event(p_event uuid)
RETURNS SETOF becomuna_auth.organization_event
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT ev.* FROM becomuna_auth.organization_event_record(p_event) ev
  JOIN operations op ON op.id = ev.operation_id AND op.status = 'active'
  JOIN organizations org ON org.id = op.operator_id AND org.status = 'active'
  WHERE ev.visibility = 'public' AND ev.publication_state = 'published' AND ev.event_state = 'scheduled' AND ev.ends_at > now()
$$;

-- What a visitor can do besides applying: ask, hear when places open, and come
-- to an information event. No staff member is named.
CREATE FUNCTION becomuna_auth.public_program_contact(p_program uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH program AS MATERIALIZED (
    SELECT p.id, answers.operation_id IS NOT NULL AS answered, answers.operation_id, coalesce(answers.name, publisher.name) AS name
    FROM programs p JOIN organizations publisher ON publisher.id = p.publisher_id
    LEFT JOIN LATERAL (SELECT o.id AS operation_id, org.name FROM operations o JOIN organizations org ON org.id = o.operator_id
      WHERE o.id = becomuna_auth.program_inquiry_operation(p.id, NULL)) answers ON true
    WHERE p.id = p_program AND becomuna_auth.public_program_page(p.id) IS NOT NULL
  ), events AS MATERIALIZED (
    SELECT i.id, i.title, i.description, e.starts_at, e.ends_at, c.timezone, s.name AS site_name, row_number() OVER (ORDER BY e.starts_at, i.id) AS place
    FROM calendars c JOIN calendar_events e ON e.calendar_id = c.id AND e.kind = 'community_event' AND e.state = 'scheduled' AND e.ends_at > now()
    JOIN interest_events i ON i.event_id = e.id AND i.purpose = 'recruitment' AND i.visibility = 'public' AND i.publication_state = 'published'
    LEFT JOIN sites s ON s.id = i.site_id
    WHERE c.owner_person_id IS NULL AND c.operation_id IN (SELECT operation_id FROM program
      UNION SELECT d.operation_id FROM program CROSS JOIN LATERAL becomuna_auth.program_public_deployments(program.id) d)
  )
  SELECT jsonb_build_object('acceptsQuestions', program.answered, 'organizationName', program.name,
    'consentText', becomuna_auth.program_updates_consent(program.name),
    'events', coalesce((SELECT jsonb_agg(jsonb_build_object('eventId', e.id, 'title', e.title, 'description', e.description, 'startsAt', e.starts_at,
      'endsAt', e.ends_at, 'timeZone', e.timezone, 'siteName', e.site_name) ORDER BY e.place) FROM events e WHERE e.place <= 6), '[]'::jsonb),
    'moreEvents', EXISTS (SELECT 1 FROM events e WHERE e.place > 6))
  FROM program
$$;

-- 2. What the public may send -------------------------------------------------------

-- Where a visitor came from, in the words of the link they followed, or the
-- name of the website that sent them. Empty when they came directly.
CREATE FUNCTION becomuna_auth.visit_origin(p_from jsonb)
RETURNS TABLE (source text, medium text, campaign text)
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(nullif(said.source, ''), nullif(said.referrer, ''), ''), said.medium, said.campaign
  FROM (SELECT left(lower(btrim(regexp_replace(coalesce(p_from->>'source', ''), '[[:cntrl:][:space:]]+', ' ', 'g'))), 80) AS source,
    left(lower(btrim(regexp_replace(coalesce(p_from->>'medium', ''), '[[:cntrl:][:space:]]+', ' ', 'g'))), 80) AS medium,
    left(lower(btrim(regexp_replace(coalesce(p_from->>'campaign', ''), '[[:cntrl:][:space:]]+', ' ', 'g'))), 80) AS campaign,
    left(regexp_replace(lower(btrim(coalesce(p_from->>'referrer', ''))), '^www[.]|[^a-z0-9.-]', '', 'g'), 80) AS referrer) said
$$;

-- Counts one opening of the page. Invented sources cannot fill the table: after
-- fifty in a day the rest of that program's day is counted together.
CREATE FUNCTION becomuna_auth.record_program_page_visit(p_program uuid, p_from jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_from record; v_day date; v_zone text;
BEGIN
  IF becomuna_auth.public_program_page(p_program) IS NULL THEN RETURN false; END IF;
  SELECT coalesce((SELECT becomuna_auth.school_office_timezone(d.operation_id) FROM becomuna_auth.program_public_deployments(p_program) d ORDER BY d.starts_at NULLS LAST, d.deployment_id LIMIT 1),
    (SELECT becomuna_auth.school_office_timezone(o.id) FROM programs p JOIN operations o ON o.operator_id = p.publisher_id AND o.status = 'active' WHERE p.id = p_program ORDER BY o.created_at, o.id LIMIT 1), 'UTC') INTO v_zone;
  v_day := (now() AT TIME ZONE v_zone)::date;
  SELECT * INTO v_from FROM becomuna_auth.visit_origin(p_from);
  UPDATE program_page_visits v SET visits = v.visits + 1
  WHERE v.program_id = p_program AND v.visited_on = v_day AND v.source = v_from.source AND v.medium = v_from.medium AND v.campaign = v_from.campaign;
  IF FOUND THEN RETURN true; END IF;
  IF (SELECT count(*) FROM program_page_visits v WHERE v.program_id = p_program AND v.visited_on = v_day) >= 50 THEN
    SELECT 'other' AS source, '' AS medium, '' AS campaign INTO v_from;
  END IF;
  INSERT INTO program_page_visits AS v (id, program_id, visited_on, source, medium, campaign, visits)
  VALUES (gen_random_uuid(), p_program, v_day, v_from.source, v_from.medium, v_from.campaign, 1)
  ON CONFLICT (program_id, visited_on, source, medium, campaign) DO UPDATE SET visits = v.visits + 1;
  RETURN true;
END $$;

-- The prospect of an email address, made when the organization has none.
-- Someone who asks again is waiting for an answer again.
CREATE FUNCTION becomuna_auth.asking_prospect(p_owner uuid, p_email text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_prospect uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(303, hashtext(p_owner::text||':'||p_email));
  SELECT p.id INTO v_prospect FROM prospects p
  WHERE p.owner_id = p_owner AND p.contact_kind = 'email' AND lower(btrim(p.contact_value)) = p_email ORDER BY p.created_at, p.id LIMIT 1;
  IF v_prospect IS NULL THEN
    v_prospect := md5('website-inquiry-prospect:'||p_owner::text||':'||p_email)::uuid;
    INSERT INTO prospects(id, owner_id, contact_kind, contact_value, status) VALUES (v_prospect, p_owner, 'email', p_email, 'new');
  ELSE
    UPDATE prospects p SET status = 'new' WHERE p.id = v_prospect AND p.status = 'closed';
  END IF;
  RETURN v_prospect;
END $$;

-- Anonymous writes: what one program or event, and one address, may send.
CREATE FUNCTION becomuna_auth.assert_inquiry_allowed(p_operation uuid, p_name text, p_email text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF p_operation IS NULL THEN RAISE EXCEPTION 'questions are not taken here' USING ERRCODE = 'no_data_found'; END IF;
  IF length(btrim(coalesce(p_name, ''))) NOT BETWEEN 1 AND 160 OR length(p_email) > 200
    OR coalesce(p_email, '') !~ '^[a-z0-9.!#$%&''*+/=?^_{|}~-]+@[a-z0-9-]+([.][a-z0-9-]+)*[.][a-z]{2,63}$' THEN
    RAISE EXCEPTION 'inquiry is incomplete' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(3031, hashtext(p_operation::text));
  IF (SELECT count(*) FROM prospect_inquiries q WHERE q.operation_id = p_operation AND q.created_at > clock_timestamp() - interval '1 minute') >= 30
    OR (SELECT count(*) FROM prospects p JOIN prospect_inquiries q ON q.prospect_id = p.id
      WHERE p.owner_id = (SELECT o.operator_id FROM operations o WHERE o.id = p_operation) AND lower(btrim(p.contact_value)) = p_email
        AND q.created_at > clock_timestamp() - interval '1 day') >= 8 THEN
    RAISE EXCEPTION 'too many inquiries' USING ERRCODE = 'check_violation';
  END IF;
END $$;

CREATE FUNCTION becomuna_auth.submit_program_inquiry(
  p_id uuid, p_program uuid, p_deployment uuid, p_name text, p_email text, p_message text, p_keep_informed boolean, p_from jsonb
) RETURNS TABLE (inquiry_id uuid, submitted_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_email text := lower(btrim(p_email)); v_message text := nullif(btrim(p_message), ''); v_operation uuid; v_owner uuid; v_owner_name text; v_from record; v_existing prospect_inquiries%ROWTYPE;
BEGIN
  SELECT * INTO v_existing FROM prospect_inquiries q WHERE q.id = p_id;
  IF FOUND THEN
    IF v_existing.program_id IS DISTINCT FROM p_program OR v_existing.deployment_id IS DISTINCT FROM p_deployment OR v_existing.guest_id IS NOT NULL
      OR v_existing.name <> btrim(p_name) OR v_existing.message IS DISTINCT FROM v_message OR (v_existing.consent_text IS NOT NULL) IS DISTINCT FROM coalesce(p_keep_informed, false)
      OR (SELECT lower(btrim(p.contact_value)) FROM prospects p WHERE p.id = v_existing.prospect_id) IS DISTINCT FROM v_email THEN
      RAISE EXCEPTION 'inquiry payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT v_existing.id, v_existing.created_at; RETURN;
  END IF;
  IF becomuna_auth.public_program_page(p_program) IS NULL
    OR (p_deployment IS NOT NULL AND NOT EXISTS (SELECT 1 FROM becomuna_auth.program_public_deployments(p_program) d WHERE d.deployment_id = p_deployment)) THEN
    RAISE EXCEPTION 'program is not public' USING ERRCODE = 'no_data_found';
  END IF;
  v_operation := becomuna_auth.program_inquiry_operation(p_program, p_deployment);
  IF length(v_message) > 4000 OR (v_message IS NULL AND p_keep_informed IS NOT TRUE) THEN RAISE EXCEPTION 'inquiry is incomplete' USING ERRCODE = 'check_violation'; END IF;
  PERFORM becomuna_auth.assert_inquiry_allowed(v_operation, p_name, v_email);
  SELECT org.id, org.name INTO v_owner, v_owner_name FROM operations o JOIN organizations org ON org.id = o.operator_id WHERE o.id = v_operation;
  SELECT * INTO v_from FROM becomuna_auth.visit_origin(p_from);
  RETURN QUERY INSERT INTO prospect_inquiries AS q (id, prospect_id, operation_id, program_id, deployment_id, name, message, consent_text, places_open, source, medium, campaign, access_token)
  VALUES (p_id, becomuna_auth.asking_prospect(v_owner, v_email), v_operation, p_program, p_deployment, btrim(p_name), v_message,
    CASE WHEN p_keep_informed THEN becomuna_auth.program_updates_consent(v_owner_name) END,
    EXISTS (SELECT 1 FROM becomuna_auth.program_public_deployments(p_program) d WHERE d.open_now AND (p_deployment IS NULL OR d.deployment_id = p_deployment)),
    v_from.source, v_from.medium, v_from.campaign, gen_random_uuid())
  RETURNING q.id, q.created_at;
END $$;

-- Someone without an account signs up for a public event. They become an
-- accepted guest of the event, so the invitation email, the calendar file,
-- later changes and the link to decline are those every outside guest has.
CREATE FUNCTION becomuna_auth.register_public_event_guest(
  p_id uuid, p_event uuid, p_program uuid, p_name text, p_email text, p_from jsonb
) RETURNS TABLE (inquiry_id uuid, submitted_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_email text := lower(btrim(p_email)); v_event becomuna_auth.organization_event; v_guest calendar_guests%ROWTYPE; v_inviter uuid; v_program uuid; v_from record; v_existing record;
BEGIN
  PERFORM pg_advisory_xact_lock(186, hashtext(p_event::text));
  SELECT q.id, q.created_at, g.email, g.event_id INTO v_existing FROM prospect_inquiries q JOIN calendar_guests g ON g.id = q.guest_id WHERE q.id = p_id;
  SELECT * INTO v_event FROM becomuna_auth.open_public_event(p_event);
  IF v_existing.id IS NOT NULL THEN
    IF v_existing.email IS DISTINCT FROM v_email OR v_existing.event_id IS DISTINCT FROM (SELECT i.event_id FROM interest_events i WHERE i.id = p_event) THEN
      RAISE EXCEPTION 'inquiry payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT v_existing.id::uuid, v_existing.created_at::timestamptz; RETURN;
  END IF;
  IF v_event.event_id IS NULL THEN RAISE EXCEPTION 'event is not open to the public' USING ERRCODE = 'no_data_found'; END IF;
  PERFORM becomuna_auth.assert_inquiry_allowed(v_event.operation_id, p_name, v_email);
  v_program := CASE WHEN becomuna_auth.public_program_page(p_program) IS NOT NULL THEN p_program END;
  SELECT * INTO v_from FROM becomuna_auth.visit_origin(p_from);
  -- The invitation email is from the organizer, as for every outside guest.
  v_inviter := coalesce(v_event.organizer_person_id, (SELECT min(s::text)::uuid FROM becomuna_auth.notification_enrollment_staff(v_event.operation_id) s));
  IF v_inviter IS NULL THEN RAISE EXCEPTION 'questions are not taken here' USING ERRCODE = 'no_data_found'; END IF;
  SELECT * INTO v_guest FROM calendar_guests g WHERE g.event_id = v_event.calendar_event_id AND g.email = v_email FOR UPDATE;
  IF v_guest.id IS NULL THEN
    IF (SELECT count(*) FROM calendar_guests g WHERE g.event_id = v_event.calendar_event_id AND g.removed_at IS NULL) >= 2000 THEN
      RAISE EXCEPTION 'event sign-up limit reached' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO calendar_guests(id, event_id, email, access_token, invited_by, invited_at, response_state, responded_at)
    VALUES (gen_random_uuid(), v_event.calendar_event_id, v_email, gen_random_uuid(), v_inviter, clock_timestamp(), 'accepted', clock_timestamp()) RETURNING * INTO v_guest;
  ELSIF v_guest.removed_at IS NOT NULL THEN
    RAISE EXCEPTION 'event is not open to the public' USING ERRCODE = 'no_data_found';
  ELSE
    UPDATE calendar_guests g SET response_state = 'accepted', responded_at = clock_timestamp() WHERE g.id = v_guest.id AND g.response_state <> 'accepted';
  END IF;
  -- Signing up again changes nothing and sends nothing more.
  SELECT q.id, q.created_at INTO v_existing FROM prospect_inquiries q WHERE q.guest_id = v_guest.id;
  IF FOUND THEN RETURN QUERY SELECT p_id, v_existing.created_at::timestamptz; RETURN; END IF;
  INSERT INTO prospect_inquiries(id, prospect_id, operation_id, program_id, guest_id, name, places_open, source, medium, campaign, access_token)
  VALUES (p_id, becomuna_auth.asking_prospect(v_event.organization_id, v_email), v_event.operation_id, v_program, v_guest.id, btrim(p_name), false, v_from.source, v_from.medium, v_from.campaign, gen_random_uuid());
  IF NOT EXISTS (SELECT 1 FROM calendar_guest_deliveries d WHERE d.guest_id = v_guest.id) THEN PERFORM becomuna_auth.queue_calendar_guest_email(v_guest.id, 'invitation'); END IF;
  RETURN QUERY SELECT q.id, q.created_at FROM prospect_inquiries q WHERE q.id = p_id;
END $$;

-- 3. Telling staff ----------------------------------------------------------------------

-- One notice until it is read, however many people ask meanwhile. The website
-- form tells staff the same way.
CREATE FUNCTION becomuna_auth.notify_prospect_inquiry() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.prospect_id IS NULL THEN RETURN NEW; END IF;
  INSERT INTO public.notifications(id, person_id, kind, payload, state)
  SELECT DISTINCT ON (staff.person_id) md5('prospect-inquiry:'||NEW.id::text||':'||staff.person_id::text)::uuid, staff.person_id, 'workflow',
    jsonb_build_object('event', 'prospect.inquiry.received', 'prospectId', NEW.prospect_id::text, 'operationId', o.id::text), 'unread'
  FROM public.prospects p JOIN public.operations o ON o.operator_id = p.owner_id AND o.status = 'active'
  CROSS JOIN LATERAL becomuna_auth.notification_enrollment_staff(o.id) AS staff(person_id)
  WHERE p.id = NEW.prospect_id AND (TG_TABLE_NAME <> 'prospect_inquiries' OR o.id = (to_jsonb(NEW)->>'operation_id')::uuid)
    AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.person_id = staff.person_id AND n.kind = 'workflow' AND n.state = 'unread'
      AND n.payload->>'event' = 'prospect.inquiry.received' AND n.payload->>'operationId' = o.id::text)
  ORDER BY staff.person_id, o.created_at, o.id
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER prospect_inquiries_notify AFTER INSERT ON public.prospect_inquiries FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_prospect_inquiry();
CREATE TRIGGER website_form_submissions_notify AFTER INSERT ON public.website_form_submissions FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_prospect_inquiry();

-- As before, with the new notice.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event'='account.sign_in.new_device' THEN 'New sign-in to your account'
    WHEN p_kind='other' AND p_payload->>'event'='account.sessions.revoked_by_administrator' THEN 'Signed out by an administrator'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN CASE p_payload->>'context'
      WHEN 'appointment' THEN 'Upcoming appointment'
      WHEN 'class_session' THEN 'Upcoming class session'
      WHEN 'study_group' THEN 'Upcoming study group session'
      WHEN 'organization_event' THEN 'Upcoming event' END
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'Assignment due tomorrow'
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'Your teacher reopened an assignment'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN CASE p_payload->>'stage'
      WHEN 'ending' THEN 'Launch approval ending soon'
      WHEN 'ended' THEN 'Launch approval ended'
      WHEN 'withdrawn' THEN 'Launch approval withdrawn' END
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN CASE p_payload->>'stage'
      WHEN 'expiring' THEN 'Site document expiring soon'
      WHEN 'expired' THEN 'Site document expired' END
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'New message'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'Message reported'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'New class announcement'
    WHEN p_kind='announcement' AND p_payload->>'source'='organization_announcement' THEN 'New announcement'
    WHEN p_kind='reminder' AND p_payload->>'source'='class_starting' THEN 'Your class starts soon'
    WHEN p_kind='reminder' AND p_payload->>'source'='application_waiting' THEN 'Your application still needs information'
    WHEN p_kind='reminder' AND p_payload->>'source'='offer_ending' THEN 'Your offer ends soon'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' AND p_payload->>'stage'='overdue' THEN 'Safety alert still waiting'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' AND p_payload->>'stage'='unattended' THEN 'Safety alert not answered'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' THEN 'Safety alert needs attention'
    WHEN p_kind='safety' AND p_payload->>'source'='organization_alert' THEN 'Urgent notice'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' AND p_payload->>'stage'='overdue' THEN 'Safety report still waiting'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' AND p_payload->>'stage'='unattended' THEN 'Safety report not taken up'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' THEN 'New safety report to review'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.fulfilled' THEN 'Purchase complete'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.refunded' THEN 'Refund issued'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN CASE p_payload->>'context'||'.'||(p_payload->>'change')
        WHEN 'appointment.rescheduled' THEN 'Appointment rescheduled'
        WHEN 'appointment.cancelled' THEN 'Appointment cancelled'
        WHEN 'class_session.rescheduled' THEN 'Class session rescheduled'
        WHEN 'class_session.cancelled' THEN 'Class session cancelled'
        WHEN 'study_group.scheduled' THEN 'Study group session scheduled'
        WHEN 'study_group.rescheduled' THEN 'Study group session rescheduled'
        WHEN 'study_group.cancelled' THEN 'Study group session cancelled'
        WHEN 'organization_event.rescheduled' THEN 'Event rescheduled'
        WHEN 'organization_event.cancelled' THEN 'Event cancelled'
        WHEN 'organization_event.invited' THEN 'Event invitation' END
      WHEN 'conference.class.clash' THEN 'Class clashes with your conference'
      WHEN 'study_group.invited' THEN 'Study group invitation'
      WHEN 'study_group.permission.requested' THEN 'Your permission is needed for a study group'
      WHEN 'study_group.permission.granted' THEN 'You can take part in a study group'
      WHEN 'attendance.excuse.reviewed' THEN CASE p_payload->>'decision'
        WHEN 'approved' THEN 'Absence excuse approved'
        WHEN 'denied' THEN 'Absence excuse declined' END
      WHEN 'attendance.notice.acknowledged' THEN 'Absence notice acknowledged'
      WHEN 'attendance.absence.recorded' THEN 'Absence recorded'
      WHEN 'attendance.letter.sent' THEN 'Attendance letter'
      WHEN 'enrollment.changed' THEN CASE p_payload->>'state'
        WHEN 'active' THEN 'Enrollment confirmed'
        WHEN 'withdrawn' THEN 'Enrollment withdrawn'
        WHEN 'transferred' THEN 'Enrollment transferred'
        WHEN 'completed' THEN 'Enrollment completed'
        WHEN 'cancelled' THEN 'Enrollment cancelled' END
      WHEN 'class.seat.offered' THEN 'A class seat is being held'
      WHEN 'admission.application.submitted' THEN 'New application to review'
      WHEN 'prospect.inquiry.received' THEN 'New question or interest in a program'
      WHEN 'admission.decided' THEN 'Admission decision'
      WHEN 'admission.offer.responded' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Admission offer accepted'
        WHEN 'declined' THEN 'Admission offer declined' END
      WHEN 'admission.offer.changed' THEN CASE p_payload->>'state'
        WHEN 'expired' THEN 'Admission offer expired'
        WHEN 'withdrawn' THEN 'Admission offer withdrawn' END
      WHEN 'admission.information.requested' THEN 'More information needed for an application'
      WHEN 'requirement.changed' THEN CASE p_payload->>'state'
        WHEN 'satisfied' THEN 'Program requirement met'
        WHEN 'waived' THEN 'Program requirement waived'
        WHEN 'cancelled' THEN 'Program requirement removed'
        WHEN 'expired' THEN 'Program requirement expired' END
      WHEN 'assessment.scorer.appointed' THEN 'You were asked to score an assessment'
      WHEN 'assessment.access.granted' THEN 'An assessment is open to you'
      WHEN 'health.update.submitted' THEN CASE p_payload->>'stage'
        WHEN 'overdue' THEN 'Health update still waiting'
        WHEN 'unattended' THEN 'Health update not reviewed'
        ELSE 'Health update to review' END
      WHEN 'health.update.reviewed' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Health update accepted'
        WHEN 'returned' THEN 'Health update returned' END
      WHEN 'health.visit.recorded' THEN 'Health visit recorded'
      WHEN 'support.referral.submitted' THEN CASE p_payload->>'stage'
        WHEN 'overdue' THEN 'Support referral still waiting'
        WHEN 'unattended' THEN 'Support referral not taken up'
        ELSE 'New support referral' END
      WHEN 'support.referral.answered' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Support referral accepted'
        WHEN 'declined' THEN 'Support referral declined'
        WHEN 'completed' THEN 'Support referral completed' END
      WHEN 'custody.release.requested' THEN CASE p_payload->>'stage'
        WHEN 'overdue' THEN 'Custody hold request still waiting'
        WHEN 'unattended' THEN 'Custody hold request not reviewed'
        ELSE 'Custody hold request to review' END
      WHEN 'custody.release.decided' THEN CASE p_payload->>'state'
        WHEN 'approved' THEN 'Custody hold lifted'
        WHEN 'declined' THEN 'Custody hold kept' END
      END
    WHEN p_kind='academic' THEN CASE p_payload->>'source'
      WHEN 'report_card' THEN CASE p_payload->>'event'
        WHEN 'published' THEN 'Report card published'
        WHEN 'corrected' THEN 'Report card corrected' END
      WHEN 'learning_credential' THEN CASE p_payload->>'event'
        WHEN 'issued' THEN 'Credential issued'
        WHEN 'reissued' THEN 'Credential replaced'
        WHEN 'revoked' THEN 'Credential revoked' END
      WHEN 'grade' THEN CASE p_payload->>'event'
        WHEN 'feedback' THEN 'New feedback'
        WHEN 'missing' THEN 'Missing work'
        WHEN 'corrected' THEN 'Grade updated'
        WHEN 'released' THEN CASE WHEN p_payload->>'hasFeedback'='true'
          THEN 'Grade and feedback released' ELSE 'Grade released' END
        END
      END
  END
$function$;
CREATE OR REPLACE FUNCTION becomuna_auth.notification_class(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event' IN (
      'account.sign_in.new_device','account.sessions.revoked_by_administrator')
      THEN 'security'
    WHEN p_kind='academic' AND p_payload->>'source'='grade' THEN
      CASE WHEN p_payload->>'event'='missing' THEN 'action_required' ELSE 'activity' END
    WHEN p_kind='academic' AND p_payload->>'source' IN ('report_card','learning_credential')
      THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'action_required'
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'action_required'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'activity'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'action_required'
    WHEN p_kind='announcement' AND p_payload->>'source' IN ('class_announcement','organization_announcement') THEN 'activity'
    WHEN p_kind='reminder' AND p_payload->>'source' IN ('class_starting','application_waiting','offer_ending') THEN 'action_required'
    WHEN p_kind='safety' AND p_payload->>'source' IN ('organization_alert','safety_alert','safeguarding_report') THEN 'emergency'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN 'action_required'
      WHEN 'conference.class.clash' THEN 'action_required'
      WHEN 'study_group.invited' THEN 'action_required'
      WHEN 'study_group.permission.requested' THEN 'action_required'
      WHEN 'study_group.permission.granted' THEN 'action_required'
      WHEN 'attendance.absence.recorded' THEN 'action_required'
      WHEN 'attendance.letter.sent' THEN 'transactional'
      WHEN 'attendance.excuse.reviewed' THEN 'transactional'
      WHEN 'attendance.notice.acknowledged' THEN 'transactional'
      WHEN 'enrollment.changed' THEN 'transactional'
      WHEN 'purchase.fulfilled' THEN 'transactional'
      WHEN 'purchase.refunded' THEN 'transactional'
      WHEN 'class.seat.offered' THEN 'action_required'
      WHEN 'admission.application.submitted' THEN 'action_required'
      WHEN 'prospect.inquiry.received' THEN 'action_required'
      WHEN 'admission.decided' THEN 'transactional'
      WHEN 'admission.offer.responded' THEN 'action_required'
      WHEN 'admission.offer.changed' THEN 'transactional'
      WHEN 'admission.information.requested' THEN 'action_required'
      WHEN 'requirement.changed' THEN 'transactional'
      WHEN 'assessment.scorer.appointed' THEN 'action_required'
      WHEN 'assessment.access.granted' THEN 'action_required'
      WHEN 'health.update.submitted' THEN 'action_required'
      WHEN 'health.visit.recorded' THEN 'action_required'
      WHEN 'support.referral.submitted' THEN 'action_required'
      WHEN 'custody.release.requested' THEN 'action_required'
      WHEN 'health.update.reviewed' THEN 'transactional'
      WHEN 'support.referral.answered' THEN 'transactional'
      WHEN 'custody.release.decided' THEN 'transactional'
      END
  END
$function$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_purpose(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'learning'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'schedule'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('calendar.event.changed','conference.class.clash') THEN 'schedule'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'communications'
    WHEN p_kind='announcement' AND p_payload->>'source' IN ('class_announcement','organization_announcement') THEN 'communications'
    WHEN p_kind='reminder' AND p_payload->>'source' IN ('class_starting','application_waiting','offer_ending') THEN 'learning'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('purchase.fulfilled','purchase.refunded') THEN 'purchases'
    WHEN p_kind='workflow' AND p_payload->>'event' IN (
      'attendance.excuse.reviewed','attendance.notice.acknowledged',
      'attendance.absence.recorded','attendance.letter.sent','enrollment.changed',
      'class.seat.offered','admission.application.submitted','prospect.inquiry.received','admission.decided','admission.offer.responded',
      'admission.offer.changed','admission.information.requested','requirement.changed',
      'assessment.scorer.appointed','assessment.access.granted',
      'health.update.submitted','health.update.reviewed','health.visit.recorded',
      'support.referral.submitted','support.referral.answered',
      'custody.release.requested','custody.release.decided',
      'study_group.invited','study_group.permission.requested','study_group.permission.granted') THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source' IN (
      'report_card','learning_credential','grade') THEN 'learning'
  END
$function$;

-- 4. What staff see and do ----------------------------------------------------------------

-- Everyone who asks any site of the organization is in this list, so leading
-- one site of several does not open it. The rule of list_website_inquiries.
CREATE FUNCTION becomuna_auth.may_follow_prospects(p_operation uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT becomuna_auth.school_ops_staff(p_operation, 'write_enrollment')
    AND (becomuna_auth.broad_role_permission(p_operation, NULL, NULL, 'write_enrollment') OR NOT becomuna_auth.site_leader_permission(p_operation, NULL, NULL, 'write_enrollment'))
$$;
CREATE FUNCTION becomuna_auth.assert_prospects_readable(p_operation uuid) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.may_follow_prospects(p_operation) AND NOT becomuna_auth.school_ops_staff(p_operation, 'read_academic_record') THEN
    RAISE EXCEPTION 'inquiries not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN (SELECT o.operator_id FROM operations o WHERE o.id = p_operation);
END $$;

-- How far the person behind a prospect came with this organization, or with
-- one of its programs: matched by the address they asked with, once verified.
CREATE FUNCTION becomuna_auth.prospect_progress(p_prospect uuid, p_program uuid)
RETURNS TABLE (applied boolean, enrolled boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH people AS MATERIALIZED (
    SELECT p.owner_id, p.person_id FROM prospects p WHERE p.id = p_prospect AND p.person_id IS NOT NULL
    UNION SELECT p.owner_id, pc.person_id FROM prospects p JOIN person_contacts pc ON pc.kind = 'email' AND pc.verified_at IS NOT NULL AND lower(btrim(pc.value)) = lower(btrim(p.contact_value))
    WHERE p.id = p_prospect AND p.contact_kind = 'email')
  SELECT EXISTS (SELECT 1 FROM people x JOIN applications a ON a.person_id = x.person_id AND a.submitted_at IS NOT NULL
      JOIN deployments d ON d.id = a.deployment_id JOIN operations o ON o.id = d.operation_id AND o.operator_id = x.owner_id
      JOIN offering_versions ov ON ov.id = d.offering_version_id JOIN offerings f ON f.id = ov.offering_id WHERE p_program IS NULL OR f.program_id = p_program),
    EXISTS (SELECT 1 FROM people x JOIN enrollments e ON e.person_id = x.person_id AND e.state IN ('active', 'completed')
      JOIN deployments d ON d.id = e.deployment_id JOIN operations o ON o.id = d.operation_id AND o.operator_id = x.owner_id
      JOIN offering_versions ov ON ov.id = d.offering_version_id JOIN offerings f ON f.id = ov.offering_id WHERE p_program IS NULL OR f.program_id = p_program)
$$;

-- What a prospect asked, from the program page and from the website form.
CREATE FUNCTION becomuna_auth.prospect_asked(p_prospect uuid)
RETURNS TABLE (entry_id uuid, asked_at timestamptz, kind text, name text, message text, program_id uuid, program_title text, event_title text, keep_informed boolean, updates_stopped boolean, source text, medium text, campaign text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT q.id, q.created_at, CASE WHEN q.guest_id IS NOT NULL THEN 'event' WHEN q.message IS NOT NULL THEN 'question' ELSE 'interest' END, q.name, q.message,
    q.program_id, p.title, e.title, q.consent_text IS NOT NULL, q.updates_stopped_at IS NOT NULL, q.source, q.medium, q.campaign
  FROM prospect_inquiries q LEFT JOIN programs p ON p.id = q.program_id
  LEFT JOIN calendar_guests g ON g.id = q.guest_id LEFT JOIN calendar_events e ON e.id = g.event_id
  WHERE q.prospect_id = p_prospect
  UNION ALL
  SELECT s.id, s.submitted_at, 'website', coalesce(s.response->>'name', ''), nullif(s.response->>'message', ''), NULL, NULL, NULL, false, false, 'website form', '', ''
  FROM website_form_submissions s WHERE s.prospect_id = p_prospect
$$;

CREATE FUNCTION becomuna_auth.list_prospects(p_operation uuid, p_show text, p_search text, p_limit integer, p_after uuid)
RETURNS TABLE (prospect_id uuid, name text, email text, status text, asked_at timestamptz, times_asked integer, kind text, message text, program_title text, event_title text,
  source text, campaign text, next_on date, due boolean, last_follow_up_at timestamptz, applied boolean, enrolled boolean, may_follow boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_owner uuid := becomuna_auth.assert_prospects_readable(p_operation); v_today date := (now() AT TIME ZONE becomuna_auth.school_office_timezone(p_operation))::date; v_may boolean := becomuna_auth.may_follow_prospects(p_operation);
BEGIN
  RETURN QUERY
  WITH asked AS MATERIALIZED (
    SELECT p.id, p.status, coalesce(p.contact_value, '') AS email, last.*, f.next_on, f.created_at AS followed_at
    FROM prospects p
    JOIN LATERAL (SELECT a.asked_at, a.kind, a.name, a.message, a.program_title, a.event_title, a.source, a.campaign, count(*) OVER ()::integer AS times
      FROM becomuna_auth.prospect_asked(p.id) a ORDER BY a.asked_at DESC, a.entry_id LIMIT 1) last ON true
    LEFT JOIN LATERAL (SELECT f.next_on, f.created_at FROM prospect_follow_ups f WHERE f.prospect_id = p.id ORDER BY f.created_at DESC, f.id DESC LIMIT 1) f ON true
    WHERE p.owner_id = v_owner
  ), page AS MATERIALIZED (
    SELECT a.*, progress.applied, progress.enrolled FROM asked a CROSS JOIN LATERAL becomuna_auth.prospect_progress(a.id, NULL) progress
    WHERE (p_after IS NULL OR (a.asked_at, a.id) < (SELECT x.asked_at, x.id FROM asked x WHERE x.id = p_after))
      AND (nullif(btrim(p_search), '') IS NULL OR position(lower(btrim(p_search)) IN lower(concat_ws(' ', a.name, a.email, a.program_title, a.event_title))) > 0)
      AND CASE p_show WHEN 'all' THEN true WHEN 'new' THEN a.status = 'new' AND NOT progress.applied AND NOT progress.enrolled
        WHEN 'due' THEN a.status <> 'closed' AND a.next_on <= v_today ELSE a.status NOT IN ('closed', 'converted') AND NOT progress.applied AND NOT progress.enrolled END
    ORDER BY a.asked_at DESC, a.id DESC LIMIT greatest(1, least(coalesce(p_limit, 25), 101)))
  SELECT x.id, x.name, x.email, x.status, x.asked_at, x.times, x.kind, x.message, x.program_title, x.event_title, x.source, x.campaign, x.next_on,
    coalesce(x.status <> 'closed' AND x.next_on <= v_today, false), x.followed_at, x.applied, x.enrolled, v_may
  FROM page x ORDER BY x.asked_at DESC, x.id DESC;
END $$;

-- One prospect: everything they asked and everything staff did, newest first.
CREATE FUNCTION becomuna_auth.prospect_record(p_operation uuid, p_prospect uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_owner uuid := becomuna_auth.assert_prospects_readable(p_operation); v_record jsonb;
BEGIN
  SELECT jsonb_build_object('prospectId', p.id, 'email', coalesce(p.contact_value, ''), 'status', p.status, 'mayFollow', becomuna_auth.may_follow_prospects(p_operation),
    'applied', progress.applied, 'enrolled', progress.enrolled,
    'nextOn', (SELECT f.next_on FROM prospect_follow_ups f WHERE f.prospect_id = p.id ORDER BY f.created_at DESC, f.id DESC LIMIT 1),
    'asked', (SELECT coalesce(jsonb_agg(jsonb_build_object('entryId', a.entry_id, 'askedAt', a.asked_at, 'kind', a.kind, 'name', a.name, 'message', a.message,
        'programId', a.program_id, 'programTitle', a.program_title, 'eventTitle', a.event_title, 'keepInformed', a.keep_informed, 'updatesStopped', a.updates_stopped,
        'source', a.source, 'medium', a.medium, 'campaign', a.campaign) ORDER BY a.asked_at DESC, a.entry_id), '[]'::jsonb)
      FROM (SELECT * FROM becomuna_auth.prospect_asked(p.id) x ORDER BY x.asked_at DESC, x.entry_id LIMIT 100) a),
    'followUps', (SELECT coalesce(jsonb_agg(jsonb_build_object('followUpId', f.id, 'recordedAt', f.created_at, 'kind', f.kind, 'note', f.note, 'status', f.status, 'nextOn', f.next_on,
        'authorName', btrim(concat_ws(' ', who.given_name, who.family_name))) ORDER BY f.created_at DESC, f.id DESC), '[]'::jsonb)
      FROM (SELECT * FROM prospect_follow_ups x WHERE x.prospect_id = p.id ORDER BY x.created_at DESC, x.id DESC LIMIT 100) f JOIN persons who ON who.id = f.author_id),
    'olderHidden', (SELECT count(*) FROM becomuna_auth.prospect_asked(p.id)) > 100 OR (SELECT count(*) FROM prospect_follow_ups x WHERE x.prospect_id = p.id) > 100)
  INTO v_record
  FROM prospects p CROSS JOIN LATERAL becomuna_auth.prospect_progress(p.id, NULL) progress
  WHERE p.id = p_prospect AND p.owner_id = v_owner AND EXISTS (SELECT 1 FROM becomuna_auth.prospect_asked(p.id));
  IF v_record IS NULL THEN RAISE EXCEPTION 'prospect not found' USING ERRCODE = 'no_data_found'; END IF;
  RETURN v_record;
END $$;

CREATE FUNCTION becomuna_auth.record_prospect_follow_up(
  p_session uuid, p_digest text, p_operation uuid, p_prospect uuid, p_id uuid, p_kind text, p_note text, p_status text, p_next_on date
) RETURNS TABLE (follow_up_id uuid, recorded_at timestamptz, status text, next_on date)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); v_existing prospect_follow_ups%ROWTYPE;
BEGIN
  IF NOT becomuna_auth.may_follow_prospects(p_operation) THEN RAISE EXCEPTION 'inquiries not authorized' USING ERRCODE = 'insufficient_privilege'; END IF;
  PERFORM 1 FROM prospects p WHERE p.id = p_prospect AND p.owner_id = (SELECT o.operator_id FROM operations o WHERE o.id = p_operation) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'prospect not found' USING ERRCODE = 'no_data_found'; END IF;
  SELECT * INTO v_existing FROM prospect_follow_ups f WHERE f.id = p_id;
  IF FOUND THEN
    IF (v_existing.prospect_id, v_existing.kind, v_existing.note, v_existing.status) IS DISTINCT FROM (p_prospect, p_kind, btrim(p_note), p_status) OR v_existing.next_on IS DISTINCT FROM p_next_on THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    IF p_next_on < (now() AT TIME ZONE becomuna_auth.school_office_timezone(p_operation))::date THEN RAISE EXCEPTION 'the day to follow up has passed' USING ERRCODE = 'check_violation'; END IF;
    INSERT INTO prospect_follow_ups(id, prospect_id, author_id, kind, note, status, next_on) VALUES (p_id, p_prospect, v_actor, p_kind, btrim(p_note), p_status, p_next_on) RETURNING * INTO v_existing;
    -- Someone who already joined stays recorded as joined.
    UPDATE prospects p SET status = p_status WHERE p.id = p_prospect AND p.status <> 'converted';
  END IF;
  RETURN QUERY SELECT v_existing.id, v_existing.created_at, v_existing.status, v_existing.next_on;
END $$;

-- A signed-in person opened an offering. The first time counts.
CREATE FUNCTION becomuna_auth.record_program_arrival(p_session uuid, p_digest text, p_deployment uuid, p_from jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  IF becomuna_auth.public_deployment_program(p_deployment) IS NULL THEN RAISE EXCEPTION 'offering is not public' USING ERRCODE = 'no_data_found'; END IF;
  INSERT INTO program_arrivals(id, person_id, deployment_id, source, medium, campaign)
  SELECT gen_random_uuid(), v_actor, p_deployment, o.source, o.medium, o.campaign FROM becomuna_auth.visit_origin(p_from) o
  ON CONFLICT (person_id, deployment_id) DO NOTHING;
  RETURN true;
END $$;

-- For each program and source in a period: visits, people who asked, people
-- who applied and people who enrolled. A person counts once in each column,
-- under where they came from first. Empty known means nobody recorded where.
CREATE FUNCTION becomuna_auth.program_reach(p_operation uuid, p_from date, p_to date)
RETURNS TABLE (program_id uuid, program_title text, known boolean, source text, medium text, campaign text, visits bigint, asked bigint, applied bigint, enrolled bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_owner uuid := becomuna_auth.assert_prospects_readable(p_operation); v_zone text := becomuna_auth.school_office_timezone(p_operation); v_start timestamptz; v_end timestamptz;
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 800 THEN RAISE EXCEPTION 'invalid period' USING ERRCODE = 'check_violation'; END IF;
  v_start := p_from::timestamp AT TIME ZONE v_zone; v_end := (p_to + 1)::timestamp AT TIME ZONE v_zone;
  RETURN QUERY
  WITH offered AS MATERIALIZED (
    SELECT d.id AS deployment_id, f.program_id FROM operations o JOIN deployments d ON d.operation_id = o.id JOIN offering_versions ov ON ov.id = d.offering_version_id
    JOIN offerings f ON f.id = ov.offering_id WHERE o.operator_id = v_owner
  ), mine AS MATERIALIZED (
    SELECT p.id, p.title FROM programs p WHERE p.publisher_id = v_owner OR p.id IN (SELECT o.program_id FROM offered o)
  ), first_asked AS MATERIALIZED (
    SELECT DISTINCT ON (q.prospect_id, q.program_id) q.prospect_id, q.program_id, q.created_at, q.source, q.medium, q.campaign, lower(btrim(p.contact_value)) AS email, p.person_id
    FROM prospects p JOIN prospect_inquiries q ON q.prospect_id = p.id WHERE p.owner_id = v_owner AND q.program_id IS NOT NULL ORDER BY q.prospect_id, q.program_id, q.created_at, q.id
  ), joined AS MATERIALIZED (
    SELECT o.program_id, a.person_id, false AS enrolled, o.deployment_id, min(a.submitted_at) AS happened FROM offered o JOIN applications a ON a.deployment_id = o.deployment_id AND a.submitted_at IS NOT NULL GROUP BY 1, 2, 4
    UNION ALL
    SELECT o.program_id, e.person_id, true, o.deployment_id, min(e.created_at) FROM offered o JOIN enrollments e ON e.deployment_id = o.deployment_id AND e.state IN ('active', 'completed') GROUP BY 1, 2, 4
  ), people AS MATERIALIZED (
    SELECT DISTINCT ON (j.program_id, j.person_id, j.enrolled) j.program_id, j.person_id, j.enrolled, came.*
    FROM joined j LEFT JOIN LATERAL (SELECT c.source, c.medium, c.campaign FROM (
      SELECT a.source, a.medium, a.campaign, a.created_at FROM program_arrivals a JOIN offered o ON o.deployment_id = a.deployment_id AND o.program_id = j.program_id WHERE a.person_id = j.person_id
      UNION ALL SELECT f.source, f.medium, f.campaign, f.created_at FROM first_asked f WHERE f.program_id = j.program_id AND (f.person_id = j.person_id
        OR EXISTS (SELECT 1 FROM person_contacts pc WHERE pc.person_id = j.person_id AND pc.kind = 'email' AND pc.verified_at IS NOT NULL AND lower(btrim(pc.value)) = f.email))) c
      ORDER BY c.created_at LIMIT 1) came ON true
    WHERE j.happened >= v_start AND j.happened < v_end ORDER BY j.program_id, j.person_id, j.enrolled, j.happened
  ), counted AS (
    SELECT v.program_id, v.source, v.medium, v.campaign, v.visits::bigint AS visits, 0 AS asked, 0 AS applied, 0 AS enrolled FROM program_page_visits v WHERE v.program_id IN (SELECT m.id FROM mine m) AND v.visited_on BETWEEN p_from AND p_to
    UNION ALL SELECT f.program_id, f.source, f.medium, f.campaign, 0, 1, 0, 0 FROM first_asked f WHERE f.created_at >= v_start AND f.created_at < v_end
    UNION ALL SELECT x.program_id, x.source, x.medium, x.campaign, 0, 0, CASE WHEN x.enrolled THEN 0 ELSE 1 END, CASE WHEN x.enrolled THEN 1 ELSE 0 END FROM people x
  )
  SELECT c.program_id, m.title, c.source IS NOT NULL, coalesce(c.source, ''), coalesce(c.medium, ''), coalesce(c.campaign, ''), sum(c.visits)::bigint, sum(c.asked)::bigint, sum(c.applied)::bigint, sum(c.enrolled)::bigint
  FROM counted c JOIN mine m ON m.id = c.program_id GROUP BY c.program_id, m.title, c.source, c.medium, c.campaign
  ORDER BY lower(m.title), c.program_id, sum(c.visits) DESC, 4, 5, 6;
END $$;

-- The same with its period, the last 30 days of the institution when no days
-- are named, and the programs whose public page can be shared today.
CREATE FUNCTION becomuna_auth.program_reach_report(p_operation uuid, p_from date, p_to date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_owner uuid := becomuna_auth.assert_prospects_readable(p_operation); v_to date := coalesce(p_to, (now() AT TIME ZONE becomuna_auth.school_office_timezone(p_operation))::date); v_from date := coalesce(p_from, v_to - 29);
BEGIN
  RETURN jsonb_build_object('from', v_from, 'to', v_to, 'pages', coalesce((SELECT jsonb_agg(jsonb_build_object('programId', p.id, 'programTitle', p.title) ORDER BY lower(p.title), p.id)
    FROM programs p WHERE p.status = 'active'
      AND (p.publisher_id = v_owner OR p.id IN (SELECT f.program_id FROM operations o JOIN deployments d ON d.operation_id = o.id JOIN offering_versions ov ON ov.id = d.offering_version_id JOIN offerings f ON f.id = ov.offering_id WHERE o.operator_id = v_owner))
      AND EXISTS (SELECT 1 FROM program_versions v JOIN program_version_releases r ON r.program_version_id = v.id AND r.page_live WHERE v.program_id = p.id AND v.state = 'published')), '[]'::jsonb), 'sources', coalesce((SELECT jsonb_agg(jsonb_build_object('programId', r.program_id, 'programTitle', r.program_title,
    'known', r.known, 'source', r.source, 'medium', r.medium, 'campaign', r.campaign, 'visits', r.visits, 'asked', r.asked, 'applied', r.applied, 'enrolled', r.enrolled) ORDER BY r.place)
    FROM (SELECT x.*, row_number() OVER () AS place FROM becomuna_auth.program_reach(p_operation, v_from, v_to) x) r), '[]'::jsonb));
END $$;

-- 5. Emails to people who asked -------------------------------------------------------------

-- Whether people can apply or join now where this person asked, and until when.
CREATE FUNCTION becomuna_auth.inquiry_opening(p_inquiry uuid)
RETURNS TABLE (open_now boolean, closes_at timestamptz, starts_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT d.open_now, d.closes_at, d.starts_at
  FROM prospect_inquiries q CROSS JOIN LATERAL becomuna_auth.program_public_deployments(q.program_id) d
  JOIN operations o ON o.id = d.operation_id JOIN prospects p ON p.id = q.prospect_id AND p.owner_id = o.operator_id
  WHERE q.id = p_inquiry AND (q.deployment_id IS NULL OR d.deployment_id = q.deployment_id)
  ORDER BY d.open_now DESC, d.closes_at DESC NULLS FIRST, d.starts_at NULLS LAST, d.deployment_id LIMIT 1
$$;

CREATE FUNCTION becomuna_auth.inquiry_email_content(p_inquiry uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT jsonb_build_object('programId', p.id, 'programTitle', p.title, 'organizationName', org.name, 'timezone', becomuna_auth.school_office_timezone(q.operation_id),
    'closesAt', opening.closes_at, 'startsAt', opening.starts_at, 'keepInformed', q.consent_text IS NOT NULL)
  FROM prospect_inquiries q JOIN programs p ON p.id = q.program_id JOIN operations o ON o.id = q.operation_id JOIN organizations org ON org.id = o.operator_id
  LEFT JOIN LATERAL becomuna_auth.inquiry_opening(q.id) opening ON true
  WHERE q.id = p_inquiry
$$;

-- The rule of each email, checked when it is queued and again when it is sent.
CREATE FUNCTION becomuna_auth.inquiry_email_wanted(p_inquiry uuid, p_kind text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM prospect_inquiries q JOIN prospects p ON p.id = q.prospect_id
    LEFT JOIN LATERAL becomuna_auth.inquiry_opening(q.id) opening ON true
    WHERE q.id = p_inquiry AND q.guest_id IS NULL AND becomuna_auth.public_program_page(q.program_id) IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM prospect_inquiries x WHERE x.prospect_id = q.prospect_id AND x.updates_stopped_at IS NOT NULL
        AND (p_kind = 'inquiry_received' OR x.updates_stopped_at >= q.created_at))
      AND CASE p_kind
        WHEN 'inquiry_received' THEN q.created_at > now() - interval '2 days'
        WHEN 'program_opened' THEN NOT q.places_open AND opening.open_now
        WHEN 'program_closing' THEN opening.open_now AND opening.closes_at <= now() + interval '7 days' AND q.created_at < now() - interval '1 day'
        ELSE false END
      AND (p_kind = 'inquiry_received' OR (q.consent_text IS NOT NULL AND p.status <> 'closed' AND q.created_at > now() - interval '1 year'
        AND NOT EXISTS (SELECT 1 FROM contact_suppressions s WHERE s.organization_id = p.owner_id AND s.channel = 'email' AND s.reason = 'unsubscribed'
          AND lower(btrim(s.address)) = lower(btrim(p.contact_value)) AND s.recorded_at >= q.created_at)
        AND NOT EXISTS (SELECT 1 FROM becomuna_auth.prospect_progress(p.id, q.program_id) x WHERE x.applied OR x.enrolled))))
$$;

-- One of each email for a person and a program, whichever of their questions
-- it answers. Later passes find nothing more to send.
CREATE FUNCTION becomuna_auth.issue_inquiry_emails(p_limit integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_issued integer;
BEGIN
  PERFORM pg_advisory_xact_lock(3032);
  WITH kinds(kind, sequence) AS (VALUES ('inquiry_received', 0), ('program_opened', 1), ('program_closing', 2)
  ), candidates AS MATERIALIZED (
    SELECT DISTINCT ON (q.prospect_id, q.program_id, k.kind) q.id, q.prospect_id, q.program_id, q.created_at, k.kind, k.sequence
    FROM prospect_inquiries q CROSS JOIN kinds k
    WHERE q.guest_id IS NULL AND q.created_at > now() - CASE WHEN k.kind = 'inquiry_received' THEN interval '1 day' ELSE interval '1 year' END
      AND (k.kind = 'inquiry_received' OR q.consent_text IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM prospect_inquiries x JOIN calendar_guest_deliveries d ON d.inquiry_id = x.id AND d.kind = k.kind
        WHERE x.prospect_id = q.prospect_id AND (k.kind = 'inquiry_received' OR x.program_id = q.program_id)
          AND d.created_at > now() - CASE WHEN k.kind = 'inquiry_received' THEN interval '1 day' ELSE interval '90 days' END)
      -- Two emails about the same opening on one day are one too many.
      AND (k.kind <> 'program_closing' OR NOT EXISTS (SELECT 1 FROM prospect_inquiries x JOIN calendar_guest_deliveries d ON d.inquiry_id = x.id AND d.kind = 'program_opened'
        WHERE x.prospect_id = q.prospect_id AND x.program_id = q.program_id AND d.created_at > now() - interval '1 day'))
    ORDER BY q.prospect_id, q.program_id, k.kind, (q.consent_text IS NOT NULL) DESC, q.created_at DESC, q.id
  ), due AS MATERIALIZED (
    SELECT c.* FROM candidates c WHERE becomuna_auth.inquiry_email_wanted(c.id, c.kind) ORDER BY c.created_at, c.id LIMIT greatest(1, coalesce(p_limit, 1))
  ), queued AS (
    INSERT INTO calendar_guest_deliveries(id, inquiry_id, kind, sequence, state)
    SELECT DISTINCT ON (d.prospect_id, CASE WHEN d.kind = 'inquiry_received' THEN NULL ELSE d.program_id END, d.kind) gen_random_uuid(), d.id, d.kind, d.sequence, 'queued'
    FROM due d ORDER BY d.prospect_id, CASE WHEN d.kind = 'inquiry_received' THEN NULL ELSE d.program_id END, d.kind, d.created_at
    ON CONFLICT (inquiry_id, sequence) DO NOTHING RETURNING 1)
  SELECT count(*)::integer INTO v_issued FROM queued;
  RETURN v_issued;
END $$;

-- As before, for this email too.
CREATE OR REPLACE FUNCTION becomuna_auth.calendar_guest_reachable(p_email text)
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
    AND NOT EXISTS (
      SELECT 1 FROM public.application_references r
      JOIN public.calendar_guest_deliveries d ON d.reference_id = r.id
      WHERE r.email = p_email AND d.state IN ('bounced', 'complained'))
    AND NOT EXISTS (
      SELECT 1 FROM public.prospects p
      JOIN public.prospect_inquiries q ON q.prospect_id = p.id
      JOIN public.calendar_guest_deliveries d ON d.inquiry_id = q.id
      WHERE lower(btrim(p.contact_value)) = p_email AND d.state IN ('bounced', 'complained'))
$$;
CREATE OR REPLACE FUNCTION becomuna_auth.block_calendar_guest_email(p_token uuid)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_email text;
BEGIN
  -- The link in an email about a program stops that school's emails about its
  -- programs, for everything this address asked it.
  UPDATE prospect_inquiries q SET updates_stopped_at = clock_timestamp()
  WHERE q.updates_stopped_at IS NULL
    AND q.prospect_id = (SELECT asked.prospect_id FROM prospect_inquiries asked WHERE asked.access_token = p_token);
  IF EXISTS (SELECT 1 FROM prospect_inquiries asked WHERE asked.access_token = p_token) THEN RETURN true; END IF;
  SELECT found.email INTO v_email FROM (
    SELECT g.email FROM calendar_guests g WHERE g.access_token = p_token
    UNION ALL SELECT r.email FROM application_references r WHERE r.access_token = p_token) found LIMIT 1;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO calendar_guest_email_blocks(id, email) VALUES (gen_random_uuid(), v_email)
  ON CONFLICT (email) DO NOTHING;
  RETURN true;
END $$;
CREATE OR REPLACE FUNCTION becomuna_auth.begin_calendar_guest_delivery(p_delivery uuid, p_claim uuid, p_provider text)
RETURNS TABLE(attempt_id uuid, provider text, destination text, kind text, sequence integer,
  access_token uuid, content jsonb, idempotency_key text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_delivery calendar_guest_deliveries%ROWTYPE; v_guest calendar_guests%ROWTYPE;
  v_reference application_references%ROWTYPE; v_inquiry prospect_inquiries%ROWTYPE; v_email text;
  v_count integer; v_first timestamptz; v_attempt uuid; v_reason text; v_content jsonb;
BEGIN
  -- Guest first, as the commands that replace a waiting email lock it.
  SELECT g.* INTO v_guest FROM calendar_guests g
  JOIN calendar_guest_deliveries d ON d.guest_id = g.id WHERE d.id = p_delivery FOR UPDATE OF g;
  SELECT r.* INTO v_reference FROM application_references r
  JOIN calendar_guest_deliveries d ON d.reference_id = r.id WHERE d.id = p_delivery FOR UPDATE OF r;
  SELECT q.* INTO v_inquiry FROM prospect_inquiries q
  JOIN calendar_guest_deliveries d ON d.inquiry_id = q.id WHERE d.id = p_delivery FOR UPDATE OF q;
  v_email := coalesce(v_guest.email, v_reference.email,
    (SELECT lower(btrim(p.contact_value)) FROM prospects p WHERE p.id = v_inquiry.prospect_id));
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
  IF v_content IS NULL AND v_inquiry.id IS NOT NULL THEN
    v_content := becomuna_auth.inquiry_email_content(v_inquiry.id);
  ELSIF v_content IS NULL AND v_reference.id IS NOT NULL THEN
    SELECT jsonb_build_object('applicantName', concat_ws(' ', p.given_name, p.family_name),
        'programName', dep.name, 'organizationName', org.name, 'refereeName', v_reference.name)
      INTO v_content
    FROM applications a JOIN persons p ON p.id = a.person_id
    JOIN deployments dep ON dep.id = a.deployment_id
    JOIN operations op ON op.id = dep.operation_id
    JOIN organizations org ON org.id = op.operator_id
    WHERE a.id = v_reference.application_id;
  ELSIF v_content IS NULL THEN
    SELECT jsonb_build_object('eventId', e.id, 'title', e.title,
        'preparedAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'startsAt', to_char(e.starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'endsAt', to_char(e.ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'timezone', c.timezone, 'organizationName', o.name,
        'organizerName', becomuna_auth.calendar_person_name(
          coalesce(c.owner_person_id, i.organizer_person_id, v_guest.invited_by), c.operation_id),
        'registered', EXISTS (SELECT 1 FROM prospect_inquiries q WHERE q.guest_id = v_guest.id))
      INTO v_content
    FROM calendar_events e JOIN calendars c ON c.id = e.calendar_id
    LEFT JOIN operations op ON op.id = c.operation_id AND c.owner_person_id IS NULL
    LEFT JOIN organizations o ON o.id = op.operator_id
    LEFT JOIN interest_events i ON i.event_id = e.id
    WHERE e.id = v_guest.event_id;
  END IF;
  v_reason := CASE
    WHEN NOT becomuna_auth.calendar_guest_reachable(v_email) THEN 'no_destination'
    WHEN v_reference.id IS NOT NULL AND NOT becomuna_auth.application_reference_open(v_reference.id) THEN 'reference_closed'
    WHEN v_inquiry.id IS NOT NULL AND NOT becomuna_auth.inquiry_email_wanted(v_inquiry.id, v_delivery.kind) THEN 'not_wanted'
    WHEN v_inquiry.id IS NULL AND (v_content->>'endsAt')::timestamptz <= now() THEN 'event_ended'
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
  RETURN QUERY SELECT v_attempt, p_provider, v_email, v_delivery.kind, v_delivery.sequence,
    coalesce(v_guest.access_token, v_reference.access_token, v_inquiry.access_token), v_content, 'calendar-guest/' || p_delivery::text;
END $$;

-- 6. Who may call what --------------------------------------------------------------------------

REVOKE ALL ON FUNCTION
  becomuna_auth.program_public_deployments(uuid),
  becomuna_auth.public_programs(text,integer,uuid),
  becomuna_auth.public_deployment_program(uuid),
  becomuna_auth.program_inquiry_operation(uuid,uuid),
  becomuna_auth.program_updates_consent(text),
  becomuna_auth.open_public_event(uuid),
  becomuna_auth.public_program_contact(uuid),
  becomuna_auth.visit_origin(jsonb),
  becomuna_auth.record_program_page_visit(uuid,jsonb),
  becomuna_auth.asking_prospect(uuid,text),
  becomuna_auth.assert_inquiry_allowed(uuid,text,text),
  becomuna_auth.submit_program_inquiry(uuid,uuid,uuid,text,text,text,boolean,jsonb),
  becomuna_auth.register_public_event_guest(uuid,uuid,uuid,text,text,jsonb),
  becomuna_auth.notify_prospect_inquiry(),
  becomuna_auth.may_follow_prospects(uuid),
  becomuna_auth.assert_prospects_readable(uuid),
  becomuna_auth.prospect_progress(uuid,uuid),
  becomuna_auth.prospect_asked(uuid),
  becomuna_auth.list_prospects(uuid,text,text,integer,uuid),
  becomuna_auth.prospect_record(uuid,uuid),
  becomuna_auth.record_prospect_follow_up(uuid,text,uuid,uuid,uuid,text,text,text,date),
  becomuna_auth.record_program_arrival(uuid,text,uuid,jsonb),
  becomuna_auth.program_reach(uuid,date,date),
  becomuna_auth.program_reach_report(uuid,date,date),
  becomuna_auth.inquiry_email_content(uuid),
  becomuna_auth.inquiry_email_wanted(uuid,text),
  becomuna_auth.inquiry_opening(uuid),
  becomuna_auth.issue_inquiry_emails(integer)
FROM PUBLIC, becomuna_app;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.public_programs(text,integer,uuid),
  becomuna_auth.public_deployment_program(uuid),
  becomuna_auth.public_program_contact(uuid),
  becomuna_auth.record_program_page_visit(uuid,jsonb),
  becomuna_auth.submit_program_inquiry(uuid,uuid,uuid,text,text,text,boolean,jsonb),
  becomuna_auth.register_public_event_guest(uuid,uuid,uuid,text,text,jsonb),
  becomuna_auth.list_prospects(uuid,text,text,integer,uuid),
  becomuna_auth.prospect_record(uuid,uuid),
  becomuna_auth.record_prospect_follow_up(uuid,text,uuid,uuid,uuid,text,text,text,date),
  becomuna_auth.record_program_arrival(uuid,text,uuid,jsonb),
  becomuna_auth.program_reach_report(uuid,date,date)
TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_inquiry_emails(integer) TO becomuna_communications_worker, becomuna_api_email;
