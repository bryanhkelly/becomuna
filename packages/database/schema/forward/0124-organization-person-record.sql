-- One organization-scoped record for a person (WS-PEOPLE-LIFECYCLE-360).
--
-- People, teachers, students, staff and guardians are one person identity with
-- several roles. Before this migration a person had no record read: the people
-- directory returned one row per current role, and class staffing, enrollments,
-- guardian authority, operation placements and the account lived behind
-- separate lists that could not be narrowed to one person on the server.
--
-- organization_person returns that person's records inside one organization,
-- only to an actor with directory or management authority there, and only when
-- the person holds (or held) a role the actor can read in that organization.
-- Each section is narrowed to the scopes the actor reads. Contact email, birth
-- dates and the account are returned only to actors who manage a scope the
-- person is assigned in. Nothing is written.
--
-- upsert_person_operation_profile previously accepted only an identical replay
-- of an existing profile, so a person's display name, local identifier or birth
-- date could never be corrected. A PUT to an existing profile now updates those
-- details for the same person and operation, and records who changed them.
--
-- organization_person_by_email finds the existing person who already holds a
-- role in this organization under an email address, so an invitation can be
-- redirected to that person's record instead of creating a duplicate identity.
-- established is true when one of those roles is in effect; an invitation that
-- was never accepted can still be corrected by a fresh invitation.

CREATE OR REPLACE FUNCTION becomuna_auth.person_record_reads(
  p_operation uuid,
  p_class uuid
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT COALESCE((
      SELECT becomuna_auth.actor_reads_scope(ref.id)
      FROM entity_refs ref
      WHERE p_class IS NOT NULL AND ref.class_id = p_class
      LIMIT 1
    ), false)
    OR COALESCE((
      SELECT becomuna_auth.actor_reads_scope(ref.id)
      FROM entity_refs ref
      WHERE ref.operation_id = p_operation
      LIMIT 1
    ), false)
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.organization_person(
  p_organization uuid,
  p_person uuid
) RETURNS TABLE (
  person_id uuid,
  given_name text,
  family_name text,
  preferred_name text,
  person_status text,
  person_created_at timestamptz,
  can_manage boolean,
  email text,
  account_id uuid,
  account_status text,
  account_disabled_at timestamptz,
  roles jsonb,
  guardians jsonb,
  dependents jsonb,
  operation_staff jsonb,
  class_staff jsonb,
  program_enrollments jsonb,
  class_enrollments jsonb,
  academic_records jsonb,
  operation_profiles jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  manages boolean;
  org_ref uuid;
  acct uuid;
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  IF NOT EXISTS (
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
                        AND authority.verified_by = becomuna_auth.actor()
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
                        AND authority.verified_by = becomuna_auth.actor()
         ) ORDER BY authority.valid_from, authority.id), '[]'::jsonb)
    INTO dependents
  FROM guardian_authorities authority
  JOIN persons dependent ON dependent.id = authority.dependent_id
  WHERE authority.guardian_id = p_person
    AND EXISTS (
      SELECT 1 FROM role_assignments dependent_role
      WHERE dependent_role.person_id = dependent.id
        AND becomuna_auth.organization_of_ref(dependent_role.scope_id) = p_organization
        AND becomuna_auth.actor_reads_scope(dependent_role.scope_id)
    );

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
    AND becomuna_auth.person_record_reads(operation.id, NULL);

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
    AND becomuna_auth.person_record_reads(operation.id, class_row.id);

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

