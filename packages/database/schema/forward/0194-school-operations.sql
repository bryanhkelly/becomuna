-- 0194: school operations restored from CAN OS (Nov 20, 2026).
--
-- Field trips, enrichment season reads, course-change requests, records transfer,
-- credential delivery, guardian health review, diploma issue and revocation,
-- school-year activation, public website inquiries, saved sites and contact
-- sharing. Tables are reachable only through these SECURITY DEFINER functions.
-- Staff commands authorize through require_operation_actor against the record's
-- own operation. A learner's guardian decides for a minor; an adult learner
-- decides for themselves. A replayed command returns its first result, and the
-- same id with different content is refused.

ALTER TABLE public.field_trips
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS permission_text text,
  ADD COLUMN IF NOT EXISTS permission_version text;

ALTER TABLE public.academic_years
  ADD COLUMN IF NOT EXISTS state text NOT NULL DEFAULT 'draft'
    CONSTRAINT academic_years_state_allowed CHECK (state IN ('draft', 'ready', 'active', 'closed'));

CREATE TABLE public.course_change_requests (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  learner_id uuid NOT NULL REFERENCES public.persons(id),
  actor_id uuid NOT NULL REFERENCES public.persons(id),
  kind text NOT NULL CHECK (kind IN ('add', 'drop', 'withdraw')),
  class_id uuid NOT NULL REFERENCES public.classes(id),
  class_enrollment_id uuid REFERENCES public.class_enrollments(id),
  guardian_state text NOT NULL CHECK (guardian_state IN ('not_required', 'pending', 'approved', 'declined')),
  state text NOT NULL CHECK (state IN ('open', 'approved', 'declined', 'cancelled')),
  decided_by uuid REFERENCES public.persons(id),
  decided_at timestamptz,
  reason text
);
REVOKE ALL ON public.course_change_requests FROM PUBLIC, becomuna_app;

CREATE TABLE public.records_transfer_requests (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  learner_id uuid NOT NULL REFERENCES public.persons(id),
  actor_id uuid NOT NULL REFERENCES public.persons(id),
  destination_name text NOT NULL,
  destination_email text,
  last_day date,
  consent_id uuid REFERENCES public.consents(id),
  state text NOT NULL CHECK (state IN ('open', 'handoff', 'completed', 'cancelled')),
  transcript_id uuid REFERENCES public.academic_record_issuances(id),
  delivery_method text,
  receipt_reference text,
  completed_by uuid REFERENCES public.persons(id),
  completed_at timestamptz
);
REVOKE ALL ON public.records_transfer_requests FROM PUBLIC, becomuna_app;

CREATE TABLE public.credential_releases (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  issuance_id uuid NOT NULL REFERENCES public.academic_record_issuances(id),
  recipient_id uuid NOT NULL REFERENCES public.persons(id),
  purpose text NOT NULL CHECK (purpose IN ('transfer', 'learner', 'guardian')),
  expires_at timestamptz NOT NULL,
  state text NOT NULL CHECK (state IN ('authorized', 'revoked', 'expired')),
  authorized_by uuid NOT NULL REFERENCES public.persons(id),
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.persons(id)
);
REVOKE ALL ON public.credential_releases FROM PUBLIC, becomuna_app;

CREATE TABLE public.credential_release_access (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  release_id uuid NOT NULL REFERENCES public.credential_releases(id),
  actor_id uuid NOT NULL REFERENCES public.persons(id),
  action text NOT NULL CHECK (action IN ('listed', 'downloaded', 'revoked'))
);
REVOKE ALL ON public.credential_release_access FROM PUBLIC, becomuna_app;

CREATE TABLE public.guardian_health_updates (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  learner_id uuid NOT NULL REFERENCES public.persons(id),
  actor_id uuid NOT NULL REFERENCES public.persons(id),
  details jsonb NOT NULL,
  state text NOT NULL CHECK (state IN ('pending', 'accepted', 'returned')),
  decided_by uuid REFERENCES public.persons(id),
  decided_at timestamptz,
  decision_note text
);
REVOKE ALL ON public.guardian_health_updates FROM PUBLIC, becomuna_app;

CREATE TABLE public.diploma_revocations (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  issuance_id uuid NOT NULL UNIQUE REFERENCES public.academic_record_issuances(id),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  revoked_by uuid NOT NULL REFERENCES public.persons(id),
  reason text NOT NULL
);
REVOKE ALL ON public.diploma_revocations FROM PUBLIC, becomuna_app;

CREATE TABLE public.account_favorite_sites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  site_id uuid NOT NULL REFERENCES public.sites(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (person_id, site_id)
);
REVOKE ALL ON public.account_favorite_sites FROM PUBLIC, becomuna_app;

