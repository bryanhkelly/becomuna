-- School office records: emergency contacts, households with siblings, and what
-- the front desk tells the teacher of a later class.
--
-- 1. A family names who to call when no guardian answers, in order. The school
--    can add and order contacts too. A contact may collect the child only when
--    a guardian who may say so asks for it, through the existing pickup record.
-- 2. A household belongs to one program and holds its address and phone.
--    Students of one household, or with a guardian in common, are siblings.
-- 3. A class roster says when the desk signed a student in or out. The teacher
--    still decides the class's own attendance.

-- 1. Records ---------------------------------------------------------------

CREATE TABLE public.emergency_contacts (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  learner_id uuid NOT NULL REFERENCES public.persons(id),
  given_name text NOT NULL,
  family_name text NOT NULL,
  relationship text NOT NULL,
  phone text NOT NULL,
  other_phone text,
  call_order integer NOT NULL,
  pickup_authorization_id uuid REFERENCES public.pickup_authorizations(id),
  added_by uuid NOT NULL REFERENCES public.persons(id),
  added_by_family boolean NOT NULL,
  ended_at timestamptz,
  ended_by uuid REFERENCES public.persons(id),
  CONSTRAINT emergency_contacts_names CHECK (char_length(btrim(given_name)) BETWEEN 1 AND 100
    AND char_length(btrim(family_name)) BETWEEN 1 AND 100 AND char_length(btrim(relationship)) BETWEEN 1 AND 60),
  CONSTRAINT emergency_contacts_phones CHECK (phone ~ '^\+?[0-9() .x-]{7,30}$'
    AND (other_phone IS NULL OR other_phone ~ '^\+?[0-9() .x-]{7,30}$')),
  CONSTRAINT emergency_contacts_order CHECK (call_order > 0),
  CONSTRAINT emergency_contacts_ended CHECK (num_nonnulls(ended_at, ended_by) IN (0, 2))
);
CREATE INDEX emergency_contacts_live ON public.emergency_contacts(learner_id, operation_id, call_order) WHERE ended_at IS NULL;

ALTER TABLE public.absence_contacts
  ADD COLUMN IF NOT EXISTS emergency_contact_id uuid REFERENCES public.emergency_contacts(id);
ALTER TABLE public.households
  ADD COLUMN IF NOT EXISTS operation_id uuid REFERENCES public.operations(id),
  ADD COLUMN IF NOT EXISTS address text
    CONSTRAINT households_address_length CHECK (address IS NULL OR char_length(btrim(address)) BETWEEN 1 AND 300),
  ADD COLUMN IF NOT EXISTS phone text
    CONSTRAINT households_phone_format CHECK (phone IS NULL OR phone ~ '^\+?[0-9() .x-]{7,30}$');
CREATE INDEX IF NOT EXISTS ix_households_operation_id ON public.households(operation_id);
CREATE UNIQUE INDEX IF NOT EXISTS household_memberships_live ON public.household_memberships(household_id, person_id) WHERE valid_to IS NULL;

ALTER TABLE public.emergency_contacts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.emergency_contacts, public.households, public.household_memberships FROM PUBLIC, becomuna_app;

-- 2. Emergency contacts ----------------------------------------------------

-- A guardian the school recorded for this child, or an adult student for
-- themselves, in a program the student is enrolled in now.
CREATE FUNCTION becomuna_auth.emergency_contact_family(p_actor uuid, p_operation uuid, p_learner uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM enrollments e JOIN deployments d ON d.id = e.deployment_id
      WHERE e.person_id = p_learner AND e.state = 'active' AND d.operation_id = p_operation)
    AND (EXISTS (SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id = p_actor AND ga.dependent_id = p_learner AND ga.guardian_id <> ga.dependent_id
          AND ga.revoked_at IS NULL AND ga.valid_from <= now() AND (ga.valid_to IS NULL OR ga.valid_to > now())
          AND (ga.scope @> '{"custody":true}'::jsonb OR ga.scope @> '{"enrollment":true}'::jsonb))
      OR (p_actor = p_learner AND becomuna_auth.school_office_adult(p_learner, p_operation, current_date)))
