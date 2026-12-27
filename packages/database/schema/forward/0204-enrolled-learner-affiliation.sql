-- 0204: enrollment affiliates a learner with the organization that enrolled them.
--
-- Product owner, December 27: enrollment makes a learner affiliated. Until now
-- only a role did, and enrolling never gives one, so a learner could be on a
-- class roster and still be missing from People, with no record to open.
--
-- Enrollment is the affiliation itself. No role is granted, and nothing is
-- copied that could fall out of step. Staff who manage the organization or
-- write enrollment, at the operation or at a site it runs, find its learners in
-- People and open their records. When every enrollment has ended the learner is
-- "former": left out unless asked for, and the record still opens.
--
-- This only adds reading. Contact details, accounts, sign-out, roles and
-- offboarding still need a role in the organization that the actor manages,
-- because a learner may also belong to other organizations.

CREATE FUNCTION becomuna_auth.actor_enrollment_operations(p_organization uuid)
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT operation.id
  FROM operations operation
  WHERE operation.operator_id = p_organization
    AND EXISTS (
      SELECT 1 FROM entity_refs ref
      WHERE (
          (ref.kind = 'operation' AND ref.operation_id = operation.id)
          OR (ref.kind = 'site' AND ref.site_id IN (
            SELECT link.site_id FROM operation_sites link
            WHERE link.operation_id = operation.id AND link.valid_to IS NULL
          ))
        )
        AND (
          becomuna_auth.actor_covers(ref.id, 'manage_organization')
          OR becomuna_auth.actor_covers(ref.id, 'write_enrollment')
        )
    )
$$;

