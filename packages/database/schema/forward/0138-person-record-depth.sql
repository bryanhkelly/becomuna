-- Person record depth and lifecycle (WS-PEOPLE-LIFECYCLE-360).
--
-- 0124 gave each organization one person record. This migration fills it in:
--
-- * organization_person_schedule: the institutional calendar a person is
--   part of (classes taught or attended, supervision duty and conferences)
--   in scopes the actor reads. Personal calendars and community events are
--   never included.
-- * organization_person_details: teaching load, class age designations,
--   verified release collectors and custody holds, communication
--   preferences, the audit trail, admissions, purchases, invoices,
--   credentials and professional qualifications. Each section is returned
--   only to actors with the matching authority and is null otherwise, so the
--   caller can tell "not permitted" from "none".
-- * set_role_assignment_end and offboard_organization_person: lifecycle
--   commands that end a role on a date, or end a person's staffing,
--   placements and roles in one audited step.
-- * professional_qualifications gains the recording organization, a title,
--   identifier, verification and revocation, with record, verify and revoke
--   commands and an organization-wide expiry read.
-- * organization_person_directory gains site and state filters, and search
--   by email address (for managers) and local identifier.
--
-- Contact details, custody, finance and audit history are never returned to
-- an actor who only reads the directory.

ALTER TABLE public.professional_qualifications
  ADD COLUMN IF NOT EXISTS organization_id uuid,
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS identifier text,
  ADD COLUMN IF NOT EXISTS recorded_by uuid,
  ADD COLUMN IF NOT EXISTS verified_by uuid,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS revocation_reason text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.professional_qualifications'::regclass
      AND conname = 'professional_qualifications_title_length'
  ) THEN
    ALTER TABLE public.professional_qualifications
      ADD CONSTRAINT professional_qualifications_title_length
        CHECK (title IS NULL OR char_length(title) BETWEEN 1 AND 200);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.professional_qualifications'::regclass
      AND conname = 'professional_qualifications_verification'
  ) THEN
    ALTER TABLE public.professional_qualifications
      ADD CONSTRAINT professional_qualifications_verification CHECK (
        (state <> 'verified' OR organization_id IS NULL
          OR (verified_by IS NOT NULL AND verified_at IS NOT NULL))
        AND (state <> 'revoked' OR organization_id IS NULL OR revoked_at IS NOT NULL)
      );
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.professional_qualifications'::regclass
      AND conname = 'professional_qualifications_organization_id_fkey'
  ) THEN
    ALTER TABLE public.professional_qualifications
      ADD CONSTRAINT professional_qualifications_organization_id_fkey
        FOREIGN KEY (organization_id) REFERENCES public.organizations (id);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.professional_qualifications'::regclass
      AND conname = 'professional_qualifications_recorded_by_fkey'
  ) THEN
    ALTER TABLE public.professional_qualifications
      ADD CONSTRAINT professional_qualifications_recorded_by_fkey
        FOREIGN KEY (recorded_by) REFERENCES public.persons (id);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.professional_qualifications'::regclass
      AND conname = 'professional_qualifications_verified_by_fkey'
  ) THEN
    ALTER TABLE public.professional_qualifications
      ADD CONSTRAINT professional_qualifications_verified_by_fkey
        FOREIGN KEY (verified_by) REFERENCES public.persons (id);
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS ix_audit_events_object_id ON public.audit_events (object_id);

-- Internal: the 0124 record gate. Raises (concealed as not found) unless the
-- actor reads the directory and the person holds a role the actor can read in
-- the organization. Returns whether the actor manages a scope of one of the
-- person's roles there.
CREATE OR REPLACE FUNCTION becomuna_auth.person_record_access(
  p_organization uuid,
  p_person uuid
) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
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
  RETURN EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  );
END $$;