$$;

-- Who is acting on a student's contacts: their family, or staff who record
-- attendance in one of the student's current programs.
CREATE FUNCTION becomuna_auth.emergency_contact_actor(
  p_session uuid, p_digest text, p_operation uuid, p_learner uuid, p_family boolean
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid; v_deployment uuid;
BEGIN
  IF p_family THEN
    v_actor := becomuna_auth.require_command_actor(p_session, p_digest);
    IF NOT becomuna_auth.emergency_contact_family(v_actor, p_operation, p_learner) THEN
      RAISE EXCEPTION 'emergency contact access denied' USING ERRCODE='insufficient_privilege';
    END IF;
    RETURN v_actor;
  END IF;
  SELECT d.id INTO v_deployment FROM enrollments e JOIN deployments d ON d.id = e.deployment_id
   WHERE e.person_id = p_learner AND e.state = 'active' AND d.operation_id = p_operation
   ORDER BY becomuna_auth.has_role_permission(p_operation, d.id, NULL, 'write_attendance') DESC, d.id LIMIT 1;
  IF v_deployment IS NULL THEN
    RAISE EXCEPTION 'emergency contact access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, v_deployment, NULL, 'write_attendance');
END $$;

CREATE FUNCTION becomuna_auth.add_emergency_contact(
  p_session uuid, p_digest text, p_id uuid, p_operation uuid, p_learner uuid, p_family boolean,
  p_given text, p_family_name text, p_relationship text, p_phone text, p_other_phone text,
  p_may_collect boolean, p_authorization uuid, p_collector uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.emergency_contact_actor(p_session, p_digest, p_operation, p_learner, p_family);
  held emergency_contacts%ROWTYPE;
  v_given text := regexp_replace(btrim(coalesce(p_given, '')), '\s+', ' ', 'g');
  v_family text := regexp_replace(btrim(coalesce(p_family_name, '')), '\s+', ' ', 'g');
  v_relationship text := regexp_replace(btrim(coalesce(p_relationship, '')), '\s+', ' ', 'g');
  v_phone text := btrim(coalesce(p_phone, '')); v_other text := nullif(btrim(coalesce(p_other_phone, '')), '');
  v_pickup uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('emergency-contacts:' || p_operation::text || ':' || p_learner::text, 0));
  SELECT * INTO held FROM emergency_contacts WHERE id = p_id;
  IF FOUND THEN
    IF held.added_by <> v_actor OR held.operation_id <> p_operation OR held.learner_id <> p_learner
      OR held.added_by_family <> p_family OR held.given_name <> v_given OR held.family_name <> v_family
      OR held.relationship <> v_relationship OR held.phone <> v_phone OR held.other_phone IS DISTINCT FROM v_other
      OR (held.pickup_authorization_id IS NOT NULL) <> coalesce(p_may_collect, false) THEN
      RAISE EXCEPTION 'emergency contact replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN held.id;
  END IF;
  IF p_id IS NULL OR char_length(v_given) NOT BETWEEN 1 AND 100 OR char_length(v_family) NOT BETWEEN 1 AND 100
    OR char_length(v_relationship) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'emergency contact is invalid' USING ERRCODE='check_violation';
  END IF;
  IF v_phone !~ '^\+?[0-9() .x-]{7,30}$' OR v_other !~ '^\+?[0-9() .x-]{7,30}$' THEN
    RAISE EXCEPTION 'emergency contact phone is invalid' USING ERRCODE='check_violation';
  END IF;
  IF (SELECT count(*) FROM emergency_contacts c WHERE c.operation_id = p_operation AND c.learner_id = p_learner
      AND c.ended_at IS NULL) >= 10 THEN
    RAISE EXCEPTION 'emergency contact limit reached' USING ERRCODE='check_violation';
  END IF;
  IF p_may_collect THEN
    -- Only a guardian who may name collectors says this, and never the school.
    IF NOT p_family THEN
      RAISE EXCEPTION 'only a guardian names a collector' USING ERRCODE='check_violation';
    END IF;
    v_pickup := becomuna_auth.authorize_pickup_collector(p_session, p_digest, p_authorization, p_collector, p_learner,
      false, v_given, v_family, v_relationship, NULL);
  END IF;
  INSERT INTO emergency_contacts(id, operation_id, learner_id, given_name, family_name, relationship, phone, other_phone,
    call_order, pickup_authorization_id, added_by, added_by_family)
  SELECT p_id, p_operation, p_learner, v_given, v_family, v_relationship, v_phone, v_other,
    coalesce(max(c.call_order), 0) + 1, v_pickup, v_actor, p_family
    FROM emergency_contacts c WHERE c.operation_id = p_operation AND c.learner_id = p_learner AND c.ended_at IS NULL;
  INSERT INTO audit_events(id, actor_id, action, object_type, object_id, occurred_at, details, auth_session_id)
  VALUES (md5('emergency-contact-added:' || p_id::text)::uuid, v_actor, 'emergency_contact.added', 'emergency_contact', p_id,
    clock_timestamp(), jsonb_build_object('learnerId', p_learner, 'operationId', p_operation), p_session);
  RETURN p_id;
END $$;

-- A guardian takes back the contacts they added; the school may end any.
-- Ending a contact ends the pickup it asked for, when that guardian ends it.
CREATE FUNCTION becomuna_auth.end_emergency_contact(p_session uuid, p_digest text, p_id uuid, p_family boolean)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid; held emergency_contacts%ROWTYPE;
BEGIN
  SELECT * INTO held FROM emergency_contacts WHERE id = p_id;
  v_actor := becomuna_auth.emergency_contact_actor(p_session, p_digest, held.operation_id, held.learner_id, p_family);
  PERFORM pg_advisory_xact_lock(hashtextextended('emergency-contacts:' || held.operation_id::text || ':' || held.learner_id::text, 0));
  SELECT * INTO held FROM emergency_contacts WHERE id = p_id FOR UPDATE;
  IF p_family AND held.added_by <> v_actor THEN
    RAISE EXCEPTION 'emergency contact access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  IF held.ended_at IS NULL THEN
    UPDATE emergency_contacts SET ended_at = clock_timestamp(), ended_by = v_actor WHERE id = p_id;
    IF p_family AND EXISTS (SELECT 1 FROM pickup_authorizations pa WHERE pa.id = held.pickup_authorization_id AND pa.revoked_at IS NULL) THEN
      PERFORM becomuna_auth.revoke_pickup_collector(p_session, p_digest, held.pickup_authorization_id);
    END IF;
    INSERT INTO audit_events(id, actor_id, action, object_type, object_id, occurred_at, details, auth_session_id)
    VALUES (md5('emergency-contact-ended:' || p_id::text)::uuid, v_actor, 'emergency_contact.ended', 'emergency_contact', p_id,
      clock_timestamp(), jsonb_build_object('learnerId', held.learner_id, 'operationId', held.operation_id), p_session);
  END IF;
  RETURN p_id;
END $$;

-- The new order names every contact the person sees; a guardian's own keep
-- the places they had among everyone's.
CREATE FUNCTION becomuna_auth.order_emergency_contacts(
  p_session uuid, p_digest text, p_operation uuid, p_learner uuid, p_family boolean, p_ids uuid[]
) RETURNS uuid[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.emergency_contact_actor(p_session, p_digest, p_operation, p_learner, p_family);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('emergency-contacts:' || p_operation::text || ':' || p_learner::text, 0));
  IF (SELECT array_agg(c.id ORDER BY c.id) FROM emergency_contacts c WHERE c.operation_id = p_operation
        AND c.learner_id = p_learner AND c.ended_at IS NULL AND (NOT p_family OR c.added_by = v_actor))
    IS DISTINCT FROM (SELECT array_agg(x ORDER BY x) FROM unnest(p_ids) x) THEN
    RAISE EXCEPTION 'emergency contacts have changed' USING ERRCODE='check_violation';
  END IF;
  UPDATE emergency_contacts c SET call_order = slot.call_order
    FROM (SELECT o.call_order, row_number() OVER (ORDER BY o.call_order, o.id) AS n FROM emergency_contacts o WHERE o.id = ANY (p_ids)) slot
    JOIN unnest(p_ids) WITH ORDINALITY wanted(id, n) ON wanted.n = slot.n
   WHERE c.id = wanted.id;
  RETURN p_ids;
END $$;

CREATE FUNCTION becomuna_auth.emergency_contact_list(p_operation uuid, p_learner uuid, p_added_by uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('contactId', c.id, 'givenName', c.given_name, 'familyName', c.family_name,
      'relationship', c.relationship, 'phone', c.phone, 'otherPhone', c.other_phone, 'addedByFamily', c.added_by_family,
      'mayCollect', EXISTS (SELECT 1 FROM becomuna_auth.school_office_collectors(p_learner) k
        WHERE k.authorization_id = c.pickup_authorization_id)) ORDER BY c.call_order, c.id), '[]'::jsonb)
    FROM emergency_contacts c
   WHERE c.operation_id = p_operation AND c.learner_id = p_learner AND c.ended_at IS NULL
     AND (p_added_by IS NULL OR c.added_by = p_added_by)