-- One row for each learner and operation the actor may see.
CREATE FUNCTION becomuna_auth.enrolled_learners(p_organization uuid)
RETURNS TABLE (person_id uuid, operation_id uuid, state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT enrollment.person_id, deployment.operation_id,
         CASE WHEN bool_or(enrollment.state IN ('pending', 'active')
                AND (enrollment.ends_at IS NULL OR enrollment.ends_at > now()))
              THEN 'enrolled' ELSE 'former' END
  FROM becomuna_auth.actor_enrollment_operations(p_organization) readable(id)
  JOIN deployments deployment ON deployment.operation_id = readable.id
  JOIN enrollments enrollment ON enrollment.deployment_id = deployment.id
  GROUP BY enrollment.person_id, deployment.operation_id
$$;

CREATE FUNCTION becomuna_auth.actor_reads_learner(p_organization uuid, p_person uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM enrollments enrollment
    JOIN deployments deployment ON deployment.id = enrollment.deployment_id
    WHERE enrollment.person_id = p_person
      AND deployment.operation_id IN (
        SELECT becomuna_auth.actor_enrollment_operations(p_organization)
      )
  )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.actor_enrollment_operations(uuid),
  becomuna_auth.enrolled_learners(uuid),
  becomuna_auth.actor_reads_learner(uuid,uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.person_record_access(p_organization uuid, p_person uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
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
  RETURN EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  );
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.actor_reads_person(p_organization uuid, p_person uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT becomuna_auth.actor_reads_learner(p_organization, p_person) OR EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_reads_scope(ra.scope_id)
  )
$$;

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

-- Offboarding ends roles, so it is offered only for someone who has one.

CREATE OR REPLACE FUNCTION becomuna_auth.organization_person_details(p_organization uuid, p_person uuid)
 RETURNS TABLE(adult boolean, teaching_load jsonb, class_age jsonb, collectors jsonb, custody_hold boolean, communication jsonb, audit jsonb, admissions jsonb, purchases jsonb, invoices jsonb, credentials jsonb, qualifications jsonb, can_offboard boolean, can_record_qualifications boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  manages boolean;
  org_ref uuid;
  org_manager boolean;
  custody_reader boolean;
  enrollment_reader boolean;
  record_reader boolean;
  qualification_reader boolean;
BEGIN
  manages := becomuna_auth.person_record_access(p_organization, p_person);
  org_ref := becomuna_auth.organization_scope_ref(p_organization);
  org_manager := becomuna_auth.actor_covers(org_ref, 'manage_organization');
  custody_reader := manages OR becomuna_auth.actor_covers(org_ref, 'read_custody_status');
  enrollment_reader := org_manager OR becomuna_auth.actor_covers(org_ref, 'write_enrollment');
  record_reader := org_manager OR becomuna_auth.actor_covers(org_ref, 'read_academic_record');
  qualification_reader := manages OR becomuna_auth.actor_covers(org_ref, 'read_safeguarding');

  SELECT CASE
           WHEN bool_or(profile.birth_date <= current_date - interval '18 years') THEN true
           WHEN count(profile.birth_date) > 0 THEN false
         END
    INTO adult
  FROM person_operation_profiles profile
  JOIN operations op ON op.id = profile.operation_id
  WHERE profile.person_id = p_person AND op.operator_id = p_organization;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'classId', cls.id,
           'title', cls.title,
           'role', load.role,
           'activeLearners', (
             SELECT count(*) FROM class_enrollments ce
             WHERE ce.class_id = cls.id AND ce.state = 'active'
               AND ce.starts_at <= now() AND (ce.ends_at IS NULL OR ce.ends_at > now())
           ),
           'sessionsNextWeek', (
             SELECT count(*) FROM class_sessions s
             JOIN calendar_events e ON e.id = s.event_id
             WHERE s.class_id = cls.id AND s.state <> 'cancelled'
               AND e.starts_at >= now() AND e.starts_at < now() + interval '7 days'
           )
         ) ORDER BY cls.title, cls.id), '[]'::jsonb)
    INTO teaching_load
  FROM (
    SELECT DISTINCT ON (a.class_id) a.class_id, a.role
    FROM class_staff_assignments a
    WHERE a.person_id = p_person
      AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now())
    ORDER BY a.class_id, a.valid_from DESC
  ) load
  JOIN classes cls ON cls.id = load.class_id
  JOIN deployments d ON d.id = cls.deployment_id
  JOIN operations op ON op.id = d.operation_id
  WHERE op.operator_id = p_organization
    AND cls.state IN ('planned', 'active')
    AND becomuna_auth.person_record_reads(d.operation_id, cls.id);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'classId', cls.id,
           'title', cls.title,
           'ageClassification', cls.age_classification,
           'authorizedPickupRequired', cls.authorized_pickup_required
         ) ORDER BY cls.title, cls.id), '[]'::jsonb)
    INTO class_age
  FROM classes cls
  JOIN deployments d ON d.id = cls.deployment_id
  JOIN operations op ON op.id = d.operation_id
  WHERE op.operator_id = p_organization
    AND EXISTS (
      SELECT 1 FROM class_enrollments ce
      WHERE ce.class_id = cls.id AND ce.person_id = p_person
        AND ce.state IN ('active', 'pending')
        AND (ce.ends_at IS NULL OR ce.ends_at > now())
    )
    AND becomuna_auth.person_record_reads(d.operation_id, cls.id);

  IF custody_reader THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'authorizationId', pa.id,
             'personId', collector.id,
             'givenName', collector.given_name,
             'familyName', collector.family_name,
             'validFrom', pa.valid_from,
             'validTo', pa.valid_to
           ) ORDER BY collector.family_name, collector.given_name, pa.id), '[]'::jsonb)
      INTO collectors
    FROM pickup_authorizations pa
    JOIN guardian_authorities ga ON ga.id = pa.guardian_authority_id
    JOIN persons collector ON collector.id = pa.collector_id
    WHERE pa.dependent_id = p_person
      AND pa.revoked_at IS NULL
      AND (pa.valid_to IS NULL OR pa.valid_to > now())
      AND ga.dependent_id = p_person
      AND ga.revoked_at IS NULL
      AND (ga.valid_to IS NULL OR ga.valid_to > now());
    custody_hold := EXISTS (
      SELECT 1 FROM custody_holds ch
      WHERE ch.dependent_id = p_person
        AND ch.valid_from <= now() AND (ch.valid_to IS NULL OR ch.valid_to > now())
    );
  END IF;

  IF manages THEN
    SELECT jsonb_build_object(
             'quietHours', (
               SELECT jsonb_build_object(
                        'startsAt', to_char(q.starts_at, 'HH24:MI'),
                        'endsAt', to_char(q.ends_at, 'HH24:MI'),
                        'timeZone', q.time_zone)
               FROM notification_quiet_hours q WHERE q.person_id = p_person
             ),
             'preferences', COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                        'channel', cp.channel, 'purpose', cp.purpose, 'state', cp.state)
                      ORDER BY cp.channel, cp.purpose)
               FROM communication_preferences cp WHERE cp.person_id = p_person
             ), '[]'::jsonb)
           )
      INTO communication;

    WITH related AS (
      SELECT p_person AS id
      UNION SELECT ra.id FROM role_assignments ra WHERE ra.person_id = p_person
      UNION SELECT ga.id FROM guardian_authorities ga
        WHERE ga.guardian_id = p_person OR ga.dependent_id = p_person
      UNION SELECT pop.id FROM person_operation_profiles pop WHERE pop.person_id = p_person
      UNION SELECT sa.id FROM staff_assignments sa WHERE sa.person_id = p_person
      UNION SELECT ca.id FROM class_staff_assignments ca WHERE ca.person_id = p_person
      UNION SELECT pq.id FROM professional_qualifications pq WHERE pq.person_id = p_person
      UNION SELECT pa.id FROM pickup_authorizations pa
        WHERE pa.dependent_id = p_person OR pa.collector_id = p_person
    ), events AS (
      SELECT ae.id, ae.occurred_at, ae.action, ae.object_type, ae.object_id, ae.actor_id
      FROM audit_events ae
      JOIN related ON related.id = ae.object_id
      WHERE ae.scope_id IS NOT NULL
        AND becomuna_auth.organization_of_ref(ae.scope_id) = p_organization
      ORDER BY ae.occurred_at DESC, ae.id DESC
      LIMIT 50
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'auditId', events.id,
             'occurredAt', events.occurred_at,
             'action', events.action,
             'objectType', events.object_type,
             'objectId', events.object_id,
             'actorId', events.actor_id,
             'actorName', CASE WHEN actor.id IS NULL THEN NULL
               ELSE actor.given_name || ' ' || actor.family_name END
           ) ORDER BY events.occurred_at DESC, events.id DESC), '[]'::jsonb)
      INTO audit
    FROM events
    LEFT JOIN persons actor ON actor.id = events.actor_id;
  END IF;

  IF enrollment_reader THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'applicationId', app.id,
             'deploymentId', d.id,
             'deploymentName', d.name,
             'state', app.state,
             'submittedAt', app.submitted_at,
             'decision', (
               SELECT ad.decision FROM admission_decisions ad
               WHERE ad.application_id = app.id
               ORDER BY ad.decided_at DESC NULLS LAST, ad.created_at DESC LIMIT 1
             ),
             'offerState', (
               SELECT ao.state FROM admission_offers ao
               JOIN admission_decisions ad ON ad.id = ao.decision_id
               WHERE ad.application_id = app.id
               ORDER BY ao.created_at DESC LIMIT 1
             )
           ) ORDER BY app.created_at DESC, app.id), '[]'::jsonb)
      INTO admissions
    FROM applications app
    JOIN deployments d ON d.id = app.deployment_id
    JOIN operations op ON op.id = d.operation_id
    WHERE app.person_id = p_person AND op.operator_id = p_organization;
  END IF;

  IF org_manager THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'purchaseOrderId', po.id,
             'state', po.state,
             'currency', po.currency,
             'total', (
               SELECT COALESCE(sum(line.quantity * line.unit_amount), 0)
               FROM purchase_order_lines line WHERE line.order_id = po.id
             )::text,
             'buyer', po.buyer_person_id = p_person,
             'createdAt', po.created_at
           ) ORDER BY po.created_at DESC, po.id), '[]'::jsonb)
      INTO purchases
    FROM purchase_orders po
    WHERE po.seller_organization_id = p_organization
      AND (
        po.buyer_person_id = p_person
        OR EXISTS (
          SELECT 1 FROM purchase_order_lines line
          WHERE line.order_id = po.id AND line.beneficiary_person_id = p_person
        )
      );

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'invoiceId', inv.id,
             'state', inv.state,
             'currency', inv.currency,
             'total', (
               SELECT COALESCE(sum(line.amount), 0)
               FROM invoice_lines line WHERE line.invoice_id = inv.id
             )::text,
             'paid', (
               SELECT COALESCE(sum(pay.amount), 0)
               FROM payments pay
               WHERE pay.invoice_id = inv.id AND pay.state = 'settled'
             )::text,
             'issuedAt', inv.issued_at
           ) ORDER BY inv.created_at DESC, inv.id), '[]'::jsonb)
      INTO invoices
    FROM invoices inv
    WHERE inv.issuer_id = p_organization AND inv.payer_person_id = p_person;
  END IF;

  IF record_reader THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'issuanceId', ci.id,
             'title', def.title,
             'issuedAt', ci.issued_at,
             'expiresAt', ci.expires_at,
             'revokedAt', ci.revoked_at,
             'verificationCode', ci.verification_code
           ) ORDER BY ci.issued_at DESC, ci.id), '[]'::jsonb)
      INTO credentials
    FROM credential_issuances ci
    JOIN credential_versions ver ON ver.id = ci.credential_version_id
    JOIN credential_definitions def ON def.id = ver.definition_id
    WHERE ci.person_id = p_person AND ci.issuer_id = p_organization;
  END IF;

  IF qualification_reader THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'qualificationId', pq.id,
             'kind', pq.kind,
             'title', pq.title,
             'issuer', pq.issuer,
             'identifier', pq.identifier,
             'validFrom', pq.valid_from,
             'validTo', pq.valid_to,
             'state', CASE
               WHEN pq.state = 'verified' AND pq.valid_to IS NOT NULL AND pq.valid_to <= now()
                 THEN 'expired'
               ELSE pq.state END,
             'expiringSoon', pq.state = 'verified' AND pq.valid_to IS NOT NULL
               AND pq.valid_to > now() AND pq.valid_to <= now() + interval '30 days',
             'verifiedAt', pq.verified_at,
             'verifiedByName', CASE WHEN verifier.id IS NULL THEN NULL
               ELSE verifier.given_name || ' ' || verifier.family_name END,
             'revokedAt', pq.revoked_at,
             'revocationReason', pq.revocation_reason
           ) ORDER BY pq.valid_to NULLS LAST, pq.created_at, pq.id), '[]'::jsonb)
      INTO qualifications
    FROM professional_qualifications pq
    LEFT JOIN persons verifier ON verifier.id = pq.verified_by
    WHERE pq.person_id = p_person AND pq.organization_id = p_organization;
  END IF;

  can_offboard := org_manager AND EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
  );
  can_record_qualifications := manages;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.search_directory_page(p_session uuid, p_digest text, p_organization uuid, p_query text, p_limit integer DEFAULT 50, p_after_rank integer DEFAULT NULL::integer, p_after_kind text DEFAULT NULL::text, p_after_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(kind text, id uuid, title text, relevance integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE q tsquery; v_query text; v_actor uuid;
BEGIN
 v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_directory(p_organization);
 v_query:=btrim(p_query);
 IF v_query IS NULL OR length(v_query) NOT BETWEEN 2 AND 80
    OR v_query ~ '[[:cntrl:]]' OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 101
    OR num_nonnulls(p_after_rank,p_after_kind,p_after_id) NOT IN (0,3)
    OR p_after_rank<0 OR p_after_kind NOT IN ('operation','site','tag','person','program','class') THEN
   RAISE EXCEPTION 'invalid directory search page' USING ERRCODE='22023';
 END IF;
 q:=plainto_tsquery('simple'::regconfig,v_query);
 IF numnode(q)=0 THEN RETURN; END IF;
 RETURN QUERY
 WITH visible AS (
   SELECT 'operation'::text AS resource_kind,o.id AS resource_id,o.name AS resource_title,
     ts_rank(to_tsvector('simple'::regconfig,o.name),q) AS rank
   FROM public.operations o
   JOIN public.entity_refs r ON r.operation_id=o.id AND r.kind='operation'
   WHERE o.operator_id=p_organization AND to_tsvector('simple'::regconfig,o.name) @@ q
     AND becomuna_auth.actor_reads_scope(r.id)
   UNION ALL
   SELECT 'site',s.id,s.name,ts_rank(to_tsvector('simple'::regconfig,s.name),q)
   FROM public.sites s
   JOIN public.entity_refs r ON r.site_id=s.id AND r.kind='site'
   WHERE s.owner_id=p_organization AND to_tsvector('simple'::regconfig,s.name) @@ q
     AND becomuna_auth.actor_reads_scope(r.id)
   UNION ALL
   SELECT 'tag',t.id,t.label,ts_rank(to_tsvector('simple'::regconfig,t.label),q)
   FROM public.tags t
   WHERE t.owner_id=p_organization AND to_tsvector('simple'::regconfig,t.label) @@ q
   UNION ALL
   SELECT 'person',p.id,p.given_name || ' ' || p.family_name,
     ts_rank(to_tsvector('simple'::regconfig,p.given_name || ' ' || p.family_name || ' ' || coalesce(p.preferred_name,'')),q)
   FROM public.persons p
   WHERE to_tsvector('simple'::regconfig,p.given_name || ' ' || p.family_name || ' ' || coalesce(p.preferred_name,'')) @@ q
     AND (EXISTS (SELECT 1 FROM public.role_assignments ra WHERE ra.person_id=p.id
       AND becomuna_auth.organization_of_ref(ra.scope_id)=p_organization
       AND becomuna_auth.actor_reads_scope(ra.scope_id) AND ra.revoked_at IS NULL
       AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now()))
       OR p.id IN (SELECT e.person_id FROM becomuna_auth.enrolled_learners(p_organization) e
         WHERE e.state='enrolled'))
   UNION ALL
   SELECT 'program',p.id,p.title,ts_rank(to_tsvector('simple'::regconfig,p.title),q)
   FROM public.programs p
   WHERE p.publisher_id=p_organization AND to_tsvector('simple'::regconfig,p.title) @@ q
     AND (EXISTS(SELECT 1 FROM public.operations o WHERE o.operator_id=p.publisher_id
       AND (becomuna_auth.has_role_permission(o.id,NULL,NULL,'read_catalog')
         OR becomuna_auth.has_role_permission(o.id,NULL,NULL,'write_catalog')))
       OR EXISTS(SELECT 1 FROM public.offerings off JOIN public.offering_versions ov ON ov.offering_id=off.id
         JOIN public.deployments d ON d.offering_version_id=ov.id JOIN public.enrollments e ON e.deployment_id=d.id
         WHERE off.program_id=p.id AND e.person_id=v_actor AND e.state IN ('pending','active','completed','withdrawn')))
   UNION ALL
   SELECT 'class',c.id,c.title,ts_rank(to_tsvector('simple'::regconfig,c.title),q)
   FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id
   JOIN public.operations o ON o.id=d.operation_id
   WHERE o.operator_id=p_organization AND to_tsvector('simple'::regconfig,c.title) @@ q
     AND (EXISTS(SELECT 1 FROM public.class_enrollments ce WHERE ce.class_id=c.id AND ce.person_id=v_actor)
       OR EXISTS(SELECT 1 FROM public.class_staff_assignments ca WHERE ca.class_id=c.id AND ca.person_id=v_actor
         AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now()))
       OR EXISTS(SELECT 1 FROM public.class_sessions cs JOIN public.session_staff ss ON ss.session_id=cs.id
         WHERE cs.class_id=c.id AND ss.person_id=v_actor))
 ), ranked AS (
   SELECT DISTINCT v.resource_kind,v.resource_id,v.resource_title,
     round(v.rank::numeric*1000000)::integer
       + CASE WHEN lower(v.resource_title)=lower(v_query) THEN 1000000 ELSE 0 END AS score
   FROM visible v
 )
 SELECT r.resource_kind,r.resource_id,r.resource_title,r.score
 FROM ranked r
 WHERE p_after_rank IS NULL OR r.score<p_after_rank
    OR (r.score=p_after_rank AND (r.resource_kind,r.resource_id)>(p_after_kind,p_after_id))
 ORDER BY r.score DESC,r.resource_kind,r.resource_id LIMIT p_limit;
