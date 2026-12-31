-- 0314-registration-policies: how people get into each program, held by the
-- database whichever way they come in.
--
-- 1. An organization chooses one of four rules for a program it offers: open
--    registration, admission required, approval required, or invitation only.
--    Program Studio gives the rule a program starts with; each offered program
--    can change it, and every change is kept with who, when and why.
-- 2. program_entry_refusal is the one judge. Registering, holding a seat,
--    joining a line, claiming a seat, a guardian doing any of these, staff
--    placing someone, and buying a place all ask it. Whether a program carries
--    credit no longer decides this once a rule is chosen.
-- 3. Staff can still place someone past the rule, with a reason, and the audit
--    record says so.
-- 4. Staff invite people by name and email, one or a list. Only someone signed
--    in with that address, verified, can accept, for themself or for a child
--    whose enrollment they handle.
-- 5. program_next_step says what somebody can do next, for the app, the public
--    program page and published websites.
-- Three additions to existing tables (two empty columns, wider checks), two new
-- tables, and functions with the same signatures. No stored row changes: a
-- program without a chosen rule behaves exactly as before.

CREATE TABLE public.registration_policies (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deployment_id uuid NOT NULL REFERENCES public.deployments(id),
  revision integer NOT NULL,
  policy text NOT NULL,
  reason text,
  chosen_by uuid NOT NULL REFERENCES public.persons(id),
  CONSTRAINT registration_policies_deployment_id_revision_key UNIQUE (deployment_id, revision),
  CONSTRAINT registration_policies_policy_check CHECK (policy IN ('open', 'admission', 'approval', 'invitation')),
  CONSTRAINT registration_policies_revision_check CHECK (revision > 0),
  CONSTRAINT registration_policies_reason_check CHECK (char_length(reason) BETWEEN 1 AND 500)
);
COMMENT ON TABLE public.registration_policies IS 'How people get into an offered program; the highest revision counts';
CREATE INDEX registration_policies_chosen_by_idx ON public.registration_policies (chosen_by);

CREATE TABLE public.program_invitations (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deployment_id uuid NOT NULL REFERENCES public.deployments(id),
  name text NOT NULL,
  email text NOT NULL,
  message text,
  access_token uuid NOT NULL,
  state text NOT NULL DEFAULT 'sent',
  expires_at timestamptz NOT NULL,
  invited_by uuid NOT NULL REFERENCES public.persons(id),
  invited_at timestamptz NOT NULL,
  answered_at timestamptz,
  accepted_by uuid REFERENCES public.persons(id),
  person_id uuid REFERENCES public.persons(id),
  withdrawn_by uuid REFERENCES public.persons(id),
  withdrawn_at timestamptz,
  CONSTRAINT program_invitations_access_token_key UNIQUE (access_token),
  CONSTRAINT program_invitations_state_check CHECK (state IN ('sent', 'accepted', 'declined', 'withdrawn')),
  CONSTRAINT program_invitations_text_check CHECK (char_length(name) BETWEEN 1 AND 160 AND char_length(message) BETWEEN 1 AND 1000
    AND char_length(email) BETWEEN 3 AND 254 AND email = lower(btrim(email))),
  CONSTRAINT program_invitations_accepted_check CHECK (num_nonnulls(accepted_by, person_id) IN (0, 2)
    AND (state <> 'accepted' OR accepted_by IS NOT NULL) AND (state <> 'sent' OR answered_at IS NULL)),
  CONSTRAINT program_invitations_withdrawn_check CHECK ((state = 'withdrawn') = (withdrawn_at IS NOT NULL)
    AND (withdrawn_at IS NULL) = (withdrawn_by IS NULL))
);
COMMENT ON TABLE public.program_invitations IS 'One person invited to one offered program, by name and email address';
CREATE UNIQUE INDEX program_invitations_open ON public.program_invitations (deployment_id, email, name) WHERE (state = 'sent');
CREATE INDEX program_invitations_deployment_idx ON public.program_invitations (deployment_id, invited_at);
CREATE INDEX program_invitations_email_idx ON public.program_invitations (email);
CREATE INDEX program_invitations_person_idx ON public.program_invitations (person_id);
CREATE INDEX program_invitations_accepted_by_idx ON public.program_invitations (accepted_by);
CREATE INDEX program_invitations_invited_by_idx ON public.program_invitations (invited_by, invited_at);
CREATE INDEX program_invitations_withdrawn_by_idx ON public.program_invitations (withdrawn_by);

ALTER TABLE public.registration_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.program_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.registration_policies, public.program_invitations FROM PUBLIC, becomuna_app;

-- What Program Studio saved before this stays without a rule, as it had none.
ALTER TABLE public.program_version_settings
  ADD COLUMN registration_policy text,
  ADD CONSTRAINT program_version_settings_registration_policy_check
    CHECK (registration_policy IN ('open', 'admission', 'approval', 'invitation')),
  DROP CONSTRAINT program_version_settings_admission_check,
  ADD CONSTRAINT program_version_settings_admission_check
    CHECK ((admission IS NULL OR admission IN ('direct', 'application', 'approval', 'invitation', 'sponsored_cohort'))
      AND (commitment IS NULL OR commitment IN ('full_program', 'drop_in'))
      AND (capacity IS NULL OR capacity BETWEEN 1 AND 10000)
      AND (NOT waitlist OR capacity IS NOT NULL));

ALTER TABLE public.calendar_guest_deliveries
  ADD COLUMN program_invitation_id uuid REFERENCES public.program_invitations(id),
  DROP CONSTRAINT calendar_guest_deliveries_recipient_check,
  ADD CONSTRAINT calendar_guest_deliveries_recipient_check CHECK (num_nonnulls(guest_id, reference_id, inquiry_id, program_invitation_id) = 1),
  ADD CONSTRAINT calendar_guest_deliveries_program_invitation_id_sequence_key UNIQUE (program_invitation_id, sequence),
  DROP CONSTRAINT calendar_guest_deliveries_kind_allowed,
  ADD CONSTRAINT calendar_guest_deliveries_kind_allowed CHECK (
    kind IN ('invitation', 'update', 'cancellation', 'removal', 'reference_request', 'reference_reminder', 'inquiry_received', 'program_opened', 'program_closing', 'program_invitation', 'program_invitation_reminder')
    AND (kind IN ('reference_request', 'reference_reminder')) = (reference_id IS NOT NULL)
    AND (kind IN ('inquiry_received', 'program_opened', 'program_closing')) = (inquiry_id IS NOT NULL)
    AND (kind IN ('program_invitation', 'program_invitation_reminder')) = (program_invitation_id IS NOT NULL));

-- 1. The rule and the judge ----------------------------------------------------