$$;

-- One entry for each program the student is in, with the contacts this person
-- added there and how many others the school holds.
CREATE FUNCTION becomuna_auth.my_emergency_contacts(p_session uuid, p_digest text, p_learner uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('operationId', o.id, 'operationName', o.name,
      'mayName', becomuna_auth.pickup_authority(v_actor, p_learner) IS NOT NULL AND NOT becomuna_auth.custody_hold_in_effect(p_learner),
      'others', (SELECT count(*) FROM emergency_contacts c WHERE c.operation_id = o.id AND c.learner_id = p_learner
        AND c.ended_at IS NULL AND c.added_by <> v_actor),
      'items', becomuna_auth.emergency_contact_list(o.id, p_learner, v_actor)) ORDER BY o.name, o.id)
    FROM operations o WHERE o.status = 'active' AND becomuna_auth.emergency_contact_family(v_actor, o.id, p_learner)
      AND EXISTS (SELECT 1 FROM enrollments e JOIN deployments d ON d.id = e.deployment_id
        WHERE e.person_id = p_learner AND e.state = 'active' AND d.operation_id = o.id)), '[]'::jsonb);
END $$;

-- As 0253, and the person reached can be one of the emergency contacts.
DROP FUNCTION becomuna_auth.record_absence_contact(uuid, text, uuid, uuid, date, uuid, text, text, text);
CREATE FUNCTION becomuna_auth.record_absence_contact(
  p_session uuid, p_digest text, p_contact uuid, p_enrollment uuid, p_date date, p_guardian uuid,
  p_method text, p_outcome text, p_note text, p_emergency uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid; e enrollments%ROWTYPE; d deployments%ROWTYPE; held absence_contacts%ROWTYPE;
  today date; v_note text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
  SELECT * INTO e FROM enrollments WHERE id = p_enrollment;
  SELECT * INTO d FROM deployments WHERE id = e.deployment_id;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, d.operation_id, d.id, NULL, 'write_attendance');
  PERFORM pg_advisory_xact_lock(hashtextextended('absence-contact:' || p_contact::text, 0));
  SELECT * INTO held FROM absence_contacts WHERE id = p_contact;
  IF FOUND THEN
    IF held.recorded_by <> v_actor OR held.enrollment_id <> p_enrollment OR held.attendance_date <> p_date
      OR held.guardian_id IS DISTINCT FROM p_guardian OR held.emergency_contact_id IS DISTINCT FROM p_emergency
      OR held.method <> p_method OR held.outcome <> p_outcome OR held.note IS DISTINCT FROM v_note THEN
      RAISE EXCEPTION 'absence contact replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN held.id;
  END IF;
  today := (clock_timestamp() AT TIME ZONE becomuna_auth.school_office_timezone(d.operation_id))::date;
  IF e.id IS NULL OR p_contact IS NULL OR p_date IS NULL OR p_date > today OR p_date < today - 30
    OR num_nonnulls(p_guardian, p_emergency) > 1
    -- Someone who is on neither list is named in the note.
    OR (num_nonnulls(p_guardian, p_emergency) = 0 AND v_note IS NULL)
    OR (p_emergency IS NOT NULL AND NOT EXISTS (SELECT 1 FROM emergency_contacts c WHERE c.id = p_emergency
      AND c.learner_id = e.person_id AND c.operation_id = d.operation_id AND c.ended_at IS NULL))
    OR (p_guardian IS NOT NULL AND NOT EXISTS (SELECT 1 FROM guardian_authorities ga
      WHERE ga.guardian_id = p_guardian AND ga.dependent_id = e.person_id AND ga.revoked_at IS NULL
        AND ga.valid_from <= now() AND (ga.valid_to IS NULL OR ga.valid_to > now())
        AND ga.scope @> '{"attendance":true}'::jsonb)) THEN
    RAISE EXCEPTION 'absence contact is invalid' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO absence_contacts(id, enrollment_id, attendance_date, guardian_id, emergency_contact_id, method, outcome, note, recorded_by)
  VALUES (p_contact, p_enrollment, p_date, p_guardian, p_emergency, p_method, p_outcome, v_note, v_actor);
  RETURN p_contact;
