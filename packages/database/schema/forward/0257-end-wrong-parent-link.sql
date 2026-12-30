-- Removing a parent who is not the parent. Someone at a mistyped address could
-- approve a teenager and only they could end it. Now the teenager can, until a
-- school confirms the relationship, and so can staff who confirm guardians.

-- A learner may have a new declared guardian once the earlier link has ended.
ALTER TABLE guardian_declarations DROP CONSTRAINT guardian_declarations_dependent_id_key;
CREATE INDEX guardian_declarations_dependent_id ON guardian_declarations (dependent_id);

-- Whether someone a learner or guardian named themselves still acts for them.
CREATE FUNCTION becomuna_auth.declared_guardian_linked(p_person uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT EXISTS (
    SELECT 1 FROM guardian_declarations d
      JOIN guardian_authorities a ON a.id = COALESCE(d.confirmed_authority_id, d.authority_id)
     WHERE d.dependent_id = p_person AND a.revoked_at IS NULL AND (a.valid_to IS NULL OR a.valid_to > now()))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.declared_guardian_linked(uuid) FROM PUBLIC;

-- Who may end a guardian's authority: whoever verified it; the learner, for a
-- guardian no school has confirmed, unless that guardian holds the learner's
-- sign-in; and staff who may confirm it, or who may confirm all it covers at
-- the school that did.
CREATE FUNCTION becomuna_auth.actor_ends_guardian_authority(p_authority uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT EXISTS (SELECT 1 FROM guardian_authorities a
                  WHERE a.id = p_authority AND a.verified_by = becomuna_auth.actor())
  OR EXISTS (
    SELECT 1 FROM guardian_declarations d JOIN guardian_authorities a ON a.id = p_authority
     WHERE COALESCE(d.confirmed_authority_id, d.authority_id) = a.id
       AND CASE
         WHEN d.dependent_id = becomuna_auth.actor() THEN d.confirmed_at IS NULL AND NOT EXISTS (
           SELECT 1 FROM account_person_grants g JOIN native_access_credentials c ON c.account_id = g.account_id
            WHERE g.person_id = d.dependent_id AND g.grant_kind = 'self' AND position('@' IN c.email) = 0)
         WHEN d.confirmed_at IS NOT NULL THEN becomuna_auth.actor_confirms_guardian_of(
           d.confirmed_organization_id, d.dependent_id,
           a.scope @> '{"custody":true}' OR a.scope @> '{"health":true}' OR a.scope @> '{"support":true}')
         ELSE EXISTS (
           SELECT 1 FROM (SELECT deployment_id FROM applications WHERE person_id = d.dependent_id
                          UNION SELECT deployment_id FROM enrollments WHERE person_id = d.dependent_id) joined
             JOIN deployments dep ON dep.id = joined.deployment_id JOIN operations op ON op.id = dep.operation_id
            WHERE becomuna_auth.actor_confirms_guardian_of(op.operator_id, d.dependent_id, false))
       END)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.actor_ends_guardian_authority(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.revoke_guardian_authority(p_session uuid, p_digest text, p_authority uuid)
 RETURNS TABLE(authority_id uuid, revoked_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  actor_id uuid;
  existing guardian_authorities%ROWTYPE;
  sign_ins uuid[];
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO existing FROM guardian_authorities WHERE id = p_authority FOR UPDATE;
  IF NOT FOUND OR NOT becomuna_auth.actor_ends_guardian_authority(existing.id) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF existing.revoked_at IS NULL THEN
    UPDATE guardian_authorities
       SET revoked_at = clock_timestamp()
     WHERE id = existing.id
    RETURNING guardian_authorities.revoked_at INTO existing.revoked_at;
    -- Someone else removed a guardian the family named: a program they approved
    -- waits for a new answer, and a password they chose no longer works.
    IF existing.guardian_id <> actor_id AND EXISTS (SELECT 1 FROM guardian_declarations d
        WHERE COALESCE(d.confirmed_authority_id, d.authority_id) = existing.id) THEN
      UPDATE program_approvals SET decision = NULL, decided_at = NULL, decided_by = NULL
       WHERE person_id = existing.dependent_id AND decided_by = existing.guardian_id AND decision = 'approved';
      SELECT array_agg(c.account_id) INTO sign_ins
        FROM native_access_credentials c JOIN account_person_grants g ON g.account_id = c.account_id
       WHERE g.person_id = existing.dependent_id AND g.grant_kind = 'self' AND g.revoked_at IS NULL
         AND position('@' IN c.email) = 0;
      UPDATE native_access_credentials SET disabled_at = clock_timestamp(), updated_at = clock_timestamp()
       WHERE account_id = ANY (sign_ins) AND disabled_at IS NULL;
      UPDATE auth_sessions s SET revoked_at = clock_timestamp()
       WHERE s.account_id = ANY (sign_ins) AND s.revoked_at IS NULL;
    END IF;
  END IF;
  authority_id := existing.id;
  revoked_at := existing.revoked_at;
  RETURN NEXT;
END $$;

-- The person record offers the removal to everyone who may do it.
CREATE OR REPLACE FUNCTION becomuna_auth.organization_person(p_organization uuid, p_person uuid)
 RETURNS TABLE(person_id uuid, given_name text, family_name text, preferred_name text, person_status text, person_created_at timestamp with time zone, can_manage boolean, email text, account_id uuid, account_status text, account_disabled_at timestamp with time zone, roles jsonb, guardians jsonb, dependents jsonb, operation_staff jsonb, class_staff jsonb, program_enrollments jsonb, class_enrollments jsonb, academic_records jsonb, operation_profiles jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  manages boolean;
  org_ref uuid;
  acct uuid;
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  IF NOT becomuna_auth.actor_reads_learner(p_organization, p_person) AND NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_reads_scope(ra.scope_id)
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT ref.id INTO org_ref
  FROM entity_refs ref
  WHERE ref.kind = 'organization' AND ref.organization_id = p_organization
  LIMIT 1;

  manages := EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  );

  SELECT person.id, person.given_name, person.family_name, person.preferred_name,
         person.status, person.created_at
    INTO person_id, given_name, family_name, preferred_name, person_status, person_created_at
  FROM persons person
  WHERE person.id = p_person;

  can_manage := manages;
  IF manages THEN
    SELECT contact.value INTO email
    FROM person_contacts contact
    WHERE contact.person_id = p_person AND contact.kind = 'email'
    ORDER BY contact.verified_at DESC NULLS LAST, contact.created_at
    LIMIT 1;
    acct := becomuna_auth.account_for_person(p_person);
    IF acct IS NOT NULL THEN
      SELECT accounts.id, accounts.status, accounts.disabled_at
        INTO account_id, account_status, account_disabled_at
      FROM accounts WHERE accounts.id = acct;
    END IF;
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'assignmentId', ra.id,
           'roleCode', role_row.code,
           'scopeKind', scope.kind,
           'scopeId', COALESCE(scope.organization_id, scope.operation_id, scope.site_id,
                               scope.network_id, scope.class_id),
           'state', CASE
             WHEN ra.revoked_at IS NOT NULL THEN 'revoked'
             WHEN ra.valid_from = 'infinity'::timestamptz THEN 'pending'
             WHEN ra.valid_from <= now() AND (ra.valid_to IS NULL OR ra.valid_to > now()) THEN 'active'
             ELSE 'inactive'
           END,
           'createdAt', ra.created_at,
           'validFrom', CASE WHEN ra.valid_from = 'infinity'::timestamptz THEN NULL ELSE ra.valid_from END,
           'validTo', ra.valid_to,
           'revokedAt', ra.revoked_at
         ) ORDER BY ra.created_at, ra.id), '[]'::jsonb)
    INTO roles
  FROM role_assignments ra
  JOIN roles role_row ON role_row.id = ra.role_id
  JOIN entity_refs scope ON scope.id = ra.scope_id
  WHERE ra.person_id = p_person
    AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
    AND becomuna_auth.actor_reads_scope(ra.scope_id);

  -- Guardians who hold authority for this person. The dependent is readable here,
  -- so the guardian's name is shown with the authority's scope and period.
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'authorityId', authority.id,
           'personId', guardian.id,
           'givenName', guardian.given_name,
           'familyName', guardian.family_name,
           'scope', authority.scope,
           'state', CASE
             WHEN authority.revoked_at IS NOT NULL THEN 'revoked'
             WHEN authority.valid_from <= now()
                  AND (authority.valid_to IS NULL OR authority.valid_to > now()) THEN 'active'
             ELSE 'inactive'
           END,
           'validFrom', authority.valid_from,
           'validTo', authority.valid_to,
           'revokedAt', authority.revoked_at,
           'revocable', authority.revoked_at IS NULL
                        AND becomuna_auth.actor_ends_guardian_authority(authority.id)
         ) ORDER BY authority.valid_from, authority.id), '[]'::jsonb)
    INTO guardians
  FROM guardian_authorities authority
  JOIN persons guardian ON guardian.id = authority.guardian_id
  WHERE authority.dependent_id = p_person;

  -- Dependents only when the dependent is also readable in this organization.
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'authorityId', authority.id,
           'personId', dependent.id,
           'givenName', dependent.given_name,
           'familyName', dependent.family_name,
           'scope', authority.scope,
           'state', CASE
             WHEN authority.revoked_at IS NOT NULL THEN 'revoked'
             WHEN authority.valid_from <= now()
                  AND (authority.valid_to IS NULL OR authority.valid_to > now()) THEN 'active'
             ELSE 'inactive'
           END,
           'validFrom', authority.valid_from,
           'validTo', authority.valid_to,
           'revokedAt', authority.revoked_at,
           'revocable', authority.revoked_at IS NULL
                        AND becomuna_auth.actor_ends_guardian_authority(authority.id)
         ) ORDER BY authority.valid_from, authority.id), '[]'::jsonb)
    INTO dependents
  FROM guardian_authorities authority
  JOIN persons dependent ON dependent.id = authority.dependent_id
  WHERE authority.guardian_id = p_person
    AND (becomuna_auth.actor_reads_learner(p_organization, dependent.id) OR EXISTS (
      SELECT 1 FROM role_assignments dependent_role
      WHERE dependent_role.person_id = dependent.id
        AND becomuna_auth.organization_of_ref(dependent_role.scope_id) = p_organization
        AND becomuna_auth.actor_reads_scope(dependent_role.scope_id)
    ));

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'assignmentId', staff.id,
           'operationId', operation.id,
           'operationName', operation.name,
           'role', staff.role,
           'createdAt', staff.created_at,
           'validFrom', staff.valid_from,
           'validTo', staff.valid_to
         ) ORDER BY staff.valid_from, staff.id), '[]'::jsonb)
    INTO operation_staff
  FROM staff_assignments staff
  JOIN operations operation ON operation.id = staff.operation_id
  WHERE staff.person_id = p_person
    AND operation.operator_id = p_organization
    AND becomuna_auth.person_record_reads(operation.id, NULL);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'assignmentId', staff.id,
           'classId', class_row.id,
           'classTitle', class_row.title,
           'classState', class_row.state,
           'deliveryMode', class_row.delivery_mode,
           'classStartsAt', class_row.starts_at,
           'classEndsAt', class_row.ends_at,
           'deploymentId', deployment.id,
           'deploymentName', deployment.name,
           'role', staff.role,
           'createdAt', staff.created_at,
           'validFrom', staff.valid_from,
           'validTo', staff.valid_to
         ) ORDER BY class_row.starts_at NULLS LAST, class_row.title, staff.id), '[]'::jsonb)
    INTO class_staff
  FROM class_staff_assignments staff
  JOIN classes class_row ON class_row.id = staff.class_id
  JOIN deployments deployment ON deployment.id = class_row.deployment_id
  JOIN operations operation ON operation.id = deployment.operation_id
  WHERE staff.person_id = p_person
    AND operation.operator_id = p_organization
    AND becomuna_auth.person_record_reads(operation.id, class_row.id);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'enrollmentId', enrollment.id,
           'deploymentId', deployment.id,
           'deploymentName', deployment.name,
           'operationId', operation.id,
           'admissionOfferId', enrollment.admission_offer_id,
           'state', enrollment.state,
           'createdAt', enrollment.created_at,
           'startsAt', enrollment.starts_at,
           'endsAt', enrollment.ends_at
         ) ORDER BY enrollment.starts_at, enrollment.id), '[]'::jsonb)
    INTO program_enrollments
  FROM enrollments enrollment
  JOIN deployments deployment ON deployment.id = enrollment.deployment_id
  JOIN operations operation ON operation.id = deployment.operation_id
  WHERE enrollment.person_id = p_person
    AND operation.operator_id = p_organization
    AND (becomuna_auth.person_record_reads(operation.id, NULL)
      OR operation.id IN (SELECT becomuna_auth.actor_enrollment_operations(p_organization)));

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'classEnrollmentId', placement.id,
           'enrollmentId', placement.enrollment_id,
           'classId', class_row.id,
           'classTitle', class_row.title,
           'classState', class_row.state,
           'deliveryMode', class_row.delivery_mode,
           'classStartsAt', class_row.starts_at,
           'classEndsAt', class_row.ends_at,
           'deploymentId', placement.deployment_id,
           'operationId', placement.operation_id,
           'state', placement.state,
           'creditMode', placement.credit_mode,
           'createdAt', placement.created_at,
           'startsAt', placement.starts_at,
           'endsAt', placement.ends_at
         ) ORDER BY placement.starts_at, placement.id), '[]'::jsonb)
    INTO class_enrollments
  FROM class_enrollments placement
  JOIN classes class_row ON class_row.id = placement.class_id
  JOIN operations operation ON operation.id = placement.operation_id
  WHERE placement.person_id = p_person
    AND operation.operator_id = p_organization
    AND (becomuna_auth.person_record_reads(operation.id, class_row.id)
      OR operation.id IN (SELECT becomuna_auth.actor_enrollment_operations(p_organization)));

  -- Academic standing is organization-level registrar information.
  IF org_ref IS NOT NULL AND becomuna_auth.actor_reads_scope(org_ref) THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'academicStudentId', record.id,
             'studentNumber', record.student_number,
             'status', record.status,
             'createdAt', record.created_at
           ) ORDER BY record.created_at, record.id), '[]'::jsonb)
      INTO academic_records
    FROM academic_student_records record
    WHERE record.person_id = p_person AND record.institution_id = p_organization;
  ELSE
    academic_records := '[]'::jsonb;
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'profileId', profile.id,
           'operationId', operation.id,
           'operationName', operation.name,
           'displayName', profile.display_name,
           'localIdentifier', profile.local_identifier,
           'birthDate', CASE WHEN manages THEN profile.birth_date END,
           'createdAt', profile.created_at
         ) ORDER BY operation.name, profile.id), '[]'::jsonb)
    INTO operation_profiles
  FROM person_operation_profiles profile
  JOIN operations operation ON operation.id = profile.operation_id
  WHERE profile.person_id = p_person
    AND operation.operator_id = p_organization
    AND becomuna_auth.person_record_reads(operation.id, NULL);

  RETURN NEXT;