-- The rule of an offered program: what was chosen for it, else what its program
-- was published with, else none.
CREATE FUNCTION becomuna_auth.registration_policy(p_deployment uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT coalesce(
    (SELECT x.policy FROM registration_policies x WHERE x.deployment_id = p_deployment ORDER BY x.revision DESC LIMIT 1),
    (SELECT s.registration_policy FROM deployments d JOIN offering_versions ov ON ov.id = d.offering_version_id
      JOIN program_version_settings s ON s.program_version_id = ov.program_version_id WHERE d.id = p_deployment))
$$;

-- Whether staff decide about people before they join.
CREATE FUNCTION becomuna_auth.deployment_takes_applications(p_deployment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT CASE WHEN rule.policy IS NOT NULL THEN rule.policy IN ('admission', 'approval')
    ELSE EXISTS (SELECT 1 FROM deployments d JOIN offering_versions ov ON ov.id = d.offering_version_id
      JOIN program_version_settings s ON s.program_version_id = ov.program_version_id AND s.admission = 'application'
      WHERE d.id = p_deployment) END
  FROM (SELECT becomuna_auth.registration_policy(p_deployment) AS policy) rule
$$;

-- When this person last left the program. What let them in before does not let
-- them in again.
CREATE FUNCTION becomuna_auth.left_program_at(p_person uuid, p_deployment uuid) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT max(coalesce(e.ends_at, e.created_at)) FROM enrollments e
  WHERE e.person_id = p_person AND e.deployment_id = p_deployment AND e.state NOT IN ('pending', 'active')
$$;

-- The offer that lets this person in: one they accepted; or, where staff only
-- approve, one that waits for them.
CREATE FUNCTION becomuna_auth.program_entry_offer(p_person uuid, p_deployment uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT f.id FROM applications a
  JOIN admission_decisions y ON y.application_id = a.id AND y.decision = 'admit'
  JOIN admission_offers f ON f.decision_id = y.id
  WHERE a.person_id = p_person AND a.deployment_id = p_deployment
    AND f.created_at > coalesce(becomuna_auth.left_program_at(p_person, p_deployment), '-infinity')
    AND (f.state = 'accepted' OR (f.state = 'pending' AND (f.expires_at IS NULL OR f.expires_at > now()) AND a.state = 'decided'
      AND becomuna_auth.registration_policy(p_deployment) = 'approval'
      AND y.id = (SELECT l.id FROM admission_decisions l WHERE l.application_id = a.id ORDER BY l.decided_at DESC, l.id DESC LIMIT 1)))
  ORDER BY f.state, f.created_at DESC, f.id DESC LIMIT 1
$$;

CREATE FUNCTION becomuna_auth.program_invitation_accepted(p_person uuid, p_deployment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM program_invitations i WHERE i.person_id = p_person AND i.deployment_id = p_deployment
    AND i.state = 'accepted' AND i.answered_at > coalesce(becomuna_auth.left_program_at(p_person, p_deployment), '-infinity'))
$$;

CREATE FUNCTION becomuna_auth.in_program(p_person uuid, p_deployment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM enrollments e WHERE e.person_id = p_person AND e.deployment_id = p_deployment
    AND e.state IN ('pending', 'active') AND (e.ends_at IS NULL OR e.ends_at > now()))
$$;

-- The judge: why this person may not enter this program now, or null when they
-- may. p_offer is an offer they answer by joining; the caller checks that it is
-- theirs and current. An offer is a decision by staff, so it also opens a
-- program that has since become invitation only.
CREATE FUNCTION becomuna_auth.program_entry_refusal(p_person uuid, p_deployment uuid, p_offer uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT CASE
    WHEN rule.policy IS NULL OR rule.policy = 'open' THEN NULL
    WHEN becomuna_auth.in_program(p_person, p_deployment) THEN NULL
    WHEN becomuna_auth.program_entry_offer(p_person, p_deployment) IS NOT NULL THEN NULL
    WHEN p_offer IS NOT NULL AND EXISTS (SELECT 1 FROM admission_offers f JOIN admission_decisions y ON y.id = f.decision_id
      JOIN applications a ON a.id = y.application_id
      WHERE f.id = p_offer AND f.state = 'pending' AND a.person_id = p_person AND a.deployment_id = p_deployment) THEN NULL
    WHEN rule.policy IN ('approval', 'invitation') AND becomuna_auth.program_invitation_accepted(p_person, p_deployment) THEN NULL
    WHEN rule.policy = 'admission' THEN 'this program admits people first'
    WHEN rule.policy = 'approval' THEN 'this program approves people first'
    ELSE 'this program is by invitation'
  END
  FROM (SELECT becomuna_auth.registration_policy(p_deployment) AS policy) rule
$$;

-- Whoever joined the line before the present rule was chosen keeps their place:
-- they are offered a seat in turn, and may take the seat held for them.
CREATE FUNCTION becomuna_auth.in_line_before_policy(p_person uuid, p_class uuid, p_held boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM waitlist_entries e JOIN registration_windows w ON w.id = e.window_id
    WHERE w.class_id = p_class AND e.person_id = p_person
      AND CASE WHEN p_held THEN e.state = 'offered' AND EXISTS (SELECT 1 FROM seat_reservations r
          WHERE r.waitlist_id = e.id AND r.state = 'held' AND r.expires_at > now())
        ELSE e.state = 'waiting' END
      AND e.queued_at < (SELECT x.created_at FROM registration_policies x WHERE x.deployment_id = w.deployment_id
        ORDER BY x.revision DESC LIMIT 1))
$$;

-- The reason staff gave for placing someone past the rule, for this command.
CREATE FUNCTION becomuna_auth.placement_reason() RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog, pg_temp AS $$
  SELECT nullif(btrim(current_setting('becomuna.placement_reason', true)), '')
$$;

-- Buying a place asks the judge, whoever buys it for a person.
CREATE FUNCTION becomuna_auth.purchase_follows_registration_policy() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_refusal text;
BEGIN
  v_refusal := becomuna_auth.program_entry_refusal(NEW.beneficiary_person_id, NEW.requested_deployment_id, NULL);
  IF v_refusal IS NOT NULL THEN RAISE EXCEPTION '%', v_refusal USING ERRCODE = 'check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER purchase_order_lines_registration_policy BEFORE INSERT ON public.purchase_order_lines
  FOR EACH ROW WHEN (NEW.requested_deployment_id IS NOT NULL AND NEW.beneficiary_person_id IS NOT NULL)
  EXECUTE FUNCTION becomuna_auth.purchase_follows_registration_policy();

-- 2. Choosing the rule -----------------------------------------------------------

-- Those who write the catalog offer programs; those who write enrollment decide
-- who gets in. Either may choose.
CREATE FUNCTION becomuna_auth.may_choose_registration_policy(p_deployment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM deployments d JOIN operations o ON o.id = d.operation_id AND o.status = 'active'
    JOIN entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = o.id
    CROSS JOIN (VALUES ('write_enrollment'), ('write_catalog')) needed(permission)
    WHERE d.id = p_deployment AND becomuna_auth.actor() IS NOT NULL AND (
      becomuna_auth.actor_covers(scope.id, needed.permission)
      OR becomuna_auth.has_role_permission(o.id, d.id, NULL, needed.permission)
      OR becomuna_auth.actor_has_organization_permission(o.operator_id, needed.permission)))
$$;

CREATE FUNCTION becomuna_auth.may_write_enrollment(p_deployment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM deployments d JOIN operations o ON o.id = d.operation_id AND o.status = 'active'
    JOIN entity_refs scope ON scope.kind = 'operation' AND scope.operation_id = o.id
    WHERE d.id = p_deployment AND becomuna_auth.actor() IS NOT NULL AND (
      becomuna_auth.actor_covers(scope.id, 'write_enrollment')
      OR becomuna_auth.has_role_permission(o.id, d.id, NULL, 'write_enrollment')
      OR becomuna_auth.actor_has_organization_permission(o.operator_id, 'write_enrollment')))
$$;

CREATE FUNCTION becomuna_auth.set_registration_policy(
  p_session uuid, p_digest text, p_deployment uuid, p_expected integer, p_policy text, p_reason text
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid; dep deployments%ROWTYPE; prior registration_policies%ROWTYPE; v_reason text := nullif(btrim(p_reason), '');
BEGIN
  SELECT * INTO dep FROM deployments WHERE id = p_deployment FOR UPDATE;
  IF dep.id IS NULL THEN RAISE EXCEPTION 'enrollment access denied' USING ERRCODE='insufficient_privilege'; END IF;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL,
    CASE WHEN becomuna_auth.may_write_enrollment(dep.id) THEN 'write_enrollment' ELSE 'write_catalog' END);
  IF p_policy IS NULL OR p_policy NOT IN ('open', 'admission', 'approval', 'invitation') OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'registration policy is not valid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO prior FROM registration_policies x WHERE x.deployment_id = dep.id ORDER BY x.revision DESC LIMIT 1;
  -- The same choice again is the same request.
  IF prior.policy = p_policy AND prior.reason IS NOT DISTINCT FROM v_reason AND p_expected IN (prior.revision, prior.revision - 1) THEN
    RETURN prior.revision;
  END IF;
  IF coalesce(prior.revision, 0) IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'registration policy revision conflict' USING ERRCODE='40001';
  END IF;
  INSERT INTO registration_policies(id, deployment_id, revision, policy, reason, chosen_by)
  VALUES (gen_random_uuid(), dep.id, p_expected + 1, p_policy, v_reason, v_actor);
  PERFORM becomuna_auth.office_audit(p_session, v_actor, 'registration_policy.chosen', 'deployment', dep.id,
    jsonb_build_object('policy', p_policy, 'reason', v_reason));
  RETURN p_expected + 1;
END $$;

-- The rule with its history, and who staff placed past it, for those who may
-- choose it. Names of learners only for enrollment staff.
CREATE FUNCTION becomuna_auth.registration_policy_record(p_deployment uuid)
RETURNS TABLE (policy text, chosen_here boolean, revision integer, history jsonb, placements jsonb, sees_placements boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT becomuna_auth.registration_policy(p_deployment),
    EXISTS (SELECT 1 FROM registration_policies x WHERE x.deployment_id = p_deployment),
    coalesce((SELECT max(x.revision) FROM registration_policies x WHERE x.deployment_id = p_deployment), 0),
    coalesce((SELECT jsonb_agg(jsonb_build_object('revision', h.revision, 'policy', h.policy, 'reason', h.reason,
        'chosenAt', h.created_at, 'chosenBy', concat_ws(' ', p.given_name, p.family_name)) ORDER BY h.revision DESC)
      FROM (SELECT * FROM registration_policies x WHERE x.deployment_id = p_deployment ORDER BY x.revision DESC LIMIT 50) h
      JOIN persons p ON p.id = h.chosen_by), '[]'::jsonb),
    CASE WHEN staff.writes THEN coalesce((SELECT jsonb_agg(jsonb_build_object('name', concat_ws(' ', l.given_name, l.family_name),
        'policy', a.details->>'policy', 'reason', a.details->>'reason', 'placedAt', a.occurred_at,
        'placedBy', concat_ws(' ', p.given_name, p.family_name)) ORDER BY a.occurred_at DESC)
      FROM (SELECT * FROM audit_events e WHERE e.object_id = p_deployment AND e.object_type = 'deployment'
          AND e.action = 'registration.placed_by_staff' AND e.details->>'outsidePolicy' = 'true'
        ORDER BY e.occurred_at DESC LIMIT 50) a
      JOIN persons p ON p.id = a.actor_id JOIN persons l ON l.id = (a.details->>'personId')::uuid), '[]'::jsonb) ELSE '[]'::jsonb END,
    staff.writes
  FROM (SELECT becomuna_auth.may_write_enrollment(p_deployment) AS writes) staff
  WHERE becomuna_auth.may_choose_registration_policy(p_deployment)
$$;

-- Staff place someone directly and say why. Where the rule is met no reason is
-- needed; enroll_class asks for one where it is not.
CREATE FUNCTION becomuna_auth.place_in_class(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_enrollment uuid, p_class_enrollment uuid,
  p_credit_mode text, p_offer uuid, p_repeat uuid, p_reason text
) RETURNS TABLE (
  enrollment_id uuid, class_enrollment_id uuid, class_id uuid, person_id uuid, state text,
  credit_mode text, previous_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF char_length(btrim(p_reason)) > 500 THEN
    RAISE EXCEPTION 'placement reason is not valid' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM set_config('becomuna.placement_reason', coalesce(p_reason, ''), true);
  RETURN QUERY SELECT * FROM becomuna_auth.enroll_class(p_session, p_digest, p_person, p_class, p_enrollment,
    p_class_enrollment, p_credit_mode, p_offer, p_repeat);
  PERFORM set_config('becomuna.placement_reason', '', true);
END $$;

-- 3. Invitations -----------------------------------------------------------------

-- An invitation someone can still accept: not answered, not past its day, and
-- the program still runs.
CREATE FUNCTION becomuna_auth.program_invitation_open(p_invitation uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM program_invitations i JOIN deployments d ON d.id = i.deployment_id AND d.state = 'active'
      AND (d.ends_at IS NULL OR d.ends_at > now())
    JOIN operations o ON o.id = d.operation_id AND o.status = 'active'
    WHERE i.id = p_invitation AND i.state = 'sent' AND i.expires_at > now())
$$;

CREATE FUNCTION becomuna_auth.queue_program_invitation_email(p_invitation uuid, p_kind text) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  INSERT INTO calendar_guest_deliveries(id, program_invitation_id, kind, sequence, state)
  SELECT gen_random_uuid(), p_invitation, p_kind, coalesce(max(d.sequence) + 1, 0), 'queued'
  FROM calendar_guest_deliveries d WHERE d.program_invitation_id = p_invitation
$$;

-- Until the end of this day where the program runs.
CREATE FUNCTION becomuna_auth.program_invitation_expiry(p_operation uuid, p_day date) RETURNS timestamptz
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_zone text := becomuna_auth.school_office_timezone(p_operation); v_today date := (now() AT TIME ZONE v_zone)::date;
BEGIN
  IF p_day IS NULL OR p_day < v_today OR p_day > v_today + 180 THEN
    RAISE EXCEPTION 'choose the last day of the invitation' USING ERRCODE = 'check_violation';
  END IF;
  RETURN (p_day + 1)::timestamp AT TIME ZONE v_zone;
END $$;

-- Invites a list of people. Each line is answered on its own, so one wrong
-- address does not stop the others. The same command again changes nothing.
CREATE FUNCTION becomuna_auth.invite_to_program(
  p_session uuid, p_digest text, p_deployment uuid, p_command uuid, p_people jsonb, p_message text, p_expires_on date
) RETURNS TABLE (line integer, name text, email text, outcome text, invitation_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_actor uuid; dep deployments%ROWTYPE; v_expires timestamptz; v_message text := nullif(btrim(p_message), '');
  item record; v_name text; v_email text; v_id uuid; v_existing program_invitations%ROWTYPE;
BEGIN
  SELECT * INTO dep FROM deployments WHERE id = p_deployment FOR UPDATE;
  IF dep.id IS NULL THEN RAISE EXCEPTION 'enrollment access denied' USING ERRCODE='insufficient_privilege'; END IF;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  IF becomuna_auth.registration_policy(dep.id) IS DISTINCT FROM 'invitation' THEN
    RAISE EXCEPTION 'this program does not use invitations' USING ERRCODE='check_violation';
  END IF;
  IF dep.state <> 'active' OR dep.ends_at <= now() THEN
    RAISE EXCEPTION 'inviting needs a running program' USING ERRCODE='check_violation';
  END IF;
  IF p_command IS NULL OR jsonb_typeof(p_people) IS DISTINCT FROM 'array' OR jsonb_array_length(p_people) NOT BETWEEN 1 AND 200
     OR char_length(v_message) > 1000 THEN
    RAISE EXCEPTION 'invitations are not valid' USING ERRCODE='check_violation';
  END IF;
  v_expires := becomuna_auth.program_invitation_expiry(dep.operation_id, p_expires_on);
  PERFORM pg_advisory_xact_lock(hashtextextended('program-invitations:' || v_actor::text, 0));
  FOR item IN SELECT x.ordinality::integer AS place, x.value FROM jsonb_array_elements(p_people) WITH ORDINALITY x LOOP
    v_name := left(regexp_replace(btrim(coalesce(item.value->>'name', '')), '\s+', ' ', 'g'), 161);
    v_email := left(lower(btrim(coalesce(item.value->>'email', ''))), 255);
    line := item.place; name := v_name; email := v_email; invitation_id := NULL;
    v_id := md5(p_command::text || ':program-invitation:' || item.place)::uuid;
    SELECT * INTO v_existing FROM program_invitations i WHERE i.id = v_id;
    IF FOUND THEN
      IF v_existing.deployment_id <> dep.id OR v_existing.email <> v_email OR v_existing.name <> v_name THEN
        RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
      END IF;
      outcome := 'invited'; invitation_id := v_id;
    ELSIF char_length(v_name) NOT BETWEEN 1 AND 160 OR char_length(v_email) > 254
       OR v_email !~ '^[a-z0-9.!#$%&''*+/=?^_{|}~-]+@[a-z0-9-]+([.][a-z0-9-]+)*[.][a-z]{2,63}$' THEN
      outcome := 'not_valid';
    ELSE
      SELECT * INTO v_existing FROM program_invitations i WHERE i.deployment_id = dep.id AND i.email = v_email
        AND lower(i.name) = lower(v_name) AND i.state IN ('sent', 'accepted')
        AND (i.state = 'accepted' OR i.expires_at > now()) ORDER BY i.invited_at DESC LIMIT 1;
      IF FOUND AND (v_existing.state = 'sent' OR becomuna_auth.program_entry_refusal(v_existing.person_id, dep.id, NULL) IS NULL) THEN
        outcome := CASE v_existing.state WHEN 'sent' THEN 'already_invited' ELSE 'already_accepted' END;
        invitation_id := v_existing.id;
      ELSE
        IF (SELECT count(*) FROM program_invitations i WHERE i.invited_by = v_actor
            AND i.invited_at > clock_timestamp() - interval '1 day') >= 500 THEN
          RAISE EXCEPTION 'invitation limit reached' USING ERRCODE='check_violation';
        END IF;
        -- One that ran out gives way to the new one.
        UPDATE program_invitations i SET state = 'withdrawn', withdrawn_at = clock_timestamp(), withdrawn_by = v_actor
        WHERE i.deployment_id = dep.id AND i.email = v_email AND lower(i.name) = lower(v_name) AND i.state = 'sent';
        INSERT INTO program_invitations(id, deployment_id, name, email, message, access_token, expires_at, invited_by, invited_at)
        VALUES (v_id, dep.id, v_name, v_email, v_message, gen_random_uuid(), v_expires, v_actor, clock_timestamp());
        PERFORM becomuna_auth.queue_program_invitation_email(v_id, 'program_invitation');
        PERFORM becomuna_auth.office_audit(p_session, v_actor, 'program_invitation.sent', 'deployment', dep.id,
          jsonb_build_object('invitationId', v_id));
        outcome := 'invited'; invitation_id := v_id;
      END IF;
    END IF;
    RETURN NEXT;
  END LOOP;
END $$;

CREATE FUNCTION becomuna_auth.require_program_invitation(p_session uuid, p_digest text, p_invitation uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE dep deployments%ROWTYPE;
BEGIN
  SELECT d.* INTO dep FROM program_invitations i JOIN deployments d ON d.id = i.deployment_id WHERE i.id = p_invitation;
  IF dep.id IS NULL THEN RAISE EXCEPTION 'enrollment access denied' USING ERRCODE='insufficient_privilege'; END IF;
  -- Someone joining with it at this moment finishes first.
  PERFORM 1 FROM deployments d WHERE d.id = dep.id FOR UPDATE;
  PERFORM 1 FROM program_invitations i WHERE i.id = p_invitation FOR UPDATE;
  RETURN becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
END $$;

-- Sends the same link again, and may give it more time.
CREATE FUNCTION becomuna_auth.resend_program_invitation(p_session uuid, p_digest text, p_invitation uuid, p_expires_on date)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_program_invitation(p_session, p_digest, p_invitation); inv program_invitations%ROWTYPE;
BEGIN
  SELECT * INTO inv FROM program_invitations i WHERE i.id = p_invitation;
  IF inv.state <> 'sent' OR becomuna_auth.registration_policy(inv.deployment_id) IS DISTINCT FROM 'invitation' THEN
    RAISE EXCEPTION 'this invitation is closed' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM calendar_guest_deliveries d WHERE d.program_invitation_id = inv.id
      AND (d.state = 'queued' OR d.created_at > clock_timestamp() - interval '1 minute' OR d.sequence >= 9)) THEN
    RAISE EXCEPTION 'this invitation was just sent' USING ERRCODE='check_violation';
  END IF;
  UPDATE program_invitations i SET expires_at = becomuna_auth.program_invitation_expiry(
      (SELECT d.operation_id FROM deployments d WHERE d.id = inv.deployment_id), p_expires_on) WHERE i.id = inv.id;
  PERFORM becomuna_auth.queue_program_invitation_email(inv.id, 'program_invitation_reminder');
  PERFORM becomuna_auth.office_audit(p_session, v_actor, 'program_invitation.sent_again', 'deployment', inv.deployment_id,
    jsonb_build_object('invitationId', inv.id));
  RETURN inv.id;
END $$;

-- Takes an invitation back, also an accepted one until the person has joined.
CREATE FUNCTION becomuna_auth.withdraw_program_invitation(p_session uuid, p_digest text, p_invitation uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_program_invitation(p_session, p_digest, p_invitation); inv program_invitations%ROWTYPE;
BEGIN
  SELECT * INTO inv FROM program_invitations i WHERE i.id = p_invitation;
  IF inv.state = 'withdrawn' THEN RETURN inv.id; END IF;
  IF inv.state = 'declined' THEN RAISE EXCEPTION 'this invitation is closed' USING ERRCODE='check_violation'; END IF;
  IF inv.state = 'accepted' AND becomuna_auth.in_program(inv.person_id, inv.deployment_id) THEN
    RAISE EXCEPTION 'this person already joined' USING ERRCODE='check_violation';
  END IF;
  UPDATE program_invitations i SET state = 'withdrawn', withdrawn_at = clock_timestamp(), withdrawn_by = v_actor WHERE i.id = inv.id;
  UPDATE calendar_guest_deliveries d SET state = 'suppressed' WHERE d.program_invitation_id = inv.id AND d.state = 'queued';
  PERFORM becomuna_auth.office_audit(p_session, v_actor, 'program_invitation.withdrawn', 'deployment', inv.deployment_id,
    jsonb_build_object('invitationId', inv.id));
  RETURN inv.id;
END $$;

-- How it stands, in the word staff read.
CREATE FUNCTION becomuna_auth.program_invitation_status(p_invitation uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT CASE WHEN i.state = 'accepted' AND EXISTS (SELECT 1 FROM enrollments e WHERE e.person_id = i.person_id
      AND e.deployment_id = i.deployment_id AND (e.ends_at IS NULL OR e.ends_at > i.answered_at)) THEN 'joined'
    WHEN i.state = 'sent' AND i.expires_at <= now() THEN 'expired' ELSE i.state END
  FROM program_invitations i WHERE i.id = p_invitation
$$;

CREATE FUNCTION becomuna_auth.list_program_invitations(p_deployment uuid, p_status text, p_search text, p_limit integer, p_after uuid)
RETURNS TABLE (invitation_id uuid, name text, email text, status text, invited_at timestamptz, invited_by text, expires_at timestamptz,
  answered_at timestamptz, accepted_by text, person_id uuid, person_name text, email_state text, may_resend boolean, may_withdraw boolean, access_token uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH access AS MATERIALIZED (SELECT becomuna_auth.may_write_enrollment(p_deployment) AS ok),
  listed AS MATERIALIZED (
    SELECT i.*, becomuna_auth.program_invitation_status(i.id) AS status FROM access JOIN program_invitations i ON i.deployment_id = p_deployment
    WHERE access.ok AND (nullif(btrim(p_search), '') IS NULL OR position(lower(btrim(p_search)) IN lower(i.name || ' ' || i.email)) > 0)),
  page AS MATERIALIZED (
    SELECT l.* FROM listed l
    WHERE (p_status IS NULL OR l.status = p_status)
      AND (p_after IS NULL OR (l.invited_at, l.id) < (SELECT x.invited_at, x.id FROM program_invitations x WHERE x.id = p_after AND x.deployment_id = p_deployment))
    ORDER BY l.invited_at DESC, l.id DESC LIMIT greatest(1, least(coalesce(p_limit, 50), 101)))
  SELECT page.id, page.name, page.email, page.status, page.invited_at, concat_ws(' ', inviter.given_name, inviter.family_name), page.expires_at,
    page.answered_at, concat_ws(' ', accepter.given_name, accepter.family_name), page.person_id, concat_ws(' ', learner.given_name, learner.family_name),
    CASE WHEN last_email.state = 'queued' AND becomuna_auth.calendar_guest_reachable(page.email) THEN 'queued'
      WHEN last_email.state IN ('unconfirmed', 'accepted', 'sent', 'delivered') THEN 'sent' ELSE 'not_delivered' END,
    page.status IN ('sent', 'expired') AND last_email.state <> 'queued' AND last_email.created_at <= now() - interval '1 minute'
      AND last_email.sequence < 9 AND becomuna_auth.calendar_guest_reachable(page.email),
    page.status IN ('sent', 'expired', 'accepted'), CASE WHEN page.status = 'sent' THEN page.access_token END
  FROM page JOIN persons inviter ON inviter.id = page.invited_by
  LEFT JOIN persons accepter ON accepter.id = page.accepted_by
  LEFT JOIN persons learner ON learner.id = page.person_id
  LEFT JOIN LATERAL (SELECT d.state, d.created_at, d.sequence FROM calendar_guest_deliveries d
    WHERE d.program_invitation_id = page.id ORDER BY d.sequence DESC LIMIT 1) last_email ON true
  ORDER BY page.invited_at DESC, page.id DESC
$$;

CREATE FUNCTION becomuna_auth.count_program_invitations(p_deployment uuid) RETURNS TABLE (status text, people integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH access AS MATERIALIZED (SELECT becomuna_auth.may_write_enrollment(p_deployment) AS ok)
  SELECT s.status, count(*)::integer FROM (SELECT becomuna_auth.program_invitation_status(i.id) AS status
    FROM access JOIN program_invitations i ON i.deployment_id = p_deployment WHERE access.ok) s GROUP BY s.status
$$;

-- What the emailed link shows. It names nobody but the person invited.
CREATE FUNCTION becomuna_auth.program_invitation_view(p_token uuid)
RETURNS TABLE (deployment_id uuid, program_id uuid, program_name text, organization_name text, name text, email text, message text, status text,
  expires_at timestamptz, starts_at timestamptz, ends_at timestamptz, time_zone text, site_names jsonb, summary text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT d.id, (SELECT f.program_id FROM offerings f WHERE f.id = ov.offering_id AND becomuna_auth.public_deployment_program(d.id) = f.program_id),
    d.name, org.name, i.name, i.email, i.message,
    CASE WHEN i.state = 'sent' AND NOT becomuna_auth.program_invitation_open(i.id) THEN 'expired'
      ELSE becomuna_auth.program_invitation_status(i.id) END,
    i.expires_at, d.starts_at, d.ends_at, becomuna_auth.school_office_timezone(d.operation_id),
    coalesce((SELECT jsonb_agg(s.name ORDER BY s.name) FROM becomuna_auth.delivery_sites(d.id) ds(site_id)
      JOIN sites s ON s.id = ds.site_id AND s.status = 'active'), '[]'::jsonb),
    (SELECT coalesce(nullif(btrim(st.page_summary), ''), nullif(btrim(v.description), '')) FROM program_versions v
      LEFT JOIN program_version_settings st ON st.program_version_id = v.id WHERE v.id = ov.program_version_id)
  FROM program_invitations i JOIN deployments d ON d.id = i.deployment_id
  JOIN offering_versions ov ON ov.id = d.offering_version_id
  JOIN operations o ON o.id = d.operation_id JOIN organizations org ON org.id = o.operator_id
  WHERE i.access_token = p_token
$$;

CREATE FUNCTION becomuna_auth.actor_has_verified_email(p_email text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM person_contacts c WHERE c.person_id = becomuna_auth.actor() AND c.kind = 'email'
    AND c.verified_at IS NOT NULL AND lower(btrim(c.value)) = lower(btrim(p_email)))
$$;

CREATE FUNCTION becomuna_auth.accept_program_invitation(p_session uuid, p_digest text, p_token uuid, p_person uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); inv program_invitations%ROWTYPE;
BEGIN
  SELECT * INTO inv FROM program_invitations i WHERE i.access_token = p_token FOR UPDATE;
  IF inv.id IS NULL THEN RAISE EXCEPTION 'invitation not found' USING ERRCODE='no_data_found'; END IF;
  -- The link alone is not enough: it may have been passed on.
  IF NOT becomuna_auth.actor_has_verified_email(inv.email) THEN
    RAISE EXCEPTION 'this invitation is for another email address' USING ERRCODE='check_violation';
  END IF;
  IF NOT becomuna_auth.actor_is_self_or_enrollment_guardian(p_person) THEN
    RAISE EXCEPTION 'enrollment access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  IF inv.state = 'accepted' AND inv.person_id = p_person THEN RETURN inv.id; END IF;
  IF NOT becomuna_auth.program_invitation_open(inv.id) THEN
    RAISE EXCEPTION 'this invitation is closed' USING ERRCODE='check_violation';
  END IF;
  UPDATE program_invitations i SET state = 'accepted', answered_at = clock_timestamp(), accepted_by = v_actor, person_id = p_person
  WHERE i.id = inv.id;
  PERFORM becomuna_auth.office_audit(p_session, v_actor, 'program_invitation.accepted', 'deployment', inv.deployment_id,
    jsonb_build_object('invitationId', inv.id, 'personId', p_person));
  RETURN inv.id;
END $$;

-- Saying no needs no account.
CREATE FUNCTION becomuna_auth.decline_program_invitation(p_token uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE inv program_invitations%ROWTYPE;
BEGIN
  SELECT * INTO inv FROM program_invitations i WHERE i.access_token = p_token FOR UPDATE;
  IF inv.id IS NULL THEN RETURN false; END IF;
  IF inv.state = 'declined' THEN RETURN true; END IF;
  IF NOT becomuna_auth.program_invitation_open(inv.id) THEN
    RAISE EXCEPTION 'this invitation is closed' USING ERRCODE='check_violation';
  END IF;
  UPDATE program_invitations i SET state = 'declined', answered_at = clock_timestamp() WHERE i.id = inv.id;
  UPDATE calendar_guest_deliveries d SET state = 'suppressed' WHERE d.program_invitation_id = inv.id AND d.state = 'queued';
  RETURN true;
END $$;

-- An open invitation to this program sent to an address the actor verified.
CREATE FUNCTION becomuna_auth.my_open_invitation(p_deployment uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT i.access_token FROM person_contacts c JOIN program_invitations i ON i.email = lower(btrim(c.value)) AND i.deployment_id = p_deployment
  WHERE c.person_id = becomuna_auth.actor() AND c.kind = 'email' AND c.verified_at IS NOT NULL
    AND becomuna_auth.program_invitation_open(i.id)
  ORDER BY i.invited_at DESC LIMIT 1
$$;

-- 4. What can happen next --------------------------------------------------------

-- What this person, or anyone when no person is named, can do next to get into
-- the program, and the time it hangs on. It says what the commands above will
-- accept; the commands still decide.
CREATE FUNCTION becomuna_auth.program_next_step(p_deployment uuid, p_person uuid)
RETURNS TABLE (policy text, step text, opens_at timestamptz, closes_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  dep deployments%ROWTYPE; win record; aw application_windows%ROWTYPE;
  v_may boolean; v_paid boolean; v_application text; v_offer boolean; v_applies boolean;
BEGIN
  SELECT d.* INTO dep FROM deployments d JOIN operations o ON o.id = d.operation_id AND o.status = 'active'
  WHERE d.id = p_deployment AND d.state = 'active' AND (d.ends_at IS NULL OR d.ends_at > now());
  policy := becomuna_auth.registration_policy(p_deployment);
  IF dep.id IS NULL THEN step := 'closed'; RETURN NEXT; RETURN; END IF;
  SELECT * INTO aw FROM application_windows w WHERE w.deployment_id = dep.id;
  -- Classes open to this rule. Without a rule, only those open to anyone.
  SELECT count(*) FILTER (WHERE w.opens_at <= now() AND (w.closes_at IS NULL OR w.closes_at > now())) > 0 AS open,
    CASE WHEN bool_or(w.closes_at IS NULL) FILTER (WHERE w.opens_at <= now()) THEN NULL
      ELSE max(w.closes_at) FILTER (WHERE w.opens_at <= now() AND w.closes_at > now()) END AS closes,
    min(w.opens_at) FILTER (WHERE w.opens_at > now()) AS next,
    max(w.closes_at) FILTER (WHERE w.closes_at <= now()) AS closed INTO win
  FROM registration_windows w JOIN classes c ON c.id = w.class_id AND c.state = 'active' AND (c.ends_at IS NULL OR c.ends_at > now())
  WHERE w.deployment_id = dep.id AND w.state = 'open' AND (w.audience = 'open' OR (w.audience = 'invited' AND policy IS NOT NULL AND policy <> 'open'));
  -- Without a rule: whoever was admitted chooses a class, others apply where
  -- applications are taken, and everyone else registers.
  v_applies := becomuna_auth.deployment_applications_open(dep.id) OR (policy IS NULL
    AND NOT becomuna_auth.deployment_applications_closed(dep.id) AND EXISTS (SELECT 1 FROM offering_versions ov
      WHERE ov.id = dep.offering_version_id AND ov.configuration->>'creditEligible' = 'true'));
  v_may := CASE WHEN policy IS NULL THEN NOT v_applies OR (p_person IS NOT NULL
      AND (becomuna_auth.in_program(p_person, dep.id) OR becomuna_auth.program_entry_offer(p_person, dep.id) IS NOT NULL))
    WHEN p_person IS NULL THEN policy = 'open'
    ELSE becomuna_auth.program_entry_refusal(p_person, dep.id, NULL) IS NULL END;
  IF v_may THEN
    SELECT NOT EXISTS (SELECT 1 FROM prices pr WHERE pr.offering_version_id = dep.offering_version_id AND pr.amount > 0
        AND pr.valid_from <= now() AND (pr.valid_to IS NULL OR pr.valid_to > now()))
      OR (p_person IS NOT NULL AND EXISTS (SELECT 1 FROM entitlements e JOIN operations o ON o.id = dep.operation_id
        WHERE e.offering_version_id = dep.offering_version_id AND e.state = 'active' AND e.valid_from <= now()
          AND (e.valid_to IS NULL OR e.valid_to > now()) AND (e.person_id = p_person OR e.organization_id = o.operator_id))) INTO v_paid;
    opens_at := win.next;
    closes_at := CASE WHEN win.open THEN win.closes ELSE win.closed END;
    step := CASE WHEN win.open AND NOT v_paid THEN 'purchase'
      WHEN win.open AND NOT becomuna_auth.deployment_open_seat(dep.id) THEN 'join_waitlist'
      WHEN win.open THEN 'register'
      WHEN win.next IS NOT NULL THEN 'wait_until_open'
      WHEN win.closed IS NOT NULL THEN 'closed'
      ELSE 'wait_for_class' END;
    RETURN NEXT; RETURN;
  END IF;
  IF p_person IS NOT NULL THEN
    SELECT a.state INTO v_application FROM applications a WHERE a.deployment_id = dep.id AND a.person_id = p_person
      AND a.state IN ('draft', 'submitted', 'under_review') ORDER BY a.created_at DESC, a.id DESC LIMIT 1;
    SELECT EXISTS (SELECT 1 FROM applications a JOIN admission_decisions y ON y.application_id = a.id JOIN admission_offers f ON f.decision_id = y.id
      WHERE a.deployment_id = dep.id AND a.person_id = p_person AND a.state = 'decided' AND f.state = 'pending'
        AND (f.expires_at IS NULL OR f.expires_at > now())) INTO v_offer;
    IF v_offer THEN step := 'answer_offer'; RETURN NEXT; RETURN; END IF;
    IF v_application IN ('submitted', 'under_review') THEN step := 'wait_for_decision'; RETURN NEXT; RETURN; END IF;
  END IF;
  IF policy = 'invitation' THEN
    step := CASE WHEN p_person IS NOT NULL AND becomuna_auth.my_open_invitation(dep.id) IS NOT NULL
      THEN 'accept_invitation' ELSE 'needs_invitation' END;
    RETURN NEXT; RETURN;
  END IF;
  opens_at := CASE WHEN aw.opens_at > now() THEN aw.opens_at END;
  closes_at := aw.closes_at;
  step := CASE WHEN v_applies OR v_application = 'draft'
      THEN CASE WHEN policy = 'approval' THEN 'ask_for_place' ELSE 'apply' END
    WHEN aw.opens_at > now() THEN 'wait_until_open' ELSE 'closed' END;
  RETURN NEXT;
END $$;

-- The next step for the signed-in person or a child whose enrollment they
-- handle. Whoever holds the address of the program may ask.
CREATE FUNCTION becomuna_auth.program_access(p_deployment uuid, p_person uuid)
RETURNS TABLE (policy text, step text, opens_at timestamptz, closes_at timestamptz, time_zone text, offer_id uuid, invitation_token uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH allowed AS MATERIALIZED (
    SELECT d.id, d.operation_id FROM deployments d
    WHERE d.id = p_deployment AND becomuna_auth.actor() IS NOT NULL AND becomuna_auth.actor_is_self_or_enrollment_guardian(p_person)
      AND (becomuna_auth.can_see_deployment(d.id) OR becomuna_auth.follows_application(d.id)
        OR becomuna_auth.deployment_announced(d.id) OR becomuna_auth.my_open_invitation(d.id) IS NOT NULL))
  SELECT n.policy, n.step, n.opens_at, n.closes_at, becomuna_auth.school_office_timezone(allowed.operation_id),
    CASE WHEN n.policy IS NOT NULL THEN becomuna_auth.program_entry_offer(p_person, allowed.id) END,
    CASE WHEN n.step = 'accept_invitation' THEN becomuna_auth.my_open_invitation(allowed.id) END
  FROM allowed CROSS JOIN LATERAL becomuna_auth.program_next_step(allowed.id, p_person) n
$$;

-- The same for anyone, for the offerings a website or program page lists.
-- Nothing about an offering the public cannot already read.
CREATE FUNCTION becomuna_auth.public_program_steps(p_deployments uuid[])
RETURNS TABLE (deployment_id uuid, policy text, step text, opens_at timestamptz, closes_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH listed AS MATERIALIZED (SELECT DISTINCT x.id FROM unnest(p_deployments) x(id))
  SELECT listed.id, n.policy, n.step, n.opens_at, n.closes_at
  FROM listed CROSS JOIN LATERAL becomuna_auth.program_next_step(listed.id, NULL) n
  WHERE becomuna_auth.deployment_announced(listed.id)
$$;

-- Whether the actor, or a child whose enrollment they handle, accepted one.
CREATE FUNCTION becomuna_auth.invited_to_program(p_deployment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT becomuna_auth.actor() IS NOT NULL AND EXISTS (SELECT 1 FROM program_invitations i
    WHERE i.deployment_id = p_deployment AND i.state = 'accepted' AND becomuna_auth.actor_is_self_or_enrollment_guardian(i.person_id))
$$;

-- 5. Every way in asks the judge -------------------------------------------------
-- Each function below starts from its latest definition.

CREATE OR REPLACE FUNCTION becomuna_auth.assert_class_enrollment_eligible(
  p_actor uuid, p_person uuid, p_class uuid, p_credit_mode text, p_offer uuid, p_repeat uuid,
  p_class_enrollment uuid, p_purpose text
) RETURNS TABLE (prior_enrollment_id uuid, local_identifier text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  op operations%ROWTYPE;
  win registration_windows%ROWTYPE;
  credit_ok boolean;
  price_amount numeric;
  prior_id uuid;
  authz class_repeat_authorizations%ROWTYPE;
  offer_person uuid;
  offer_application uuid;
  offer_application_state text;
  offer_decision_id uuid;
  offer_deployment uuid;
  offer_decision text;
  offer_state text;
  offer_expires timestamptz;
  profile_identifier text;
  v_policy text;
  v_refusal text;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class;
  -- A change of the rule, or of an invitation, waits for this or is seen here.
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id FOR KEY SHARE;
  SELECT * INTO op FROM operations WHERE id = dep.operation_id;
  IF cls.id IS NULL OR dep.state <> 'active' OR cls.state <> 'active' OR op.id IS NULL THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT becomuna_auth.enrollment_actor_may_represent(p_actor, p_person, dep.operation_id, dep.id, cls.id) THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF op.status <> 'active' OR (cls.ends_at IS NOT NULL AND cls.ends_at <= now())
     OR (dep.ends_at IS NOT NULL AND dep.ends_at <= now()) THEN
    RAISE EXCEPTION 'class or enrollment is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  IF p_credit_mode NOT IN ('credit', 'noncredit', 'audit') THEN
    RAISE EXCEPTION 'credit mode is not eligible' USING ERRCODE = 'check_violation';
  END IF;
  SELECT (ov.configuration->>'creditEligible')::boolean INTO credit_ok
  FROM offering_versions ov WHERE ov.id = dep.offering_version_id;
  IF p_credit_mode = 'credit' AND (credit_ok IS DISTINCT FROM true OR op.kind <> 'school') THEN
    RAISE EXCEPTION 'credit mode is not eligible' USING ERRCODE = 'check_violation';
  END IF;
  SELECT profile.local_identifier INTO profile_identifier
  FROM person_operation_profiles profile
  WHERE profile.person_id = p_person AND profile.operation_id = dep.operation_id;
  IF p_credit_mode = 'credit' AND profile_identifier IS NULL AND NOT EXISTS (
    SELECT 1 FROM person_operation_profiles profile
    WHERE profile.person_id = p_person AND profile.operation_id = dep.operation_id
  ) THEN
    RAISE EXCEPTION 'learner profile is required' USING ERRCODE = 'check_violation';
  END IF;
  v_policy := becomuna_auth.registration_policy(dep.id);
  IF p_purpose IS DISTINCT FROM 'transfer' THEN
    v_refusal := becomuna_auth.program_entry_refusal(p_person, dep.id, p_offer);
    IF v_refusal IS NOT NULL AND NOT becomuna_auth.in_line_before_policy(p_person, cls.id, true) THEN
      IF becomuna_auth.actor() IS NULL OR becomuna_auth.actor_is_self_or_enrollment_guardian(p_person)
         OR p_class_enrollment IS NULL THEN
        RAISE EXCEPTION '%', v_refusal USING ERRCODE = 'check_violation';
      ELSIF becomuna_auth.placement_reason() IS NULL THEN
        RAISE EXCEPTION 'a reason is needed to place this person' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    SELECT * INTO win FROM registration_windows
    WHERE id = becomuna_auth.registration_window_for(cls.id, p_person);
    IF win.id IS NULL AND EXISTS (SELECT 1 FROM registration_windows w
        WHERE w.class_id = cls.id AND w.state = 'open' AND w.opens_at > now()) THEN
      RAISE EXCEPTION 'registration has not opened yet' USING ERRCODE = 'check_violation';
    END IF;
    IF win.id IS NULL THEN
      RAISE EXCEPTION 'registration is closed' USING ERRCODE = 'check_violation';
    END IF;
    IF win.audience = 'enrolled' AND NOT EXISTS (
      SELECT 1 FROM enrollments enrolled
      WHERE enrolled.person_id = p_person AND enrolled.deployment_id = dep.id
        AND enrolled.state IN ('pending', 'active')
        AND enrolled.starts_at <= now() AND (enrolled.ends_at IS NULL OR enrolled.ends_at > now())
    ) THEN
      RAISE EXCEPTION 'registration audience is not eligible' USING ERRCODE = 'check_violation';
    END IF;
    IF win.audience = 'invited' AND NOT EXISTS (
      SELECT 1 FROM admission_offers ao
      JOIN admission_decisions ad ON ad.id = ao.decision_id
      JOIN applications ap ON ap.id = ad.application_id
      WHERE ao.id = p_offer AND ap.person_id = p_person AND ap.deployment_id = dep.id
        AND ad.decision = 'admit' AND ao.state IN ('pending','accepted')
        AND (ao.state = 'accepted' OR ao.expires_at IS NULL OR ao.expires_at > now())
    ) AND NOT (v_policy IS NOT NULL AND (becomuna_auth.in_program(p_person, dep.id)
      OR becomuna_auth.program_entry_offer(p_person, dep.id) IS NOT NULL
      OR becomuna_auth.program_invitation_accepted(p_person, dep.id)
      OR (becomuna_auth.placement_reason() IS NOT NULL AND NOT becomuna_auth.actor_is_self_or_enrollment_guardian(p_person)))) THEN
      RAISE EXCEPTION 'registration audience is not eligible' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  -- Without a chosen rule, credit alone still asks for an offer.
  IF p_credit_mode = 'credit' AND p_offer IS NULL AND v_policy IS NULL THEN
    RAISE EXCEPTION 'admission offer is required' USING ERRCODE = 'check_violation';
  END IF;
  SELECT amount INTO price_amount FROM prices
  WHERE offering_version_id = dep.offering_version_id
    AND valid_from <= now() AND (valid_to IS NULL OR valid_to > now())
  ORDER BY amount DESC LIMIT 1;
  IF price_amount IS NOT NULL AND price_amount > 0 AND NOT EXISTS (
    SELECT 1 FROM entitlements entitlement
    WHERE entitlement.offering_version_id = dep.offering_version_id AND entitlement.state = 'active'
      AND entitlement.valid_from <= now() AND (entitlement.valid_to IS NULL OR entitlement.valid_to > now())
      AND (entitlement.person_id = p_person OR entitlement.organization_id = op.operator_id)
  ) THEN
    RAISE EXCEPTION 'entitlement required' USING ERRCODE = 'check_violation';
  END IF;
  IF p_offer IS NOT NULL THEN
    SELECT ap.person_id, ap.deployment_id, ad.decision, ao.state, ao.expires_at,
           ap.id, ap.state, ad.id
      INTO offer_person, offer_deployment, offer_decision, offer_state, offer_expires,
           offer_application, offer_application_state, offer_decision_id
    FROM admission_offers ao
    JOIN admission_decisions ad ON ad.id = ao.decision_id
    JOIN applications ap ON ap.id = ad.application_id
    WHERE ao.id = p_offer
    FOR SHARE OF ap;
    IF offer_person IS DISTINCT FROM p_person OR offer_deployment IS DISTINCT FROM dep.id
       OR offer_decision <> 'admit' OR offer_state NOT IN ('pending', 'accepted') THEN
      RAISE EXCEPTION 'admission offer is not available' USING ERRCODE = 'check_violation';
    END IF;
    -- Pending invitations must reflect the latest application decision. Lock
    -- the application against decide_application's FOR UPDATE before checking.
    -- Accepted admission is preserved; withdrawing it requires its lifecycle.
    IF offer_state = 'pending' AND (
      offer_application_state IS DISTINCT FROM 'decided'
      OR offer_decision_id IS DISTINCT FROM (
        SELECT d.id FROM admission_decisions d
        WHERE d.application_id = offer_application
        ORDER BY d.decided_at DESC, d.id DESC LIMIT 1
      )
    ) THEN
      RAISE EXCEPTION 'admission offer is not current' USING ERRCODE = 'check_violation';
    END IF;
    IF offer_state = 'pending' AND offer_expires IS NOT NULL AND offer_expires <= now() THEN
      RAISE EXCEPTION 'admission offer is expired' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF p_purpose IS DISTINCT FROM 'transfer' THEN
    SELECT id INTO prior_id FROM class_enrollments
    WHERE class_id = cls.id AND person_id = p_person AND state NOT IN ('pending', 'active')
    ORDER BY created_at DESC LIMIT 1;
    IF prior_id IS NOT NULL THEN
      IF p_repeat IS NULL THEN
        RAISE EXCEPTION 'repeat authorization required' USING ERRCODE = 'check_violation';
      END IF;
      SELECT * INTO authz FROM class_repeat_authorizations WHERE id = p_repeat;
      IF authz.id IS NULL OR authz.person_id <> p_person OR authz.prior_enrollment_id <> prior_id
         OR authz.revoked_at IS NOT NULL OR (authz.expires_at IS NOT NULL AND authz.expires_at <= now())
         OR (authz.consumed_by_enrollment_id IS NOT NULL AND authz.consumed_by_enrollment_id IS DISTINCT FROM p_class_enrollment) THEN
        RAISE EXCEPTION 'repeat authorization belongs to another learner' USING ERRCODE = 'insufficient_privilege';
      END IF;
    ELSIF p_repeat IS NOT NULL THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  END IF;
  prior_enrollment_id := prior_id;
  local_identifier := profile_identifier;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.enroll_class(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_enrollment uuid, p_class_enrollment uuid,
  p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (
  enrollment_id uuid, class_enrollment_id uuid, class_id uuid, person_id uuid, state text,
  credit_mode text, previous_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  live_enrollment uuid;
  prior_id uuid;
  authz class_repeat_authorizations%ROWTYPE;
  existing class_enrollments%ROWTYPE;
  request_data jsonb;
  consent_id uuid;
  v_policy text;
  v_outside boolean;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  request_data := jsonb_build_object(
    'person', p_person, 'class', p_class, 'enrollment', p_enrollment,
    'credit', p_credit_mode, 'offer', p_offer, 'repeat', p_repeat
  );
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(
    actor_id, p_person, dep.operation_id, dep.id, cls.id
  ) THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM class_enrollments WHERE id = p_class_enrollment;
  IF FOUND THEN
    IF existing.class_id <> cls.id OR existing.person_id <> p_person
       OR existing.credit_mode <> p_credit_mode THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    PERFORM becomuna_auth.assert_program_replay(p_class_enrollment, 'enroll_class', request_data);
    RETURN QUERY
    SELECT existing.enrollment_id, existing.id, existing.class_id, existing.person_id,
      existing.state, existing.credit_mode, existing.previous_id;
    RETURN;
  END IF;
  v_policy := becomuna_auth.registration_policy(dep.id);
  -- The offer that lets them in is used, whoever enrolls them.
  IF p_offer IS NULL AND v_policy IS NOT NULL THEN
    p_offer := becomuna_auth.program_entry_offer(p_person, dep.id);
  END IF;
  SELECT eligible.prior_enrollment_id INTO prior_id
  FROM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, cls.id, p_credit_mode, p_offer, p_repeat, p_class_enrollment, 'enroll'
  ) AS eligible;
  v_outside := becomuna_auth.program_entry_refusal(p_person, dep.id, p_offer) IS NOT NULL;
  consent_id := becomuna_auth.require_enrollment_consent(actor_id, p_person, cls.id, 'enroll');
  IF p_offer IS NOT NULL THEN
    UPDATE admission_offers SET state = 'accepted' WHERE id = p_offer AND state = 'pending';
  END IF;
  IF p_repeat IS NOT NULL THEN
    SELECT * INTO authz FROM class_repeat_authorizations WHERE id = p_repeat FOR UPDATE;
  END IF;
  live_enrollment := becomuna_auth.ensure_program_enrollment(p_person, dep.id, p_enrollment, p_offer);
  INSERT INTO class_enrollments (
    id, class_id, enrollment_id, person_id, state, credit_mode, starts_at,
    previous_id, deployment_id, operation_id, consent_id
  ) VALUES (
    p_class_enrollment, cls.id, live_enrollment, p_person, 'active', p_credit_mode, now(),
    prior_id, dep.id, dep.operation_id, consent_id
  );
  IF authz.id IS NOT NULL AND authz.consumed_by_enrollment_id IS NULL THEN
    UPDATE class_repeat_authorizations
    SET consumed_by_enrollment_id = p_class_enrollment
    WHERE id = authz.id;
  END IF;
  PERFORM becomuna_auth.record_program_receipt(
    p_class_enrollment, p_session, 'enroll_class', request_data, '{}'::jsonb
  );
  IF v_policy IS NOT NULL AND NOT becomuna_auth.actor_is_self_or_enrollment_guardian(p_person) THEN
    PERFORM becomuna_auth.office_audit(p_session, actor_id, 'registration.placed_by_staff', 'deployment', dep.id,
      jsonb_build_object('policy', v_policy, 'outsidePolicy', v_outside, 'reason', becomuna_auth.placement_reason(),
        'personId', p_person, 'classId', cls.id, 'classEnrollmentId', p_class_enrollment));
  END IF;
  IF NOT becomuna_auth.actor_is_self_or_enrollment_guardian(p_person)
    AND NOT EXISTS (SELECT 1 FROM registration_windows w WHERE w.class_id = cls.id AND w.state = 'open'
      AND w.opens_at <= now() AND (w.closes_at IS NULL OR w.closes_at > now())) THEN
    PERFORM becomuna_auth.office_audit(p_session, actor_id, 'registration.placed_after_closing', 'class', cls.id,
      jsonb_build_object('classEnrollmentId', p_class_enrollment, 'personId', p_person));
  END IF;
  RETURN QUERY
  SELECT live_enrollment, p_class_enrollment, cls.id, p_person, 'active'::text, p_credit_mode, prior_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.claim_reserved_seat(
  p_session uuid, p_digest text, p_reservation uuid, p_person uuid, p_enrollment uuid,
  p_class_enrollment uuid, p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (class_enrollment_id uuid, enrollment_id uuid, reservation_state text, credit_mode text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  hold seat_reservations%ROWTYPE;
  entry waitlist_entries%ROWTYPE;
  win registration_windows%ROWTYPE;
  dep deployments%ROWTYPE;
  live_enrollment uuid;
  claimed uuid;
  prior_id uuid;
  existing class_enrollments%ROWTYPE;
  request_data jsonb;
  bound_consent_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  request_data := jsonb_build_object(
    'person', p_person, 'reservation', p_reservation, 'enrollment', p_enrollment,
    'credit', p_credit_mode, 'offer', p_offer, 'repeat', p_repeat
  );
  SELECT * INTO hold FROM seat_reservations WHERE id = p_reservation;
  SELECT * INTO entry FROM waitlist_entries WHERE id = hold.waitlist_id;
  SELECT * INTO win FROM registration_windows WHERE id = entry.window_id;
  SELECT * INTO dep FROM deployments WHERE id = win.deployment_id;
  PERFORM id FROM classes WHERE id = win.class_id FOR UPDATE;
  SELECT * INTO hold FROM seat_reservations WHERE id = p_reservation FOR UPDATE;
  IF hold.id IS NULL OR entry.person_id <> p_person OR win.class_id IS NULL
     OR NOT becomuna_auth.enrollment_actor_may_represent(
       actor_id, p_person, dep.operation_id, dep.id, win.class_id
     ) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF hold.state = 'consumed' THEN
    SELECT * INTO existing FROM class_enrollments WHERE id = hold.class_enrollment_id;
    IF existing.id IS DISTINCT FROM p_class_enrollment OR existing.person_id IS DISTINCT FROM p_person
       OR existing.credit_mode IS DISTINCT FROM p_credit_mode THEN
      RAISE EXCEPTION 'reservation already consumed' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM becomuna_auth.assert_program_replay(p_class_enrollment, 'claim_reserved_seat', request_data);
    RETURN QUERY SELECT existing.id, existing.enrollment_id, 'consumed'::text, existing.credit_mode;
    RETURN;
  END IF;
  IF p_offer IS NULL AND becomuna_auth.registration_policy(dep.id) IS NOT NULL THEN
    p_offer := becomuna_auth.program_entry_offer(p_person, dep.id);
  END IF;
  SELECT eligible.prior_enrollment_id INTO prior_id
  FROM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, win.class_id, p_credit_mode, p_offer, p_repeat, p_class_enrollment, 'enroll'
  ) eligible;
  bound_consent_id := becomuna_auth.require_enrollment_consent(
    actor_id, p_person, win.class_id, 'enroll'
  );
  IF p_offer IS NOT NULL THEN
    UPDATE admission_offers SET state = 'accepted' WHERE id = p_offer AND state = 'pending';
  END IF;
  live_enrollment := becomuna_auth.ensure_program_enrollment(p_person, dep.id, p_enrollment, p_offer);
  claimed := claim_class_seat(p_reservation, p_person, live_enrollment, p_class_enrollment, p_credit_mode);
  UPDATE class_enrollments AS enrollment
  SET previous_id = COALESCE(prior_id, enrollment.previous_id),
      consent_id = bound_consent_id
  WHERE enrollment.id = claimed;
  IF p_repeat IS NOT NULL THEN
    UPDATE class_repeat_authorizations
    SET consumed_by_enrollment_id = claimed
    WHERE id = p_repeat AND consumed_by_enrollment_id IS NULL;
  END IF;
  PERFORM becomuna_auth.record_program_receipt(
    p_class_enrollment, p_session, 'claim_reserved_seat', request_data, '{}'::jsonb
  );
  RETURN QUERY SELECT claimed, live_enrollment, 'consumed'::text, p_credit_mode;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.offer_next_seat(p_window uuid, p_reservation uuid, p_hold interval) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE win registration_windows%ROWTYPE; cls classes%ROWTYPE; v_entry uuid;
BEGIN
  IF p_window IS NULL OR p_reservation IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO win FROM registration_windows w WHERE w.id = p_window;
  SELECT * INTO cls FROM classes c WHERE c.id = win.class_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM seat_reservations r WHERE r.id = p_reservation) THEN RETURN p_reservation; END IF;
  IF cls.id IS NULL OR cls.state <> 'active' OR (cls.ends_at IS NOT NULL AND cls.ends_at <= now())
     OR win.state <> 'open' OR win.opens_at > now() OR (win.closes_at IS NOT NULL AND win.closes_at <= now()) THEN
    RETURN NULL;
  END IF;
  -- A hold that ran out is over, and so is that place in line.
  WITH lapsed AS (
    UPDATE seat_reservations r SET state = 'expired' FROM waitlist_entries e
    WHERE e.id = r.waitlist_id AND e.window_id = p_window AND r.state = 'held' AND r.expires_at <= now()
    RETURNING r.waitlist_id)
  UPDATE waitlist_entries e SET state = 'expired' FROM lapsed WHERE e.id = lapsed.waitlist_id AND e.state = 'offered';
  IF cls.capacity IS NOT NULL AND cls.capacity <= held_seats(cls.id, transaction_timestamp())
      + (SELECT count(*) FROM class_enrollments ce WHERE ce.class_id = cls.id AND ce.state IN ('pending', 'active')) THEN
    RETURN NULL;
  END IF;
  SELECT e.id INTO v_entry FROM waitlist_entries e
  WHERE e.window_id = p_window AND e.state = 'waiting'
    AND NOT EXISTS (SELECT 1 FROM class_enrollments ce
      WHERE ce.class_id = cls.id AND ce.person_id = e.person_id AND ce.state IN ('pending', 'active'))
    -- They could not take the seat. They keep their place in line.
    AND NOT becomuna_auth.class_waits_for_earlier(e.person_id, cls.id)
    -- The rule changed after they joined the line, and they do not meet it.
    AND (becomuna_auth.program_entry_refusal(e.person_id, cls.deployment_id, NULL) IS NULL
      OR becomuna_auth.in_line_before_policy(e.person_id, cls.id, false))
  ORDER BY e.queued_at, e.id LIMIT 1 FOR UPDATE;
  IF v_entry IS NULL THEN RETURN NULL; END IF;
  UPDATE waitlist_entries e SET state = 'offered' WHERE e.id = v_entry;
  INSERT INTO seat_reservations(id, waitlist_id, expires_at, state) VALUES (p_reservation, v_entry, now() + p_hold, 'held');
  PERFORM becomuna_auth.notify_seat_offered(p_reservation);
  RETURN p_reservation;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.deployment_applications_refusal(p_deployment uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT CASE
    WHEN becomuna_auth.registration_policy(p_deployment) = 'open' THEN 'this program needs no application'
    WHEN becomuna_auth.registration_policy(p_deployment) = 'invitation' THEN 'this program is by invitation'
    WHEN EXISTS (SELECT 1 FROM deployments d JOIN offering_versions ov ON ov.id = d.offering_version_id
      JOIN program_version_releases r ON r.program_version_id = ov.program_version_id AND NOT r.registration_open
      WHERE d.id = p_deployment) THEN 'applications are closed'
    WHEN EXISTS (SELECT 1 FROM application_windows w WHERE w.deployment_id = p_deployment AND w.opens_at > now())
      THEN 'applications have not opened yet'
    WHEN EXISTS (SELECT 1 FROM application_windows w WHERE w.deployment_id = p_deployment AND w.closes_at <= now())
      THEN 'applications are closed'
  END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.deployment_applications_open(p_deployment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM deployments d
    JOIN operations op ON op.id = d.operation_id AND op.status = 'active'
    JOIN offering_versions ov ON ov.id = d.offering_version_id AND ov.state = 'published'
    JOIN offerings f ON f.id = ov.offering_id AND f.status = 'available'
    WHERE d.id = p_deployment AND d.state = 'active' AND (d.ends_at IS NULL OR d.ends_at > now())
      AND becomuna_auth.deployment_takes_applications(d.id)
      AND (EXISTS (SELECT 1 FROM program_version_releases r WHERE r.program_version_id = ov.program_version_id AND r.page_live AND r.registration_open)
        OR (becomuna_auth.registration_policy(d.id) IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM program_version_releases r WHERE r.program_version_id = ov.program_version_id)))
      AND NOT becomuna_auth.deployment_applications_closed(d.id))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.deployment_admission(p_deployment uuid)
RETURNS TABLE(takes_applications boolean, applications_open boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT rules.credit OR rules.chosen,
    d.state = 'active' AND (
      EXISTS (SELECT 1 FROM applications a WHERE a.deployment_id = d.id AND a.state = 'draft'
        AND a.submitted_at IS NOT NULL AND becomuna_auth.actor_is_self_or_enrollment_guardian(a.person_id))
      OR (NOT becomuna_auth.deployment_applications_closed(d.id) AND (rules.credit
        OR becomuna_auth.deployment_applications_open(d.id)
        OR (rules.chosen AND becomuna_auth.follows_application(d.id)))))
  FROM deployments d
  JOIN offering_versions ov ON ov.id = d.offering_version_id
  CROSS JOIN LATERAL (SELECT
    COALESCE((ov.configuration->>'creditEligible')::boolean, false) AND becomuna_auth.registration_policy(d.id) IS NULL AS credit,
    becomuna_auth.deployment_takes_applications(d.id) AS chosen) rules
  WHERE d.id = p_deployment
    AND (becomuna_auth.can_see_deployment(d.id) OR becomuna_auth.follows_application(d.id)
      OR becomuna_auth.deployment_announced(d.id))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.deployment_announced(p_deployment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM deployments d
    JOIN operations op ON op.id = d.operation_id AND op.status = 'active'
    JOIN offering_versions ov ON ov.id = d.offering_version_id AND ov.state = 'published'
    JOIN offerings f ON f.id = ov.offering_id AND f.status = 'available'
    WHERE d.id = p_deployment AND d.state = 'active' AND (d.ends_at IS NULL OR d.ends_at > now())
      AND (EXISTS (SELECT 1 FROM registration_windows w JOIN classes c ON c.id = w.class_id
          WHERE w.deployment_id = d.id AND w.state = 'open' AND w.audience = 'open'
            AND c.state = 'active' AND (c.ends_at IS NULL OR c.ends_at > now()))
        OR (becomuna_auth.deployment_takes_applications(d.id)
          AND (EXISTS (SELECT 1 FROM program_version_releases r WHERE r.program_version_id = ov.program_version_id AND r.page_live AND r.registration_open)
            OR (becomuna_auth.registration_policy(d.id) IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM program_version_releases r WHERE r.program_version_id = ov.program_version_id))))
        -- Its page says that it is by invitation.
        OR (becomuna_auth.registration_policy(d.id) = 'invitation' AND EXISTS (SELECT 1 FROM program_version_releases r
          WHERE r.program_version_id = ov.program_version_id AND r.page_live AND r.registration_open))))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.can_see_deployment(p_deployment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM deployments d
    WHERE d.id = p_deployment AND (
      becomuna_auth.has_role_permission(d.operation_id, d.id, NULL, 'read_catalog')
      OR becomuna_auth.has_role_permission(d.operation_id, d.id, NULL, 'write_catalog')
      OR becomuna_auth.has_role_permission(d.operation_id, d.id, NULL, 'write_enrollment')
      OR EXISTS (
        SELECT 1 FROM enrollments e
        WHERE e.deployment_id = d.id AND e.person_id = becomuna_auth.actor()
          AND e.state IN ('pending', 'active', 'completed', 'withdrawn', 'transferred')
      )
      OR EXISTS (
        SELECT 1 FROM registration_windows w
        WHERE w.deployment_id = d.id AND w.state = 'open' AND w.audience = 'open'
          AND w.opens_at <= now() AND (w.closes_at IS NULL OR w.closes_at > now())
          AND becomuna_auth.registration_policy(d.id) IS DISTINCT FROM 'invitation'
      )
      OR becomuna_auth.deployment_applications_open(d.id)
      OR becomuna_auth.invited_to_program(d.id)
    )
  );
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.set_application_window(
  p_session uuid, p_digest text, p_deployment uuid, p_expected integer, p_opens timestamptz, p_closes timestamptz
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid; dep deployments%ROWTYPE; prior application_windows%ROWTYPE;
BEGIN
  SELECT * INTO dep FROM deployments WHERE id = p_deployment FOR UPDATE;
  IF dep.id IS NULL THEN RAISE EXCEPTION 'enrollment access denied' USING ERRCODE='insufficient_privilege'; END IF;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  IF p_closes <= p_opens THEN
    RAISE EXCEPTION 'closing comes after opening' USING ERRCODE='check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM offering_versions ov
      WHERE ov.id = dep.offering_version_id AND (becomuna_auth.deployment_takes_applications(dep.id)
        OR (becomuna_auth.registration_policy(dep.id) IS NULL AND ov.configuration->>'creditEligible' = 'true'))) THEN
    RAISE EXCEPTION 'program takes no applications' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO prior FROM application_windows w WHERE w.deployment_id = dep.id;
  -- The same dates again are the same request.
  IF prior.deployment_id IS NOT NULL AND prior.opens_at IS NOT DISTINCT FROM p_opens
     AND prior.closes_at IS NOT DISTINCT FROM p_closes AND p_expected IN (prior.revision, prior.revision - 1) THEN
    RETURN prior.revision;
  END IF;
  IF COALESCE(prior.revision, 0) IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'application dates revision conflict' USING ERRCODE='40001';
  END IF;
  INSERT INTO application_windows(deployment_id, opens_at, closes_at, updated_by) VALUES (dep.id, p_opens, p_closes, v_actor)
  ON CONFLICT (deployment_id) DO UPDATE SET opens_at = EXCLUDED.opens_at, closes_at = EXCLUDED.closes_at,
    revision = application_windows.revision + 1, updated_at = clock_timestamp(), updated_by = v_actor;
  PERFORM becomuna_auth.office_audit(p_session, v_actor, 'application_dates.set', 'deployment', dep.id,
    jsonb_build_object('opensAt', p_opens, 'closesAt', p_closes));
  RETURN p_expected + 1;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.program_public_deployments(p_program uuid)
RETURNS TABLE (deployment_id uuid, operation_id uuid, starts_at timestamptz, open_now boolean, closes_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT d.id, d.operation_id, d.starts_at,
    applying.open OR (coalesce(w.open_windows, 0) > 0
      AND coalesce(becomuna_auth.registration_policy(d.id), 'open') = 'open'),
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

CREATE OR REPLACE FUNCTION becomuna_auth.public_programs(p_search text, p_limit integer, p_after uuid)
RETURNS TABLE (program_id uuid, title text, organization_name text, summary text, next_starts_at timestamptz, open_now boolean, closes_at timestamptz, time_zone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH live AS MATERIALIZED (
    SELECT p.id, p.title, o.name AS organization_name, coalesce(nullif(btrim(s.page_summary), ''), nullif(btrim(s.page_headline), '')) AS summary
    FROM programs p JOIN organizations o ON o.id = p.publisher_id
    JOIN LATERAL (SELECT v.id FROM program_versions v JOIN program_version_releases r ON r.program_version_id = v.id AND r.page_live
      WHERE v.program_id = p.id AND v.state = 'published' ORDER BY v.revision DESC LIMIT 1) version ON true
    LEFT JOIN program_version_settings s ON s.program_version_id = version.id
    WHERE p.status = 'active'
      -- A program that is by invitation only is not listed. Its page still opens.
      AND coalesce((SELECT bool_or(becomuna_auth.registration_policy(d.deployment_id) IS DISTINCT FROM 'invitation')
        FROM becomuna_auth.program_public_deployments(p.id) d), s.registration_policy IS DISTINCT FROM 'invitation')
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

CREATE OR REPLACE FUNCTION becomuna_auth.website_open_offerings(
  p_organization uuid, p_operation uuid, p_site uuid, p_limit integer
) RETURNS TABLE(
  deployment_id uuid, title text, description text, credit_eligible boolean,
  starts_at timestamptz, ends_at timestamptz, registration_closes_at timestamptz,
  prices jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT d.id,o.title,pv.description,COALESCE((ov.configuration->>'creditEligible')::boolean,false),
  d.starts_at,d.ends_at,
  -- Applying comes first where a program takes applications.
  CASE WHEN becomuna_auth.deployment_applications_open(d.id)
    THEN (SELECT aw.closes_at FROM application_windows aw WHERE aw.deployment_id=d.id) ELSE rw.closes_at END,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('amount',pr.amount::text,'currency',pr.currency,'validTo',pr.valid_to)
     ORDER BY pr.amount,pr.id)
   FROM prices pr WHERE pr.offering_version_id=ov.id
     AND pr.valid_from<=now() AND (pr.valid_to IS NULL OR pr.valid_to>now())),'[]'::jsonb)
 FROM organizations org
 JOIN operations op ON op.operator_id=org.id AND op.status='active'
 JOIN deployments d ON d.operation_id=op.id AND d.state='active'
 JOIN offering_versions ov ON ov.id=d.offering_version_id AND ov.state='published'
 JOIN offerings o ON o.id=ov.offering_id AND o.status='available'
 JOIN programs pg ON pg.id=o.program_id AND pg.status='active'
 JOIN program_versions pv ON pv.id=ov.program_version_id
 LEFT JOIN LATERAL (
  SELECT count(*) AS open_windows, CASE WHEN bool_or(x.closes_at IS NULL) THEN NULL ELSE max(x.closes_at) END AS closes_at
  FROM registration_windows x
  WHERE x.deployment_id=d.id AND x.state='open' AND x.audience='open'
    AND x.opens_at<=now() AND (x.closes_at IS NULL OR x.closes_at>now())
  HAVING count(*)>0
 ) rw ON true
 WHERE org.id=p_organization AND org.status='active'
   AND ((rw.open_windows>0 AND coalesce(becomuna_auth.registration_policy(d.id),'open')='open') OR becomuna_auth.deployment_applications_open(d.id))
   AND (
     (p_operation IS NOT NULL AND op.id=p_operation)
     OR (p_operation IS NULL AND p_site IS NOT NULL AND EXISTS (
       SELECT 1 FROM operation_sites os
       WHERE os.site_id=p_site AND os.operation_id=op.id
         AND os.valid_from<=now() AND (os.valid_to IS NULL OR os.valid_to>now())
     ))
   )
 ORDER BY d.starts_at NULLS LAST,o.title,d.id
 LIMIT least(greatest(coalesce(p_limit,24),1),48)
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.set_program_admission(
  p_session uuid, p_digest text, p_organization uuid, p_version uuid, p_expected integer,
  p_admission jsonb, p_command uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid := becomuna_auth.require_program_author(p_session, p_digest, p_organization);
  s program_version_settings%ROWTYPE;
  fields jsonb;
  field text;
  item jsonb;
  ordinal integer := 0;
  request_data jsonb := jsonb_build_object('organizationId', p_organization,
    'programVersionId', p_version, 'expectedRevision', p_expected, 'admission', p_admission);
BEGIN
  IF EXISTS (SELECT 1 FROM audit_events a WHERE a.id = p_command) THEN
    PERFORM becomuna_auth.assert_program_replay(p_command, 'set_program_admission', request_data);
    RETURN becomuna_auth.program_settings_json(p_version);
  END IF;
  IF jsonb_typeof(p_admission) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_admission->'admission') IS DISTINCT FROM 'string'
     OR jsonb_typeof(p_admission->'commitment') IS DISTINCT FROM 'string'
     OR jsonb_typeof(coalesce(p_admission->'registrationWindows','[]'::jsonb)) <> 'array'
     OR jsonb_array_length(coalesce(p_admission->'registrationWindows','[]'::jsonb)) > 10 THEN
    RAISE EXCEPTION 'program admission is invalid' USING ERRCODE = 'check_violation';
  END IF;
  s := becomuna_auth.lock_program_settings_for_change(p_organization, p_version, p_expected);
  SELECT settings->'fields' INTO fields FROM program_blueprint_versions WHERE id = s.blueprint_version_id;
  FOREACH field IN ARRAY ARRAY['admission','commitment','waitlist','familyEnrollment'] LOOP
    IF becomuna_auth.program_field_locked_conflict(fields, field, coalesce(p_admission->field,
         CASE WHEN field IN ('waitlist','familyEnrollment') THEN 'false'::jsonb ELSE 'null'::jsonb END)) THEN
      RAISE EXCEPTION 'blueprint field % is locked', field USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  UPDATE program_version_settings SET
    admission = p_admission->>'admission',
    -- A sponsored cohort is enrolled by its partner; it has no rule of its own yet.
    registration_policy = CASE p_admission->>'admission' WHEN 'direct' THEN 'open' WHEN 'application' THEN 'admission'
      WHEN 'approval' THEN 'approval' WHEN 'invitation' THEN 'invitation' END,
    commitment = p_admission->>'commitment',
    capacity = (p_admission->>'capacity')::integer,
    waitlist = coalesce((p_admission->>'waitlist')::boolean, false),
    family_enrollment = coalesce((p_admission->>'familyEnrollment')::boolean, false),
    revision = revision + 1, updated_at = clock_timestamp(), updated_by = actor_id
  WHERE program_version_id = p_version;
  DELETE FROM program_version_registration_windows WHERE program_version_id = p_version;
  FOR item IN SELECT * FROM jsonb_array_elements(coalesce(p_admission->'registrationWindows','[]'::jsonb)) LOOP
    ordinal := ordinal + 1;
    IF jsonb_typeof(item) <> 'object' THEN
      RAISE EXCEPTION 'program registration window is invalid' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO program_version_registration_windows(id, program_version_id, label, opens_on, closes_on,
      late_until, position)
    VALUES (md5(p_version::text || ':registration-window:' || ordinal)::uuid, p_version,
      btrim(coalesce(item->>'label','')), (item->>'opensOn')::date, (item->>'closesOn')::date,
      nullif(item->>'lateUntil','')::date, ordinal);
  END LOOP;
  PERFORM becomuna_auth.record_program_receipt(p_command, p_session, 'set_program_admission',
    request_data, jsonb_build_object('programVersionId', p_version, 'revision', s.revision + 1));
  RETURN becomuna_auth.program_settings_json(p_version);
END $fn$;

CREATE OR REPLACE FUNCTION becomuna_auth.program_configuration_options()
RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object(
    'bands', becomuna_auth.program_audience_bands(),
    'credentialTypes', becomuna_auth.program_credential_types(),
    'unitTypes', '["carnegie_unit","semester_hour","quarter_hour"]'::jsonb,
    'ageMeasuredOn', '["program_start","cutoff_date","enrollment_date"]'::jsonb,
    'familyParticipation', '["none","guardian_may_attend","guardian_must_attend"]'::jsonb,
    'attendanceStyles', '["per_session","daily_sign_in_out"]'::jsonb,
    'eligibilityKinds', '[
      {"key":"residency","label":"Where they live"},
      {"key":"membership","label":"Membership"},
      {"key":"prerequisite","label":"A prerequisite"},
      {"key":"placement","label":"A placement result"},
      {"key":"school_status","label":"School enrollment"},
      {"key":"income","label":"Household income"}]'::jsonb,
    'eligibilityVerifications', '[
      {"key":"self_attested","label":"The family or learner confirms it"},
      {"key":"document","label":"A document is uploaded"},
      {"key":"staff_review","label":"Staff review it"}]'::jsonb,
    'calendarDateKinds', '[
      {"key":"term","label":"Term"},
      {"key":"holiday","label":"Holiday"},
      {"key":"closure","label":"Closure"},
      {"key":"special","label":"Special day"},
      {"key":"makeup","label":"Makeup day"},
      {"key":"orientation","label":"Orientation"},
      {"key":"drop_deadline","label":"Drop deadline"},
      {"key":"completion","label":"Completion"}]'::jsonb,
    'meetingPatterns', '[
      {"key":"weekly","label":"Weekly on set days"},
      {"key":"daily","label":"Every open day"},
      {"key":"intensive","label":"An intensive block"},
      {"key":"one_time","label":"One meeting"},
      {"key":"self_paced","label":"Self-paced, no meetings"}]'::jsonb,
    'weekdays', '["monday","tuesday","wednesday","thursday","friday","saturday","sunday"]'::jsonb,
    'deliveryModes', '[
      {"key":"onsite","label":"On site"},
      {"key":"online_live","label":"Online, live"},
      {"key":"self_paced","label":"Online, self-paced"},
      {"key":"blended","label":"Blended"},
      {"key":"facilitated","label":"Facilitated online"}]'::jsonb,
    'admissions', '[
      {"key":"direct","label":"Open registration","description":"Anyone who can take the program registers and gets a place while places last."},
      {"key":"application","label":"Admission required","description":"People apply, staff decide, and those who accept an offer choose a class."},
      {"key":"approval","label":"Approval required","description":"People ask for a place and choose a class as soon as staff approve them."},
      {"key":"invitation","label":"Invitation only","description":"Only people you invite can join. The program is not listed publicly."},
      {"key":"sponsored_cohort","label":"Sponsored cohort","description":"A partner such as a school or employer enrolls a group."}]'::jsonb,
    'commitments', '[
      {"key":"full_program","label":"The whole program"},
      {"key":"drop_in","label":"Drop-in"}]'::jsonb,
    'priceModels', '[
      {"key":"free","label":"Free","description":"Families pay nothing."},
      {"key":"tuition","label":"Tuition","description":"One price for the whole program."},
      {"key":"per_session","label":"Per session","description":"A price for each session attended."},
      {"key":"subscription","label":"Subscription","description":"A price each month or year."},
      {"key":"sponsored","label":"Sponsored","description":"A sponsor pays; families pay nothing."}]'::jsonb,
    'currencies', '["USD","CAD","EUR","GBP"]'::jsonb,
    'billingIntervals', '[
      {"key":"month","label":"Each month"},
      {"key":"year","label":"Each year"}]'::jsonb,
    'refundPolicies', '[
      {"key":"none","label":"No refunds"},
      {"key":"full_before_start","label":"A full refund before the program starts"},
      {"key":"prorated","label":"A refund for the sessions not yet held"},
      {"key":"custom","label":"Our own terms"}]'::jsonb,
    'fundingSources', '[
      {"key":"esa","label":"Education savings accounts","description":"State ESA and education freedom accounts."},
      {"key":"cclc_21st","label":"21st Century Community Learning Centers","description":"Federal 21st CCLC grants for out-of-school time."},
      {"key":"workforce","label":"Workforce funds","description":"WIOA and other workforce training funds."},
      {"key":"childcare_subsidy","label":"Child care subsidies","description":"State child care assistance."},
      {"key":"scholarship","label":"Scholarships","description":"Scholarships you or a partner award."},
      {"key":"employer","label":"Employers","description":"An employer pays for its people."}]'::jsonb)
$$;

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
      SELECT 1 FROM public.program_invitations i
      JOIN public.calendar_guest_deliveries d ON d.program_invitation_id = i.id
      WHERE i.email = p_email AND d.state IN ('bounced', 'complained'))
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
    UNION ALL SELECT r.email FROM application_references r WHERE r.access_token = p_token
    UNION ALL SELECT i.email FROM program_invitations i WHERE i.access_token = p_token) found LIMIT 1;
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
  v_reference application_references%ROWTYPE; v_inquiry prospect_inquiries%ROWTYPE;
  v_invitation program_invitations%ROWTYPE; v_email text;
  v_count integer; v_first timestamptz; v_attempt uuid; v_reason text; v_content jsonb;
BEGIN
  -- Guest first, as the commands that replace a waiting email lock it.
  SELECT g.* INTO v_guest FROM calendar_guests g
  JOIN calendar_guest_deliveries d ON d.guest_id = g.id WHERE d.id = p_delivery FOR UPDATE OF g;
  SELECT r.* INTO v_reference FROM application_references r
  JOIN calendar_guest_deliveries d ON d.reference_id = r.id WHERE d.id = p_delivery FOR UPDATE OF r;
  SELECT q.* INTO v_inquiry FROM prospect_inquiries q
  JOIN calendar_guest_deliveries d ON d.inquiry_id = q.id WHERE d.id = p_delivery FOR UPDATE OF q;
  SELECT i.* INTO v_invitation FROM program_invitations i
  JOIN calendar_guest_deliveries d ON d.program_invitation_id = i.id WHERE d.id = p_delivery FOR UPDATE OF i;
  v_email := coalesce(v_guest.email, v_reference.email, v_invitation.email,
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
  ELSIF v_content IS NULL AND v_invitation.id IS NOT NULL THEN
    SELECT jsonb_build_object('programName', dep.name, 'organizationName', org.name, 'inviteeName', v_invitation.name,
        'message', v_invitation.message, 'timezone', becomuna_auth.school_office_timezone(dep.operation_id),
        'expiresAt', to_char(v_invitation.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
      INTO v_content
    FROM deployments dep JOIN operations op ON op.id = dep.operation_id JOIN organizations org ON org.id = op.operator_id
    WHERE dep.id = v_invitation.deployment_id;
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
    WHEN v_invitation.id IS NOT NULL AND NOT becomuna_auth.program_invitation_open(v_invitation.id) THEN 'invitation_closed'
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
    coalesce(v_guest.access_token, v_reference.access_token, v_inquiry.access_token, v_invitation.access_token), v_content, 'calendar-guest/' || p_delivery::text;
END $$;

-- 6. Who may call what --------------------------------------------------------------

REVOKE ALL ON FUNCTION
  becomuna_auth.registration_policy(uuid),
  becomuna_auth.deployment_takes_applications(uuid),
  becomuna_auth.left_program_at(uuid,uuid),
  becomuna_auth.program_entry_offer(uuid,uuid),
  becomuna_auth.program_invitation_accepted(uuid,uuid),
  becomuna_auth.in_program(uuid,uuid),
  becomuna_auth.program_entry_refusal(uuid,uuid,uuid),
  becomuna_auth.in_line_before_policy(uuid,uuid,boolean),
  becomuna_auth.placement_reason(),
  becomuna_auth.purchase_follows_registration_policy(),
  becomuna_auth.may_choose_registration_policy(uuid),
  becomuna_auth.may_write_enrollment(uuid),
  becomuna_auth.set_registration_policy(uuid,text,uuid,integer,text,text),
  becomuna_auth.registration_policy_record(uuid),
  becomuna_auth.place_in_class(uuid,text,uuid,uuid,uuid,uuid,text,uuid,uuid,text),
  becomuna_auth.program_invitation_open(uuid),
  becomuna_auth.queue_program_invitation_email(uuid,text),
  becomuna_auth.program_invitation_expiry(uuid,date),
  becomuna_auth.invite_to_program(uuid,text,uuid,uuid,jsonb,text,date),
  becomuna_auth.require_program_invitation(uuid,text,uuid),
  becomuna_auth.resend_program_invitation(uuid,text,uuid,date),
  becomuna_auth.withdraw_program_invitation(uuid,text,uuid),
  becomuna_auth.program_invitation_status(uuid),
  becomuna_auth.list_program_invitations(uuid,text,text,integer,uuid),
  becomuna_auth.count_program_invitations(uuid),
  becomuna_auth.program_invitation_view(uuid),
  becomuna_auth.actor_has_verified_email(text),
  becomuna_auth.accept_program_invitation(uuid,text,uuid,uuid),
  becomuna_auth.decline_program_invitation(uuid),
  becomuna_auth.my_open_invitation(uuid),
  becomuna_auth.program_next_step(uuid,uuid),
  becomuna_auth.program_access(uuid,uuid),
  becomuna_auth.public_program_steps(uuid[]),
  becomuna_auth.invited_to_program(uuid)
FROM PUBLIC, becomuna_app;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.may_write_enrollment(uuid),
  becomuna_auth.set_registration_policy(uuid,text,uuid,integer,text,text),
  becomuna_auth.registration_policy_record(uuid),
  becomuna_auth.place_in_class(uuid,text,uuid,uuid,uuid,uuid,text,uuid,uuid,text),
  becomuna_auth.invite_to_program(uuid,text,uuid,uuid,jsonb,text,date),
  becomuna_auth.resend_program_invitation(uuid,text,uuid,date),
  becomuna_auth.withdraw_program_invitation(uuid,text,uuid),
  becomuna_auth.list_program_invitations(uuid,text,text,integer,uuid),
  becomuna_auth.count_program_invitations(uuid),
  becomuna_auth.program_invitation_view(uuid),
  becomuna_auth.accept_program_invitation(uuid,text,uuid,uuid),
  becomuna_auth.decline_program_invitation(uuid),
  becomuna_auth.program_access(uuid,uuid),
  becomuna_auth.public_program_steps(uuid[])
TO becomuna_app;