END $$;

-- 3. Households and siblings -----------------------------------------------

CREATE FUNCTION becomuna_auth.shares_guardian(p_one uuid, p_other uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM guardian_authorities a JOIN guardian_authorities b ON b.guardian_id = a.guardian_id
    WHERE a.dependent_id = p_one AND b.dependent_id = p_other AND a.guardian_id NOT IN (p_one, p_other)
      AND a.revoked_at IS NULL AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now())
      AND b.revoked_at IS NULL AND b.valid_from <= now() AND (b.valid_to IS NULL OR b.valid_to > now()))
$$;

CREATE FUNCTION becomuna_auth.shares_household(p_operation uuid, p_one uuid, p_other uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM household_memberships a JOIN household_memberships b ON b.household_id = a.household_id
      JOIN households h ON h.id = a.household_id AND h.operation_id = p_operation
    WHERE a.person_id = p_one AND b.person_id = p_other AND a.valid_to IS NULL AND b.valid_to IS NULL)
$$;

-- A program's household: who lives there, and how to reach it. Saving again
-- replaces it; past members stay in its history.
CREATE FUNCTION becomuna_auth.save_household(
  p_session uuid, p_digest text, p_id uuid, p_operation uuid, p_name text, p_address text, p_phone text, p_members uuid[]
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_enrollment');
  held households%ROWTYPE; v_members uuid[];
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_address text := nullif(btrim(coalesce(p_address, '')), ''); v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('household:' || p_id::text, 0));
  SELECT * INTO held FROM households WHERE id = p_id FOR UPDATE;
  IF held.id IS NOT NULL AND held.operation_id IS DISTINCT FROM p_operation THEN
    RAISE EXCEPTION 'household access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT coalesce(array_agg(DISTINCT x), ARRAY[]::uuid[]) INTO v_members FROM unnest(p_members) x WHERE x IS NOT NULL;
  IF p_id IS NULL OR char_length(v_name) NOT BETWEEN 1 AND 100 OR char_length(v_address) > 300
    OR v_phone !~ '^\+?[0-9() .x-]{7,30}$' OR cardinality(v_members) NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'household is invalid' USING ERRCODE='check_violation';
  END IF;
  -- Everyone is a student here, or a guardian of one of the students listed.
  IF EXISTS (SELECT 1 FROM unnest(v_members) x WHERE
      NOT EXISTS (SELECT 1 FROM enrollments e JOIN deployments d ON d.id = e.deployment_id
        WHERE e.person_id = x AND e.state = 'active' AND d.operation_id = p_operation)
      AND NOT EXISTS (SELECT 1 FROM guardian_authorities ga
        JOIN enrollments e ON e.person_id = ga.dependent_id AND e.state = 'active'
        JOIN deployments d ON d.id = e.deployment_id AND d.operation_id = p_operation
        WHERE ga.guardian_id = x AND ga.dependent_id = ANY (v_members) AND ga.revoked_at IS NULL
          AND ga.valid_from <= now() AND (ga.valid_to IS NULL OR ga.valid_to > now()))) THEN
    RAISE EXCEPTION 'household member is not in this program' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO households(id, name, operation_id, address, phone) VALUES (p_id, v_name, p_operation, v_address, v_phone)
  ON CONFLICT (id) DO UPDATE SET name = excluded.name, address = excluded.address, phone = excluded.phone;
  UPDATE household_memberships SET valid_to = clock_timestamp()
   WHERE household_id = p_id AND valid_to IS NULL AND NOT person_id = ANY (v_members);
  INSERT INTO household_memberships(id, household_id, person_id, valid_from)
  SELECT gen_random_uuid(), p_id, x, clock_timestamp() FROM unnest(v_members) x
   WHERE NOT EXISTS (SELECT 1 FROM household_memberships m WHERE m.household_id = p_id AND m.person_id = x AND m.valid_to IS NULL);
  INSERT INTO audit_events(id, actor_id, action, object_type, object_id, occurred_at, details, auth_session_id)
  VALUES (gen_random_uuid(), v_actor, 'household.saved', 'household', p_id, clock_timestamp(),
    jsonb_build_object('operationId', p_operation, 'members', cardinality(v_members)), p_session);
  RETURN p_id;
