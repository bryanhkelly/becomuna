-- 0293-institution-day-checks: ages, review dates and weeks follow the
-- institution's day instead of the server's.
-- 1. A person turns 18 for a program once their birthday has begun at every
--    current site of it. The server's day is UTC, so at a school west of it a
--    birthday used to count some hours early, and east of it late.
-- 2. Where no institution is known (sign-up and birth dates people declare
--    themselves), a birthday counts once it has begun everywhere on earth.
-- 3. A review cannot be dated after today at the program or organization.
-- 4. A program's weekly enrollments count the organization's weeks. weekStart
--    stays the Monday at midnight UTC, so it reads as that date.
-- Functions only, with unchanged signatures. No stored row is rewritten.

-- The day that has begun at every current site: the reverse of
-- operation_latest_date.
CREATE FUNCTION becomuna_auth.operation_earliest_date(p_operation uuid)
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT least(becomuna_auth.operation_local_date(p_operation,now()),
    (SELECT min((now() AT TIME ZONE s.timezone)::date)
     FROM operation_sites os JOIN sites s ON s.id=os.site_id
     WHERE os.operation_id=p_operation AND s.kind='physical'
       AND os.valid_from<=now() AND (os.valid_to IS NULL OR os.valid_to>now())))
$$;
CREATE FUNCTION becomuna_auth.organization_local_date(p_organization uuid)
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT (now() AT TIME ZONE coalesce((SELECT o.settings_timezone FROM organizations o
    WHERE o.id=p_organization),'UTC'))::date