-- Internal: the organization's own scope reference.
CREATE OR REPLACE FUNCTION becomuna_auth.organization_scope_ref(p_organization uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT ref.id FROM entity_refs ref
  WHERE ref.kind = 'organization' AND ref.organization_id = p_organization
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.organization_person_schedule(
  p_organization uuid,
  p_person uuid,
  p_start timestamptz,
  p_end timestamptz
) RETURNS TABLE (
  event_id uuid,
  source_kind text,
  source_id uuid,
  class_id uuid,
  title text,
  event_state text,
  operation_id uuid,
  starts_at timestamptz,
  ends_at timestamptz,
  timezone text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.person_record_access(p_organization, p_person);
  IF p_start IS NULL OR p_end IS NULL OR p_end <= p_start
     OR p_end - p_start > interval '93 days' THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  RETURN QUERY
  WITH events AS (
    SELECT e.id, e.title, e.state, e.starts_at, e.ends_at, e.kind,
           c.timezone AS tz, op.id AS op_id
    FROM calendar_events e
    JOIN calendars c ON c.id = e.calendar_id
    JOIN operations op ON op.id = c.operation_id
    WHERE c.owner_person_id IS NULL
      AND op.operator_id = p_organization
      AND e.starts_at < p_end AND e.ends_at > p_start
  ), found AS (
    SELECT ev.id, 'teaching'::text AS kind, s.class_id AS src, s.class_id AS cls,
           ev.title, ev.state, ev.op_id, ev.starts_at, ev.ends_at, ev.tz
    FROM events ev
    JOIN class_sessions s ON s.event_id = ev.id
    WHERE EXISTS (
        SELECT 1 FROM class_staff_assignments a
        WHERE a.class_id = s.class_id AND a.person_id = p_person
          AND a.valid_from <= ev.starts_at
          AND (a.valid_to IS NULL OR a.valid_to > ev.starts_at)
      )
      AND becomuna_auth.person_record_reads(ev.op_id, s.class_id)
    UNION
    SELECT ev.id, 'learning', s.class_id, s.class_id,
           ev.title, ev.state, ev.op_id, ev.starts_at, ev.ends_at, ev.tz
    FROM events ev
    JOIN class_sessions s ON s.event_id = ev.id
    WHERE EXISTS (
        SELECT 1 FROM class_enrollments ce
        WHERE ce.class_id = s.class_id AND ce.person_id = p_person
          AND ce.starts_at <= ev.starts_at
          AND (ce.ends_at IS NULL OR ce.ends_at > ev.starts_at)
          AND ce.state IN ('active', 'pending', 'completed', 'withdrawn', 'transferred')
      )
      AND becomuna_auth.person_record_reads(ev.op_id, s.class_id)
    UNION
    SELECT ev.id, 'supervision', b.id, NULL::uuid,
           ev.title, ev.state, ev.op_id, ev.starts_at, ev.ends_at, ev.tz
    FROM events ev
    JOIN supervision_blocks b ON b.event_id = ev.id
    WHERE EXISTS (
        SELECT 1 FROM supervision_staff st
        WHERE st.block_id = b.id AND st.person_id = p_person AND st.released_at IS NULL
      )
      AND becomuna_auth.person_record_reads(ev.op_id, NULL)
    UNION
    SELECT ev.id, 'conference', sr.id, NULL::uuid,
           ev.title, ev.state, ev.op_id, ev.starts_at, ev.ends_at, ev.tz
    FROM events ev
    JOIN conference_slots cs ON cs.event_id = ev.id
    JOIN conference_series sr ON sr.id = cs.series_id
    WHERE (
        sr.organizer_id = p_person
        OR EXISTS (
          SELECT 1 FROM conference_bookings bk
          WHERE bk.slot_id = cs.id AND bk.state IN ('booked', 'completed', 'no_show')
            AND (bk.booker_id = p_person OR bk.learner_id = p_person)
        )
      )
      AND becomuna_auth.person_record_reads(ev.op_id, NULL)
  )
  SELECT found.id, found.kind, found.src, found.cls, found.title, found.state,
         found.op_id, found.starts_at, found.ends_at, found.tz
  FROM found
  ORDER BY found.starts_at, found.id
  LIMIT 200;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.organization_person_details(
  p_organization uuid,
  p_person uuid
) RETURNS TABLE (
  adult boolean,
  teaching_load jsonb,
  class_age jsonb,
  collectors jsonb,
  custody_hold boolean,
  communication jsonb,
  audit jsonb,
  admissions jsonb,
  purchases jsonb,
  invoices jsonb,
  credentials jsonb,
  qualifications jsonb,
  can_offboard boolean,
  can_record_qualifications boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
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

  can_offboard := org_manager;
  can_record_qualifications := manages;
  RETURN NEXT;
END $$;

-- Set or clear the end of one role assignment.
CREATE OR REPLACE FUNCTION becomuna_auth.set_role_assignment_end(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_assignment uuid,
  p_valid_to timestamptz
) RETURNS TABLE (assignment_id uuid, valid_to timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing role_assignments%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO existing FROM role_assignments WHERE id = p_assignment FOR UPDATE;
  IF NOT FOUND
     OR becomuna_auth.organization_of_ref(existing.scope_id) IS DISTINCT FROM p_organization
     OR NOT becomuna_auth.actor_covers(existing.scope_id, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF existing.revoked_at IS NOT NULL
     OR existing.valid_from = 'infinity'::timestamptz
     OR (p_valid_to IS NOT NULL AND (
       NOT isfinite(p_valid_to) OR p_valid_to <= existing.valid_from OR p_valid_to < now()
     )) THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF existing.valid_to IS DISTINCT FROM p_valid_to THEN
    UPDATE role_assignments SET valid_to = p_valid_to WHERE id = existing.id;
    INSERT INTO audit_events(
      id, actor_id, scope_id, action, object_type, object_id, occurred_at, details, auth_session_id
    ) VALUES (
      gen_random_uuid(), actor_id, existing.scope_id, 'role_assignment_end_set',
      'role_assignment', existing.id, clock_timestamp(),
      jsonb_build_object('personId', existing.person_id,
                         'previousValidTo', existing.valid_to, 'validTo', p_valid_to),
      p_session
    );
  END IF;
  assignment_id := existing.id;
  valid_to := p_valid_to;
  RETURN NEXT;
END $$;

-- End a person's class staffing, operation placements and roles in one
-- organization, with a recorded reason. Refuses while supervision duty or
-- room coverage still depends on the person, or staffing starts later.
CREATE OR REPLACE FUNCTION becomuna_auth.offboard_organization_person(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_person uuid,
  p_reason text
) RETURNS TABLE (
  person_id uuid,
  ended_class_staffing integer,
  ended_placements integer,
  revoked_roles integer
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  org_ref uuid;
  reason text := btrim(p_reason);
  at_time timestamptz := clock_timestamp();
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  org_ref := becomuna_auth.organization_scope_ref(p_organization);
  IF org_ref IS NULL OR NOT becomuna_auth.actor_covers(org_ref, 'manage_organization')
     OR NOT EXISTS (
       SELECT 1 FROM role_assignments ra
       WHERE ra.person_id = p_person
         AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
     ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_person = actor_id OR reason IS NULL OR reason = '' OR char_length(reason) > 500 THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM supervision_staff ss
    JOIN supervision_blocks b ON b.id = ss.block_id
    JOIN calendar_events e ON e.id = b.event_id
    JOIN operations op ON op.id = b.operation_id
    WHERE ss.person_id = p_person AND ss.released_at IS NULL
      AND op.operator_id = p_organization
      AND e.state = 'scheduled' AND e.ends_at > at_time
  ) OR EXISTS (
    SELECT 1 FROM room_coverage_rules r
    JOIN staff_assignments sa ON sa.id IN (r.primary_staff_id, r.backup_staff_id)
    JOIN operations op ON op.id = sa.operation_id
    WHERE sa.person_id = p_person AND op.operator_id = p_organization
      AND (r.valid_to IS NULL OR r.valid_to > at_time)
  ) OR EXISTS (
    SELECT 1 FROM class_staff_assignments ca
    JOIN classes c ON c.id = ca.class_id
    JOIN deployments d ON d.id = c.deployment_id
    JOIN operations op ON op.id = d.operation_id
    WHERE ca.person_id = p_person AND op.operator_id = p_organization
      AND ca.valid_from > at_time
  ) OR EXISTS (
    SELECT 1 FROM staff_assignments sa
    JOIN operations op ON op.id = sa.operation_id
    WHERE sa.person_id = p_person AND op.operator_id = p_organization
      AND sa.valid_from > at_time
  ) THEN
    RAISE EXCEPTION 'staff coverage must be resolved before offboarding'
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE class_staff_assignments ca SET valid_to = at_time
  FROM classes c, deployments d, operations op
  WHERE c.id = ca.class_id AND d.id = c.deployment_id AND op.id = d.operation_id
    AND ca.person_id = p_person AND op.operator_id = p_organization
    AND ca.valid_from <= at_time AND (ca.valid_to IS NULL OR ca.valid_to > at_time);
  GET DIAGNOSTICS ended_class_staffing = ROW_COUNT;

  UPDATE staff_assignments sa SET valid_to = at_time
  FROM operations op
  WHERE op.id = sa.operation_id AND sa.person_id = p_person
    AND op.operator_id = p_organization
    AND sa.valid_from <= at_time AND (sa.valid_to IS NULL OR sa.valid_to > at_time);
  GET DIAGNOSTICS ended_placements = ROW_COUNT;

  UPDATE role_assignments ra SET revoked_at = at_time
  WHERE ra.person_id = p_person AND ra.revoked_at IS NULL
    AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization;
  GET DIAGNOSTICS revoked_roles = ROW_COUNT;

  INSERT INTO audit_events(
    id, actor_id, scope_id, action, object_type, object_id, occurred_at, details, auth_session_id
  ) VALUES (
    gen_random_uuid(), actor_id, org_ref, 'person_offboarded', 'person', p_person, at_time,
    jsonb_build_object('reason', reason, 'endedClassStaffing', ended_class_staffing,
                       'endedPlacements', ended_placements, 'revokedRoles', revoked_roles),
    p_session
  );
  person_id := p_person;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.record_professional_qualification(
  p_session uuid,
  p_digest text,
  p_qualification uuid,
  p_organization uuid,
  p_person uuid,
  p_kind text,
  p_title text,
  p_issuer text,
  p_identifier text,
  p_valid_from timestamptz,
  p_valid_to timestamptz,
  p_verified boolean
) RETURNS TABLE (qualification_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing professional_qualifications%ROWTYPE;
  cleaned_title text := btrim(p_title);
  cleaned_issuer text := btrim(p_issuer);
  cleaned_identifier text := NULLIF(btrim(p_identifier), '');
  new_state text := CASE WHEN p_verified THEN 'verified' ELSE 'pending' END;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_qualification IS NULL OR p_valid_from IS NULL
     OR cleaned_title IS NULL OR cleaned_title = '' OR char_length(cleaned_title) > 200
     OR cleaned_issuer IS NULL OR cleaned_issuer = '' OR char_length(cleaned_issuer) > 200
     OR char_length(cleaned_identifier) > 120
     OR p_kind NOT IN ('license', 'certification', 'degree', 'clearance', 'training', 'other')
     OR (p_valid_to IS NOT NULL AND p_valid_to <= p_valid_from) THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM professional_qualifications WHERE id = p_qualification;
  IF FOUND THEN
    IF existing.person_id IS DISTINCT FROM p_person
       OR existing.organization_id IS DISTINCT FROM p_organization
       OR existing.kind IS DISTINCT FROM p_kind
       OR existing.title IS DISTINCT FROM cleaned_title
       OR existing.issuer IS DISTINCT FROM cleaned_issuer
       OR existing.identifier IS DISTINCT FROM cleaned_identifier
       OR existing.valid_from IS DISTINCT FROM p_valid_from
       OR existing.valid_to IS DISTINCT FROM p_valid_to THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    qualification_id := existing.id;
    state := existing.state;
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO professional_qualifications(
    id, person_id, organization_id, kind, title, issuer, identifier,
    valid_from, valid_to, state, recorded_by, verified_by, verified_at
  ) VALUES (
    p_qualification, p_person, p_organization, p_kind, cleaned_title, cleaned_issuer,
    cleaned_identifier, p_valid_from, p_valid_to, new_state, actor_id,
    CASE WHEN p_verified THEN actor_id END,
    CASE WHEN p_verified THEN clock_timestamp() END
  );
  INSERT INTO audit_events(
    id, actor_id, scope_id, action, object_type, object_id, occurred_at, details, auth_session_id
  ) VALUES (
    gen_random_uuid(), actor_id, becomuna_auth.organization_scope_ref(p_organization),
    'professional_qualification_recorded', 'professional_qualification', p_qualification,
    clock_timestamp(),
    jsonb_build_object('personId', p_person, 'kind', p_kind, 'state', new_state),
    p_session
  );
  qualification_id := p_qualification;
  state := new_state;
  RETURN NEXT;
END $$;

-- Verify a pending qualification, or revoke one with a reason.
CREATE OR REPLACE FUNCTION becomuna_auth.decide_professional_qualification(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_qualification uuid,
  p_decision text,
  p_reason text
) RETURNS TABLE (qualification_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing professional_qualifications%ROWTYPE;
  cleaned_reason text := NULLIF(btrim(p_reason), '');
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO existing FROM professional_qualifications
  WHERE id = p_qualification AND organization_id = p_organization FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = existing.person_id
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_decision = 'verify' THEN
    IF existing.state = 'verified' THEN
      qualification_id := existing.id; state := existing.state; RETURN NEXT; RETURN;
    END IF;
    IF existing.state <> 'pending' THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE professional_qualifications
       SET state = 'verified', verified_by = actor_id, verified_at = clock_timestamp()
     WHERE id = existing.id;
    state := 'verified';
  ELSIF p_decision = 'revoke' THEN
    IF existing.state = 'revoked' THEN
      qualification_id := existing.id; state := existing.state; RETURN NEXT; RETURN;
    END IF;
    IF cleaned_reason IS NULL OR char_length(cleaned_reason) > 500 THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE professional_qualifications
       SET state = 'revoked', revoked_at = clock_timestamp(), revocation_reason = cleaned_reason
     WHERE id = existing.id;
    state := 'revoked';
  ELSE
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO audit_events(
    id, actor_id, scope_id, action, object_type, object_id, occurred_at, details, auth_session_id
  ) VALUES (
    gen_random_uuid(), actor_id, becomuna_auth.organization_scope_ref(p_organization),
    'professional_qualification_' || CASE WHEN p_decision = 'verify' THEN 'verified' ELSE 'revoked' END,
    'professional_qualification', existing.id, clock_timestamp(),
    jsonb_strip_nulls(jsonb_build_object('personId', existing.person_id, 'reason', cleaned_reason)),
    p_session
  );
  qualification_id := existing.id;
  RETURN NEXT;
END $$;

-- Verified qualifications that expire within the window, or have expired,
-- for people the actor manages in the organization.
CREATE OR REPLACE FUNCTION becomuna_auth.organization_expiring_qualifications(
  p_organization uuid,
  p_within_days integer
) RETURNS TABLE (
  qualification_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  kind text,
  title text,
  valid_to timestamptz,
  expired boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  IF p_within_days IS NULL OR p_within_days < 1 OR p_within_days > 365 THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  RETURN QUERY
  SELECT pq.id, person.id, person.given_name, person.family_name, pq.kind, pq.title,
         pq.valid_to, pq.valid_to <= now()
  FROM professional_qualifications pq
  JOIN persons person ON person.id = pq.person_id
  WHERE pq.organization_id = p_organization
    AND pq.state = 'verified'
    AND pq.valid_to IS NOT NULL
    AND pq.valid_to <= now() + make_interval(days => p_within_days)
    AND EXISTS (
      SELECT 1 FROM role_assignments ra
      WHERE ra.person_id = pq.person_id AND ra.revoked_at IS NULL
        AND (ra.valid_to IS NULL OR ra.valid_to > now())
        AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
        AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
    )
  ORDER BY pq.valid_to, person.family_name, person.given_name, pq.id
  LIMIT 100;
END $$;

-- The 0124 directory with site and state filters and wider search.
DROP FUNCTION becomuna_auth.organization_person_directory(uuid, integer, uuid, text, text);

CREATE FUNCTION becomuna_auth.organization_person_directory(
  p_organization uuid,
  p_limit integer,
  p_after uuid,
  p_role text DEFAULT NULL,
  p_name text DEFAULT NULL,
  p_site uuid DEFAULT NULL,
  p_state text DEFAULT NULL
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
  IF p_state IS NOT NULL AND p_state NOT IN ('active', 'pending') THEN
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
  ), matched AS (
    SELECT person.id, person.given_name, person.family_name, person.preferred_name
    FROM persons person
    WHERE EXISTS (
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
      )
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
         ), '[]'::jsonb)
  FROM matched
  ORDER BY lower(matched.family_name), lower(matched.given_name), matched.id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.person_record_access(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_scope_ref(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_person_schedule(uuid, uuid, timestamptz, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_person_details(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_role_assignment_end(uuid, text, uuid, uuid, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.offboard_organization_person(uuid, text, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.record_professional_qualification(uuid, text, uuid, uuid, uuid, text, text, text, text, timestamptz, timestamptz, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.decide_professional_qualification(uuid, text, uuid, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_expiring_qualifications(uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_person_directory(uuid, integer, uuid, text, text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_person_schedule(uuid, uuid, timestamptz, timestamptz) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_person_details(uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_role_assignment_end(uuid, text, uuid, uuid, timestamptz) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.offboard_organization_person(uuid, text, uuid, uuid, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_professional_qualification(uuid, text, uuid, uuid, uuid, text, text, text, text, timestamptz, timestamptz, boolean) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.decide_professional_qualification(uuid, text, uuid, uuid, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_expiring_qualifications(uuid, integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_person_directory(uuid, integer, uuid, text, text, uuid, text) TO becomuna_app;
