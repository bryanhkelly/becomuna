-- Phase 02 follow-up: bind enrollment consent on reserved-seat claim.
-- 0016 set consent_id = consent_id under #variable_conflict use_column (no-op).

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
REVOKE ALL ON FUNCTION becomuna_auth.claim_reserved_seat(uuid,text,uuid,uuid,uuid,uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.claim_reserved_seat(uuid,text,uuid,uuid,uuid,uuid,text,uuid,uuid) TO becomuna_app;
