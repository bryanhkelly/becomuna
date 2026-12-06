-- Registration readback (PR #72): person-specific consent, placement, waitlist
-- and held-seat recovery for a Class, renumbered from the branch's 0050.
-- Promoted from candidate SQL; apply only through the numbered migration runner.

-- Source: candidates/registration-readback.sql
-- Person-specific registration readback for consent and recovery.
-- Reuses the canonical Class, registration, consent, and placement records.
-- Read only; no consent, admission, reservation, or enrollment is created here.
CREATE FUNCTION becomuna_auth.class_registration_readback(p_class uuid, p_person uuid)
RETURNS TABLE (
  class_id uuid, person_id uuid, window_id uuid, consent_version text,
  consent_text text, consent_digest text, current_consent_id uuid,
  enrollment_placements jsonb,
  waitlist_entries jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT c.id, p_person, w.id, w.consent_version, w.consent_text,
         w.consent_digest,
         (
           SELECT consent.id
           FROM public.consents consent
           JOIN public.consent_scopes scope ON scope.id = consent.consent_scope_id
           WHERE consent.subject_id = p_person
             AND consent.is_current AND consent.decision = 'granted'
             AND consent.purpose = 'class_enrollment'
             AND consent.policy_revision = w.consent_digest
             AND consent.recorded_at <= now()
             AND (consent.expires_at IS NULL OR consent.expires_at > now())
             AND scope.controller_id = op.operator_id
             AND scope.purpose = 'class_enrollment'
             AND scope.policy_version = w.consent_version
             AND (scope.recipient_id IS NULL OR scope.recipient_id = op.operator_id)
             AND (scope.scope_id IS NULL OR
               becomuna_auth.scope_matches(scope.scope_id, d.operation_id, d.id, c.id))
           ORDER BY consent.recorded_at DESC, consent.id DESC LIMIT 1
         ),
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
             'classEnrollmentId', ce.id, 'enrollmentId', ce.enrollment_id,
             'state', ce.state, 'creditMode', ce.credit_mode,
             'consentId', ce.consent_id
           ) ORDER BY ce.created_at DESC, ce.id)
           FROM public.class_enrollments ce
           WHERE ce.class_id = c.id AND ce.person_id = p_person
         ), '[]'::jsonb),
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
             'waitlistId', e.id, 'windowId', e.window_id,
             'state', e.state, 'queuedAt', e.queued_at,
             'creditMode', CASE WHEN receipt.request->>'credit' IN ('credit','noncredit','audit')
               THEN receipt.request->>'credit' END,
             'admissionOfferId', receipt.request->>'offer',
             'repeatAuthorizationId', receipt.request->>'repeat',
             'reservations', COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                 'reservationId', r.id, 'state', r.state,
                 'expiresAt', r.expires_at,
                 'classEnrollmentId', r.class_enrollment_id,
                 'unexpiredHold', r.state = 'held' AND r.expires_at > now()
               ) ORDER BY r.created_at DESC, r.id)
               FROM public.seat_reservations r WHERE r.waitlist_id = e.id
             ), '[]'::jsonb)
           ) ORDER BY e.queued_at DESC, e.id)
           FROM public.waitlist_entries e
           JOIN public.registration_windows rw ON rw.id = e.window_id
           LEFT JOIN LATERAL (
             SELECT a.details->'request' AS request
             FROM public.audit_events a
             WHERE a.object_type = 'program_command'
               AND a.details->'request'->>'person' = p_person::text
               AND a.details->'request'->>'class' = c.id::text
               AND (
                 (a.id = e.id AND a.action = 'join_waitlist')
                 OR (a.action = 'hold_seat' AND EXISTS (
                   SELECT 1 FROM public.seat_reservations sr
                   WHERE sr.waitlist_id = e.id AND sr.id = a.id
                     AND a.details->'request'->>'waitlist' = e.id::text
                 ))
               )
             ORDER BY a.occurred_at DESC, a.id DESC LIMIT 1
           ) receipt ON true
           WHERE rw.class_id = c.id AND rw.deployment_id = d.id
             AND e.person_id = p_person
         ), '[]'::jsonb)
  FROM public.classes c
  JOIN public.deployments d ON d.id = c.deployment_id
  JOIN public.operations op ON op.id = d.operation_id
  LEFT JOIN LATERAL (
    SELECT rw.id, rw.consent_version, rw.consent_text, rw.consent_digest
    FROM public.registration_windows rw
    WHERE rw.class_id = c.id AND rw.deployment_id = d.id
      AND rw.state = 'open' AND rw.opens_at <= now()
      AND (rw.closes_at IS NULL OR rw.closes_at > now())
    ORDER BY rw.opens_at DESC, rw.id DESC LIMIT 1
  ) w ON true
  WHERE c.id = p_class
    AND becomuna_auth.actor() IS NOT NULL
    AND EXISTS (SELECT 1 FROM becomuna_auth.class_registration(c.id))
    AND (
      p_person = becomuna_auth.actor()
      OR EXISTS (
        SELECT 1 FROM public.guardian_authorities ga
        WHERE ga.guardian_id = becomuna_auth.actor()
          AND ga.dependent_id = p_person
          AND ga.revoked_at IS NULL
          AND ga.valid_from <= now()
          AND (ga.valid_to IS NULL OR ga.valid_to > now())
          AND ga.scope @> '{"enrollment":true}'::jsonb
      )
    );
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_registration_readback(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_registration_readback(uuid,uuid) TO becomuna_app;