END $$;

-- The people a registrar can put in a student's household: its members now, the
-- student's guardians, their siblings, and any student found by name.
CREATE FUNCTION becomuna_auth.household_candidates(p_operation uuid, p_learner uuid, p_search text)
RETURNS TABLE(person_id uuid, given_name text, family_name text, is_student boolean, is_member boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE term text := lower(regexp_replace(btrim(coalesce(p_search, '')), '\s+', ' ', 'g'));
BEGIN
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  IF NOT becomuna_auth.has_role_permission(p_operation, NULL, NULL, 'write_enrollment') THEN
    RAISE EXCEPTION 'household access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  WITH students AS (
    SELECT DISTINCT e.person_id AS id FROM enrollments e JOIN deployments d ON d.id = e.deployment_id
     WHERE d.operation_id = p_operation AND e.state = 'active'
  ), found AS (
    SELECT s.id FROM students s JOIN persons p ON p.id = s.id WHERE s.id = p_learner
      OR becomuna_auth.shares_guardian(p_learner, s.id) OR becomuna_auth.shares_household(p_operation, p_learner, s.id)
      OR (char_length(term) >= 2 AND strpos(lower(p.given_name || ' ' || p.family_name), term) > 0)
    UNION
    SELECT ga.guardian_id FROM guardian_authorities ga JOIN students s ON s.id = ga.dependent_id
     WHERE ga.dependent_id = p_learner AND ga.guardian_id <> p_learner AND ga.revoked_at IS NULL
       AND ga.valid_from <= now() AND (ga.valid_to IS NULL OR ga.valid_to > now())
    UNION
    SELECT b.person_id FROM household_memberships a JOIN household_memberships b ON b.household_id = a.household_id AND b.valid_to IS NULL
      JOIN households h ON h.id = a.household_id AND h.operation_id = p_operation JOIN students s ON s.id = a.person_id
     WHERE a.person_id = p_learner AND a.valid_to IS NULL
  )
  SELECT p.id, p.given_name, p.family_name, EXISTS (SELECT 1 FROM students s WHERE s.id = p.id),
    becomuna_auth.shares_household(p_operation, p_learner, p.id)
    FROM found f JOIN persons p ON p.id = f.id
   ORDER BY p.id = p_learner DESC, becomuna_auth.shares_household(p_operation, p_learner, p.id) DESC, p.family_name, p.given_name, p.id LIMIT 50;