CREATE TABLE public.site_contact_shares (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  site_id uuid NOT NULL REFERENCES public.sites(id),
  purpose text NOT NULL CHECK (purpose IN ('enrollment', 'family_contact', 'staff_contact')),
  state text NOT NULL CHECK (state IN ('granted', 'revoked')),
  decided_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON public.site_contact_shares FROM PUBLIC, becomuna_app;

CREATE UNIQUE INDEX site_contact_shares_current
  ON public.site_contact_shares (person_id, site_id, purpose) WHERE state = 'granted';
CREATE UNIQUE INDEX course_change_requests_one_open
  ON public.course_change_requests (learner_id, class_id) WHERE state = 'open';
CREATE INDEX ix_course_change_requests_operation ON public.course_change_requests (operation_id, created_at);
CREATE INDEX ix_records_transfer_requests_operation ON public.records_transfer_requests (operation_id, created_at);
CREATE INDEX ix_records_transfer_requests_learner ON public.records_transfer_requests (learner_id);
CREATE INDEX ix_credential_releases_operation ON public.credential_releases (operation_id, created_at);
CREATE INDEX ix_credential_releases_recipient ON public.credential_releases (recipient_id);
CREATE INDEX ix_credential_releases_issuance ON public.credential_releases (issuance_id);
CREATE INDEX ix_credential_release_access_release ON public.credential_release_access (release_id, created_at);
CREATE INDEX ix_guardian_health_updates_operation ON public.guardian_health_updates (operation_id, created_at);
CREATE INDEX ix_guardian_health_updates_learner ON public.guardian_health_updates (learner_id);

CREATE FUNCTION becomuna_auth.school_ops_staff(p_operation uuid, p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT becomuna_auth.actor() IS NOT NULL AND EXISTS (
    SELECT 1 FROM operations o
    WHERE o.id = p_operation AND o.status = 'active'
      AND (
        becomuna_auth.actor_covers(becomuna_auth.resolve_scope_ref(o.operator_id, 'operation', o.id), p_permission)
        OR becomuna_auth.has_role_permission(o.id, NULL, NULL, p_permission)
        OR becomuna_auth.actor_has_organization_permission(o.operator_id, p_permission)
      )
  );
$$;

CREATE FUNCTION becomuna_auth.school_ops_guardian(p_learner uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT becomuna_auth.actor_is_self_or_enrollment_guardian(p_learner)
    AND becomuna_auth.actor() IS DISTINCT FROM p_learner;
$$;

CREATE FUNCTION becomuna_auth.school_ops_may_consent(p_learner uuid, p_operation uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT becomuna_auth.school_ops_guardian(p_learner)
    OR (becomuna_auth.actor() = p_learner
        AND becomuna_auth.contact_sharing_adult(p_learner, p_operation));
$$;

CREATE FUNCTION becomuna_auth.school_ops_person_guards(p_guardian uuid, p_learner uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM guardian_authorities g
    WHERE g.guardian_id = p_guardian AND g.dependent_id = p_learner
      AND g.revoked_at IS NULL AND g.valid_from <= now()
      AND (g.valid_to IS NULL OR g.valid_to > now())
      AND g.scope @> '{"enrollment":true}'::jsonb
  );
$$;

CREATE FUNCTION becomuna_auth.school_ops_issuance_current(p_issuance uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM academic_record_issuances i WHERE i.id = p_issuance)
    AND NOT EXISTS (SELECT 1 FROM academic_record_issuances n WHERE n.supersedes_id = p_issuance)
    AND NOT EXISTS (SELECT 1 FROM diploma_revocations r WHERE r.issuance_id = p_issuance);
$$;

CREATE FUNCTION becomuna_auth.school_ops_learner_operation(
  p_learner uuid, p_operation uuid
) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE resolved uuid;
BEGIN
  IF p_operation IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM person_operation_profiles
      WHERE person_id = p_learner AND operation_id = p_operation
    ) OR EXISTS (
      SELECT 1 FROM enrollments e
      JOIN deployments d ON d.id = e.deployment_id
      WHERE e.person_id = p_learner AND d.operation_id = p_operation
        AND e.state IN ('pending', 'active')
    ) THEN
      RETURN p_operation;
    END IF;
    RAISE EXCEPTION 'learner operation not found' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT d.operation_id INTO resolved
  FROM enrollments e
  JOIN deployments d ON d.id = e.deployment_id
  WHERE e.person_id = p_learner AND e.state IN ('pending', 'active')
  ORDER BY e.starts_at DESC, e.id
  LIMIT 1;
  IF resolved IS NULL THEN
    SELECT operation_id INTO resolved
    FROM person_operation_profiles
    WHERE person_id = p_learner
    ORDER BY created_at, id
    LIMIT 1;
  END IF;
  IF resolved IS NULL THEN
    RAISE EXCEPTION 'learner operation not found' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN resolved;
END $$;

CREATE FUNCTION becomuna_auth.operation_calendar_id(p_operation uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE calendar_id uuid;
BEGIN
  SELECT c.id INTO calendar_id FROM calendars c
    WHERE c.operation_id = p_operation AND c.owner_person_id IS NULL
    ORDER BY c.created_at, c.id LIMIT 1;
  IF calendar_id IS NULL THEN
    calendar_id := md5('operation-calendar:' || p_operation::text)::uuid;
    INSERT INTO calendars(id, operation_id, name, timezone, owner_person_id)
    SELECT calendar_id, o.id, 'Operation calendar', COALESCE(org.settings_timezone, 'UTC'), NULL
    FROM operations o JOIN organizations org ON org.id = o.operator_id WHERE o.id = p_operation
    ON CONFLICT (id) DO NOTHING;
  END IF;
  RETURN calendar_id;
END $$;

CREATE FUNCTION becomuna_auth.list_operation_field_trips(p_operation uuid)
RETURNS TABLE(
  trip_id uuid, title text, destination text, state text,
  starts_at timestamptz, ends_at timestamptz,
  permission_text text, permission_version text, invited integer, confirmed integer
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.school_ops_staff(p_operation, 'write_enrollment')
     AND NOT becomuna_auth.school_ops_staff(p_operation, 'write_academic_record') THEN
    RAISE EXCEPTION 'field trips not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT t.id, COALESCE(t.title, e.title), t.destination, t.state, e.starts_at, e.ends_at,
         t.permission_text, t.permission_version,
         (SELECT count(*)::integer FROM field_trip_participants p WHERE p.trip_id = t.id),
         (SELECT count(*)::integer FROM field_trip_participants p WHERE p.trip_id = t.id AND p.state = 'confirmed')
  FROM field_trips t
  JOIN calendar_events e ON e.id = t.event_id
  WHERE t.operation_id = p_operation
  ORDER BY e.starts_at, t.id;
END $$;

CREATE FUNCTION becomuna_auth.get_field_trip(p_trip uuid)
RETURNS TABLE(
  trip_id uuid, operation_id uuid, title text, destination text, state text,
  starts_at timestamptz, ends_at timestamptz,
  permission_text text, permission_version text, can_manage boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE trip field_trips%ROWTYPE;
BEGIN
  SELECT * INTO trip FROM field_trips WHERE id = p_trip;
  IF trip.id IS NULL THEN
    RAISE EXCEPTION 'field trip not found' USING ERRCODE='insufficient_privilege';
  END IF;
  IF NOT becomuna_auth.school_ops_staff(trip.operation_id, 'write_enrollment')
     AND NOT becomuna_auth.school_ops_staff(trip.operation_id, 'write_academic_record')
     AND NOT EXISTS (
       SELECT 1 FROM field_trip_participants p
       JOIN enrollments e ON e.id = p.enrollment_id
       WHERE p.trip_id = p_trip
         AND (e.person_id = becomuna_auth.actor() OR becomuna_auth.school_ops_guardian(e.person_id))
     ) THEN
    RAISE EXCEPTION 'field trip not found' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT t.id, t.operation_id, COALESCE(t.title, e.title), t.destination, t.state,
         e.starts_at, e.ends_at, t.permission_text, t.permission_version,
         becomuna_auth.school_ops_staff(t.operation_id, 'write_enrollment')
           OR becomuna_auth.school_ops_staff(t.operation_id, 'write_academic_record')
  FROM field_trips t JOIN calendar_events e ON e.id = t.event_id
  WHERE t.id = p_trip;
END $$;

CREATE FUNCTION becomuna_auth.list_field_trip_participants(p_trip uuid)
RETURNS TABLE(
  participant_id uuid, enrollment_id uuid, learner_id uuid,
  given_name text, family_name text, state text, consent_id uuid
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE trip field_trips%ROWTYPE;
BEGIN
  SELECT * INTO trip FROM field_trips WHERE id = p_trip;
  IF trip.id IS NULL OR (
    NOT becomuna_auth.school_ops_staff(trip.operation_id, 'write_enrollment')
    AND NOT becomuna_auth.school_ops_staff(trip.operation_id, 'write_academic_record')
  ) THEN
    RAISE EXCEPTION 'field trip not found' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT p.id, p.enrollment_id, e.person_id, person.given_name, person.family_name, p.state, p.consent_id
  FROM field_trip_participants p
  JOIN enrollments e ON e.id = p.enrollment_id
  JOIN persons person ON person.id = e.person_id
  WHERE p.trip_id = p_trip
  ORDER BY person.family_name, person.given_name, p.id;
END $$;

CREATE FUNCTION becomuna_auth.propose_field_trip(
  p_session uuid, p_digest text, p_trip uuid, p_operation uuid,
  p_title text, p_destination text, p_starts timestamptz, p_ends timestamptz,
  p_permission_text text, p_permission_version text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; calendar_id uuid; event_id uuid; existing field_trips%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_enrollment');
  IF btrim(coalesce(p_title,'')) = '' OR btrim(coalesce(p_destination,'')) = ''
     OR p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts
     OR btrim(coalesce(p_permission_text,'')) = '' OR btrim(coalesce(p_permission_version,'')) = '' THEN
    RAISE EXCEPTION 'field trip is invalid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM field_trips WHERE id = p_trip;
  IF FOUND THEN
    IF existing.operation_id IS DISTINCT FROM p_operation OR existing.title IS DISTINCT FROM btrim(p_title)
       OR existing.destination IS DISTINCT FROM btrim(p_destination)
       OR existing.permission_text IS DISTINCT FROM btrim(p_permission_text)
       OR existing.permission_version IS DISTINCT FROM btrim(p_permission_version)
       OR NOT EXISTS (SELECT 1 FROM calendar_events e WHERE e.id = existing.event_id
                      AND e.starts_at = p_starts AND e.ends_at = p_ends) THEN
      RAISE EXCEPTION 'field trip payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  calendar_id := becomuna_auth.operation_calendar_id(p_operation);
  event_id := md5('field-trip-event:' || p_trip::text)::uuid;
  INSERT INTO calendar_events(id, calendar_id, title, kind, starts_at, ends_at, state)
  VALUES (event_id, calendar_id, btrim(p_title), 'field_trip', p_starts, p_ends, 'scheduled');
  INSERT INTO field_trips(id, operation_id, event_id, destination, state, title, permission_text, permission_version)
  VALUES (p_trip, p_operation, event_id, btrim(p_destination), 'planned', btrim(p_title),
          btrim(p_permission_text), btrim(p_permission_version));
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'field_trip.proposed', 'field_trip', p_trip,
          clock_timestamp(), jsonb_build_object('operationId', p_operation));
  RETURN p_trip;
END $$;

CREATE FUNCTION becomuna_auth.authorize_field_trip(
  p_session uuid, p_digest text, p_trip uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; trip field_trips%ROWTYPE;
BEGIN
  SELECT * INTO trip FROM field_trips WHERE id = p_trip FOR UPDATE;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, trip.operation_id, NULL, NULL, 'write_enrollment');
  IF trip.state = 'authorized' THEN RETURN trip.id; END IF;
  IF trip.state <> 'planned' THEN
    RAISE EXCEPTION 'field trip cannot be authorized' USING ERRCODE='check_violation';
  END IF;
  UPDATE field_trips SET state = 'authorized' WHERE id = p_trip;
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'field_trip.authorized', 'field_trip', p_trip,
          clock_timestamp(), '{}'::jsonb);
  RETURN p_trip;
END $$;

CREATE FUNCTION becomuna_auth.list_field_trip_candidates(p_trip uuid)
RETURNS TABLE(enrollment_id uuid, given_name text, family_name text, program_title text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE trip field_trips%ROWTYPE;
BEGIN
  SELECT * INTO trip FROM field_trips WHERE id = p_trip;
  IF trip.id IS NULL OR NOT becomuna_auth.school_ops_staff(trip.operation_id, 'write_enrollment') THEN
    RAISE EXCEPTION 'field trip not found' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT e.id, person.given_name, person.family_name, d.name
  FROM enrollments e
  JOIN deployments d ON d.id = e.deployment_id AND d.operation_id = trip.operation_id
  JOIN persons person ON person.id = e.person_id
  WHERE e.state = 'active' AND trip.state = 'authorized'
    AND NOT EXISTS (SELECT 1 FROM field_trip_participants p
                    WHERE p.trip_id = p_trip AND p.enrollment_id = e.id AND p.state <> 'withdrawn')
  ORDER BY person.family_name, person.given_name, d.name, e.id
  LIMIT 1000;
END $$;

CREATE FUNCTION becomuna_auth.invite_field_trip_participant(
  p_session uuid, p_digest text, p_participant uuid, p_trip uuid, p_enrollment uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; trip field_trips%ROWTYPE; enrollment enrollments%ROWTYPE; existing field_trip_participants%ROWTYPE;
BEGIN
  SELECT * INTO trip FROM field_trips WHERE id = p_trip FOR UPDATE;
  SELECT * INTO enrollment FROM enrollments WHERE id = p_enrollment;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, trip.operation_id, NULL, NULL, 'write_enrollment');
  SELECT * INTO existing FROM field_trip_participants WHERE id = p_participant;
  IF FOUND THEN
    IF existing.trip_id IS DISTINCT FROM p_trip OR existing.enrollment_id IS DISTINCT FROM p_enrollment THEN
      RAISE EXCEPTION 'field trip invite payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  IF enrollment.id IS NULL OR trip.state <> 'authorized' OR enrollment.state <> 'active' THEN
    RAISE EXCEPTION 'field trip invite unavailable' USING ERRCODE='check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM deployments d WHERE d.id = enrollment.deployment_id AND d.operation_id = trip.operation_id
  ) THEN
    RAISE EXCEPTION 'field trip invite unavailable' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM field_trip_participants p
    WHERE p.trip_id = p_trip AND p.enrollment_id = p_enrollment AND p.state <> 'withdrawn'
  ) THEN
    RAISE EXCEPTION 'learner is already invited' USING ERRCODE='unique_violation';
  END IF;
  INSERT INTO field_trip_participants(id, trip_id, enrollment_id, state, deployment_id, operation_id)
  VALUES (p_participant, p_trip, p_enrollment, 'invited', enrollment.deployment_id, trip.operation_id);
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'field_trip.invited', 'field_trip', p_trip,
          clock_timestamp(), jsonb_build_object('enrollmentId', p_enrollment));
  RETURN p_participant;
END $$;

CREATE FUNCTION becomuna_auth.list_my_field_trips()
RETURNS TABLE(
  trip_id uuid, participant_id uuid, learner_id uuid, given_name text, family_name text, title text, destination text,
  trip_state text, participant_state text, starts_at timestamptz, ends_at timestamptz,
  permission_text text, permission_version text, can_decide boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT t.id, p.id, e.person_id, person.given_name, person.family_name, COALESCE(t.title, ev.title), t.destination, t.state, p.state,
         ev.starts_at, ev.ends_at, t.permission_text, t.permission_version,
         t.state = 'authorized' AND p.state = 'invited' AND becomuna_auth.school_ops_may_consent(e.person_id, t.operation_id)
  FROM field_trip_participants p
  JOIN field_trips t ON t.id = p.trip_id
  JOIN calendar_events ev ON ev.id = t.event_id
  JOIN enrollments e ON e.id = p.enrollment_id
  JOIN persons person ON person.id = e.person_id
  WHERE e.person_id = becomuna_auth.actor()
     OR becomuna_auth.school_ops_guardian(e.person_id)
  ORDER BY ev.starts_at, t.id;
END $$;

CREATE FUNCTION becomuna_auth.decide_field_trip_permission(
  p_session uuid, p_digest text, p_participant uuid, p_decision text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_variable
DECLARE actor_id uuid; participant field_trip_participants%ROWTYPE; trip field_trips%ROWTYPE;
        enrollment enrollments%ROWTYPE; scope_id uuid; consent_id uuid; operator uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO participant FROM field_trip_participants WHERE id = p_participant FOR UPDATE;
  SELECT * INTO trip FROM field_trips WHERE id = participant.trip_id;
  SELECT * INTO enrollment FROM enrollments WHERE id = participant.enrollment_id;
  IF participant.id IS NULL OR trip.state <> 'authorized'
     OR NOT becomuna_auth.school_ops_may_consent(enrollment.person_id, trip.operation_id) THEN
    RAISE EXCEPTION 'field trip permission not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('granted', 'denied') THEN
    RAISE EXCEPTION 'field trip permission is invalid' USING ERRCODE='check_violation';
  END IF;
  IF participant.state IN ('confirmed', 'withdrawn') AND (
       (p_decision = 'granted' AND participant.state = 'confirmed')
       OR (p_decision = 'denied' AND participant.state = 'withdrawn')
     ) THEN
    RETURN participant.id;
  END IF;
  IF participant.state <> 'invited' THEN
    RAISE EXCEPTION 'field trip permission unavailable' USING ERRCODE='check_violation';
  END IF;
  SELECT operator_id INTO operator FROM operations WHERE id = trip.operation_id;
  -- One scope per invitation: a consent key has a single root decision, and a
  -- learner who declined may be invited, and asked, again.
  scope_id := md5('field-trip-consent-scope:' || participant.id::text)::uuid;
  INSERT INTO consent_scopes(id, controller_id, purpose, policy_version)
  VALUES (scope_id, operator, 'field_trip_permission', COALESCE(trip.permission_version, 'field-trip/v1'))
  ON CONFLICT (id) DO NOTHING;
  consent_id := md5('field-trip-consent:' || participant.id::text || ':' || p_decision)::uuid;
  INSERT INTO consents(id, subject_id, actor_id, purpose, policy_revision, decision, recorded_at, is_current, consent_scope_id)
  VALUES (consent_id, enrollment.person_id, actor_id, 'field_trip_permission',
          COALESCE(trip.permission_version, 'field-trip/v1'), p_decision, clock_timestamp(), true, scope_id)
  ON CONFLICT (id) DO NOTHING;
  UPDATE field_trip_participants
    SET consent_id = consent_id,
        state = CASE WHEN p_decision = 'granted' THEN 'confirmed' ELSE 'withdrawn' END
    WHERE id = participant.id;
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'field_trip.permission', 'field_trip', trip.id,
          clock_timestamp(), jsonb_build_object('decision', p_decision, 'participantId', participant.id));
  RETURN participant.id;
END $$;

CREATE FUNCTION becomuna_auth.record_field_trip_attendance(
  p_session uuid, p_digest text, p_attendance uuid, p_participant uuid, p_state text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; existing field_trip_attendance%ROWTYPE; participant field_trip_participants%ROWTYPE; trip field_trips%ROWTYPE;
BEGIN
  SELECT * INTO participant FROM field_trip_participants WHERE id = p_participant FOR UPDATE;
  SELECT * INTO trip FROM field_trips WHERE id = participant.trip_id;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, trip.operation_id, NULL, NULL, 'write_enrollment');
  SELECT * INTO existing FROM field_trip_attendance WHERE id = p_attendance;
  IF FOUND THEN
    IF existing.participant_id IS DISTINCT FROM p_participant OR existing.state IS DISTINCT FROM p_state THEN
      RAISE EXCEPTION 'field trip attendance payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  -- Attendance stays correctable until the trip is completed; each record is kept.
  IF trip.state <> 'authorized' OR participant.state NOT IN ('confirmed', 'attended', 'absent')
     OR p_state IS NULL OR p_state NOT IN ('present', 'absent', 'excused') THEN
    RAISE EXCEPTION 'field trip attendance unavailable' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO field_trip_attendance(id, participant_id, recorded_by, state, occurred_at)
  VALUES (p_attendance, p_participant, actor_id, p_state, clock_timestamp());
  UPDATE field_trip_participants
    SET state = CASE WHEN p_state = 'present' THEN 'attended' ELSE 'absent' END
    WHERE id = p_participant;
  RETURN p_attendance;
END $$;

CREATE FUNCTION becomuna_auth.complete_field_trip(
  p_session uuid, p_digest text, p_trip uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; trip field_trips%ROWTYPE;
BEGIN
  SELECT * INTO trip FROM field_trips WHERE id = p_trip FOR UPDATE;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, trip.operation_id, NULL, NULL, 'write_enrollment');
  IF trip.state = 'completed' THEN RETURN trip.id; END IF;
  IF trip.state <> 'authorized' THEN
    RAISE EXCEPTION 'field trip cannot be completed' USING ERRCODE='check_violation';
  END IF;
  UPDATE field_trips SET state = 'completed' WHERE id = p_trip;
  UPDATE calendar_events SET state = 'completed' WHERE id = trip.event_id AND state = 'scheduled';
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'field_trip.completed', 'field_trip', p_trip,
          clock_timestamp(), '{}'::jsonb);
  RETURN p_trip;
END $$;

CREATE FUNCTION becomuna_auth.list_enrichment_seasons(p_operation uuid)
RETURNS TABLE(
  program_id uuid, title text, blueprint_code text, deployment_id uuid,
  deployment_name text, class_id uuid, class_title text, registration_open boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_operation IS NOT NULL AND NOT EXISTS (SELECT 1 FROM operations WHERE id = p_operation AND status = 'active') THEN
    RAISE EXCEPTION 'enrichment seasons not found' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT prog.id, prog.title, bp.code, dep.id, dep.name, cls.id, cls.title,
         EXISTS (
           SELECT 1 FROM registration_windows w
           WHERE w.deployment_id = dep.id
             AND (w.class_id IS NULL OR w.class_id = cls.id)
             AND w.state = 'open'
             AND w.opens_at <= clock_timestamp()
             AND (w.closes_at IS NULL OR w.closes_at > clock_timestamp())
         )
  FROM programs prog
  JOIN program_versions pv ON pv.program_id = prog.id AND pv.state = 'published'
  JOIN program_version_settings settings ON settings.program_version_id = pv.id
  JOIN program_blueprint_versions bv ON bv.id = settings.blueprint_version_id
  JOIN program_blueprints bp ON bp.id = bv.blueprint_id
  JOIN offerings off ON off.program_id = prog.id
  JOIN offering_versions ov ON ov.offering_id = off.id AND ov.program_version_id = pv.id
  JOIN deployments dep ON dep.offering_version_id = ov.id AND dep.state = 'active'
  JOIN classes cls ON cls.deployment_id = dep.id AND cls.state IN ('planned', 'active')
  WHERE bp.code IN ('summer_camp', 'after_school_enrichment', 'youth_enrichment', 'summer_academic_session')
    AND (p_operation IS NULL OR dep.operation_id = p_operation)
  ORDER BY prog.title, dep.name, cls.title;
END $$;

-- Placement goes through enroll_class, so offer only what it can accept: an active
-- class with open registration. A class whose registration carries consent terms is
-- joined through registration, where those terms are shown and recorded.
CREATE FUNCTION becomuna_auth.school_ops_class_addable(p_class uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT COALESCE((
    SELECT w.consent_digest IS NULL
    FROM classes c JOIN registration_windows w ON w.class_id = c.id
    WHERE c.id = p_class AND c.state = 'active'
      AND (c.ends_at IS NULL OR c.ends_at > now())
      AND w.state = 'open' AND w.opens_at <= now() AND (w.closes_at IS NULL OR w.closes_at > now())
    ORDER BY w.opens_at DESC LIMIT 1), false);
$$;

CREATE FUNCTION becomuna_auth.list_course_change_classes(p_learner uuid)
RETURNS TABLE(class_id uuid, class_title text, program_title text, placed boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.actor_is_self_or_enrollment_guardian(p_learner) THEN
    RAISE EXCEPTION 'course change not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT cls.id, cls.title, d.name, placement.held
  FROM classes cls
  JOIN deployments d ON d.id = cls.deployment_id AND d.state = 'active'
  CROSS JOIN LATERAL (
    SELECT EXISTS (SELECT 1 FROM class_enrollments ce WHERE ce.class_id = cls.id
                   AND ce.person_id = p_learner AND ce.state IN ('pending', 'active')) AS held
  ) placement
  WHERE cls.state IN ('planned', 'active')
    AND (placement.held OR becomuna_auth.school_ops_class_addable(cls.id))
    AND (EXISTS (SELECT 1 FROM person_operation_profiles pop
                 WHERE pop.person_id = p_learner AND pop.operation_id = d.operation_id)
      OR EXISTS (SELECT 1 FROM enrollments e JOIN deployments mine ON mine.id = e.deployment_id
                 WHERE e.person_id = p_learner AND mine.operation_id = d.operation_id
                   AND e.state IN ('pending', 'active')))
  ORDER BY cls.title, d.name, cls.id
  LIMIT 500;
END $$;

CREATE FUNCTION becomuna_auth.request_course_change(
  p_session uuid, p_digest text, p_request uuid, p_learner uuid,
  p_kind text, p_class uuid, p_class_enrollment uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; cls classes%ROWTYPE; existing course_change_requests%ROWTYPE; guardian_needed boolean; change_operation uuid; placement uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO cls FROM classes WHERE id = p_class;
  IF cls.id IS NULL OR p_kind IS NULL OR p_kind NOT IN ('add', 'drop', 'withdraw') THEN
    RAISE EXCEPTION 'course change is invalid' USING ERRCODE='check_violation';
  END IF;
  IF actor_id IS DISTINCT FROM p_learner AND NOT becomuna_auth.school_ops_guardian(p_learner) THEN
    RAISE EXCEPTION 'course change not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM course_change_requests WHERE id = p_request;
  IF FOUND THEN
    IF existing.learner_id IS DISTINCT FROM p_learner OR existing.actor_id IS DISTINCT FROM actor_id
       OR existing.kind IS DISTINCT FROM p_kind OR existing.class_id IS DISTINCT FROM p_class
       OR (p_class_enrollment IS NOT NULL AND existing.class_enrollment_id IS DISTINCT FROM p_class_enrollment) THEN
      RAISE EXCEPTION 'course change payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  SELECT d.operation_id INTO change_operation FROM deployments d WHERE d.id = cls.deployment_id;
  PERFORM becomuna_auth.school_ops_learner_operation(p_learner, change_operation);
  SELECT ce.id INTO placement FROM class_enrollments ce
    WHERE ce.person_id = p_learner AND ce.class_id = p_class AND ce.state IN ('pending', 'active')
      AND (p_class_enrollment IS NULL OR ce.id = p_class_enrollment)
    ORDER BY ce.starts_at DESC, ce.id LIMIT 1;
  IF p_kind = 'add' AND (p_class_enrollment IS NOT NULL OR placement IS NOT NULL
       OR NOT becomuna_auth.school_ops_class_addable(cls.id)) THEN
    RAISE EXCEPTION 'class cannot be added' USING ERRCODE='check_violation';
  END IF;
  IF p_kind <> 'add' AND placement IS NULL THEN
    RAISE EXCEPTION 'class placement not found' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM course_change_requests r
    WHERE r.learner_id = p_learner AND r.class_id = p_class AND r.state = 'open'
  ) THEN
    RAISE EXCEPTION 'course change is already open' USING ERRCODE='unique_violation';
  END IF;
  guardian_needed := p_kind = 'add' AND actor_id = p_learner
    AND NOT becomuna_auth.contact_sharing_adult(p_learner, change_operation);
  INSERT INTO course_change_requests(
    id, operation_id, learner_id, actor_id, kind, class_id, class_enrollment_id, guardian_state, state
  ) VALUES (
    p_request, change_operation,
    p_learner, actor_id, p_kind, p_class, placement,
    CASE WHEN guardian_needed THEN 'pending' ELSE 'not_required' END, 'open'
  );
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'course_change.requested', 'course_change_request', p_request,
          clock_timestamp(), jsonb_build_object('kind', p_kind, 'classId', p_class));
  RETURN p_request;
END $$;

CREATE FUNCTION becomuna_auth.list_course_change_requests(p_operation uuid, p_mine boolean)
RETURNS TABLE(
  request_id uuid, learner_id uuid, given_name text, family_name text, kind text,
  class_id uuid, class_enrollment_id uuid, class_title text, guardian_state text, state text, created_at timestamptz, can_approve boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE='insufficient_privilege';
  END IF;
  IF NOT p_mine AND NOT becomuna_auth.school_ops_staff(p_operation, 'write_enrollment') THEN
    RAISE EXCEPTION 'course changes not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT r.id, r.learner_id, person.given_name, person.family_name, r.kind,
         r.class_id, r.class_enrollment_id, cls.title, r.guardian_state, r.state, r.created_at,
         r.state = 'open' AND r.guardian_state = 'pending' AND becomuna_auth.school_ops_guardian(r.learner_id)
  FROM course_change_requests r
  JOIN persons person ON person.id = r.learner_id
  JOIN classes cls ON cls.id = r.class_id
  WHERE (p_operation IS NULL OR r.operation_id = p_operation)
    AND (
      NOT p_mine
      OR r.learner_id = becomuna_auth.actor()
      OR becomuna_auth.school_ops_guardian(r.learner_id)
    )
  ORDER BY r.created_at, r.id;
END $$;

CREATE FUNCTION becomuna_auth.get_course_change_request(p_request uuid)
RETURNS TABLE(
  request_id uuid, operation_id uuid, learner_id uuid, kind text, class_id uuid,
  class_enrollment_id uuid, guardian_state text, state text,
  admission_offer_id uuid
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE req course_change_requests%ROWTYPE;
BEGIN
  SELECT * INTO req FROM course_change_requests WHERE id = p_request;
  IF req.id IS NULL OR (
    req.learner_id IS DISTINCT FROM becomuna_auth.actor()
    AND NOT becomuna_auth.school_ops_guardian(req.learner_id)
    AND NOT becomuna_auth.school_ops_staff(req.operation_id, 'write_enrollment')
  ) THEN
    RAISE EXCEPTION 'course change not found' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY SELECT req.id, req.operation_id, req.learner_id, req.kind, req.class_id,
                      req.class_enrollment_id, req.guardian_state, req.state,
    -- For-credit placement needs the admission the learner already accepted.
    (SELECT ao.id FROM classes c
       JOIN applications ap ON ap.deployment_id = c.deployment_id AND ap.person_id = req.learner_id
       JOIN admission_decisions ad ON ad.application_id = ap.id AND ad.decision = 'admit'
       JOIN admission_offers ao ON ao.decision_id = ad.id AND ao.state = 'accepted'
     WHERE c.id = req.class_id ORDER BY ad.decided_at DESC, ao.id LIMIT 1);
END $$;

CREATE FUNCTION becomuna_auth.decide_guardian_course_change(
  p_session uuid, p_digest text, p_request uuid, p_decision text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_variable
DECLARE actor_id uuid; req course_change_requests%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO req FROM course_change_requests WHERE id = p_request FOR UPDATE;
  IF req.id IS NULL OR NOT becomuna_auth.school_ops_guardian(req.learner_id) THEN
    RAISE EXCEPTION 'course change not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF req.guardian_state = p_decision THEN RETURN req.id; END IF;
  IF req.state <> 'open' OR req.guardian_state <> 'pending' THEN
    RAISE EXCEPTION 'course change is already decided' USING ERRCODE='check_violation';
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('approved', 'declined') THEN
    RAISE EXCEPTION 'course change decision is invalid' USING ERRCODE='check_violation';
  END IF;
  UPDATE course_change_requests
    SET guardian_state = p_decision,
        state = CASE WHEN p_decision = 'declined' THEN 'declined' ELSE state END,
        decided_by = CASE WHEN p_decision = 'declined' THEN actor_id ELSE decided_by END,
        decided_at = CASE WHEN p_decision = 'declined' THEN clock_timestamp() ELSE decided_at END
    WHERE id = p_request;
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'course_change.guardian_decided', 'course_change_request', p_request,
          clock_timestamp(), jsonb_build_object('decision', p_decision));
  RETURN p_request;
END $$;

CREATE FUNCTION becomuna_auth.decide_course_change(
  p_session uuid, p_digest text, p_request uuid, p_decision text, p_reason text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_variable
DECLARE actor_id uuid; req course_change_requests%ROWTYPE;
BEGIN
  SELECT * INTO req FROM course_change_requests WHERE id = p_request FOR UPDATE;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, req.operation_id, NULL, NULL, 'write_enrollment');
  IF req.state = p_decision AND req.decided_by = actor_id THEN RETURN req.id; END IF;
  IF req.state <> 'open' OR req.guardian_state IN ('pending', 'declined') THEN
    RAISE EXCEPTION 'course change is not ready' USING ERRCODE='check_violation';
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('approved', 'declined') THEN
    RAISE EXCEPTION 'course change decision is invalid' USING ERRCODE='check_violation';
  END IF;
  UPDATE course_change_requests
    SET state = p_decision, decided_by = actor_id, decided_at = clock_timestamp(), reason = p_reason
    WHERE id = p_request;
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'course_change.decided', 'course_change_request', p_request,
          clock_timestamp(), jsonb_build_object('decision', p_decision));
  RETURN p_request;
END $$;

CREATE FUNCTION becomuna_auth.request_records_transfer(
  p_session uuid, p_digest text, p_request uuid, p_operation uuid, p_learner uuid,
  p_destination_name text, p_destination_email text, p_last_day date
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; existing records_transfer_requests%ROWTYPE; operator uuid; scope_id uuid; consent_id uuid; operation_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT becomuna_auth.actor_is_self_or_enrollment_guardian(p_learner) THEN
    RAISE EXCEPTION 'records transfer not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF btrim(coalesce(p_destination_name,'')) = '' THEN
    RAISE EXCEPTION 'records transfer is invalid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM records_transfer_requests WHERE id = p_request;
  IF FOUND THEN
    IF existing.learner_id IS DISTINCT FROM p_learner OR existing.actor_id IS DISTINCT FROM actor_id
       OR existing.destination_name IS DISTINCT FROM btrim(p_destination_name)
       OR existing.destination_email IS DISTINCT FROM NULLIF(btrim(coalesce(p_destination_email,'')), '')
       OR existing.last_day IS DISTINCT FROM p_last_day THEN
      RAISE EXCEPTION 'records transfer payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  operation_id := becomuna_auth.school_ops_learner_operation(p_learner, p_operation);
  SELECT operator_id INTO operator FROM operations WHERE id = operation_id AND status = 'active';
  IF operator IS NULL OR NOT becomuna_auth.school_ops_may_consent(p_learner, operation_id) THEN
    RAISE EXCEPTION 'records transfer not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  scope_id := md5('records-transfer-scope:' || p_request::text)::uuid;
  INSERT INTO consent_scopes(id, controller_id, purpose, policy_version)
  VALUES (scope_id, operator, 'academic_records_transfer_release', 'school-transfer-release/v1');
  consent_id := md5('records-transfer-consent:' || p_request::text)::uuid;
  INSERT INTO consents(id, subject_id, actor_id, purpose, policy_revision, decision, recorded_at, is_current, consent_scope_id)
  VALUES (consent_id, p_learner, actor_id, 'academic_records_transfer_release',
          'school-transfer-release/v1', 'granted', clock_timestamp(), true, scope_id);
  INSERT INTO records_transfer_requests(
    id, operation_id, learner_id, actor_id, destination_name, destination_email, last_day, consent_id, state
  ) VALUES (
    p_request, operation_id, p_learner, actor_id, btrim(p_destination_name),
    NULLIF(btrim(coalesce(p_destination_email,'')), ''), p_last_day, consent_id, 'open'
  );
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'records_transfer.requested', 'records_transfer_request', p_request,
          clock_timestamp(), jsonb_build_object('operationId', operation_id));
  RETURN p_request;
END $$;

CREATE FUNCTION becomuna_auth.list_records_transfer_requests(p_operation uuid, p_mine boolean)
RETURNS TABLE(
  request_id uuid, learner_id uuid, given_name text, family_name text,
  destination_name text, destination_email text, last_day date, state text,
  transcript_id uuid, created_at timestamptz, transcripts jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE='insufficient_privilege';
  END IF;
  IF NOT p_mine AND NOT becomuna_auth.school_ops_staff(p_operation, 'write_academic_record')
     AND NOT becomuna_auth.school_ops_staff(p_operation, 'write_enrollment') THEN
    RAISE EXCEPTION 'records transfer not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT r.id, r.learner_id, person.given_name, person.family_name, r.destination_name,
         r.destination_email, r.last_day, r.state, r.transcript_id, r.created_at,
         CASE WHEN p_mine OR r.state NOT IN ('open', 'handoff') THEN '[]'::jsonb ELSE COALESCE((
           SELECT jsonb_agg(jsonb_build_object('id', i.id, 'issuedAt', i.issued_at) ORDER BY i.issued_at DESC, i.id)
           FROM academic_record_issuances i JOIN academic_student_records s ON s.id = i.student_record_id
           WHERE s.person_id = r.learner_id AND i.operation_id = r.operation_id AND i.kind = 'transcript'
             AND becomuna_auth.school_ops_issuance_current(i.id)
         ), '[]'::jsonb) END
  FROM records_transfer_requests r
  JOIN persons person ON person.id = r.learner_id
  WHERE (p_operation IS NULL OR r.operation_id = p_operation)
    AND (NOT p_mine OR becomuna_auth.school_ops_guardian(r.learner_id) OR r.learner_id = becomuna_auth.actor())
  ORDER BY r.created_at, r.id;
END $$;

CREATE FUNCTION becomuna_auth.complete_records_transfer(
  p_session uuid, p_digest text, p_request uuid, p_transcript uuid,
  p_delivery_method text, p_receipt text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_variable
DECLARE actor_id uuid; req records_transfer_requests%ROWTYPE; issuance academic_record_issuances%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO req FROM records_transfer_requests WHERE id = p_request FOR UPDATE;
  IF req.id IS NULL OR (
    NOT becomuna_auth.school_ops_staff(req.operation_id, 'write_academic_record')
    AND NOT becomuna_auth.school_ops_staff(req.operation_id, 'issue_academic_record')
  ) THEN
    RAISE EXCEPTION 'records transfer not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_workspace_operation(req.operation_id);
  IF req.state = 'completed' AND req.transcript_id = p_transcript
     AND req.delivery_method = btrim(p_delivery_method) AND req.receipt_reference = btrim(p_receipt) THEN
    RETURN req.id;
  END IF;
  IF req.state NOT IN ('open', 'handoff') THEN
    RAISE EXCEPTION 'records transfer is closed' USING ERRCODE='check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM consents c WHERE c.id = req.consent_id AND c.is_current AND c.decision = 'granted'
      AND (c.expires_at IS NULL OR c.expires_at > now())
  ) THEN
    RAISE EXCEPTION 'records transfer consent is not current' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO issuance FROM academic_record_issuances WHERE id = p_transcript;
  IF issuance.id IS NULL OR issuance.kind <> 'transcript' OR issuance.operation_id <> req.operation_id
     OR NOT becomuna_auth.school_ops_issuance_current(issuance.id)
     OR NOT EXISTS (
       SELECT 1 FROM academic_student_records s
       WHERE s.id = issuance.student_record_id AND s.person_id = req.learner_id
     ) THEN
    RAISE EXCEPTION 'records transfer issuance is invalid' USING ERRCODE='check_violation';
  END IF;
  IF btrim(coalesce(p_delivery_method,'')) = '' OR btrim(coalesce(p_receipt,'')) = '' THEN
    RAISE EXCEPTION 'records transfer delivery is invalid' USING ERRCODE='check_violation';
  END IF;
  UPDATE records_transfer_requests
    SET state = 'completed', transcript_id = p_transcript, delivery_method = btrim(p_delivery_method),
        receipt_reference = btrim(p_receipt), completed_by = actor_id, completed_at = clock_timestamp()
    WHERE id = p_request;
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'records_transfer.completed', 'records_transfer_request', p_request,
          clock_timestamp(), jsonb_build_object('transcriptId', p_transcript));
  RETURN p_request;
END $$;

CREATE FUNCTION becomuna_auth.list_releasable_records(p_operation uuid)
RETURNS TABLE(issuance_id uuid, kind text, issued_at timestamptz, learner_name text, recipients jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.school_ops_staff(p_operation, 'issue_academic_record') THEN
    RAISE EXCEPTION 'credential releases not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT i.id, i.kind, i.issued_at, concat_ws(' ', learner.given_name, learner.family_name),
         jsonb_build_array(jsonb_build_object('personId', learner.id, 'purpose', 'learner',
           'name', concat_ws(' ', learner.given_name, learner.family_name)))
         || COALESCE((
           SELECT jsonb_agg(jsonb_build_object('personId', g.id, 'purpose', 'guardian',
                    'name', concat_ws(' ', g.given_name, g.family_name)) ORDER BY g.family_name, g.given_name, g.id)
           FROM persons g
           WHERE g.id IN (SELECT a.guardian_id FROM guardian_authorities a WHERE a.dependent_id = learner.id)
             AND becomuna_auth.school_ops_person_guards(g.id, learner.id)
         ), '[]'::jsonb)
  FROM academic_record_issuances i
  JOIN academic_student_records s ON s.id = i.student_record_id
  JOIN persons learner ON learner.id = s.person_id
  WHERE i.operation_id = p_operation AND becomuna_auth.school_ops_issuance_current(i.id)
  ORDER BY i.issued_at DESC, i.id
  LIMIT 500;
END $$;

CREATE FUNCTION becomuna_auth.authorize_credential_release(
  p_session uuid, p_digest text, p_release uuid, p_issuance uuid,
  p_recipient uuid, p_purpose text, p_expires timestamptz
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; issuance academic_record_issuances%ROWTYPE; existing credential_releases%ROWTYPE; learner uuid;
BEGIN
  SELECT * INTO issuance FROM academic_record_issuances WHERE id = p_issuance;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, issuance.operation_id, NULL, NULL, 'issue_academic_record');
  SELECT * INTO existing FROM credential_releases WHERE id = p_release;
  IF FOUND THEN
    IF existing.issuance_id IS DISTINCT FROM p_issuance OR existing.recipient_id IS DISTINCT FROM p_recipient
       OR existing.purpose IS DISTINCT FROM p_purpose OR existing.expires_at IS DISTINCT FROM p_expires THEN
      RAISE EXCEPTION 'credential release payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  IF p_purpose IS NULL OR p_purpose NOT IN ('transfer', 'learner', 'guardian') OR p_expires IS NULL
     OR p_expires <= clock_timestamp() OR p_expires > clock_timestamp() + interval '30 days' THEN
    RAISE EXCEPTION 'credential release is invalid' USING ERRCODE='check_violation';
  END IF;
  IF NOT becomuna_auth.school_ops_issuance_current(p_issuance) THEN
    RAISE EXCEPTION 'credential release needs a current record' USING ERRCODE='check_violation';
  END IF;
  SELECT s.person_id INTO learner FROM academic_student_records s WHERE s.id = issuance.student_record_id;
  -- The recipient must be who the purpose says: the learner, a current guardian,
  -- or a named person while the family's transfer consent stands.
  IF NOT EXISTS (SELECT 1 FROM persons WHERE id = p_recipient)
     OR (p_purpose = 'learner' AND p_recipient IS DISTINCT FROM learner)
     OR (p_purpose = 'guardian' AND NOT becomuna_auth.school_ops_person_guards(p_recipient, learner))
     OR (p_purpose = 'transfer' AND NOT EXISTS (
       SELECT 1 FROM records_transfer_requests r JOIN consents c ON c.id = r.consent_id
       WHERE r.learner_id = learner AND r.operation_id = issuance.operation_id
         AND r.state <> 'cancelled' AND c.is_current AND c.decision = 'granted'
     )) THEN
    RAISE EXCEPTION 'credential release recipient is not eligible' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO credential_releases(
    id, operation_id, issuance_id, recipient_id, purpose, expires_at, state, authorized_by
  ) VALUES (
    p_release, issuance.operation_id, p_issuance, p_recipient, p_purpose, p_expires, 'authorized', actor_id
  );
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'credential_release.authorized', 'credential_release', p_release,
          clock_timestamp(), jsonb_build_object('issuanceId', p_issuance, 'purpose', p_purpose));
  RETURN p_release;
END $$;

CREATE FUNCTION becomuna_auth.revoke_credential_release(
  p_session uuid, p_digest text, p_release uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; rel credential_releases%ROWTYPE;
BEGIN
  SELECT * INTO rel FROM credential_releases WHERE id = p_release FOR UPDATE;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, rel.operation_id, NULL, NULL, 'issue_academic_record');
  IF rel.state = 'revoked' THEN RETURN rel.id; END IF;
  UPDATE credential_releases
    SET state = 'revoked', revoked_at = clock_timestamp(), revoked_by = actor_id
    WHERE id = p_release;
  INSERT INTO credential_release_access(id, release_id, actor_id, action)
  VALUES (gen_random_uuid(), p_release, actor_id, 'revoked');
  RETURN p_release;
END $$;

CREATE FUNCTION becomuna_auth.list_credential_releases(p_operation uuid)
RETURNS TABLE(
  release_id uuid, issuance_id uuid, kind text, learner_name text, recipient_id uuid, recipient_name text,
  purpose text, state text, expires_at timestamptz, created_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.school_ops_staff(p_operation, 'issue_academic_record')
     AND NOT becomuna_auth.school_ops_staff(p_operation, 'read_academic_record') THEN
    RAISE EXCEPTION 'credential releases not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT r.id, r.issuance_id, i.kind, concat_ws(' ', learner.given_name, learner.family_name), r.recipient_id,
         concat_ws(' ', recipient.given_name, recipient.family_name), r.purpose,
         CASE WHEN r.state = 'authorized' AND r.expires_at <= clock_timestamp() THEN 'expired' ELSE r.state END,
         r.expires_at, r.created_at
  FROM credential_releases r
  JOIN academic_record_issuances i ON i.id = r.issuance_id
  JOIN academic_student_records s ON s.id = i.student_record_id
  JOIN persons learner ON learner.id = s.person_id
  JOIN persons recipient ON recipient.id = r.recipient_id
  WHERE r.operation_id = p_operation
  ORDER BY r.created_at DESC, r.id;
END $$;

CREATE FUNCTION becomuna_auth.list_my_credential_releases()
RETURNS TABLE(
  release_id uuid, issuance_id uuid, kind text, purpose text, state text, expires_at timestamptz, can_open boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT r.id, r.issuance_id, i.kind, r.purpose,
         CASE WHEN r.state = 'authorized' AND r.expires_at <= clock_timestamp() THEN 'expired' ELSE r.state END,
         r.expires_at,
         r.recipient_id = becomuna_auth.actor() AND r.state = 'authorized' AND r.expires_at > clock_timestamp()
           AND becomuna_auth.school_ops_issuance_current(r.issuance_id)
  FROM credential_releases r
  JOIN academic_record_issuances i ON i.id = r.issuance_id
  WHERE r.recipient_id = becomuna_auth.actor()
     OR EXISTS (
       SELECT 1 FROM academic_student_records s
       WHERE s.id = i.student_record_id
         AND (s.person_id = becomuna_auth.actor() OR becomuna_auth.school_ops_guardian(s.person_id))
     )
  ORDER BY r.created_at DESC, r.id;
END $$;

CREATE FUNCTION becomuna_auth.open_credential_release(
  p_session uuid, p_digest text, p_release uuid
) RETURNS TABLE(access_id uuid, kind text, issued_at timestamptz, issuer_name text, snapshot jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE opener uuid; rel credential_releases%ROWTYPE; learner uuid; opened uuid := gen_random_uuid();
BEGIN
  opener := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO rel FROM credential_releases r WHERE r.id = p_release FOR SHARE;
  SELECT s.person_id INTO learner
  FROM academic_record_issuances i JOIN academic_student_records s ON s.id = i.student_record_id
  WHERE i.id = rel.issuance_id;
  IF rel.id IS NULL OR rel.recipient_id IS DISTINCT FROM opener
     OR rel.state <> 'authorized' OR rel.expires_at <= clock_timestamp()
     OR NOT becomuna_auth.school_ops_issuance_current(rel.issuance_id)
     OR (rel.purpose = 'guardian' AND NOT becomuna_auth.school_ops_person_guards(opener, learner)) THEN
    RAISE EXCEPTION 'credential release not found' USING ERRCODE='insufficient_privilege';
  END IF;
  INSERT INTO credential_release_access(id, release_id, actor_id, action)
  VALUES (opened, p_release, opener, 'downloaded');
  RETURN QUERY
  SELECT opened, i.kind, i.issued_at, org.name, i.snapshot
  FROM academic_record_issuances i JOIN organizations org ON org.id = i.issuer_id
  WHERE i.id = rel.issuance_id;
END $$;

CREATE FUNCTION becomuna_auth.list_credential_release_access(p_release uuid)
RETURNS TABLE(access_id uuid, actor_id uuid, actor_name text, action text, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE rel credential_releases%ROWTYPE;
BEGIN
  SELECT * INTO rel FROM credential_releases WHERE id = p_release;
  IF rel.id IS NULL OR NOT becomuna_auth.school_ops_staff(rel.operation_id, 'issue_academic_record') THEN
    RAISE EXCEPTION 'credential release not found' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT a.id, a.actor_id, concat_ws(' ', person.given_name, person.family_name), a.action, a.created_at
  FROM credential_release_access a
  JOIN persons person ON person.id = a.actor_id
  WHERE a.release_id = p_release
  ORDER BY a.created_at, a.id;
END $$;

CREATE FUNCTION becomuna_auth.submit_guardian_health_update(
  p_session uuid, p_digest text, p_update uuid, p_operation uuid, p_learner uuid, p_details jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; existing guardian_health_updates%ROWTYPE; operation_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT becomuna_auth.actor_is_self_or_enrollment_guardian(p_learner) THEN
    RAISE EXCEPTION 'health update not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_details IS NULL OR jsonb_typeof(p_details) <> 'object' OR p_details = '{}'::jsonb
     OR length(p_details::text) > 20000 THEN
    RAISE EXCEPTION 'health update is invalid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM guardian_health_updates WHERE id = p_update;
  IF FOUND THEN
    IF existing.learner_id IS DISTINCT FROM p_learner OR existing.actor_id IS DISTINCT FROM actor_id
       OR existing.details IS DISTINCT FROM p_details THEN
      RAISE EXCEPTION 'health update payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  operation_id := becomuna_auth.school_ops_learner_operation(p_learner, p_operation);
  IF NOT becomuna_auth.school_ops_may_consent(p_learner, operation_id) THEN
    RAISE EXCEPTION 'health update not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  INSERT INTO guardian_health_updates(id, operation_id, learner_id, actor_id, details, state)
  VALUES (p_update, operation_id, p_learner, actor_id, p_details, 'pending');
  RETURN p_update;
END $$;

CREATE FUNCTION becomuna_auth.list_guardian_health_updates(p_operation uuid, p_mine boolean)
RETURNS TABLE(
  update_id uuid, learner_id uuid, given_name text, family_name text,
  details jsonb, state text, created_at timestamptz, decision_note text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE='insufficient_privilege';
  END IF;
  IF NOT p_mine AND NOT becomuna_auth.school_ops_staff(p_operation, 'write_student_health')
     AND NOT becomuna_auth.school_ops_staff(p_operation, 'read_student_health') THEN
    RAISE EXCEPTION 'health updates not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT u.id, u.learner_id, person.given_name, person.family_name, u.details, u.state, u.created_at, u.decision_note
  FROM guardian_health_updates u
  JOIN persons person ON person.id = u.learner_id
  WHERE (p_operation IS NULL OR u.operation_id = p_operation)
    AND (NOT p_mine OR becomuna_auth.school_ops_may_consent(u.learner_id, u.operation_id))
  ORDER BY u.created_at, u.id;
END $$;

CREATE FUNCTION becomuna_auth.decide_guardian_health_update(
  p_session uuid, p_digest text, p_update uuid, p_decision text, p_note text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_variable
DECLARE actor_id uuid; upd guardian_health_updates%ROWTYPE;
BEGIN
  SELECT * INTO upd FROM guardian_health_updates WHERE id = p_update FOR UPDATE;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, upd.operation_id, NULL, NULL, 'write_student_health');
  IF upd.state = p_decision AND upd.decided_by = actor_id THEN RETURN upd.id; END IF;
  IF upd.state <> 'pending' OR p_decision IS NULL OR p_decision NOT IN ('accepted', 'returned') THEN
    RAISE EXCEPTION 'health update decision is invalid' USING ERRCODE='check_violation';
  END IF;
  UPDATE guardian_health_updates
    SET state = p_decision, decided_by = actor_id, decided_at = clock_timestamp(), decision_note = p_note
    WHERE id = p_update;
  IF p_decision = 'accepted' THEN
    INSERT INTO health_profiles(id, person_id, details)
    VALUES (md5('health-profile:' || upd.learner_id::text)::uuid, upd.learner_id, upd.details)
    ON CONFLICT (person_id) DO UPDATE SET details = health_profiles.details || EXCLUDED.details;
  END IF;
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'guardian_health_update.decided', 'guardian_health_update', p_update,
          clock_timestamp(), jsonb_build_object('decision', p_decision));
  RETURN p_update;
END $$;

CREATE FUNCTION becomuna_auth.list_diploma_candidates(p_operation uuid)
RETURNS TABLE(decision_id uuid, student_record_id uuid, student_number text, student_name text, decided_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.school_ops_staff(p_operation, 'issue_academic_record') THEN
    RAISE EXCEPTION 'diplomas not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT g.id, s.id, s.student_number, concat_ws(' ', person.given_name, person.family_name), g.decided_at
  FROM graduation_decisions g
  JOIN academic_student_records s ON s.id = g.student_record_id
  JOIN persons person ON person.id = s.person_id
  WHERE g.operation_id = p_operation AND g.is_current AND g.decision = 'approved'
    AND NOT EXISTS (
      SELECT 1 FROM academic_record_issuances i
      WHERE i.student_record_id = s.id AND i.kind = 'diploma'
        AND i.snapshot->>'decisionId' = g.id::text
        AND becomuna_auth.school_ops_issuance_current(i.id)
    )
  ORDER BY person.family_name, person.given_name, g.id
  LIMIT 500;
END $$;

CREATE FUNCTION becomuna_auth.issue_diploma(
  p_session uuid, p_digest text, p_issuance uuid, p_student uuid, p_decision uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; student academic_student_records%ROWTYPE; decision graduation_decisions%ROWTYPE;
        capability operation_capabilities%ROWTYPE; existing academic_record_issuances%ROWTYPE;
BEGIN
  SELECT * INTO student FROM academic_student_records WHERE id = p_student FOR UPDATE;
  SELECT * INTO decision FROM graduation_decisions WHERE id = p_decision;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, decision.operation_id, NULL, NULL, 'issue_academic_record');
  IF student.id IS NULL OR decision.id IS NULL OR decision.student_record_id <> student.id
     OR decision.decision <> 'approved' OR NOT decision.is_current THEN
    RAISE EXCEPTION 'diploma needs a current approved graduation decision' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM academic_record_issuances WHERE id = p_issuance;
  IF FOUND THEN
    IF existing.student_record_id IS DISTINCT FROM p_student OR existing.kind <> 'diploma'
       OR existing.snapshot->>'decisionId' IS DISTINCT FROM p_decision::text THEN
      RAISE EXCEPTION 'diploma payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  IF EXISTS (
    SELECT 1 FROM academic_record_issuances i
    WHERE i.student_record_id = p_student AND i.kind = 'diploma'
      AND i.snapshot->>'decisionId' = p_decision::text
      AND becomuna_auth.school_ops_issuance_current(i.id)
  ) THEN
    RAISE EXCEPTION 'diploma is already issued' USING ERRCODE='unique_violation';
  END IF;
  SELECT * INTO capability FROM operation_capabilities
    WHERE operation_id = decision.operation_id
      AND capability_code = 'institutional_academic_record' AND enabled
    LIMIT 1;
  IF capability.id IS NULL THEN
    RAISE EXCEPTION 'diploma issue unavailable' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO academic_record_issuances(
    id, student_record_id, issuer_id, operation_id, operation_capability_id,
    capability_code, capability_enabled, kind, snapshot, issued_at
  ) VALUES (
    p_issuance, student.id, student.institution_id,
    decision.operation_id, capability.id, 'institutional_academic_record', true, 'diploma',
    jsonb_build_object('studentNumber', student.student_number, 'decisionId', decision.id, 'issuedBy', actor_id),
    clock_timestamp()
  );
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'diploma.issued', 'academic_record_issuance', p_issuance,
          clock_timestamp(), jsonb_build_object('decisionId', p_decision));
  RETURN p_issuance;
END $$;

CREATE FUNCTION becomuna_auth.create_school_grading_period(
  p_session uuid, p_digest text, p_operation uuid, p_period uuid, p_term uuid,
  p_code text, p_title text, p_starts date, p_ends date
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; term_row academic_terms%ROWTYPE; existing grading_periods%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  SELECT t.* INTO term_row
  FROM academic_terms t
  JOIN academic_years y ON y.id = t.year_id
  WHERE t.id = p_term AND y.operation_id = p_operation
  FOR UPDATE OF t;
  IF term_row.id IS NULL THEN
    RAISE EXCEPTION 'academic term unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_period IS NULL OR p_code IS NULL OR p_code !~ '^[a-zA-Z0-9_-]{1,40}$'
     OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 200
     OR p_starts IS NULL OR p_ends IS NULL OR NOT isfinite(p_starts) OR NOT isfinite(p_ends)
     OR p_starts > p_ends OR p_starts < term_row.starts_on OR p_ends > term_row.ends_on THEN
    RAISE EXCEPTION 'invalid grading period' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM grading_periods WHERE id = p_period;
  IF FOUND THEN
    IF existing.term_id <> p_term OR existing.code <> p_code OR existing.title <> btrim(p_title)
       OR existing.starts_on <> p_starts OR existing.ends_on <> p_ends THEN
      RAISE EXCEPTION 'grading period replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN p_period;
  END IF;
  INSERT INTO grading_periods(id, term_id, code, title, starts_on, ends_on)
  VALUES (p_period, p_term, p_code, btrim(p_title), p_starts, p_ends);
  INSERT INTO audit_events(id, actor_id, action, object_type, object_id, occurred_at, details, auth_session_id)
  VALUES (gen_random_uuid(), actor_id, 'school.grading_period_created', 'grading_period', p_period, now(), '{}', p_session);
  RETURN p_period;
END $$;

CREATE FUNCTION becomuna_auth.activate_academic_year(
  p_session uuid, p_digest text, p_year uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; yr academic_years%ROWTYPE;
BEGIN
  SELECT * INTO yr FROM academic_years WHERE id = p_year FOR UPDATE;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, yr.operation_id, NULL, NULL, 'write_catalog');
  IF yr.state = 'active' THEN RETURN yr.id; END IF;
  IF yr.state = 'closed' THEN
    RAISE EXCEPTION 'a closed academic year cannot be activated' USING ERRCODE='check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM academic_terms t WHERE t.year_id = yr.id) THEN
    RAISE EXCEPTION 'academic year needs a term' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM academic_terms t
    WHERE t.year_id = yr.id
      AND NOT EXISTS (SELECT 1 FROM grading_periods g WHERE g.term_id = t.id)
  ) THEN
    RAISE EXCEPTION 'academic year needs a grading period in every term' USING ERRCODE='check_violation';
  END IF;
  UPDATE academic_years SET state = 'active' WHERE id = p_year;
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'academic_year.activated', 'academic_year', p_year,
          clock_timestamp(), '{}'::jsonb);
  RETURN p_year;
END $$;

CREATE FUNCTION becomuna_auth.list_academic_years(p_operation uuid)
RETURNS TABLE(year_id uuid, name text, starts_on date, ends_on date, state text, term_count integer, grading_period_count integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.school_ops_staff(p_operation, 'write_catalog')
     AND NOT becomuna_auth.school_ops_staff(p_operation, 'read_academic_record') THEN
    RAISE EXCEPTION 'academic years not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT y.id, y.name, y.starts_on, y.ends_on, y.state,
         (SELECT count(*)::integer FROM academic_terms t WHERE t.year_id = y.id),
         (SELECT count(*)::integer FROM grading_periods g JOIN academic_terms t ON t.id = g.term_id WHERE t.year_id = y.id)
  FROM academic_years y
  WHERE y.operation_id = p_operation
  ORDER BY y.starts_on DESC, y.id;
END $$;

CREATE FUNCTION becomuna_auth.revoke_diploma(
  p_session uuid, p_digest text, p_revocation uuid, p_issuance uuid, p_reason text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; issued academic_record_issuances%ROWTYPE; existing diploma_revocations%ROWTYPE;
BEGIN
  SELECT * INTO issued FROM academic_record_issuances WHERE id = p_issuance FOR SHARE;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, issued.operation_id, NULL, NULL, 'issue_academic_record');
  IF issued.kind <> 'diploma' THEN
    RAISE EXCEPTION 'only a diploma can be revoked' USING ERRCODE='check_violation';
  END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 1 THEN
    RAISE EXCEPTION 'diploma revoke needs a reason' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM diploma_revocations WHERE issuance_id = p_issuance;
  IF FOUND THEN
    IF existing.id IS DISTINCT FROM p_revocation OR existing.reason IS DISTINCT FROM btrim(p_reason) THEN
      RAISE EXCEPTION 'diploma is already revoked' USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  INSERT INTO diploma_revocations(id, issuance_id, operation_id, revoked_by, reason)
  VALUES (p_revocation, issued.id, issued.operation_id, actor_id, btrim(p_reason));
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), actor_id, p_session, 'diploma.revoked', 'academic_record_issuance', p_issuance,
          clock_timestamp(), jsonb_build_object('revocationId', p_revocation));
  RETURN p_revocation;
END $$;

CREATE FUNCTION becomuna_auth.list_diplomas(p_operation uuid)
RETURNS TABLE(issuance_id uuid, student_record_id uuid, student_number text, student_name text, issued_at timestamptz, snapshot jsonb, state text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.school_ops_staff(p_operation, 'read_academic_record')
     AND NOT becomuna_auth.school_ops_staff(p_operation, 'issue_academic_record') THEN
    RAISE EXCEPTION 'diplomas not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT i.id, i.student_record_id, s.student_number, concat_ws(' ', person.given_name, person.family_name), i.issued_at, i.snapshot,
         CASE WHEN r.id IS NULL THEN 'issued' ELSE 'revoked' END
  FROM academic_record_issuances i
  JOIN academic_student_records s ON s.id = i.student_record_id
  JOIN persons person ON person.id = s.person_id
  LEFT JOIN diploma_revocations r ON r.issuance_id = i.id
  WHERE i.operation_id = p_operation AND i.kind = 'diploma'
  ORDER BY i.issued_at DESC, i.id;
END $$;

CREATE FUNCTION becomuna_auth.list_public_website_inquiry_forms(p_hostname text)
RETURNS TABLE(form_id uuid, version_id uuid, kind text, consent_text text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  RETURN QUERY
  SELECT f.id, v.id, f.kind, v.consent_text
  FROM website_domains d
  JOIN websites w ON w.id = d.website_id AND w.status = 'active'
  JOIN website_forms f ON f.website_id = w.id AND f.state = 'active'
    AND f.kind IN ('inquiry', 'interest', 'contact', 'application')
  JOIN LATERAL (
    SELECT fv.id, fv.consent_text
    FROM website_form_versions fv
    WHERE fv.form_id = f.id AND fv.state = 'published'
    ORDER BY fv.revision DESC
    LIMIT 1
  ) v ON true
  WHERE d.hostname = lower(p_hostname) AND d.state = 'active'
    AND EXISTS (
      SELECT 1 FROM website_publications p
      WHERE p.website_id = w.id AND p.withdrawn_at IS NULL
    );
END $$;

CREATE FUNCTION becomuna_auth.submit_public_website_inquiry(
  p_id uuid, p_hostname text, p_form uuid, p_version uuid,
  p_name text, p_email text, p_message text
) RETURNS TABLE(id uuid, submitted_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_variable
DECLARE owner_id uuid; prospect uuid; existing website_form_submissions%ROWTYPE;
BEGIN
  SELECT w.owner_id INTO owner_id
  FROM website_domains d
  JOIN websites w ON w.id = d.website_id AND w.status = 'active'
  JOIN website_forms f ON f.id = p_form AND f.website_id = w.id AND f.state = 'active'
  JOIN website_form_versions v ON v.id = p_version AND v.form_id = f.id AND v.state = 'published'
  WHERE d.hostname = lower(p_hostname) AND d.state = 'active'
    AND EXISTS (
      SELECT 1 FROM website_publications p
      WHERE p.website_id = w.id AND p.withdrawn_at IS NULL
    );
  IF owner_id IS NULL
     OR length(btrim(coalesce(p_name, ''))) < 1
     OR position('@' IN coalesce(p_email, '')) < 2
     OR length(btrim(coalesce(p_message, ''))) < 1
     OR length(p_name) > 160 OR length(p_email) > 200 OR length(p_message) > 4000 THEN
    RAISE EXCEPTION 'website inquiry is incomplete' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM website_form_submissions s WHERE s.id = p_id;
  IF FOUND THEN
    IF existing.form_version_id IS DISTINCT FROM p_version
       OR existing.response IS DISTINCT FROM jsonb_build_object('name', btrim(p_name),
            'email', lower(btrim(p_email)), 'message', btrim(p_message)) THEN
      RAISE EXCEPTION 'website inquiry payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.submitted_at;
    RETURN;
  END IF;
  -- This is an anonymous write: bound what one form can accept in a minute.
  IF (SELECT count(*) FROM website_form_submissions s
      WHERE s.form_id = p_form AND s.submitted_at > clock_timestamp() - interval '1 minute') >= 30 THEN
    RAISE EXCEPTION 'website inquiry form is busy' USING ERRCODE='check_violation';
  END IF;
  SELECT p.id INTO prospect
  FROM prospects p
  WHERE p.owner_id = owner_id AND p.contact_kind = 'email'
    AND lower(p.contact_value) = lower(btrim(p_email))
  ORDER BY p.created_at
  LIMIT 1;
  IF prospect IS NULL THEN
    prospect := md5('website-inquiry-prospect:' || owner_id::text || ':' || lower(btrim(p_email)))::uuid;
    IF NOT EXISTS (SELECT 1 FROM prospects p WHERE p.id = prospect) THEN
      INSERT INTO prospects(id, owner_id, contact_kind, contact_value, status)
      VALUES (prospect, owner_id, 'email', lower(btrim(p_email)), 'new');
    END IF;
  END IF;
  INSERT INTO website_form_submissions(
    id, form_id, prospect_id, consent_id, response, submitted_at, form_version_id
  ) VALUES (
    p_id, p_form, prospect, NULL,
    jsonb_build_object('name', btrim(p_name), 'email', lower(btrim(p_email)), 'message', btrim(p_message)),
    clock_timestamp(), p_version
  )
  RETURNING * INTO existing;
  RETURN QUERY SELECT existing.id, existing.submitted_at;
END $$;

CREATE FUNCTION becomuna_auth.list_website_inquiries(p_operation uuid)
RETURNS TABLE(submission_id uuid, submitted_at timestamptz, name text, email text, message text, kind text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.school_ops_staff(p_operation, 'write_enrollment')
     AND NOT becomuna_auth.school_ops_staff(p_operation, 'read_academic_record') THEN
    RAISE EXCEPTION 'website inquiries not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT s.id, s.submitted_at,
         coalesce(s.response->>'name', ''),
         coalesce(s.response->>'email', p.contact_value, ''),
         coalesce(s.response->>'message', ''),
         f.kind
  FROM operations op
  JOIN websites w ON w.owner_id = op.operator_id
  JOIN website_forms f ON f.website_id = w.id
  JOIN website_form_submissions s ON s.form_id = f.id
  LEFT JOIN prospects p ON p.id = s.prospect_id
  WHERE op.id = p_operation
  ORDER BY s.submitted_at DESC, s.id;
END $$;

CREATE FUNCTION becomuna_auth.list_public_enrichment_seasons(p_hostname text)
RETURNS TABLE(
  program_id uuid, title text, blueprint_code text, deployment_id uuid,
  deployment_name text, class_id uuid, class_title text, registration_open boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  RETURN QUERY
  SELECT prog.id, prog.title, bp.code, dep.id, dep.name, cls.id, cls.title,
         EXISTS (
           SELECT 1 FROM registration_windows w
           WHERE w.deployment_id = dep.id
             AND (w.class_id IS NULL OR w.class_id = cls.id)
             AND w.state = 'open'
             AND w.opens_at <= clock_timestamp()
             AND (w.closes_at IS NULL OR w.closes_at > clock_timestamp())
         )
  FROM website_domains d
  JOIN websites site ON site.id = d.website_id AND site.status = 'active'
  JOIN operations op ON op.operator_id = site.owner_id AND op.status = 'active'
  JOIN programs prog ON prog.publisher_id = site.owner_id
  JOIN program_versions pv ON pv.program_id = prog.id AND pv.state = 'published'
  JOIN program_version_settings settings ON settings.program_version_id = pv.id
  JOIN program_blueprint_versions bv ON bv.id = settings.blueprint_version_id
  JOIN program_blueprints bp ON bp.id = bv.blueprint_id
  JOIN offerings off ON off.program_id = prog.id
  JOIN offering_versions ov ON ov.offering_id = off.id AND ov.program_version_id = pv.id
  JOIN deployments dep ON dep.offering_version_id = ov.id AND dep.state = 'active' AND dep.operation_id = op.id
  JOIN classes cls ON cls.deployment_id = dep.id AND cls.state IN ('planned', 'active')
  WHERE d.hostname = lower(p_hostname) AND d.state = 'active'
    AND bp.code IN ('summer_camp', 'after_school_enrichment', 'youth_enrichment', 'summer_academic_session')
    AND EXISTS (
      SELECT 1 FROM website_publications p
      WHERE p.website_id = site.id AND p.withdrawn_at IS NULL
    )
  ORDER BY prog.title, dep.name, cls.title;
END $$;

CREATE FUNCTION becomuna_auth.list_my_related_sites()
RETURNS TABLE(site_id uuid, site_name text, organization_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE viewer uuid := becomuna_auth.actor();
BEGIN
  IF viewer IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  WITH people AS (
    SELECT viewer AS person_id
    UNION SELECT g.dependent_id FROM guardian_authorities g
      WHERE g.guardian_id = viewer AND becomuna_auth.school_ops_guardian(g.dependent_id)
  ), related AS (
    SELECT pop.operation_id FROM person_operation_profiles pop JOIN people USING (person_id)
    UNION SELECT d.operation_id FROM enrollments e JOIN people USING (person_id)
      JOIN deployments d ON d.id = e.deployment_id WHERE e.state IN ('pending', 'active')
  )
  SELECT DISTINCT s.id, s.name, o.name
  FROM related r
  JOIN operation_sites os ON os.operation_id = r.operation_id
    AND os.valid_from <= now() AND (os.valid_to IS NULL OR os.valid_to > now())
  JOIN sites s ON s.id = os.site_id AND s.status = 'active'
  JOIN organizations o ON o.id = s.owner_id
  ORDER BY s.name, o.name, s.id;
END $$;

CREATE FUNCTION becomuna_auth.list_my_favorite_sites()
RETURNS TABLE(site_id uuid, site_name text, organization_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid;
BEGIN
  actor_id := becomuna_auth.actor();
  IF actor_id IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT s.id, s.name, o.name
  FROM account_favorite_sites f
  JOIN sites s ON s.id = f.site_id
  JOIN organizations o ON o.id = s.owner_id
  WHERE f.person_id = actor_id
  ORDER BY s.name, s.id;
END $$;

CREATE FUNCTION becomuna_auth.set_my_favorite_site(p_site uuid, p_favorite boolean)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid;
BEGIN
  actor_id := becomuna_auth.actor();
  IF actor_id IS NULL OR NOT EXISTS (SELECT 1 FROM sites WHERE id = p_site AND status = 'active') THEN
    RAISE EXCEPTION 'favorite site not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_favorite THEN
    INSERT INTO account_favorite_sites(person_id, site_id)
    VALUES (actor_id, p_site)
    ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM account_favorite_sites WHERE person_id = actor_id AND site_id = p_site;
  END IF;
  RETURN p_site;
END $$;

CREATE FUNCTION becomuna_auth.list_my_site_contact_shares()
RETURNS TABLE(share_id uuid, site_id uuid, site_name text, purpose text, state text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid;
BEGIN
  actor_id := becomuna_auth.actor();
  IF actor_id IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT c.id, c.site_id, s.name, c.purpose, c.state
  FROM site_contact_shares c
  JOIN sites s ON s.id = c.site_id
  WHERE c.person_id = actor_id
  ORDER BY c.decided_at DESC, c.id;
END $$;

CREATE FUNCTION becomuna_auth.decide_my_site_contact_share(
  p_share uuid, p_site uuid, p_purpose text, p_decision text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; existing site_contact_shares%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.actor();
  IF actor_id IS NULL OR p_decision IS NULL OR p_decision NOT IN ('granted', 'revoked')
     OR p_purpose IS NULL OR p_purpose NOT IN ('enrollment', 'family_contact', 'staff_contact')
     OR NOT EXISTS (SELECT 1 FROM sites WHERE id = p_site AND status = 'active') THEN
    RAISE EXCEPTION 'site contact share not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM site_contact_shares WHERE id = p_share;
  IF FOUND THEN
    IF existing.person_id <> actor_id OR existing.site_id <> p_site OR existing.purpose <> p_purpose THEN
      RAISE EXCEPTION 'site contact share not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
    UPDATE site_contact_shares SET state = 'revoked', decided_at = clock_timestamp()
     WHERE person_id = actor_id AND site_id = p_site AND purpose = p_purpose
       AND state = 'granted' AND id <> p_share;
    UPDATE site_contact_shares SET state = p_decision, decided_at = clock_timestamp() WHERE id = p_share;
    RETURN p_share;
  END IF;
  UPDATE site_contact_shares
     SET state = 'revoked', decided_at = clock_timestamp()
   WHERE person_id = actor_id AND site_id = p_site AND purpose = p_purpose AND state = 'granted';
  INSERT INTO site_contact_shares(id, person_id, site_id, purpose, state)
  VALUES (p_share, actor_id, p_site, p_purpose, p_decision);
  RETURN p_share;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.school_ops_staff(uuid,text) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.school_ops_guardian(uuid) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.school_ops_may_consent(uuid,uuid) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.school_ops_person_guards(uuid,uuid) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.school_ops_issuance_current(uuid) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.school_ops_learner_operation(uuid,uuid) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.operation_calendar_id(uuid) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_operation_field_trips(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_operation_field_trips(uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.get_field_trip(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.get_field_trip(uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_field_trip_participants(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_field_trip_participants(uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.propose_field_trip(uuid,text,uuid,uuid,text,text,timestamptz,timestamptz,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.propose_field_trip(uuid,text,uuid,uuid,text,text,timestamptz,timestamptz,text,text) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.authorize_field_trip(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.authorize_field_trip(uuid,text,uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_field_trip_candidates(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_field_trip_candidates(uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.invite_field_trip_participant(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.invite_field_trip_participant(uuid,text,uuid,uuid,uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_my_field_trips() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_my_field_trips() TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.decide_field_trip_permission(uuid,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.decide_field_trip_permission(uuid,text,uuid,text) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.record_field_trip_attendance(uuid,text,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_field_trip_attendance(uuid,text,uuid,uuid,text) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.complete_field_trip(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.complete_field_trip(uuid,text,uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_enrichment_seasons(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_enrichment_seasons(uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.school_ops_class_addable(uuid) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_course_change_classes(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_course_change_classes(uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.request_course_change(uuid,text,uuid,uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.request_course_change(uuid,text,uuid,uuid,text,uuid,uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_course_change_requests(uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_course_change_requests(uuid,boolean) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.get_course_change_request(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.get_course_change_request(uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.decide_guardian_course_change(uuid,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.decide_guardian_course_change(uuid,text,uuid,text) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.decide_course_change(uuid,text,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.decide_course_change(uuid,text,uuid,text,text) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.request_records_transfer(uuid,text,uuid,uuid,uuid,text,text,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.request_records_transfer(uuid,text,uuid,uuid,uuid,text,text,date) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_records_transfer_requests(uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_records_transfer_requests(uuid,boolean) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.complete_records_transfer(uuid,text,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.complete_records_transfer(uuid,text,uuid,uuid,text,text) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_releasable_records(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_releasable_records(uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.authorize_credential_release(uuid,text,uuid,uuid,uuid,text,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.authorize_credential_release(uuid,text,uuid,uuid,uuid,text,timestamptz) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_credential_release(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_credential_release(uuid,text,uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_credential_releases(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_credential_releases(uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_my_credential_releases() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_my_credential_releases() TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.open_credential_release(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.open_credential_release(uuid,text,uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_credential_release_access(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_credential_release_access(uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.submit_guardian_health_update(uuid,text,uuid,uuid,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_guardian_health_update(uuid,text,uuid,uuid,uuid,jsonb) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_guardian_health_updates(uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_guardian_health_updates(uuid,boolean) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.decide_guardian_health_update(uuid,text,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.decide_guardian_health_update(uuid,text,uuid,text,text) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_diploma_candidates(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_diploma_candidates(uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.issue_diploma(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_diploma(uuid,text,uuid,uuid,uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.create_school_grading_period(uuid,text,uuid,uuid,uuid,text,text,date,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_school_grading_period(uuid,text,uuid,uuid,uuid,text,text,date,date) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.activate_academic_year(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.activate_academic_year(uuid,text,uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_academic_years(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_academic_years(uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_diploma(uuid,text,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_diploma(uuid,text,uuid,uuid,text) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_diplomas(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_diplomas(uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_public_website_inquiry_forms(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_public_website_inquiry_forms(text) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.submit_public_website_inquiry(uuid,text,uuid,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_public_website_inquiry(uuid,text,uuid,uuid,text,text,text) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_website_inquiries(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_website_inquiries(uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_public_enrichment_seasons(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_public_enrichment_seasons(text) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_my_related_sites() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_my_related_sites() TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_my_favorite_sites() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_my_favorite_sites() TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.set_my_favorite_site(uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_my_favorite_site(uuid,boolean) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_my_site_contact_shares() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_my_site_contact_shares() TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.decide_my_site_contact_share(uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.decide_my_site_contact_share(uuid,uuid,text,text) TO becomuna_app;
