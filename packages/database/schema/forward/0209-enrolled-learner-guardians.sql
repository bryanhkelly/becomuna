-- 0209: a guardian can be added for a learner who is enrolled without a role.
--
-- Product owner, December 27: administrators, and the leaders of a site that
-- runs the learner's program, may add the guardian. Until now the learner had
-- to hold a role the actor manages, and most enrolled children hold none.
--
-- Only a current enrollment counts. Registrars, who write enrollment without
-- managing the organization, still cannot. The learner's record says whether
-- the reader may, by the same check the command makes.

-- The rule the command has had: a current or invited role the actor manages.
CREATE FUNCTION becomuna_auth.actor_manages_role_of(p_organization uuid, p_person uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND (ra.valid_from <= now() OR ra.valid_from = 'infinity'::timestamptz)
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  )
$$;

CREATE FUNCTION becomuna_auth.actor_adds_guardian(p_organization uuid, p_learner uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT becomuna_auth.actor_manages_role_of(p_organization, p_learner) OR EXISTS (
    SELECT 1
    FROM enrollments enrollment
    JOIN deployments deployment ON deployment.id = enrollment.deployment_id
    JOIN operations operation ON operation.id = deployment.operation_id
    WHERE enrollment.person_id = p_learner
      AND operation.operator_id = p_organization
      AND enrollment.state IN ('pending', 'active')
      AND (enrollment.ends_at IS NULL OR enrollment.ends_at > now())
      AND becomuna_auth.actor_leads_operation_site(operation.id)
  )
$$;

-- Who the actor may name as a guardian: the people they already see here, and,
-- for the operations they lead, the guardians of the operation and of its
-- current learners. A guardian's role is never held at a site, so without this
-- a site leader could name nobody. It is not a search of other people.
CREATE FUNCTION becomuna_auth.guardian_choices(p_organization uuid)
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH led AS MATERIALIZED (
    SELECT operation.id FROM operations operation
    WHERE operation.operator_id = p_organization
      AND becomuna_auth.actor_leads_operation_site(operation.id)
  )
  SELECT ra.person_id
  FROM role_assignments ra
  JOIN roles role_row ON role_row.id = ra.role_id
  JOIN entity_refs scope ON scope.id = ra.scope_id
  WHERE ra.revoked_at IS NULL
    AND (ra.valid_to IS NULL OR ra.valid_to > now())
    AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
    AND ((role_row.code = 'guardian' AND scope.operation_id IN (SELECT led.id FROM led))
      OR becomuna_auth.actor_reads_scope(ra.scope_id))
  UNION
  SELECT learner.person_id FROM becomuna_auth.enrolled_learners(p_organization) learner
  UNION
  SELECT authority.guardian_id
  FROM led
  JOIN deployments deployment ON deployment.operation_id = led.id
  JOIN enrollments enrollment ON enrollment.deployment_id = deployment.id
    AND enrollment.state IN ('pending', 'active')
    AND (enrollment.ends_at IS NULL OR enrollment.ends_at > now())
  JOIN guardian_authorities authority ON authority.dependent_id = enrollment.person_id
    AND authority.revoked_at IS NULL
    AND authority.valid_from <= now()
    AND (authority.valid_to IS NULL OR authority.valid_to > now())
$$;

-- The same people by name, for choosing one.
CREATE FUNCTION becomuna_auth.list_guardian_choices(p_organization uuid, p_limit integer, p_after uuid)
RETURNS TABLE (person_id uuid, given_name text, family_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT person.id, person.given_name, person.family_name
  FROM persons person
  WHERE person.status = 'active'
    AND person.id IN (SELECT becomuna_auth.guardian_choices(p_organization))
    AND (p_after IS NULL OR person.id > p_after)
  ORDER BY person.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.actor_manages_role_of(uuid,uuid),
  becomuna_auth.actor_adds_guardian(uuid,uuid),
  becomuna_auth.guardian_choices(uuid),
  becomuna_auth.list_guardian_choices(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_guardian_choices(uuid,integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.establish_guardian_authority(p_session uuid, p_digest text, p_authority uuid, p_organization uuid, p_guardian uuid, p_dependent uuid, p_scope jsonb)
 RETURNS TABLE(authority_id uuid, guardian_id uuid, dependent_id uuid, scope jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  actor_id uuid;
  existing guardian_authorities%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_authority IS NULL OR p_scope IS NULL OR p_guardian IS NULL OR p_dependent IS NULL
     OR p_guardian = p_dependent THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF jsonb_typeof(p_scope) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'invalid guardian permission scope' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_each(p_scope) AS permission(key, value)
    WHERE permission.key NOT IN (
      'attendance', 'conference', 'custody', 'enrollment', 'gradebook',
      'health', 'instruction', 'learning', 'purchase', 'support', 'academic_records', 'credentials'
    ) OR jsonb_typeof(permission.value) IS DISTINCT FROM 'boolean'
  ) THEN
    RAISE EXCEPTION 'invalid guardian permission scope' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM persons WHERE id = p_guardian AND status = 'active')
     OR NOT EXISTS (SELECT 1 FROM persons WHERE id = p_dependent AND status = 'active') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT becomuna_auth.actor_adds_guardian(p_organization, p_dependent) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- Leading where the learner is enrolled reaches no one outside the
  -- organization: the guardian must be one of the people offered.
  IF NOT becomuna_auth.actor_manages_role_of(p_organization, p_dependent)
     AND p_guardian NOT IN (SELECT becomuna_auth.guardian_choices(p_organization)) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- Serialize identical authority IDs before checking the replay payload.
  PERFORM pg_advisory_xact_lock(hashtextextended('guardian-authority:' || p_authority::text, 0));
  SELECT * INTO existing FROM guardian_authorities WHERE id = p_authority;
  IF FOUND THEN
    IF existing.guardian_id IS DISTINCT FROM p_guardian
       OR existing.dependent_id IS DISTINCT FROM p_dependent
       OR existing.scope IS DISTINCT FROM p_scope THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO guardian_authorities (
      id, guardian_id, dependent_id, scope, verified_by, valid_from
    ) VALUES (
      p_authority, p_guardian, p_dependent, p_scope, actor_id, clock_timestamp()
    );
  END IF;
  authority_id := p_authority;
  guardian_id := p_guardian;
  dependent_id := p_dependent;
  scope := p_scope;
  RETURN NEXT;
END $function$;

DROP FUNCTION becomuna_auth.organization_person_details(uuid,uuid);
CREATE FUNCTION becomuna_auth.organization_person_details(p_organization uuid, p_person uuid)
 RETURNS TABLE(adult boolean, teaching_load jsonb, class_age jsonb, collectors jsonb, custody_hold boolean, communication jsonb, audit jsonb, admissions jsonb, purchases jsonb, invoices jsonb, credentials jsonb, qualifications jsonb, can_offboard boolean, can_record_qualifications boolean, can_add_guardian boolean)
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
  can_add_guardian := becomuna_auth.actor_adds_guardian(p_organization, p_person);
  RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.organization_person_details(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_person_details(uuid,uuid) TO becomuna_app;