END $$;

-- As 0253, with the emergency contacts, the household, and the siblings here
-- today whom the same adult may collect.
ALTER FUNCTION becomuna_auth.school_office_student(uuid, uuid, date) RENAME TO school_office_student_day;
CREATE FUNCTION becomuna_auth.school_office_student(p_operation uuid, p_enrollment uuid, p_date date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_card jsonb := becomuna_auth.school_office_student_day(p_operation, p_enrollment, p_date);
  v_day date := becomuna_auth.school_office_date(p_operation, p_date); v_learner uuid;
BEGIN
  SELECT e.person_id INTO v_learner FROM enrollments e WHERE e.id = p_enrollment;
  RETURN v_card || jsonb_build_object(
    'emergencyContacts', becomuna_auth.emergency_contact_list(p_operation, v_learner, NULL),
    'households', coalesce((SELECT jsonb_agg(jsonb_build_object('householdId', h.id, 'name', h.name, 'address', h.address,
        'phone', h.phone, 'members', (SELECT jsonb_agg(jsonb_build_object('personId', p.id, 'givenName', p.given_name,
          'familyName', p.family_name) ORDER BY p.family_name, p.given_name, p.id) FROM household_memberships o
          JOIN persons p ON p.id = o.person_id WHERE o.household_id = h.id AND o.valid_to IS NULL)) ORDER BY h.name, h.id)
      FROM household_memberships m JOIN households h ON h.id = m.household_id AND h.operation_id = p_operation
      WHERE m.person_id = v_learner AND m.valid_to IS NULL), '[]'::jsonb),
    'siblings', coalesce((SELECT jsonb_agg(jsonb_build_object('enrollmentId', r.enrollment_id, 'givenName', r.given_name,
        'familyName', r.family_name, 'gradeLevel', r.grade_level, 'status', r.status,
        -- Which of this student's collectors may also take the sibling.
        'release', coalesce((SELECT jsonb_agg(jsonb_build_object('authorizationId', mine.authorization_id,
            'siblingAuthorizationId', theirs.authorization_id))
          FROM becomuna_auth.school_office_collectors(v_learner) mine
          JOIN pickup_authorizations a ON a.id = mine.authorization_id
          JOIN LATERAL (SELECT c.authorization_id FROM becomuna_auth.school_office_collectors(r.learner_id) c
            JOIN pickup_authorizations b ON b.id = c.authorization_id AND b.collector_id = a.collector_id LIMIT 1) theirs ON true),
          '[]'::jsonb)) ORDER BY r.given_name, r.family_name, r.enrollment_id)
      FROM becomuna_auth.school_office_rows(p_operation, v_day) r
      WHERE r.learner_id <> v_learner AND (becomuna_auth.shares_guardian(v_learner, r.learner_id)
        OR becomuna_auth.shares_household(p_operation, v_learner, r.learner_id))), '[]'::jsonb),
    'contacts', coalesce((SELECT jsonb_agg(c.item || jsonb_build_object('emergencyContactName',
        (SELECT ec.given_name || ' ' || ec.family_name FROM absence_contacts a JOIN emergency_contacts ec
          ON ec.id = a.emergency_contact_id WHERE a.id = (c.item->>'contactId')::uuid)) ORDER BY c.n)
      FROM jsonb_array_elements(v_card->'contacts') WITH ORDINALITY c(item, n)), '[]'::jsonb));
END $$;

-- 4. What the desk tells a teacher -----------------------------------------

-- Where the desk's live entries put a student during one class: signed out
-- before or during it, or signed in during or after it. The state is only a
-- suggestion; the teacher records what happened in the class.
CREATE FUNCTION becomuna_auth.school_office_class_note(p_enrollment uuid, p_date date, p_starts timestamptz, p_ends timestamptz)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH entries AS (
    SELECT o.kind, o.reason, o.excused, o.occurred_at, row_number() OVER day = 1 AS is_first,
      lead(o.occurred_at) OVER day AS next_at
      FROM school_office_entries o
     WHERE o.enrollment_id = p_enrollment AND o.attendance_date = p_date AND o.voided_at IS NULL
    WINDOW day AS (ORDER BY o.occurred_at, o.created_at)
  ), away AS (
    -- Each stretch away that touches the class: until a first arrival, or from
    -- a departure until they are back.
    SELECT kind, excused OR reason = 'school_activity' AS excused, occurred_at,
      CASE kind WHEN 'departure' THEN occurred_at ELSE '-infinity'::timestamptz END AS from_at,
      CASE kind WHEN 'departure' THEN coalesce(next_at, 'infinity'::timestamptz) ELSE occurred_at END AS until_at
      FROM entries WHERE kind = 'departure' OR is_first
  )
  SELECT jsonb_build_object('kind', kind, 'at', occurred_at, 'backAt', CASE WHEN kind = 'departure' AND until_at < 'infinity' THEN until_at END,
      'excused', excused, 'suggested', CASE
        WHEN from_at <= p_starts AND until_at >= p_ends THEN CASE WHEN excused THEN 'excused' ELSE 'absent' END
        WHEN from_at <= p_starts THEN 'late' ELSE 'partial' END)
    FROM away WHERE from_at < p_ends AND until_at > p_starts ORDER BY occurred_at DESC LIMIT 1
$$;

ALTER FUNCTION becomuna_auth.site_session_attendance_roster(uuid, uuid, date, integer, uuid) RENAME TO site_session_attendance_rows;
CREATE FUNCTION becomuna_auth.site_session_attendance_roster(
  p_operation uuid, p_site uuid, p_date date, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL
) RETURNS TABLE(participant_id uuid, occurrence_id uuid, class_id uuid, class_title text, enrollment_id uuid, learner_id uuid,
  given_name text, family_name text, starts_at timestamptz, ends_at timestamptz, session_state text, revision_id uuid,
  attendance_state text, run_id uuid, verification_closes_at timestamptz, can_record boolean, desk jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT r.*, becomuna_auth.school_office_class_note(r.enrollment_id, p_date, r.starts_at, r.ends_at)
    FROM becomuna_auth.site_session_attendance_rows(p_operation, p_site, p_date, p_limit, p_after) r
   ORDER BY r.participant_id
$$;

-- 5. Access ----------------------------------------------------------------

REVOKE ALL ON FUNCTION becomuna_auth.emergency_contact_family(uuid, uuid, uuid),
  becomuna_auth.emergency_contact_actor(uuid, text, uuid, uuid, boolean),
  becomuna_auth.add_emergency_contact(uuid, text, uuid, uuid, uuid, boolean, text, text, text, text, text, boolean, uuid, uuid),
  becomuna_auth.end_emergency_contact(uuid, text, uuid, boolean),
  becomuna_auth.order_emergency_contacts(uuid, text, uuid, uuid, boolean, uuid[]),
  becomuna_auth.emergency_contact_list(uuid, uuid, uuid), becomuna_auth.my_emergency_contacts(uuid, text, uuid),
  becomuna_auth.record_absence_contact(uuid, text, uuid, uuid, date, uuid, text, text, text, uuid),
  becomuna_auth.shares_guardian(uuid, uuid), becomuna_auth.shares_household(uuid, uuid, uuid),
  becomuna_auth.save_household(uuid, text, uuid, uuid, text, text, text, uuid[]),
  becomuna_auth.household_candidates(uuid, uuid, text),
  becomuna_auth.school_office_student_day(uuid, uuid, date), becomuna_auth.school_office_student(uuid, uuid, date),
  becomuna_auth.school_office_class_note(uuid, date, timestamptz, timestamptz),
  becomuna_auth.site_session_attendance_rows(uuid, uuid, date, integer, uuid),
  becomuna_auth.site_session_attendance_roster(uuid, uuid, date, integer, uuid) FROM PUBLIC, becomuna_app;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.add_emergency_contact(uuid, text, uuid, uuid, uuid, boolean, text, text, text, text, text, boolean, uuid, uuid),
  becomuna_auth.end_emergency_contact(uuid, text, uuid, boolean),
  becomuna_auth.order_emergency_contacts(uuid, text, uuid, uuid, boolean, uuid[]),
  becomuna_auth.my_emergency_contacts(uuid, text, uuid),
  becomuna_auth.record_absence_contact(uuid, text, uuid, uuid, date, uuid, text, text, text, uuid),
  becomuna_auth.save_household(uuid, text, uuid, uuid, text, text, text, uuid[]),
  becomuna_auth.household_candidates(uuid, uuid, text),
  becomuna_auth.school_office_student(uuid, uuid, date),
  becomuna_auth.site_session_attendance_roster(uuid, uuid, date, integer, uuid) TO becomuna_app;