END $$;

DROP FUNCTION becomuna_auth.organization_person_directory(uuid,integer,uuid,text,text,uuid,text);
CREATE FUNCTION becomuna_auth.organization_person_directory(p_organization uuid, p_limit integer, p_after uuid, p_role text DEFAULT NULL::text, p_name text DEFAULT NULL::text, p_site uuid DEFAULT NULL::uuid, p_state text DEFAULT NULL::text)
 RETURNS TABLE(person_id uuid, given_name text, family_name text, preferred_name text, roles jsonb, enrollment_state text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  after_family text;
  after_given text;
  search text := NULLIF(btrim(p_name), '');
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  IF p_state IS NOT NULL AND p_state NOT IN ('active', 'pending', 'former') THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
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
                ELSE 'scheduled' END AS state,
           ra.scope_id AS scope_ref,
           becomuna_auth.actor_covers(ra.scope_id, 'manage_organization') AS managed
    FROM role_assignments ra
    JOIN roles role_row ON role_row.id = ra.role_id
    JOIN entity_refs scope ON scope.id = ra.scope_id
    WHERE becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.actor_reads_scope(ra.scope_id)
  ), learners AS MATERIALIZED (
    SELECT enrolled.person_id, enrolled.operation_id, enrolled.state
    FROM becomuna_auth.enrolled_learners(p_organization) enrolled
  ), matched AS (
    SELECT person.id, person.given_name, person.family_name, person.preferred_name
    FROM persons person
    WHERE (EXISTS (
        SELECT 1 FROM visible v
        WHERE v.person_id = person.id
          AND (p_role IS NULL OR v.role_code = p_role)
          AND (p_state IS NULL OR v.state = p_state)
          AND (
            p_site IS NULL
            OR (v.scope_kind = 'site' AND v.scope_id = p_site)
            OR (v.scope_kind = 'operation' AND EXISTS (
              SELECT 1 FROM operation_sites link
              WHERE link.operation_id = v.scope_id AND link.site_id = p_site
                AND link.valid_to IS NULL
            ))
          )
      ) OR EXISTS (
        -- A former learner is listed only when asked for, and only if nothing
        -- else makes them part of the organization now.
        SELECT 1 FROM learners l
        WHERE l.person_id = person.id
          AND (p_role IS NULL OR p_role = 'learner')
          AND CASE WHEN p_state = 'former' THEN
                NOT EXISTS (SELECT 1 FROM learners other
                  WHERE other.person_id = person.id AND other.state = 'enrolled')
                AND NOT EXISTS (SELECT 1 FROM visible v WHERE v.person_id = person.id)
              ELSE l.state = 'enrolled' AND p_state IS DISTINCT FROM 'pending' END
          AND (p_site IS NULL OR EXISTS (
            SELECT 1 FROM operation_sites link
            WHERE link.operation_id = l.operation_id AND link.site_id = p_site
              AND link.valid_to IS NULL
          ))
      ))
      AND (
        search IS NULL
        OR person.given_name ILIKE search || '%'
        OR person.family_name ILIKE search || '%'
        OR COALESCE(person.preferred_name, '') ILIKE search || '%'
        OR EXISTS (
          SELECT 1 FROM person_operation_profiles pop
          JOIN operations op ON op.id = pop.operation_id
          WHERE pop.person_id = person.id AND op.operator_id = p_organization
            AND lower(pop.local_identifier) = lower(search)
            AND becomuna_auth.person_record_reads(pop.operation_id, NULL)
        )
        OR (position('@' IN search) > 0 AND EXISTS (
          SELECT 1 FROM person_contacts contact
          WHERE contact.person_id = person.id AND contact.kind = 'email'
            AND lower(contact.value) = lower(search)
            AND EXISTS (SELECT 1 FROM visible v WHERE v.person_id = person.id AND v.managed)
        ))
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
         ), '[]'::jsonb),
         -- 'enrolled' sorts before 'former', so one current enrollment wins.
         (SELECT min(l.state) FROM learners l WHERE l.person_id = matched.id)
  FROM matched
  ORDER BY lower(matched.family_name), lower(matched.given_name), matched.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.organization_person_directory(uuid,integer,uuid,text,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_person_directory(uuid,integer,uuid,text,text,uuid,text) TO becomuna_app;

DROP FUNCTION becomuna_auth.organization_people_view(uuid,integer,uuid,text,text,uuid,text,uuid,uuid,boolean);
CREATE FUNCTION becomuna_auth.organization_people_view(p_organization uuid, p_limit integer, p_after uuid, p_role text DEFAULT NULL::text, p_name text DEFAULT NULL::text, p_site uuid DEFAULT NULL::uuid, p_state text DEFAULT NULL::text, p_tag uuid DEFAULT NULL::uuid, p_list uuid DEFAULT NULL::uuid, p_favorites boolean DEFAULT false)
 RETURNS TABLE(person_id uuid, given_name text, family_name text, preferred_name text, roles jsonb, tags jsonb, favorite boolean, enrollment_state text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  reader uuid := becomuna_auth.actor();
  after_family text;
  after_given text;
  search text := NULLIF(btrim(p_name), '');
  only_favorites boolean := coalesce(p_favorites, false);
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  IF p_state IS NOT NULL AND p_state NOT IN ('active', 'pending', 'former') THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF p_tag IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM tags t WHERE t.id = p_tag AND t.owner_id = p_organization
      AND becomuna_auth.actor_sees_tag_audience(p_organization, t.audience)
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_list IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM person_lists l WHERE l.id = p_list AND l.organization_id = p_organization
      AND l.owner_person_id = reader AND l.archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'list unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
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
                ELSE 'scheduled' END AS state,
           becomuna_auth.actor_covers(ra.scope_id, 'manage_organization') AS managed
    FROM role_assignments ra
    JOIN roles role_row ON role_row.id = ra.role_id
    JOIN entity_refs scope ON scope.id = ra.scope_id
    WHERE becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.actor_reads_scope(ra.scope_id)
  ), learners AS MATERIALIZED (
    SELECT enrolled.person_id, enrolled.operation_id, enrolled.state
    FROM becomuna_auth.enrolled_learners(p_organization) enrolled
  ), matched AS (
    SELECT person.id, person.given_name, person.family_name, person.preferred_name
    FROM persons person
    WHERE (EXISTS (
        SELECT 1 FROM visible v
        WHERE v.person_id = person.id
          AND (p_role IS NULL OR v.role_code = p_role)
          AND (p_state IS NULL OR v.state = p_state)
          AND (
            p_site IS NULL
            OR (v.scope_kind = 'site' AND v.scope_id = p_site)
            OR (v.scope_kind = 'operation' AND EXISTS (
              SELECT 1 FROM operation_sites link
              WHERE link.operation_id = v.scope_id AND link.site_id = p_site
                AND link.valid_to IS NULL
            ))
          )
      ) OR EXISTS (
        -- A former learner is listed only when asked for, and only if nothing
        -- else makes them part of the organization now.
        SELECT 1 FROM learners l
        WHERE l.person_id = person.id
          AND (p_role IS NULL OR p_role = 'learner')
          AND CASE WHEN p_state = 'former' THEN
                NOT EXISTS (SELECT 1 FROM learners other
                  WHERE other.person_id = person.id AND other.state = 'enrolled')
                AND NOT EXISTS (SELECT 1 FROM visible v WHERE v.person_id = person.id)
              ELSE l.state = 'enrolled' AND p_state IS DISTINCT FROM 'pending' END
          AND (p_site IS NULL OR EXISTS (
            SELECT 1 FROM operation_sites link
            WHERE link.operation_id = l.operation_id AND link.site_id = p_site
              AND link.valid_to IS NULL
          ))
      ))
      AND (p_tag IS NULL OR EXISTS (
        SELECT 1 FROM person_tags pt WHERE pt.tag_id = p_tag AND pt.person_id = person.id))
      AND (p_list IS NULL OR EXISTS (
        SELECT 1 FROM person_list_members m WHERE m.list_id = p_list AND m.person_id = person.id))
      AND (NOT only_favorites OR EXISTS (
        SELECT 1 FROM person_favorites f
        WHERE f.organization_id = p_organization AND f.owner_person_id = reader
          AND f.person_id = person.id))
      AND (
        search IS NULL
        OR person.given_name ILIKE search || '%'
        OR person.family_name ILIKE search || '%'
        OR COALESCE(person.preferred_name, '') ILIKE search || '%'
        OR EXISTS (
          SELECT 1 FROM person_operation_profiles pop
          JOIN operations op ON op.id = pop.operation_id
          WHERE pop.person_id = person.id AND op.operator_id = p_organization
            AND lower(pop.local_identifier) = lower(search)
            AND becomuna_auth.person_record_reads(pop.operation_id, NULL)
        )
        OR (position('@' IN search) > 0 AND EXISTS (
          SELECT 1 FROM person_contacts contact
          WHERE contact.person_id = person.id AND contact.kind = 'email'
            AND lower(contact.value) = lower(search)
            AND EXISTS (SELECT 1 FROM visible v WHERE v.person_id = person.id AND v.managed)
        ))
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
         ), '[]'::jsonb),
         becomuna_auth.person_visible_tags(p_organization, matched.id),
         EXISTS (
           SELECT 1 FROM person_favorites f
           WHERE f.organization_id = p_organization AND f.owner_person_id = reader
             AND f.person_id = matched.id
         ),
         -- 'enrolled' sorts before 'former', so one current enrollment wins.
         (SELECT min(l.state) FROM learners l WHERE l.person_id = matched.id)
  FROM matched
  ORDER BY lower(matched.family_name), lower(matched.given_name), matched.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.organization_people_view(uuid,integer,uuid,text,text,uuid,text,uuid,uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_people_view(uuid,integer,uuid,text,text,uuid,text,uuid,uuid,boolean) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.organization_people_facets(p_organization uuid)
 RETURNS TABLE(facet text, key text, person_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  reader uuid := becomuna_auth.actor();
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  WITH visible AS (
    SELECT ra.person_id, role_row.code AS role_code,
           CASE WHEN ra.valid_from = 'infinity'::timestamptz THEN 'pending'
                WHEN ra.valid_from <= now() THEN 'active'
                ELSE 'scheduled' END AS state
    FROM role_assignments ra
    JOIN roles role_row ON role_row.id = ra.role_id
    WHERE becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.actor_reads_scope(ra.scope_id)
  ), learners AS MATERIALIZED (
    SELECT enrolled.person_id, min(enrolled.state) AS state
    FROM becomuna_auth.enrolled_learners(p_organization) enrolled
    GROUP BY enrolled.person_id
  ), affiliated AS (
    SELECT v.person_id, v.role_code, v.state FROM visible v
    UNION ALL
    SELECT l.person_id, 'learner', 'active' FROM learners l WHERE l.state = 'enrolled'
    UNION ALL
    SELECT l.person_id, NULL, 'former' FROM learners l
    WHERE l.state = 'former'
      AND NOT EXISTS (SELECT 1 FROM visible v WHERE v.person_id = l.person_id)
  )
  SELECT 'all'::text, 'all'::text, count(DISTINCT v.person_id) FROM affiliated v
  WHERE v.state <> 'former'
  UNION ALL
  SELECT 'state', s.state, count(DISTINCT v.person_id)
  FROM (VALUES ('active'), ('pending'), ('former')) s(state)
  LEFT JOIN affiliated v ON v.state = s.state
  GROUP BY s.state
  UNION ALL
  SELECT 'role', v.role_code, count(DISTINCT v.person_id) FROM affiliated v
  WHERE v.role_code IS NOT NULL GROUP BY v.role_code
  UNION ALL
  SELECT 'favorites', 'favorites', count(*) FROM person_favorites f
  WHERE f.organization_id = p_organization AND f.owner_person_id = reader
    AND EXISTS (SELECT 1 FROM affiliated v WHERE v.person_id = f.person_id AND v.state <> 'former');
END $$;