$$;
-- The day in the last place on earth to begin it, twelve hours behind UTC.
CREATE FUNCTION becomuna_auth.last_place_date()
RETURNS date LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT (now() AT TIME ZONE INTERVAL '-12:00')::date
$$;
REVOKE ALL ON FUNCTION becomuna_auth.operation_earliest_date(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_local_date(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.last_place_date() FROM PUBLIC;

-- Adults and minors of a program
CREATE OR REPLACE FUNCTION becomuna_auth.study_group_participation_allowed(p_group uuid,p_enrollment uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS (
  SELECT 1 FROM study_groups g JOIN class_enrollments ce ON ce.class_id=g.class_id
  JOIN classes c ON c.id=g.class_id JOIN deployments d ON d.id=c.deployment_id
  JOIN operations op ON op.id=d.operation_id
  WHERE g.id=p_group AND ce.id=p_enrollment AND (
   EXISTS(SELECT 1 FROM person_operation_profiles pp
    WHERE pp.person_id=ce.person_id AND pp.operation_id=ce.operation_id
    AND pp.birth_date<=becomuna_auth.operation_earliest_date(pp.operation_id)-interval '18 years')
   OR EXISTS(
    SELECT 1 FROM consent_scopes cs JOIN entity_refs er ON er.id=cs.scope_id
    JOIN consents decision ON decision.consent_scope_id=cs.id
    JOIN guardian_authorities ga ON ga.guardian_id=decision.actor_id AND ga.dependent_id=decision.subject_id
    WHERE cs.id=g.guardian_consent_scope_id AND er.kind='class' AND er.class_id=g.class_id
     AND cs.controller_id=op.operator_id AND (cs.recipient_id IS NULL OR cs.recipient_id=op.operator_id)
     AND cs.purpose='study_group_participation' AND decision.purpose=cs.purpose
     AND decision.policy_revision=cs.policy_version AND decision.subject_id=ce.person_id
     AND decision.is_current AND decision.decision='granted' AND decision.recorded_at<=now()
     AND (decision.expires_at IS NULL OR decision.expires_at>now())
     AND ga.scope @> '{"instruction":true}'::jsonb AND ga.valid_from<=now()
     AND (ga.valid_to IS NULL OR ga.valid_to>now()) AND ga.revoked_at IS NULL
   )
  )
 )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.study_group_adult(p_person uuid,p_operation uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM public.person_operation_profiles pp
    WHERE pp.person_id=p_person AND pp.operation_id=p_operation
      AND pp.birth_date<=becomuna_auth.operation_earliest_date(pp.operation_id)-interval '18 years')
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.organization_person_details(p_organization uuid, p_person uuid)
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
           WHEN bool_or(profile.birth_date <= becomuna_auth.operation_earliest_date(profile.operation_id) - interval '18 years') THEN true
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

CREATE OR REPLACE FUNCTION becomuna_auth.contact_sharing_adult(p_person uuid, p_operation uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM person_operation_profiles pp
    WHERE pp.person_id = p_person AND pp.operation_id = p_operation
      AND pp.birth_date <= becomuna_auth.operation_earliest_date(pp.operation_id) - interval '18 years'
  )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.invite_calendar_guest(
  p_session uuid, p_digest text, p_event uuid, p_email text
) RETURNS TABLE(invited_person_id uuid, invited_guest_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid; v_event uuid; v_email text := lower(btrim(p_email));
  v_personal boolean; v_operation uuid; v_person uuid; v_matches integer;
  v_guest calendar_guests%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  v_event := becomuna_auth.calendar_guest_event(p_event);
  IF v_event IS NULL THEN
    RAISE EXCEPTION 'calendar event not found' USING ERRCODE = '02000';
  END IF;
  IF v_email IS NULL OR length(v_email) > 254
    OR v_email !~ '^[a-z0-9.!#$%&''*+/=?^_{|}~-]+@[a-z0-9-]+([.][a-z0-9-]+)*[.][a-z]{2,63}$' THEN
    RAISE EXCEPTION 'guest email address is not valid' USING ERRCODE = '23514';
  END IF;
  SELECT c.owner_person_id IS NOT NULL, c.operation_id INTO v_personal, v_operation
  FROM calendar_events e JOIN calendars c ON c.id = e.calendar_id WHERE e.id = v_event;
  -- The lock order of the appointment and organization event commands.
  IF v_personal THEN
    PERFORM pg_advisory_xact_lock(173, hashtext(v_event::text));
  ELSE
    PERFORM becomuna_auth.lock_organization_event(p_session, p_digest, p_event);
  END IF;
  PERFORM 1 FROM calendar_events e
  WHERE e.id = v_event AND e.state = 'scheduled' AND e.ends_at > clock_timestamp() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'calendar event is closed' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM person_contacts pc WHERE pc.person_id = actor_id AND pc.kind = 'email'
      AND pc.verified_at IS NOT NULL AND lower(btrim(pc.value)) = v_email) THEN
    RAISE EXCEPTION 'guest email address is the organizer' USING ERRCODE = '23514';
  END IF;

  SELECT count(*), min(match.person_id::text)::uuid INTO v_matches, v_person FROM (
    SELECT DISTINCT pc.person_id FROM person_contacts pc
    JOIN persons p ON p.id = pc.person_id AND p.status = 'active'
    WHERE pc.kind = 'email' AND pc.verified_at IS NOT NULL AND lower(btrim(pc.value)) = v_email
      AND CASE WHEN v_operation IS NULL THEN becomuna_auth.calendar_colleague(pc.person_id)
        ELSE becomuna_auth.personal_calendar_operation_person(v_operation, pc.person_id) END
  ) match;
  IF v_matches = 1 THEN
    IF v_personal THEN
      PERFORM becomuna_auth.invite_my_calendar_event_person(p_session, p_digest, p_event, v_person);
    ELSE
      PERFORM becomuna_auth.invite_organization_event_person(p_session, p_digest, p_event, v_person);
    END IF;
    RETURN QUERY SELECT v_person, NULL::uuid;
    RETURN;
  END IF;

  -- A learner who is not a verified adult does not email people outside
  -- Becomuna from a personal appointment.
  IF v_personal AND EXISTS (SELECT 1 FROM class_enrollments en
      WHERE en.person_id = actor_id AND en.state IN ('active', 'pending'))
    AND NOT EXISTS (SELECT 1 FROM person_operation_profiles pop
      WHERE pop.person_id = actor_id AND pop.birth_date <= becomuna_auth.operation_earliest_date(pop.operation_id) - interval '18 years') THEN
    RAISE EXCEPTION 'outside guests need an adult organizer' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_guest FROM calendar_guests g WHERE g.event_id = v_event AND g.email = v_email FOR UPDATE;
  IF v_guest.id IS NULL OR v_guest.removed_at IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(197, hashtext(actor_id::text));
    IF (SELECT count(*) FROM calendar_guests g WHERE g.event_id = v_event AND g.removed_at IS NULL)
        >= (CASE WHEN v_personal THEN 25 ELSE 100 END) THEN
      RAISE EXCEPTION 'calendar guest limit reached' USING ERRCODE = '23514';
    END IF;
    IF (SELECT count(*) FROM calendar_guests g WHERE g.invited_by = actor_id
        AND g.invited_at > clock_timestamp() - interval '1 day') >= 200 THEN
      RAISE EXCEPTION 'calendar guest daily limit reached' USING ERRCODE = '23514';
    END IF;
    IF v_guest.id IS NULL THEN
      INSERT INTO calendar_guests(id, event_id, email, access_token, invited_by, invited_at)
      VALUES (gen_random_uuid(), v_event, v_email, gen_random_uuid(), actor_id, clock_timestamp())
      RETURNING * INTO v_guest;
    ELSE
      -- Inviting again issues a new link; the removed one stays dead.
      UPDATE calendar_guests g SET access_token = gen_random_uuid(), invited_by = actor_id,
        invited_at = clock_timestamp(), response_state = 'invited', responded_at = NULL, removed_at = NULL
      WHERE g.id = v_guest.id;
    END IF;
    IF becomuna_auth.calendar_guests_informed(v_event) THEN
      PERFORM becomuna_auth.queue_calendar_guest_email(v_guest.id, 'invitation');
    END IF;
    INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
    VALUES (gen_random_uuid(), actor_id, p_session, 'calendar_event.guest_invited',
      'calendar_event', v_event, clock_timestamp(), jsonb_build_object('guestId', v_guest.id));
  END IF;
  RETURN QUERY SELECT NULL::uuid, v_guest.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.private_message_adult(p_organization uuid, p_person uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT coalesce(bool_and(profile.birth_date <= becomuna_auth.operation_earliest_date(profile.operation_id) - interval '18 years'), false)
  FROM person_operation_profiles profile
  JOIN operations o ON o.id = profile.operation_id AND o.operator_id = p_organization
  WHERE profile.person_id = p_person AND profile.birth_date IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.buys_materials_alone(p_organization uuid, p_person uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT becomuna_auth.private_message_adult(p_organization, p_person)
    OR NOT EXISTS (
      SELECT 1 FROM enrollments e JOIN deployments d ON d.id = e.deployment_id
      JOIN operations o ON o.id = d.operation_id WHERE e.person_id = p_person AND o.operator_id = p_organization)
       AND NOT EXISTS (
      SELECT 1 FROM person_operation_profiles x WHERE x.person_id = p_person
        AND x.birth_date > becomuna_auth.operation_earliest_date(x.operation_id) - interval '18 years')
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.room_supervision_blocker(p_actor uuid, p_organization uuid, p_operation uuid, p_person uuid)
RETURNS text
LANGUAGE sql STABLE SET search_path=public, pg_temp AS $$
  SELECT CASE
    WHEN p_actor = p_person THEN 'self'
    WHEN EXISTS (SELECT 1 FROM person_operation_profiles pp
      WHERE pp.person_id = p_person AND pp.birth_date > becomuna_auth.operation_earliest_date(pp.operation_id) - interval '18 years') THEN 'minor'
    WHEN NOT EXISTS (SELECT 1 FROM role_assignments ra JOIN role_permissions rp ON rp.role_id = ra.role_id
      JOIN permissions p ON p.id = rp.permission_id
      WHERE ra.person_id = p_person AND p.code = 'write_presence' AND ra.revoked_at IS NULL
        AND ra.valid_from <= now() AND (ra.valid_to IS NULL OR ra.valid_to > now())
        AND becomuna_auth.scope_matches(ra.scope_id, p_operation, NULL, NULL)) THEN 'role'
    WHEN NOT EXISTS (SELECT 1 FROM becomuna_auth.room_supervision_clearances(p_organization, p_person)) THEN 'clearance'
  END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.privileged_role_adult_eligibility(
  p_person uuid, p_organization uuid
) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT CASE
    WHEN bool_or(pp.birth_date > becomuna_auth.operation_earliest_date(pp.operation_id) - interval '18 years') THEN 'minor'
    WHEN count(DISTINCT pp.birth_date) = 1
      AND bool_or(o.operator_id = p_organization) THEN 'adult'
    ELSE 'unknown'
  END
  FROM public.person_operation_profiles pp
  JOIN public.operations o ON o.id = pp.operation_id
  WHERE pp.person_id = p_person AND pp.birth_date IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.credential_recipient_minor(p_person uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT becomuna_auth.declared_minor(p_person)
    OR EXISTS (SELECT 1 FROM person_operation_profiles pp WHERE pp.person_id=p_person
      AND pp.birth_date>becomuna_auth.operation_earliest_date(pp.operation_id)-interval '18 years')
    OR (EXISTS (SELECT 1 FROM guardian_authorities ga WHERE ga.dependent_id=p_person
        AND ga.revoked_at IS NULL AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now()))
      AND NOT EXISTS (SELECT 1 FROM person_operation_profiles pp WHERE pp.person_id=p_person AND pp.birth_date IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM declared_birth_dates b WHERE b.person_id=p_person))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.emergency_contact_family(p_actor uuid, p_operation uuid, p_learner uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM enrollments e JOIN deployments d ON d.id = e.deployment_id
      WHERE e.person_id = p_learner AND e.state = 'active' AND d.operation_id = p_operation)
    AND (EXISTS (SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id = p_actor AND ga.dependent_id = p_learner AND ga.guardian_id <> ga.dependent_id
          AND ga.revoked_at IS NULL AND ga.valid_from <= now() AND (ga.valid_to IS NULL OR ga.valid_to > now())
          AND (ga.scope @> '{"custody":true}'::jsonb OR ga.scope @> '{"enrollment":true}'::jsonb))
      OR (p_actor = p_learner AND becomuna_auth.school_office_adult(p_learner, p_operation, becomuna_auth.operation_earliest_date(p_operation))))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.request_application_reference(
  p_session uuid, p_digest text, p_application uuid, p_reference uuid, p_name text, p_email text, p_relationship text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  acc record; v_existing application_references%ROWTYPE;
  v_name text := btrim(p_name); v_email text := lower(btrim(p_email));
BEGIN
  SELECT * INTO acc FROM becomuna_auth.application_access(p_application);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'application access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM applications a WHERE a.id = p_application FOR UPDATE;
  SELECT * INTO v_existing FROM application_references r WHERE r.id = p_reference;
  IF FOUND THEN
    IF v_existing.application_id = p_application AND v_existing.name = v_name AND v_existing.email = v_email
      AND v_existing.relationship = p_relationship THEN
      RETURN v_existing.id;
    END IF;
    RAISE EXCEPTION 'reference payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM applications a WHERE a.id = p_application AND a.state IN ('draft', 'submitted', 'under_review')) THEN
    RAISE EXCEPTION 'application is closed to references' USING ERRCODE = 'check_violation';
  END IF;
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 160 OR p_relationship IS NULL
    OR p_relationship NOT IN ('pastor', 'church_leader', 'teacher', 'employer', 'other')
    OR v_email IS NULL OR length(v_email) > 254
    OR v_email !~ '^[a-z0-9.!#$%&''*+/=?^_{|}~-]+@[a-z0-9-]+([.][a-z0-9-]+)*[.][a-z]{2,63}$' THEN
    RAISE EXCEPTION 'reference details are not valid' USING ERRCODE = 'check_violation';
  END IF;
  -- Nobody writes their own reference.
  IF EXISTS (SELECT 1 FROM person_contacts pc WHERE pc.person_id IN (v_actor, acc.person_id)
      AND pc.kind = 'email' AND lower(btrim(pc.value)) = v_email) THEN
    RAISE EXCEPTION 'reference email is the applicant' USING ERRCODE = 'check_violation';
  END IF;
  -- A young applicant does not email people outside Becomuna alone.
  IF v_actor = acc.person_id AND NOT EXISTS (
      SELECT 1 FROM (
        SELECT f.birth_date FROM person_operation_profiles f WHERE f.person_id = v_actor AND f.operation_id = acc.operation_id
        UNION ALL SELECT b.birth_date FROM declared_birth_dates b WHERE b.person_id = v_actor) known
      HAVING max(known.birth_date) <= becomuna_auth.operation_earliest_date(acc.operation_id) - interval '18 years') THEN
    RAISE EXCEPTION 'a reference needs an adult applicant' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM application_references r WHERE r.application_id = p_application
      AND r.email = v_email AND r.state <> 'withdrawn') THEN
    RAISE EXCEPTION 'this person was already asked' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('reference-requests:' || v_actor::text, 0));
  IF (SELECT count(*) FROM application_references r WHERE r.application_id = p_application) >= 10
    OR (SELECT count(*) FROM application_references r WHERE r.requested_by = v_actor
        AND r.requested_at > clock_timestamp() - interval '1 day') >= 50 THEN
    RAISE EXCEPTION 'reference limit reached' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO application_references(id, application_id, name, email, relationship, access_token, requested_by, requested_at)
  VALUES (p_reference, p_application, v_name, v_email, p_relationship, gen_random_uuid(), v_actor, clock_timestamp());
  INSERT INTO calendar_guest_deliveries(id, reference_id, kind, sequence, state)
  VALUES (gen_random_uuid(), p_reference, 'reference_request', 0, 'queued');
  INSERT INTO audit_events(id, actor_id, auth_session_id, action, object_type, object_id, occurred_at, details)
  VALUES (gen_random_uuid(), v_actor, p_session, 'application_reference.requested', 'application', p_application,
    clock_timestamp(), jsonb_build_object('referenceId', p_reference));
  RETURN p_reference;
END $$;

-- No institution is known below: a birthday counts once it has begun everywhere.
CREATE OR REPLACE FUNCTION becomuna_auth.declared_minor(p_person uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT EXISTS (
    SELECT 1 FROM (SELECT birth_date FROM declared_birth_dates WHERE person_id = p_person
                   UNION ALL SELECT birth_date FROM guardian_declarations WHERE dependent_id = p_person) b
     WHERE b.birth_date > (becomuna_auth.last_place_date() - interval '18 years')::date)
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.set_my_birth_date(p_session uuid, p_digest text, p_birth_date date)
RETURNS date
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  IF p_birth_date IS NULL OR p_birth_date <= DATE '1900-01-01'
     OR p_birth_date > (becomuna_auth.last_place_date() - interval '18 years')::date THEN
    RAISE EXCEPTION 'birth date must be an adult''s' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM 1 FROM persons WHERE id = actor_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM person_operation_profiles p
              WHERE p.person_id = actor_id AND p.birth_date IS NOT NULL AND p.birth_date <> p_birth_date) THEN
    RAISE EXCEPTION 'a different birth date is already on record' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO declared_birth_dates AS b (person_id, birth_date) VALUES (actor_id, p_birth_date)
  ON CONFLICT (person_id) DO UPDATE SET birth_date = EXCLUDED.birth_date, updated_at = clock_timestamp()
   WHERE b.birth_date <> EXCLUDED.birth_date;
  RETURN p_birth_date;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.request_account_signup(p_id uuid, p_email text, p_given_name text, p_family_name text, p_purpose text, p_token_digest text, p_birth_date date, p_guardian_email text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE
  guardian text := NULLIF(lower(btrim(p_guardian_email)), '');
  teen boolean := p_birth_date > (becomuna_auth.last_place_date() - interval '18 years')::date;
BEGIN
  IF p_birth_date IS NULL OR p_birth_date <= DATE '1900-01-01'
     OR p_birth_date > (becomuna_auth.last_place_date() - interval '13 years')::date
     OR teen IS DISTINCT FROM (guardian IS NOT NULL)
     OR (teen AND (p_purpose IS DISTINCT FROM 'personal' OR guardian !~ '^[^[:space:]@]+@[^[:space:]@]+$'
                   OR length(guardian) > 254 OR guardian = lower(btrim(p_email)))) THEN
    RAISE EXCEPTION 'sign-up is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT becomuna_auth.request_account_signup(p_id, p_email, p_given_name, p_family_name, p_purpose, p_token_digest) THEN
    RETURN false;
  END IF;
  UPDATE account_signups SET birth_date = p_birth_date, guardian_email = guardian WHERE id = p_id;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.request_child_account(p_id uuid, p_given_name text, p_birth_date date, p_guardian_email text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE
  given text := btrim(p_given_name);
  guardian text := lower(btrim(p_guardian_email));
BEGIN
  IF p_id IS NULL OR given IS NULL OR length(given) NOT BETWEEN 1 AND 80
     OR guardian IS NULL OR guardian !~ '^[^[:space:]@]+@[^[:space:]@]+$' OR length(guardian) > 254
     OR p_birth_date IS NULL OR p_birth_date > CURRENT_DATE
     OR p_birth_date <= (becomuna_auth.last_place_date() - interval '13 years')::date THEN
    RAISE EXCEPTION 'child request is not valid' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('guardian-request:' || guardian, 0));
  DELETE FROM guardian_requests WHERE dependent_id IS NULL AND expires_at <= clock_timestamp();
  IF (SELECT count(*) FROM guardian_requests r WHERE r.guardian_email = guardian AND r.decision IS NULL) >= 5
     OR EXISTS (SELECT 1 FROM guardian_requests r WHERE r.guardian_email = guardian AND r.decision IS NULL
                 AND lower(r.given_name) = lower(given) AND r.birth_date = p_birth_date) THEN
    RETURN false;
  END IF;
  INSERT INTO guardian_requests (id, guardian_email, given_name, birth_date, expires_at)
  VALUES (p_id, guardian, given, p_birth_date, clock_timestamp() + interval '14 days');
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.declare_child(
  p_session uuid, p_digest text, p_declaration uuid, p_person uuid, p_authority uuid,
  p_given_name text, p_family_name text, p_birth_date date, p_relationship text
) RETURNS TABLE (declaration_id uuid, person_id uuid, authority_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  given text := btrim(p_given_name);
  family text := btrim(p_family_name);
  existing guardian_declarations%ROWTYPE;
  child persons%ROWTYPE;
  added_at timestamptz;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_declaration IS NULL OR p_person IS NULL OR p_authority IS NULL
     OR given IS NULL OR length(given) NOT BETWEEN 1 AND 80
     OR family IS NULL OR length(family) NOT BETWEEN 1 AND 80
     OR p_birth_date IS NULL OR p_birth_date > CURRENT_DATE
     OR p_birth_date <= (becomuna_auth.last_place_date() - interval '18 years')::date
     OR p_relationship IS NULL
     OR p_relationship NOT IN ('parent', 'legal_guardian', 'foster_parent', 'grandparent', 'other') THEN
    RAISE EXCEPTION 'child details are not valid' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('declare-child:' || actor_id::text, 0));
  SELECT * INTO existing FROM guardian_declarations d WHERE d.id = p_declaration;
  IF FOUND THEN
    SELECT * INTO child FROM persons p WHERE p.id = existing.dependent_id;
    IF existing.guardian_id IS DISTINCT FROM actor_id
       OR existing.birth_date IS DISTINCT FROM p_birth_date
       OR existing.relationship IS DISTINCT FROM p_relationship
       OR child.given_name IS DISTINCT FROM given OR child.family_name IS DISTINCT FROM family THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.dependent_id,
      COALESCE(existing.confirmed_authority_id, existing.authority_id);
    RETURN;
  END IF;
  -- The same child added twice by mistake, compared only with this guardian's
  -- own current children.
  IF EXISTS (
    SELECT 1 FROM guardian_declarations d
      JOIN persons p ON p.id = d.dependent_id
      JOIN guardian_authorities a
        ON a.id = COALESCE(d.confirmed_authority_id, d.authority_id) AND a.revoked_at IS NULL
     WHERE d.guardian_id = actor_id AND d.birth_date = p_birth_date
       AND lower(p.given_name) = lower(given) AND lower(p.family_name) = lower(family)
  ) THEN
    RAISE EXCEPTION 'child already added' USING ERRCODE = 'unique_violation';
  END IF;
  -- Bounds what one account can create.
  IF (SELECT count(*) FROM guardian_declarations d WHERE d.guardian_id = actor_id) >= 20 THEN
    RAISE EXCEPTION 'too many children added' USING ERRCODE = 'check_violation';
  END IF;
  added_at := now();
  INSERT INTO persons (id, given_name, family_name, status)
  VALUES (p_person, given, family, 'active');
  INSERT INTO guardian_authorities (id, guardian_id, dependent_id, scope, verified_by, valid_from)
  VALUES (p_authority, actor_id, p_person, '{"enrollment":true}'::jsonb, actor_id, added_at);
  INSERT INTO guardian_declarations (id, guardian_id, dependent_id, authority_id, relationship, birth_date)
  VALUES (p_declaration, actor_id, p_person, p_authority, p_relationship, p_birth_date);
  RETURN QUERY SELECT p_declaration, p_person, p_authority;
END $$;

-- Review dates
CREATE OR REPLACE FUNCTION becomuna_auth.set_official_records(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid, p_review uuid, p_enabled boolean,
  p_reviewer_name text, p_reviewer_role text, p_reviewed_on date
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_name text := nullif(btrim(p_reviewer_name), '');
  v_role text := nullif(btrim(p_reviewer_role), '');
  v_registrar uuid;
BEGIN
  PERFORM becomuna_auth.require_manager(p_organization);
  -- One change at a time for a program.
  PERFORM 1 FROM operations WHERE id = p_operation AND operator_id = p_organization AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM official_record_reviews WHERE id = p_review) THEN
    IF EXISTS (SELECT 1 FROM official_record_reviews WHERE id = p_review AND operation_id = p_operation
      AND recorded_by = v_actor AND enabled = p_enabled AND reviewer_name IS NOT DISTINCT FROM v_name
      AND reviewer_role IS NOT DISTINCT FROM v_role AND reviewed_on IS NOT DISTINCT FROM p_reviewed_on) THEN
      RETURN p_review;
    END IF;
    RAISE EXCEPTION 'review replay mismatch' USING ERRCODE = 'unique_violation';
  END IF;
  IF p_enabled IS NULL OR char_length(coalesce(v_name, '')) > 200 OR char_length(coalesce(v_role, '')) > 200
    OR (p_enabled AND (v_name IS NULL OR v_role IS NULL OR p_reviewed_on IS NULL OR p_reviewed_on > becomuna_auth.operation_latest_date(p_operation))) THEN
    RAISE EXCEPTION 'official records need a review' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT p_enabled AND becomuna_auth.official_records_in_use(p_operation) THEN
    RAISE EXCEPTION 'official records are in use' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO official_record_reviews(id, operation_id, enabled, reviewer_name, reviewer_role, reviewed_on, recorded_by, recorded_at)
  VALUES (p_review, p_operation, p_enabled, v_name, v_role, p_reviewed_on, v_actor, clock_timestamp());
  INSERT INTO capabilities(id, code, name)
  VALUES (md5('becomuna:institutional_academic_record')::uuid, 'institutional_academic_record', 'Official academic records')
  ON CONFLICT (code) DO NOTHING;
  INSERT INTO operation_capabilities(id, operation_id, capability_id, capability_code, enabled)
  SELECT gen_random_uuid(), p_operation, c.id, c.code, p_enabled FROM capabilities c WHERE c.code = 'institutional_academic_record'
  ON CONFLICT (operation_id, capability_id) DO UPDATE SET enabled = excluded.enabled;
  IF p_enabled THEN
    -- 0013 meant registrars to keep these records, but only gave the
    -- permissions where the role already existed.
    v_registrar := becomuna_auth.ensure_role('registrar', 'Registrar');
    PERFORM becomuna_auth.ensure_role_permission(v_registrar, 'read_academic_record');
    PERFORM becomuna_auth.ensure_role_permission(v_registrar, 'issue_academic_record');
  END IF;
  RETURN p_review;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.set_safety_reporting(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid, p_review uuid, p_enabled boolean,
  p_reviewer_name text, p_reviewer_role text, p_reviewed_on date
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_name text := nullif(btrim(p_reviewer_name), '');
  v_role text := nullif(btrim(p_reviewer_role), '');
BEGIN
  PERFORM becomuna_auth.require_manager(p_organization);
  -- One change at a time for a program.
  PERFORM 1 FROM operations WHERE id = p_operation AND operator_id = p_organization AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM safety_reporting_reviews WHERE id = p_review) THEN
    IF EXISTS (SELECT 1 FROM safety_reporting_reviews WHERE id = p_review AND operation_id = p_operation
      AND recorded_by = v_actor AND enabled = p_enabled AND reviewer_name IS NOT DISTINCT FROM v_name
      AND reviewer_role IS NOT DISTINCT FROM v_role AND reviewed_on IS NOT DISTINCT FROM p_reviewed_on) THEN
      RETURN p_review;
    END IF;
    RAISE EXCEPTION 'review replay mismatch' USING ERRCODE = 'unique_violation';
  END IF;
  IF p_enabled IS NULL OR char_length(coalesce(v_name, '')) > 200 OR char_length(coalesce(v_role, '')) > 200
    OR (p_enabled AND (v_name IS NULL OR v_role IS NULL OR p_reviewed_on IS NULL OR p_reviewed_on > becomuna_auth.operation_latest_date(p_operation)
      OR (SELECT count(*) FROM becomuna_auth.safeguarding_team(p_operation)) < 2)) THEN
    RAISE EXCEPTION 'safety reporting needs a review and a safeguarding team' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO safety_reporting_reviews(id, operation_id, enabled, reviewer_name, reviewer_role, reviewed_on, recorded_by, recorded_at)
  VALUES (p_review, p_operation, p_enabled, v_name, v_role, p_reviewed_on, v_actor, clock_timestamp());
  INSERT INTO operation_capabilities(id, operation_id, capability_id, capability_code, enabled)
  SELECT gen_random_uuid(), p_operation, c.id, c.code, p_enabled FROM capabilities c WHERE c.code = 'safeguarding_intake'
  ON CONFLICT (operation_id, capability_id) DO UPDATE SET enabled = excluded.enabled;
  RETURN p_review;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.set_safety_alerts(
  p_session uuid, p_digest text, p_organization uuid, p_review uuid, p_enabled boolean,
  p_reviewer_name text, p_reviewer_role text, p_reviewed_on date
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_name text := nullif(btrim(p_reviewer_name), ''); v_role text := nullif(btrim(p_reviewer_role), '');
BEGIN
  PERFORM becomuna_auth.require_manager(p_organization);
  IF EXISTS (SELECT 1 FROM safety_alert_reviews WHERE id = p_review) THEN
    IF EXISTS (SELECT 1 FROM safety_alert_reviews WHERE id = p_review AND organization_id = p_organization
      AND recorded_by = v_actor AND enabled = p_enabled AND reviewer_name IS NOT DISTINCT FROM v_name
      AND reviewer_role IS NOT DISTINCT FROM v_role AND reviewed_on IS NOT DISTINCT FROM p_reviewed_on) THEN
      RETURN p_review;
    END IF;
    RAISE EXCEPTION 'review replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  IF p_enabled IS NULL OR char_length(coalesce(v_name, '')) > 200 OR char_length(coalesce(v_role, '')) > 200
    OR (p_enabled AND (v_name IS NULL OR v_role IS NULL OR p_reviewed_on IS NULL OR p_reviewed_on > becomuna_auth.organization_local_date(p_organization)
      OR NOT becomuna_auth.safety_alerts_ready(p_organization))) THEN
    RAISE EXCEPTION 'safety alerts need a review and a safeguarding team' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO safety_alert_reviews(id, organization_id, enabled, reviewer_name, reviewer_role, reviewed_on, recorded_by, recorded_at)
  VALUES (p_review, p_organization, p_enabled, v_name, v_role, p_reviewed_on, v_actor, clock_timestamp());
  RETURN p_review;
END $$;

-- Weeks
CREATE OR REPLACE FUNCTION becomuna_auth.get_organization_program(
  p_session uuid, p_digest text, p_organization uuid, p_program uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  v_program programs%ROWTYPE;
  v_learners boolean;
  v_attendance boolean;
  v_classes uuid[];
  v_zone text;
  v_week timestamp;
BEGIN
  PERFORM becomuna_auth.require_program_record_actor(p_session,p_digest,p_organization);
  SELECT * INTO v_program FROM programs p WHERE p.id=p_program AND p.publisher_id=p_organization;
  IF v_program.id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT coalesce(o.settings_timezone,'UTC') INTO v_zone FROM organizations o WHERE o.id=p_organization;
  v_week := date_trunc('week', now() AT TIME ZONE v_zone);
  v_learners := becomuna_auth.actor_has_organization_permission(p_organization,'manage_organization')
    OR becomuna_auth.actor_has_organization_permission(p_organization,'write_enrollment');
  v_attendance := becomuna_auth.actor_has_organization_permission(p_organization,'manage_organization')
    OR becomuna_auth.actor_has_organization_permission(p_organization,'read_attendance')
    OR becomuna_auth.actor_has_organization_permission(p_organization,'write_attendance');
  SELECT coalesce(array_agg(cls.id),'{}') INTO v_classes
  FROM offerings o
  JOIN offering_versions ov ON ov.offering_id=o.id
  JOIN deployments dep ON dep.offering_version_id=ov.id
  JOIN operations op ON op.id=dep.operation_id
  JOIN classes cls ON cls.deployment_id=dep.id
  WHERE o.program_id=v_program.id AND op.operator_id=p_organization;
  RETURN jsonb_build_object(
    'programId', v_program.id,
    'title', v_program.title,
    'status', v_program.status,
    'latestVersion', (
      SELECT jsonb_build_object('programVersionId', pv.id, 'revision', pv.revision,
        'state', pv.state, 'description', pv.description, 'publishedAt', pv.published_at)
      FROM program_versions pv WHERE pv.program_id=v_program.id
      ORDER BY pv.revision DESC LIMIT 1),
    'offerings', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
          'offeringId', o.id, 'title', o.title, 'status', o.status,
          'offeringVersionId', latest.id, 'revision', latest.revision, 'versionState', latest.state)
        ORDER BY o.title, o.id)
      FROM offerings o
      LEFT JOIN LATERAL (
        SELECT ov.id, ov.revision, ov.state FROM offering_versions ov
        WHERE ov.offering_id=o.id ORDER BY ov.revision DESC LIMIT 1
      ) latest ON true
      WHERE o.program_id=v_program.id), '[]'::jsonb),
    'classes', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
          'classId', c.id, 'title', c.title, 'state', c.state, 'deliveryMode', c.delivery_mode,
          'capacity', c.capacity, 'startsAt', c.starts_at, 'endsAt', c.ends_at,
          'siteNames', c.site_names, 'enrolled', c.enrolled, 'completed', c.completed)
        ORDER BY c.starts_at NULLS LAST, c.title, c.id)
      FROM (
        SELECT cls.id, cls.title, cls.state, cls.delivery_mode, cls.capacity, cls.starts_at, cls.ends_at,
          coalesce((SELECT jsonb_agg(s.name ORDER BY s.name) FROM deployment_sites ds
            JOIN sites s ON s.id=ds.site_id WHERE ds.deployment_id=cls.deployment_id), '[]'::jsonb) AS site_names,
          (SELECT count(*)::integer FROM class_enrollments ce
            WHERE ce.class_id=cls.id AND ce.state IN ('pending','active')) AS enrolled,
          (SELECT count(*)::integer FROM class_enrollments ce
            WHERE ce.class_id=cls.id AND ce.state='completed') AS completed
        FROM classes cls WHERE cls.id=ANY(v_classes)
        ORDER BY cls.starts_at NULLS LAST, cls.title, cls.id
        LIMIT 200
      ) c), '[]'::jsonb),
    'learners', CASE WHEN v_learners THEN coalesce((
      SELECT jsonb_agg(jsonb_build_object(
          'personId', l.person_id, 'name', l.name, 'classId', l.class_id,
          'className', l.class_name, 'state', l.state)
        ORDER BY l.name, l.class_name, l.person_id)
      FROM (
        SELECT p.id AS person_id,
          CASE WHEN p.status='anonymized' THEN 'Anonymized learner'
            ELSE coalesce(nullif(btrim(p.preferred_name),''), p.given_name) || ' ' || p.family_name END AS name,
          cls.id AS class_id, cls.title AS class_name, ce.state
        FROM class_enrollments ce
        JOIN classes cls ON cls.id=ce.class_id
        JOIN persons p ON p.id=ce.person_id
        WHERE ce.class_id=ANY(v_classes) AND ce.state IN ('pending','active','completed')
        ORDER BY 2, cls.title, p.id
        LIMIT 500
      ) l), '[]'::jsonb) END,
    'measures', jsonb_build_object(
      'seats', (
        SELECT jsonb_build_object('enrolled', sum(e.enrolled)::integer, 'capacity', sum(cls.capacity)::integer)
        FROM classes cls
        CROSS JOIN LATERAL (SELECT count(*) AS enrolled FROM class_enrollments ce
          WHERE ce.class_id=cls.id AND ce.state IN ('pending','active')) e
        WHERE cls.id=ANY(v_classes) AND cls.state IN ('planned','active') AND cls.capacity IS NOT NULL
        HAVING count(*)>0),
      'weeklyEnrollments', (
        SELECT jsonb_agg(jsonb_build_object('weekStart', w.week_start AT TIME ZONE 'UTC',
            'count', (SELECT count(*)::integer FROM class_enrollments ce
              WHERE ce.class_id=ANY(v_classes) AND ce.created_at>=w.week_start AT TIME ZONE v_zone
                AND ce.created_at<(w.week_start+interval '7 days') AT TIME ZONE v_zone))
          ORDER BY w.week_start)
        FROM generate_series(v_week-interval '7 weeks', v_week, interval '1 week') AS w(week_start)),
      'completion', (
        SELECT jsonb_build_object('completed', count(*) FILTER (WHERE ce.state='completed')::integer,
          'ended', count(*)::integer)
        FROM class_enrollments ce JOIN classes cls ON cls.id=ce.class_id
        WHERE ce.class_id=ANY(v_classes) AND cls.state='completed'
          AND ce.state IN ('completed','withdrawn','cancelled')
        HAVING count(*)>0),
      'attendance', CASE WHEN v_attendance THEN (
        SELECT jsonb_build_object(
          'attended', count(*) FILTER (WHERE sa.state IN ('present','late','partial'))::integer,
          'recorded', count(*)::integer)
        FROM session_attendance sa
        JOIN session_participants sp ON sp.id=sa.participant_id
        JOIN class_sessions cs ON cs.id=sp.session_id
        WHERE sa.is_current AND cs.class_id=ANY(v_classes)
        HAVING count(*)>0) END)
  );
END $fn$;