END $$;

-- A guardian linked again after a removal lists the child once.
CREATE OR REPLACE FUNCTION becomuna_auth.my_child_sign_ins()
 RETURNS TABLE(person_id uuid, given_name text, family_name text, username text, manages_own boolean, active boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT p.id, p.given_name, p.family_name, CASE WHEN position('@' IN c.email) = 0 THEN c.email END,
         COALESCE(position('@' IN c.email) > 0, false), c.id IS NOT NULL AND c.disabled_at IS NULL
    FROM persons p
    LEFT JOIN account_person_grants g ON g.person_id = p.id AND g.grant_kind = 'self' AND g.revoked_at IS NULL
    LEFT JOIN native_access_credentials c ON c.account_id = g.account_id
   WHERE p.id IN (SELECT d.dependent_id FROM guardian_declarations d WHERE d.guardian_id = becomuna_auth.actor())
     AND becomuna_auth.actor_added_child(p.id)
   ORDER BY p.given_name, p.id
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.decide_guardian_request(p_session uuid, p_digest text, p_request uuid, p_approve boolean, p_person uuid, p_authority uuid, p_family_name text, p_relationship text)
 RETURNS TABLE(person_id uuid, decision text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  asked guardian_requests%ROWTYPE;
  child uuid;
BEGIN
  SELECT * INTO asked FROM guardian_requests r WHERE r.id = p_request FOR UPDATE;
  IF NOT FOUND OR asked.dependent_id IS NOT DISTINCT FROM actor_id OR becomuna_auth.declared_minor(actor_id)
     OR NOT EXISTS (SELECT 1 FROM person_contacts c WHERE c.person_id = actor_id
          AND c.kind = 'email' AND c.verified_at IS NOT NULL AND lower(c.value) = asked.guardian_email) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF asked.decision IS NOT NULL THEN
    IF asked.decided_by <> actor_id OR (asked.decision = 'approved') IS DISTINCT FROM p_approve THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT asked.dependent_id, asked.decision;
    RETURN;
  END IF;
  IF asked.expires_at <= now() OR p_approve IS NULL THEN
    RAISE EXCEPTION 'guardian request has ended' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT p_approve THEN
    -- Nothing about a child without an account is kept.
    IF asked.dependent_id IS NULL THEN DELETE FROM guardian_requests WHERE id = asked.id;
    ELSE UPDATE guardian_requests SET decision = 'declined', decided_at = clock_timestamp(), decided_by = actor_id WHERE id = asked.id;
    END IF;
    RETURN QUERY SELECT asked.dependent_id, 'declined'::text;
    RETURN;
  END IF;
  IF asked.dependent_id IS NULL THEN
    -- A child this parent already added is the same child.
    SELECT d.dependent_id INTO child FROM guardian_declarations d
      JOIN persons p ON p.id = d.dependent_id
      JOIN guardian_authorities a ON a.id = COALESCE(d.confirmed_authority_id, d.authority_id) AND a.revoked_at IS NULL
     WHERE d.guardian_id = actor_id AND d.birth_date = asked.birth_date
       AND lower(p.given_name) = lower(asked.given_name) AND lower(p.family_name) = lower(btrim(p_family_name));
    IF child IS NULL THEN
      SELECT c.person_id INTO child FROM becomuna_auth.declare_child(p_session, p_digest, asked.id, p_person, p_authority,
        asked.given_name, p_family_name, asked.birth_date, p_relationship) c;
    END IF;
  ELSE
    child := asked.dependent_id;
    IF p_authority IS NULL OR p_relationship IS NULL
       OR becomuna_auth.declared_guardian_linked(child) THEN
      RAISE EXCEPTION 'child details are not valid' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO guardian_authorities (id, guardian_id, dependent_id, scope, verified_by, valid_from)
    VALUES (p_authority, actor_id, child, '{"enrollment":true}'::jsonb, actor_id, now());
    INSERT INTO guardian_declarations (id, guardian_id, dependent_id, authority_id, relationship, birth_date)
    VALUES (asked.id, actor_id, child, p_authority, p_relationship, asked.birth_date);
  END IF;
  UPDATE guardian_requests SET decision = 'approved', decided_at = clock_timestamp(), decided_by = actor_id, dependent_id = child
   WHERE id = asked.id;
  RETURN QUERY SELECT child, 'approved'::text;
END $$;

-- The latest request, unless the parent it named still acts for the teenager.
CREATE OR REPLACE FUNCTION becomuna_auth.my_parent_request()
RETURNS TABLE(request_id uuid, guardian_email text, declined boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT r.id, r.guardian_email, r.decision IS NOT NULL
    FROM (SELECT * FROM guardian_requests WHERE dependent_id = becomuna_auth.actor()
           ORDER BY created_at DESC, id LIMIT 1) r
   WHERE becomuna_auth.declared_minor(r.dependent_id)
     AND (r.decision IS DISTINCT FROM 'approved' OR NOT becomuna_auth.declared_guardian_linked(r.dependent_id))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.change_parent_email(p_session uuid, p_digest text, p_email text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  wanted text := lower(btrim(p_email));
  asked guardian_requests%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('parent-email:' || actor_id::text, 0));
  SELECT r.* INTO asked FROM guardian_requests r
   WHERE r.id = (SELECT m.request_id FROM becomuna_auth.my_parent_request() m) FOR UPDATE;
  IF NOT FOUND OR asked.id IS DISTINCT FROM (SELECT m.request_id FROM becomuna_auth.my_parent_request() m) THEN
    RAISE EXCEPTION 'guardian request has ended' USING ERRCODE = 'check_violation';
  END IF;
  IF wanted IS NULL OR wanted !~ '^[^[:space:]@]+@[^[:space:]@]+$' OR length(wanted) > 254
     OR EXISTS (SELECT 1 FROM person_contacts c WHERE c.person_id = actor_id AND c.kind = 'email' AND lower(c.value) = wanted)
     OR EXISTS (SELECT 1 FROM account_person_grants g JOIN native_access_credentials c ON c.account_id = g.account_id
                 WHERE g.person_id = actor_id AND g.grant_kind = 'self' AND lower(c.email) = wanted) THEN
    RAISE EXCEPTION 'parent email is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF asked.guardian_email = wanted AND asked.decision IS NULL AND asked.expires_at > now() THEN RETURN NULL; END IF;
  -- The answer of a parent who has since been removed is kept.
  IF asked.decision = 'approved' THEN
    INSERT INTO guardian_requests (id, guardian_email, given_name, birth_date, dependent_id, expires_at)
    VALUES (gen_random_uuid(), wanted, asked.given_name, asked.birth_date, actor_id, clock_timestamp() + interval '1 year');
    RETURN asked.given_name;
  END IF;
  UPDATE guardian_requests SET guardian_email = wanted, decision = NULL, decided_at = NULL, decided_by = NULL,
         expires_at = clock_timestamp() + interval '1 year' WHERE id = asked.id;
  RETURN asked.given_name;
END $$;

-- The parent or guardian the signed-in learner named, or who added them.
CREATE FUNCTION becomuna_auth.my_declared_guardians()
RETURNS TABLE(authority_id uuid, given_name text, family_name text, relationship text,
  since timestamptz, confirmed boolean, removable boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT a.id, g.given_name, g.family_name, d.relationship, d.created_at, d.confirmed_at IS NOT NULL,
         becomuna_auth.actor_ends_guardian_authority(a.id)
    FROM guardian_declarations d
    JOIN guardian_authorities a ON a.id = COALESCE(d.confirmed_authority_id, d.authority_id)
    JOIN persons g ON g.id = d.guardian_id
   WHERE d.dependent_id = becomuna_auth.actor() AND a.revoked_at IS NULL
     AND (a.valid_to IS NULL OR a.valid_to > now())
   ORDER BY d.created_at, a.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_declared_guardians() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_declared_guardians() TO becomuna_app;

-- The confirmation queue also carries the authority a school can end instead.
DROP FUNCTION becomuna_auth.guardian_declarations_to_confirm(uuid, integer, uuid);
CREATE FUNCTION becomuna_auth.guardian_declarations_to_confirm(p_organization uuid, p_limit integer, p_after uuid)
 RETURNS TABLE(declaration_id uuid, declared_at timestamp with time zone, relationship text, guardian_id uuid, guardian_given_name text, guardian_family_name text, guardian_email text, learner_id uuid, learner_given_name text, learner_family_name text, birth_date date, can_grant_all boolean, authority_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT d.id, d.created_at, d.relationship,
         g.id, g.given_name, g.family_name,
         (SELECT c.value FROM person_contacts c
           WHERE c.person_id = g.id AND c.kind = 'email' AND c.verified_at IS NOT NULL
           ORDER BY c.verified_at DESC, c.id LIMIT 1),
         p.id, p.given_name, p.family_name, d.birth_date,
         becomuna_auth.actor_confirms_guardian_of(p_organization, p.id, true), a.id
    FROM guardian_declarations d
    JOIN guardian_authorities a ON a.id = d.authority_id AND a.revoked_at IS NULL
    JOIN persons g ON g.id = d.guardian_id
    JOIN persons p ON p.id = d.dependent_id
   WHERE d.confirmed_at IS NULL
     AND d.guardian_id IS DISTINCT FROM becomuna_auth.actor()
     AND (p_after IS NULL OR d.id > p_after)
     AND becomuna_auth.actor_confirms_guardian_of(p_organization, d.dependent_id, false)
   ORDER BY d.id
   LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.guardian_declarations_to_confirm(uuid, integer, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.guardian_declarations_to_confirm(uuid, integer, uuid) TO becomuna_app;