CREATE OR REPLACE FUNCTION becomuna_auth.organization_person_by_email(
  p_organization uuid,
  p_email text
) RETURNS TABLE (
  person_id uuid,
  given_name text,
  family_name text,
  established boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE cleaned text;
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  cleaned := lower(btrim(p_email));
  IF cleaned IS NULL OR cleaned = '' THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT person.id, person.given_name, person.family_name,
         EXISTS (
           SELECT 1 FROM role_assignments effective
           WHERE effective.person_id = person.id
             AND effective.revoked_at IS NULL
             AND effective.valid_from <= now()
             AND (effective.valid_to IS NULL OR effective.valid_to > now())
             AND becomuna_auth.organization_of_ref(effective.scope_id) = p_organization
         )
  FROM persons person
  WHERE person.status = 'active'
    AND EXISTS (
      SELECT 1 FROM person_contacts contact
      WHERE contact.person_id = person.id
        AND contact.kind = 'email'
        AND lower(contact.value) = cleaned
    )
    AND EXISTS (
      SELECT 1 FROM role_assignments ra
      WHERE ra.person_id = person.id
        AND ra.revoked_at IS NULL
        AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
        AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
    )
  ORDER BY person.created_at, person.id
  LIMIT 5;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.upsert_person_operation_profile(
  p_session uuid,
  p_digest text,
  p_profile uuid,
  p_organization uuid,
  p_operation uuid,
  p_person uuid,
  p_display_name text,
  p_birth_date date,
  p_local_identifier text
) RETURNS TABLE (
  id uuid,
  person_id uuid,
  operation_id uuid,
  display_name text,
  local_identifier text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing person_operation_profiles%ROWTYPE;
  operation_ref uuid;
  cleaned_name text;
  cleaned_identifier text;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  cleaned_name := btrim(p_display_name);
  cleaned_identifier := NULLIF(btrim(p_local_identifier), '');
  IF p_profile IS NULL OR cleaned_name IS NULL OR cleaned_name = '' OR char_length(cleaned_name) > 200 THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  operation_ref := becomuna_auth.resolve_scope_ref(p_organization, 'operation', p_operation);
  IF NOT (
    becomuna_auth.actor_covers(operation_ref, 'manage_organization')
    OR EXISTS (
      SELECT 1
      FROM role_assignments ra
      JOIN entity_refs scope ON scope.id = ra.scope_id
      JOIN operation_sites link
        ON link.site_id = scope.site_id
       AND link.operation_id = p_operation
       AND link.valid_to IS NULL
      WHERE ra.person_id = p_person
        AND ra.revoked_at IS NULL
        AND (ra.valid_to IS NULL OR ra.valid_to > now())
        AND (ra.valid_from <= now() OR ra.valid_from = 'infinity'::timestamptz)
        AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
    )
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM person_operation_profiles WHERE person_operation_profiles.id = p_profile;
  IF FOUND THEN
    -- A profile belongs to one person in one operation; its details can change.
    IF existing.person_id IS DISTINCT FROM p_person
       OR existing.operation_id IS DISTINCT FROM p_operation THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    IF existing.display_name IS DISTINCT FROM cleaned_name
       OR existing.birth_date IS DISTINCT FROM p_birth_date
       OR existing.local_identifier IS DISTINCT FROM cleaned_identifier THEN
      UPDATE person_operation_profiles
         SET display_name = cleaned_name,
             birth_date = p_birth_date,
             local_identifier = cleaned_identifier
       WHERE person_operation_profiles.id = p_profile;
      INSERT INTO audit_events(
        id, actor_id, scope_id, action, object_type, object_id, occurred_at, details, auth_session_id
      ) VALUES (
        gen_random_uuid(), actor_id, operation_ref, 'person_operation_profile_updated',
        'person_operation_profile', p_profile, clock_timestamp(),
        jsonb_build_object(
          'personId', p_person,
          'changed', jsonb_strip_nulls(jsonb_build_object(
            'displayName', CASE WHEN existing.display_name IS DISTINCT FROM cleaned_name THEN true END,
            'birthDate', CASE WHEN existing.birth_date IS DISTINCT FROM p_birth_date THEN true END,
            'localIdentifier', CASE WHEN existing.local_identifier IS DISTINCT FROM cleaned_identifier THEN true END
          ))
        ),
        p_session
      );
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1 FROM person_operation_profiles
      WHERE person_operation_profiles.person_id = p_person
        AND person_operation_profiles.operation_id = p_operation
    ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    INSERT INTO person_operation_profiles (
      id, person_id, operation_id, display_name, birth_date, local_identifier
    ) VALUES (
      p_profile, p_person, p_operation, cleaned_name, p_birth_date, cleaned_identifier
    );
  END IF;
  id := p_profile;
  person_id := p_person;
  operation_id := p_operation;
  display_name := cleaned_name;
  local_identifier := cleaned_identifier;
  RETURN NEXT;
END $$;

-- organization_person_directory lists each person once, with every current or
-- pending role the actor can read in the organization, ordered by name. The
-- cursor is the last person returned; their name places the next page.
CREATE OR REPLACE FUNCTION becomuna_auth.organization_person_directory(
  p_organization uuid,
  p_limit integer,
  p_after uuid,
  p_role text DEFAULT NULL,
  p_name text DEFAULT NULL
) RETURNS TABLE (
  person_id uuid,
  given_name text,
  family_name text,
  preferred_name text,
  roles jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  after_family text;
  after_given text;
  search text := NULLIF(btrim(p_name), '');
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  IF p_after IS NOT NULL THEN
    SELECT lower(person.family_name), lower(person.given_name)
      INTO after_family, after_given
    FROM persons person WHERE person.id = p_after;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN QUERY
  WITH visible AS (
    SELECT ra.person_id, ra.id AS assignment_id, role_row.code AS role_code,
           scope.kind AS scope_kind,
           COALESCE(scope.organization_id, scope.operation_id, scope.site_id,
                    scope.network_id, scope.class_id) AS scope_id,
           CASE WHEN ra.valid_from = 'infinity'::timestamptz THEN 'pending'
                WHEN ra.valid_from <= now() THEN 'active'
                ELSE 'scheduled' END AS state
    FROM role_assignments ra
    JOIN roles role_row ON role_row.id = ra.role_id
    JOIN entity_refs scope ON scope.id = ra.scope_id
    WHERE becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.actor_reads_scope(ra.scope_id)
  ), matched AS (
    SELECT person.id, person.given_name, person.family_name, person.preferred_name
    FROM persons person
    WHERE EXISTS (
        SELECT 1 FROM visible v
        WHERE v.person_id = person.id
          AND (p_role IS NULL OR v.role_code = p_role)
      )
      AND (
        search IS NULL
        OR person.given_name ILIKE search || '%'
        OR person.family_name ILIKE search || '%'
        OR COALESCE(person.preferred_name, '') ILIKE search || '%'
      )
      AND (
        p_after IS NULL
        OR (lower(person.family_name), lower(person.given_name), person.id)
           > (after_family, after_given, p_after)
      )
    ORDER BY lower(person.family_name), lower(person.given_name), person.id
    LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
  )
  SELECT matched.id, matched.given_name, matched.family_name, matched.preferred_name,
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
             'assignmentId', v.assignment_id,
             'roleCode', v.role_code,
             'scopeKind', v.scope_kind,
             'scopeId', v.scope_id,
             'state', v.state
           ) ORDER BY v.state, v.role_code, v.assignment_id)
           FROM visible v WHERE v.person_id = matched.id
         ), '[]'::jsonb)
  FROM matched
  ORDER BY lower(matched.family_name), lower(matched.given_name), matched.id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.person_record_reads(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_person(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_person_by_email(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_person_directory(uuid, integer, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_person(uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_person_directory(uuid, integer, uuid, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_person_by_email(uuid, text) TO becomuna_app;
