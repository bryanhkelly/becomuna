-- Narrow transactional guards for invariants that a row check cannot see.

CREATE FUNCTION enforce_class_capacity() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  cap integer;
  used integer;
BEGIN
  IF NEW.state NOT IN ('pending', 'active') THEN
    RETURN NEW;
  END IF;
  SELECT capacity INTO cap FROM classes WHERE id = NEW.class_id FOR UPDATE;
  IF cap IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT count(*) INTO used
  FROM class_enrollments
  WHERE class_id = NEW.class_id
    AND state IN ('pending', 'active')
    AND id IS DISTINCT FROM NEW.id;
  used := used + held_seats(NEW.class_id, transaction_timestamp());
  IF used >= cap THEN
    RAISE EXCEPTION 'class capacity exceeded'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION held_seats(p_class uuid, p_at timestamptz) RETURNS integer
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT count(*)::integer
  FROM seat_reservations sr
  JOIN waitlist_entries w ON w.id = sr.waitlist_id
  JOIN registration_windows rw ON rw.id = w.window_id
  JOIN classes c ON c.id = p_class
  WHERE sr.state = 'held'
    AND sr.expires_at > p_at
    AND rw.deployment_id = c.deployment_id
    AND (rw.class_id IS NULL OR rw.class_id = c.id)
$$;

CREATE FUNCTION enforce_reservation_capacity() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  reg_window registration_windows%ROWTYPE;
  cls classes%ROWTYPE;
  used integer;
BEGIN
  IF NEW.state <> 'held' OR NEW.expires_at <= now() THEN
    RETURN NEW;
  END IF;
  SELECT rw.* INTO reg_window
  FROM waitlist_entries w
  JOIN registration_windows rw ON rw.id = w.window_id
  WHERE w.id = NEW.waitlist_id;
  FOR cls IN
    SELECT c.*
    FROM classes c
    WHERE c.deployment_id = reg_window.deployment_id
      AND c.capacity IS NOT NULL
      AND (reg_window.class_id IS NULL OR c.id = reg_window.class_id)
    FOR UPDATE
  LOOP
    SELECT count(*) INTO used
    FROM class_enrollments
    WHERE class_id = cls.id AND state IN ('pending', 'active');
    used := used + held_seats(cls.id, transaction_timestamp());
    IF TG_OP = 'UPDATE' AND OLD.state = 'held' AND OLD.expires_at > transaction_timestamp() THEN
      used := used - 1;
    END IF;
    IF used >= cls.capacity THEN
      RAISE EXCEPTION 'class capacity exceeded'
        USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER class_enrollments_capacity
  BEFORE INSERT OR UPDATE OF state, class_id ON class_enrollments
  FOR EACH ROW
  EXECUTE FUNCTION enforce_class_capacity();

CREATE TRIGGER seat_reservations_capacity
  BEFORE INSERT OR UPDATE OF state, expires_at, waitlist_id ON seat_reservations
  FOR EACH ROW
  EXECUTE FUNCTION enforce_reservation_capacity();

CREATE FUNCTION enforce_allocation_balance() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  line_amount numeric(18,6);
  net numeric(18,6);
BEGIN
  SELECT amount INTO line_amount
  FROM invoice_lines
  WHERE id = NEW.invoice_line_id
  FOR UPDATE;
  SELECT COALESCE(SUM(CASE WHEN refund_id IS NULL THEN amount ELSE -amount END), 0)
    INTO net
  FROM payment_line_allocations
  WHERE invoice_line_id = NEW.invoice_line_id
    AND id IS DISTINCT FROM NEW.id;
  net := net + CASE WHEN NEW.refund_id IS NULL THEN NEW.amount ELSE -NEW.amount END;
  IF net > line_amount THEN
    RAISE EXCEPTION 'allocation exceeds invoice line'
      USING ERRCODE = 'check_violation';
  END IF;
  IF net < 0 THEN
    RAISE EXCEPTION 'refund allocation exceeds settled payments'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER payment_line_allocations_balance
  BEFORE INSERT OR UPDATE OF amount, invoice_line_id, refund_id ON payment_line_allocations
  FOR EACH ROW
  EXECUTE FUNCTION enforce_allocation_balance();

CREATE FUNCTION enforce_study_session_auth() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  sess auth_sessions%ROWTYPE;
  learner uuid;
BEGIN
  IF NEW.state = 'active' AND NEW.auth_session_id IS NULL THEN
    RAISE EXCEPTION 'active study requires an auth session'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.auth_session_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT * INTO sess FROM auth_sessions WHERE id = NEW.auth_session_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'auth session missing' USING ERRCODE = 'check_violation';
  END IF;
  SELECT person_id INTO learner FROM class_enrollments WHERE id = NEW.class_enrollment_id;
  IF learner IS DISTINCT FROM sess.actor_person_id THEN
    RAISE EXCEPTION 'study session actor does not match the learner'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.started_at < sess.authenticated_at OR NEW.last_activity_at > sess.expires_at THEN
    RAISE EXCEPTION 'study interval is outside the auth session'
      USING ERRCODE = 'check_violation';
  END IF;
  IF sess.revoked_at IS NOT NULL AND (
    NEW.started_at >= sess.revoked_at OR NEW.last_activity_at > sess.revoked_at
  ) THEN
    RAISE EXCEPTION 'study activity is after session revocation'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER learner_study_sessions_auth
  BEFORE INSERT OR UPDATE OF auth_session_id, class_enrollment_id, started_at, last_activity_at, state
  ON learner_study_sessions
  FOR EACH ROW
  EXECUTE FUNCTION enforce_study_session_auth();

CREATE FUNCTION enforce_activity_event() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  study learner_study_sessions%ROWTYPE;
  sess auth_sessions%ROWTYPE;
BEGIN
  IF NEW.study_session_id IS NULL THEN
    RAISE EXCEPTION 'activity event requires a study session'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO study FROM learner_study_sessions WHERE id = NEW.study_session_id FOR SHARE;
  IF study.class_enrollment_id IS DISTINCT FROM NEW.class_enrollment_id THEN
    RAISE EXCEPTION 'activity event is for a different enrollment'
      USING ERRCODE = 'check_violation';
  END IF;
  IF study.auth_session_id IS NULL THEN
    RAISE EXCEPTION 'activity requires an authenticated study session'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM class_enrollments ce
    JOIN class_curriculum_adoptions cca
      ON cca.class_id = ce.class_id
     AND cca.valid_from <= NEW.occurred_at
     AND (cca.valid_to IS NULL OR cca.valid_to > NEW.occurred_at)
    JOIN course_adoptions ca ON ca.id = cca.adoption_id
    JOIN course_units cu ON cu.course_version_id = ca.course_version_id
    JOIN lessons le ON le.unit_id = cu.id
    JOIN activities act ON act.lesson_id = le.id AND act.id = NEW.activity_id
    WHERE ce.id = NEW.class_enrollment_id
  ) THEN
    RAISE EXCEPTION 'activity is not in the class curriculum'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.occurred_at < study.started_at THEN
    RAISE EXCEPTION 'activity is before the study interval'
      USING ERRCODE = 'check_violation';
  END IF;
  IF study.ended_at IS NOT NULL AND NEW.occurred_at > study.ended_at THEN
    RAISE EXCEPTION 'activity is after the study interval'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO sess FROM auth_sessions WHERE id = study.auth_session_id;
  IF NEW.occurred_at > sess.expires_at
     OR (sess.revoked_at IS NOT NULL AND NEW.occurred_at > sess.revoked_at) THEN
    RAISE EXCEPTION 'activity is outside the auth session'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION advance_activity_clocks() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  study learner_study_sessions%ROWTYPE;
BEGIN
  SELECT * INTO study FROM learner_study_sessions WHERE id = NEW.study_session_id;
  UPDATE learner_study_sessions
  SET last_activity_at = NEW.occurred_at
  WHERE id = study.id
    AND state = 'active'
    AND last_activity_at < NEW.occurred_at;
  IF study.auth_session_id IS NOT NULL THEN
    UPDATE auth_sessions
    SET last_activity_at = NEW.occurred_at
    WHERE id = study.auth_session_id
      AND last_activity_at < NEW.occurred_at
      AND expires_at >= NEW.occurred_at
      AND (revoked_at IS NULL OR revoked_at >= NEW.occurred_at);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER learner_activity_events_interval
  BEFORE INSERT OR UPDATE OF occurred_at, study_session_id, class_enrollment_id, activity_id
  ON learner_activity_events
  FOR EACH ROW
  EXECUTE FUNCTION enforce_activity_event();

CREATE TRIGGER learner_activity_events_advance
  AFTER INSERT ON learner_activity_events
  FOR EACH ROW
  EXECUTE FUNCTION advance_activity_clocks();

CREATE FUNCTION enforce_session_activity_order() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.last_activity_at < OLD.last_activity_at THEN
    RAISE EXCEPTION 'session activity moved backward'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.last_activity_at > NEW.expires_at OR NEW.last_activity_at < NEW.authenticated_at THEN
    RAISE EXCEPTION 'session activity is outside the auth session'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER auth_sessions_activity_order
  BEFORE UPDATE OF last_activity_at ON auth_sessions
  FOR EACH ROW
  EXECUTE FUNCTION enforce_session_activity_order();

CREATE FUNCTION end_session_activity() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.revoked_at IS NULL OR OLD.revoked_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  UPDATE auth_session_contexts
  SET ended_at = NEW.revoked_at
  WHERE session_id = NEW.id AND ended_at IS NULL AND valid_from <= NEW.revoked_at;
  UPDATE learner_study_sessions
  SET state = 'ended',
      ended_at = GREATEST(started_at, LEAST(last_activity_at, NEW.revoked_at)),
      last_activity_at = GREATEST(started_at, LEAST(last_activity_at, NEW.revoked_at)),
      estimated_active_seconds = LEAST(
        estimated_active_seconds,
        EXTRACT(EPOCH FROM (
          GREATEST(started_at, LEAST(last_activity_at, NEW.revoked_at)) - started_at
        ))
      )
  WHERE auth_session_id = NEW.id AND state = 'active';
  RETURN NEW;
END;
$$;

CREATE TRIGGER auth_sessions_end_activity
  AFTER UPDATE OF revoked_at ON auth_sessions
  FOR EACH ROW
  EXECUTE FUNCTION end_session_activity();

CREATE FUNCTION enforce_attendance_session() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  sess_state text;
BEGIN
  SELECT s.state INTO sess_state
  FROM session_participants sp
  JOIN class_sessions s ON s.id = sp.session_id
  WHERE sp.id = NEW.participant_id;
  IF sess_state NOT IN ('in_progress', 'completed') THEN
    RAISE EXCEPTION 'attendance requires an open or completed session'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER session_attendance_open_session
  BEFORE INSERT OR UPDATE OF participant_id ON session_attendance
  FOR EACH ROW
  EXECUTE FUNCTION enforce_attendance_session();

ALTER TABLE invoice_lines ALTER CONSTRAINT invoice_lines_invoice_payer DEFERRABLE;

CREATE FUNCTION defer_invoice_void() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.state = 'void' AND OLD.state IS DISTINCT FROM 'void' THEN
    IF EXISTS (
      SELECT 1
      FROM invoice_lines l
      JOIN payment_line_allocations a ON a.invoice_line_id = l.id
      WHERE l.invoice_id = NEW.id
      GROUP BY l.id
      HAVING COALESCE(SUM(CASE WHEN a.refund_id IS NULL THEN a.amount ELSE -a.amount END), 0) <> 0
    ) THEN
      RAISE EXCEPTION 'void requires allocations to be reversed'
        USING ERRCODE = 'check_violation';
    END IF;
    SET CONSTRAINTS invoice_lines_invoice_payer DEFERRED;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER invoices_defer_void
  BEFORE UPDATE OF state ON invoices
  FOR EACH ROW
  EXECUTE FUNCTION defer_invoice_void();

CREATE FUNCTION void_invoice_lines() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.state = 'void' AND OLD.state IS DISTINCT FROM 'void' THEN
    UPDATE invoice_lines
    SET invoice_state = 'void'
    WHERE invoice_id = NEW.id AND invoice_state <> 'void';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER invoices_void_lines
  AFTER UPDATE OF state ON invoices
  FOR EACH ROW
  EXECUTE FUNCTION void_invoice_lines();

-- Reconciled business guards: conference capacity and scored evaluation limits.
CREATE FUNCTION enforce_conference_capacity() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE cap integer; used integer;
BEGIN
  IF NEW.state NOT IN ('booked','completed','no_show') THEN RETURN NEW; END IF;
  SELECT capacity INTO cap FROM conference_slots WHERE id=NEW.slot_id FOR UPDATE;
  SELECT count(*) INTO used FROM conference_bookings
  WHERE slot_id=NEW.slot_id AND state IN ('booked','completed','no_show') AND id IS DISTINCT FROM NEW.id;
  IF used >= cap THEN RAISE EXCEPTION 'conference capacity exceeded' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER conference_bookings_capacity BEFORE INSERT OR UPDATE OF slot_id,state ON conference_bookings
FOR EACH ROW EXECUTE FUNCTION enforce_conference_capacity();

CREATE FUNCTION enforce_evaluation_points() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE maximum numeric; item_class uuid;
BEGIN
  SELECT i.max_points,i.class_id INTO maximum,item_class FROM evaluations e JOIN gradebook_items i ON i.id=e.item_id WHERE e.id=NEW.evaluation_id;
  IF item_class IS DISTINCT FROM NEW.class_id OR
     (NEW.disposition='scored' AND (NEW.points IS NULL OR NEW.points<0 OR (maximum IS NOT NULL AND NEW.points>maximum))) THEN
    RAISE EXCEPTION 'invalid evaluation context or score' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER evaluation_revisions_points BEFORE INSERT OR UPDATE ON evaluation_revisions
FOR EACH ROW EXECUTE FUNCTION enforce_evaluation_points();

-- Financial and delivery invariants reconciled from the executed baseline.
CREATE FUNCTION enforce_payment_allocation_total() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE pay payments%ROWTYPE; refund refunds%ROWTYPE; used numeric;
BEGIN
  SELECT * INTO pay FROM payments WHERE id=NEW.payment_id FOR UPDATE;
  IF pay.state <> 'settled' THEN RAISE EXCEPTION 'allocation requires settled payment' USING ERRCODE='check_violation'; END IF;
  IF NEW.refund_id IS NULL THEN
    SELECT COALESCE(sum(amount),0) INTO used FROM payment_line_allocations
      WHERE payment_id=NEW.payment_id AND refund_id IS NULL AND id IS DISTINCT FROM NEW.id;
    IF used+NEW.amount>pay.amount THEN RAISE EXCEPTION 'allocation exceeds settled payment' USING ERRCODE='check_violation'; END IF;
  ELSE
    SELECT * INTO refund FROM refunds WHERE id=NEW.refund_id FOR UPDATE;
    SELECT COALESCE(sum(amount),0) INTO used FROM payment_line_allocations
      WHERE refund_id=NEW.refund_id AND id IS DISTINCT FROM NEW.id;
    IF refund.state <> 'settled' OR used+NEW.amount>refund.amount THEN
      RAISE EXCEPTION 'allocation exceeds settled refund' USING ERRCODE='check_violation';
    END IF;
    SELECT COALESCE(sum(CASE WHEN refund_id IS NULL THEN amount ELSE -amount END),0) INTO used
      FROM payment_line_allocations WHERE payment_id=NEW.payment_id AND invoice_line_id=NEW.invoice_line_id AND id IS DISTINCT FROM NEW.id;
    IF used<NEW.amount THEN RAISE EXCEPTION 'refund exceeds original payment allocation' USING ERRCODE='check_violation'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_line_allocations_payment_total BEFORE INSERT OR UPDATE ON payment_line_allocations
FOR EACH ROW EXECUTE FUNCTION enforce_payment_allocation_total();

CREATE FUNCTION enforce_refund_total() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE pay payments%ROWTYPE; used numeric;
BEGIN
  IF NEW.state NOT IN ('pending','settled') THEN RETURN NEW; END IF;
  SELECT * INTO pay FROM payments WHERE id=NEW.payment_id FOR UPDATE;
  SELECT COALESCE(sum(amount),0) INTO used FROM refunds
    WHERE payment_id=NEW.payment_id AND state IN ('pending','settled') AND id IS DISTINCT FROM NEW.id;
  IF pay.state<>'settled' OR used+NEW.amount>pay.amount THEN
    RAISE EXCEPTION 'refund exceeds settled payment' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER refunds_payment_total BEFORE INSERT OR UPDATE ON refunds
FOR EACH ROW EXECUTE FUNCTION enforce_refund_total();

CREATE FUNCTION enforce_purchase_fulfillment_total() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE
 line purchase_order_lines%ROWTYPE;
 used integer;
BEGIN
 SELECT * INTO line FROM purchase_order_lines WHERE id=NEW.line_id FOR UPDATE;
 IF line.id IS NULL THEN
   RAISE EXCEPTION 'purchase line missing' USING ERRCODE='check_violation';
 END IF;
 IF NEW.state IN ('active','pending') THEN
   SELECT COALESCE(sum(quantity),0) INTO used
   FROM purchase_fulfillments
   WHERE line_id=NEW.line_id
     AND state IN ('pending','active')
     AND id IS DISTINCT FROM NEW.id;
   IF used+NEW.quantity>line.quantity THEN
     RAISE EXCEPTION 'fulfillment exceeds purchase quantity'
       USING ERRCODE='check_violation';
   END IF;
 END IF;
 RETURN NEW;
END $$;

CREATE TRIGGER purchase_fulfillments_quantity
 BEFORE INSERT OR UPDATE OF line_id, quantity, state ON purchase_fulfillments
 FOR EACH ROW EXECUTE FUNCTION enforce_purchase_fulfillment_total();

CREATE FUNCTION enforce_funding_allocation_total() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE award funding_awards%ROWTYPE; used numeric;
BEGIN
  SELECT * INTO award FROM funding_awards WHERE id=NEW.award_id FOR UPDATE;
  SELECT COALESCE(sum(amount),0) INTO used FROM funding_allocations WHERE award_id=NEW.award_id AND id IS DISTINCT FROM NEW.id;
  IF NEW.amount<0 OR used+NEW.amount>award.amount THEN
    RAISE EXCEPTION 'allocation exceeds funding award' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER funding_allocations_award_total BEFORE INSERT OR UPDATE ON funding_allocations
FOR EACH ROW EXECUTE FUNCTION enforce_funding_allocation_total();

CREATE FUNCTION enforce_session_participant_context() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM class_sessions s JOIN class_enrollments e ON e.class_id=s.class_id
    WHERE s.id=NEW.session_id AND e.id=NEW.class_enrollment_id) THEN
    RAISE EXCEPTION 'participant belongs to another class' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER session_participants_context BEFORE INSERT OR UPDATE ON session_participants
FOR EACH ROW EXECUTE FUNCTION enforce_session_participant_context();

CREATE FUNCTION enforce_delivery_response() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE release_row session_activity_releases%ROWTYPE; run_row session_delivery_runs%ROWTYPE; learner uuid;
BEGIN
  SELECT * INTO release_row FROM session_activity_releases WHERE id=NEW.release_id;
  SELECT * INTO run_row FROM session_delivery_runs WHERE id=release_row.run_id;
  SELECT e.person_id INTO learner FROM session_participants sp JOIN class_enrollments e ON e.id=sp.class_enrollment_id
    WHERE sp.id=NEW.participant_id AND sp.session_id=run_row.session_id;
  IF learner IS NULL OR NEW.submitted_at<release_row.released_at OR
     (release_row.closed_at IS NOT NULL AND NEW.submitted_at>release_row.closed_at) OR
     (run_row.ended_at IS NOT NULL AND NEW.submitted_at>run_row.ended_at) OR
     (NOT NEW.assisted AND NEW.recorded_by<>learner) OR
     (NEW.assisted AND NOT EXISTS(SELECT 1 FROM session_staff WHERE session_id=run_row.session_id AND person_id=NEW.recorded_by)) THEN
    RAISE EXCEPTION 'invalid session response context' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER session_activity_responses_context BEFORE INSERT OR UPDATE ON session_activity_responses
FOR EACH ROW EXECUTE FUNCTION enforce_delivery_response();

CREATE FUNCTION preserve_issued_evidence() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'issued evidence is immutable; append a revision' USING ERRCODE='check_violation';
END $$;
CREATE TRIGGER assessment_results_immutable BEFORE UPDATE OR DELETE ON assessment_results
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();
CREATE TRIGGER assessment_item_scores_immutable BEFORE UPDATE OR DELETE ON assessment_item_scores
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();
CREATE TRIGGER assessment_result_score_pins_immutable BEFORE UPDATE OR DELETE ON assessment_result_score_pins
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();
CREATE TRIGGER academic_record_issuances_immutable BEFORE UPDATE OR DELETE ON academic_record_issuances
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();
CREATE TRIGGER academic_record_grade_pins_immutable BEFORE UPDATE OR DELETE ON academic_record_grade_pins
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();
CREATE TRIGGER submission_revisions_immutable BEFORE UPDATE OR DELETE ON submission_revisions
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();

-- Atomic reservation acceptance, with durable enrollment provenance.
CREATE FUNCTION guard_consumed_reservation() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.state='consumed' THEN RAISE EXCEPTION 'consumed reservation is immutable' USING ERRCODE='check_violation'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP='UPDATE' AND OLD.state='consumed' AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'consumed reservation is immutable' USING ERRCODE='check_violation';
  END IF;
  IF NEW.state='consumed' AND NOT EXISTS (
    SELECT 1 FROM waitlist_entries w JOIN registration_windows rw ON rw.id=w.window_id
    JOIN class_enrollments ce ON ce.id=NEW.class_enrollment_id
    WHERE w.id=NEW.waitlist_id AND w.person_id=ce.person_id
      AND rw.deployment_id=ce.deployment_id AND rw.class_id=ce.class_id
  ) THEN RAISE EXCEPTION 'reservation enrollment mismatch' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER seat_reservations_consumption BEFORE INSERT OR UPDATE OR DELETE ON seat_reservations
FOR EACH ROW EXECUTE FUNCTION guard_consumed_reservation();

CREATE FUNCTION claim_class_seat(p_reservation uuid, p_person uuid, p_enrollment uuid, p_class_enrollment uuid, p_credit_mode text)
RETURNS uuid LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE hold seat_reservations%ROWTYPE; entry waitlist_entries%ROWTYPE; win registration_windows%ROWTYPE;
  cls classes%ROWTYPE; dep deployments%ROWTYPE; at_time timestamptz:=transaction_timestamp();
BEGIN
  SELECT rw.* INTO win FROM seat_reservations sr JOIN waitlist_entries w ON w.id=sr.waitlist_id
    JOIN registration_windows rw ON rw.id=w.window_id WHERE sr.id=p_reservation;
  IF win.class_id IS NULL THEN RAISE EXCEPTION 'class-specific reservation required' USING ERRCODE='check_violation'; END IF;
  SELECT * INTO cls FROM classes WHERE id=win.class_id FOR UPDATE;
  SELECT * INTO hold FROM seat_reservations WHERE id=p_reservation FOR UPDATE;
  SELECT * INTO entry FROM waitlist_entries WHERE id=hold.waitlist_id FOR UPDATE;
  SELECT * INTO win FROM registration_windows WHERE id=entry.window_id FOR SHARE;
  SELECT * INTO dep FROM deployments WHERE id=cls.deployment_id FOR SHARE;
  IF entry.person_id IS DISTINCT FROM p_person OR win.class_id IS DISTINCT FROM cls.id THEN
    RAISE EXCEPTION 'reservation belongs to another learner or class' USING ERRCODE='check_violation';
  END IF;
  IF hold.state='consumed' THEN
    IF hold.class_enrollment_id=p_class_enrollment AND EXISTS (SELECT 1 FROM class_enrollments ce WHERE ce.id=p_class_enrollment AND ce.enrollment_id=p_enrollment AND ce.credit_mode=p_credit_mode)
      THEN RETURN hold.class_enrollment_id; END IF;
    RAISE EXCEPTION 'reservation already consumed' USING ERRCODE='check_violation';
  END IF;
  IF hold.state<>'held' OR hold.expires_at<=at_time OR entry.state<>'offered' THEN
    RAISE EXCEPTION 'reservation is not claimable' USING ERRCODE='check_violation';
  END IF;
  IF cls.state<>'active' OR dep.state<>'active' OR (cls.ends_at IS NOT NULL AND cls.ends_at<=at_time)
    OR (dep.ends_at IS NOT NULL AND dep.ends_at<=at_time)
    OR NOT EXISTS (SELECT 1 FROM enrollments e WHERE e.id=p_enrollment AND e.person_id=p_person AND e.deployment_id=dep.id
      AND e.state IN ('pending','active') AND e.starts_at<=at_time AND (e.ends_at IS NULL OR e.ends_at>at_time)) THEN
    RAISE EXCEPTION 'class or enrollment is unavailable' USING ERRCODE='check_violation';
  END IF;
  -- Release the hold inside the same locked transaction before inserting the roster row.
  -- Any failure rolls back the release, enrollment and waitlist transition together.
  UPDATE seat_reservations SET state='released' WHERE id=hold.id;
  INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
    VALUES(p_class_enrollment,cls.id,p_enrollment,p_person,'active',p_credit_mode,at_time,dep.id,dep.operation_id);
  UPDATE seat_reservations SET state='consumed',class_enrollment_id=p_class_enrollment WHERE id=hold.id;
  UPDATE waitlist_entries SET state='accepted' WHERE id=entry.id;
  RETURN p_class_enrollment;
END $$;
REVOKE ALL ON FUNCTION claim_class_seat(uuid,uuid,uuid,uuid,text) FROM PUBLIC;

CREATE FUNCTION guard_auth_context() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE sess auth_sessions%ROWTYPE; grant_row account_person_grants%ROWTYPE;
BEGIN
  SELECT * INTO sess FROM auth_sessions WHERE id=NEW.session_id FOR SHARE;
  SELECT * INTO grant_row FROM account_person_grants WHERE id=NEW.representation_grant_id;
  IF NEW.valid_from<sess.authenticated_at OR NEW.valid_from>=sess.expires_at
    OR (sess.revoked_at IS NOT NULL AND NEW.valid_from>=sess.revoked_at)
    OR (NEW.mode='self' AND (NEW.represented_person_id<>sess.actor_person_id OR NEW.representation_grant_id<>sess.self_grant_id))
    OR NEW.valid_from<grant_row.valid_from OR (grant_row.valid_to IS NOT NULL AND NEW.valid_from>=grant_row.valid_to)
    OR (grant_row.revoked_at IS NOT NULL AND NEW.valid_from>=grant_row.revoked_at)
  THEN RAISE EXCEPTION 'invalid authentication context' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER auth_session_contexts_validity BEFORE INSERT OR UPDATE OF valid_from,mode,representation_grant_id,represented_person_id ON auth_session_contexts
FOR EACH ROW EXECUTE FUNCTION guard_auth_context();

CREATE FUNCTION guard_delivery_run() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE sess class_sessions%ROWTYPE;
BEGIN
  SELECT * INTO sess FROM class_sessions WHERE id=NEW.session_id FOR UPDATE;
  IF NEW.state='running' AND (sess.state<>'in_progress' OR NEW.started_at IS NULL OR NEW.ended_at IS NOT NULL
    OR NOT EXISTS(SELECT 1 FROM session_staff WHERE session_id=NEW.session_id AND person_id=NEW.facilitator_id)
    OR EXISTS(SELECT 1 FROM session_delivery_runs WHERE session_id=NEW.session_id AND state='running' AND id<>NEW.id)) THEN
    RAISE EXCEPTION 'invalid or duplicate running delivery' USING ERRCODE='check_violation';
  END IF;
  IF NEW.state='ended' AND (NEW.started_at IS NULL OR NEW.ended_at IS NULL OR NEW.ended_at<NEW.started_at) THEN
    RAISE EXCEPTION 'invalid delivery end' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER session_delivery_runs_lifecycle BEFORE INSERT OR UPDATE ON session_delivery_runs
FOR EACH ROW EXECUTE FUNCTION guard_delivery_run();

CREATE FUNCTION guard_device_connection() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE dr session_delivery_runs%ROWTYPE;
BEGIN
  SELECT * INTO dr FROM session_delivery_runs WHERE id=NEW.run_id FOR SHARE;
  IF TG_OP='UPDATE' THEN
    IF (to_jsonb(NEW)-'disconnected_at') IS DISTINCT FROM (to_jsonb(OLD)-'disconnected_at')
      OR (OLD.disconnected_at IS NOT NULL AND NEW.disconnected_at IS DISTINCT FROM OLD.disconnected_at)
      OR (NEW.disconnected_at IS NOT NULL AND NEW.disconnected_at<NEW.connected_at)
      OR (dr.ended_at IS NOT NULL AND (NEW.disconnected_at IS NULL OR NEW.disconnected_at>dr.ended_at))
    THEN RAISE EXCEPTION 'invalid device connection closure' USING ERRCODE='check_violation'; END IF;
    RETURN NEW;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM session_participants sp WHERE sp.id=NEW.participant_id AND sp.session_id=dr.session_id)
    OR NEW.connected_at<dr.started_at OR (NEW.disconnected_at IS NOT NULL AND NEW.disconnected_at<NEW.connected_at)
    OR (TG_OP='INSERT' AND dr.state<>'running')
    OR (dr.ended_at IS NOT NULL AND (NEW.disconnected_at IS NULL OR NEW.disconnected_at>dr.ended_at))
    OR ((NEW.registered_device_id IS NULL)<>(NEW.device_policy_id IS NULL))
    OR (NEW.registered_device_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM site_device_registrations dev JOIN site_device_policies pol ON pol.site_id=dev.site_id
      JOIN class_sessions cs ON cs.id=dr.session_id JOIN classes c ON c.id=cs.class_id
      JOIN deployments dp ON dp.id=c.deployment_id JOIN operation_sites os ON os.operation_id=dp.operation_id AND os.site_id=dev.site_id
      WHERE dev.id=NEW.registered_device_id AND pol.id=NEW.device_policy_id AND dev.state='active'
        AND pol.valid_from<=NEW.connected_at AND (pol.valid_to IS NULL OR pol.valid_to>NEW.connected_at)
        AND os.valid_from<=NEW.connected_at AND (os.valid_to IS NULL OR os.valid_to>NEW.connected_at)
        AND pol.allowed_categories ? dev.category
    )) THEN RAISE EXCEPTION 'invalid delivery device connection' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER session_device_connections_context BEFORE INSERT OR UPDATE ON session_device_connections
FOR EACH ROW EXECUTE FUNCTION guard_device_connection();

CREATE FUNCTION close_delivery_connections() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF NEW.state IN ('ended','cancelled') AND OLD.state='running' THEN
    IF NEW.ended_at IS NULL THEN RAISE EXCEPTION 'delivery closure requires end time' USING ERRCODE='check_violation'; END IF;
    UPDATE session_device_connections SET disconnected_at=NEW.ended_at WHERE run_id=NEW.id AND disconnected_at IS NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER session_delivery_runs_close_devices AFTER UPDATE OF state ON session_delivery_runs
FOR EACH ROW EXECUTE FUNCTION close_delivery_connections();

-- Finalized Gradebook evidence is immutable; the one-way publication timestamp is
-- the only permitted update. Corrections append a new revision.
CREATE FUNCTION guard_finalized_evaluation_revision() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF OLD.state='finalized' THEN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'finalized grade revision is immutable' USING ERRCODE='check_violation'; END IF;
  IF (to_jsonb(NEW)-'released_at') IS DISTINCT FROM (to_jsonb(OLD)-'released_at')
   OR (OLD.released_at IS NOT NULL AND NEW.released_at IS DISTINCT FROM OLD.released_at)
  THEN RAISE EXCEPTION 'finalized grade revision is immutable' USING ERRCODE='check_violation'; END IF;
 END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER evaluation_revisions_immutable BEFORE UPDATE OR DELETE ON evaluation_revisions
FOR EACH ROW EXECUTE FUNCTION guard_finalized_evaluation_revision();

-- Delivery evidence belongs to the actual run and remains append-only.
CREATE FUNCTION enforce_delivery_control_context() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE r session_delivery_runs%ROWTYPE;
BEGIN
 SELECT * INTO r FROM session_delivery_runs WHERE id=NEW.run_id FOR UPDATE;
 IF r.id IS NULL OR r.state<>'running' OR NEW.occurred_at<r.started_at OR NEW.sequence<1
 OR (NEW.position_seconds IS NOT NULL AND NEW.position_seconds<0)
 OR NOT EXISTS(SELECT 1 FROM session_staff WHERE session_id=r.session_id AND person_id=NEW.actor_id)
 THEN RAISE EXCEPTION 'invalid delivery control context' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER session_control_events_context BEFORE INSERT ON session_control_events
FOR EACH ROW EXECUTE FUNCTION enforce_delivery_control_context();
CREATE TRIGGER session_control_events_immutable BEFORE UPDATE OR DELETE ON session_control_events
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();
CREATE FUNCTION enforce_delivery_presence_context() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE r session_delivery_runs%ROWTYPE;
BEGIN
 SELECT * INTO r FROM session_delivery_runs WHERE id=NEW.run_id FOR SHARE;
 IF r.id IS NULL OR NEW.occurred_at<r.started_at OR (r.ended_at IS NOT NULL AND NEW.occurred_at>r.ended_at)
 OR NOT EXISTS(SELECT 1 FROM session_participants WHERE id=NEW.participant_id AND session_id=r.session_id)
 OR NOT EXISTS(SELECT 1 FROM session_staff WHERE session_id=r.session_id AND person_id=NEW.asserted_by)
 THEN RAISE EXCEPTION 'invalid delivery presence evidence' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER session_presence_evidence_context BEFORE INSERT ON session_presence_evidence
FOR EACH ROW EXECUTE FUNCTION enforce_delivery_presence_context();
CREATE TRIGGER session_presence_evidence_immutable BEFORE UPDATE OR DELETE ON session_presence_evidence
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();
CREATE TRIGGER session_activity_responses_immutable BEFORE UPDATE OR DELETE ON session_activity_responses
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();

-- Fixed-form scoring evidence must be internally consistent at commit.
CREATE FUNCTION check_assessment_score_range() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE m numeric; a assessment_attempts%ROWTYPE;
BEGIN
 SELECT * INTO a FROM assessment_attempts WHERE id=NEW.attempt_id;
 SELECT max_points INTO m FROM assessment_attempt_items WHERE id=NEW.attempt_item_id AND attempt_id=a.id;
 IF m IS NULL OR NEW.points<0 OR NEW.points>m OR NEW.revision<1 OR a.state NOT IN ('submitted','evaluated')
 OR NEW.scored_at<a.submitted_at THEN RAISE EXCEPTION 'assessment score outside submitted item bounds' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assessment_item_scores_range BEFORE INSERT ON assessment_item_scores
FOR EACH ROW EXECUTE FUNCTION check_assessment_score_range();

CREATE FUNCTION check_fixed_form_result() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE rid uuid; r assessment_results%ROWTYPE; actual_points numeric; maximum numeric; pin_count integer; item_count integer; fixed_form boolean;
BEGIN
 IF TG_TABLE_NAME='assessment_results' THEN rid:=NEW.id; ELSE rid:=NEW.result_id; END IF;
 SELECT * INTO r FROM assessment_results WHERE id=rid;
 SELECT COALESCE(sum(ai.max_points),0),count(*),COALESCE(bool_and(ai.version_item_id IS NOT NULL),false)
 INTO maximum,item_count,fixed_form FROM assessment_attempt_items ai WHERE ai.attempt_id=r.attempt_id;
 IF NOT fixed_form THEN RETURN NEW; END IF;
 SELECT COALESCE(sum(s.points),0),count(*) INTO actual_points,pin_count FROM assessment_result_score_pins p
 JOIN assessment_item_scores s ON s.id=p.item_score_id WHERE p.result_id=r.id;
 IF r.points<>actual_points OR r.max_points<>maximum OR pin_count<>item_count OR item_count=0
 THEN RAISE EXCEPTION 'fixed-form result does not match pinned score evidence' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER assessment_results_score_basis AFTER INSERT ON assessment_results
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_fixed_form_result();
CREATE CONSTRAINT TRIGGER assessment_result_score_pins_basis AFTER INSERT ON assessment_result_score_pins
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_fixed_form_result();

CREATE FUNCTION guard_assessment_response_context() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE a assessment_attempts%ROWTYPE;
BEGIN
 SELECT * INTO a FROM assessment_attempts WHERE id=NEW.attempt_id FOR UPDATE;
 IF a.state<>'started' OR NEW.recorded_at<a.started_at OR NEW.revision<1
 THEN RAISE EXCEPTION 'assessment response requires started attempt' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assessment_responses_open_attempt BEFORE INSERT ON assessment_responses
FOR EACH ROW EXECUTE FUNCTION guard_assessment_response_context();
CREATE TRIGGER assessment_responses_immutable BEFORE UPDATE OR DELETE ON assessment_responses
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();

-- Academic records may adopt an exact grade outcome, never an unrelated learner's
-- outcome or a noncredit result. Historical issued grades remain intact.
CREATE FUNCTION guard_official_grade_context() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'official grade evidence is immutable' USING ERRCODE='check_violation'; END IF;
 IF TG_OP='UPDATE' THEN
  IF (to_jsonb(NEW)-'is_current') IS DISTINCT FROM (to_jsonb(OLD)-'is_current') OR NOT OLD.is_current OR NEW.is_current
  THEN RAISE EXCEPTION 'official grade evidence is immutable' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM academic_student_records sr JOIN class_enrollments ce ON ce.person_id=sr.person_id
 JOIN class_outcomes co ON co.class_enrollment_id=ce.id
 WHERE sr.id=NEW.student_record_id AND sr.institution_id=NEW.issuer_id AND ce.id=NEW.class_enrollment_id
 AND ce.credit_mode='credit' AND co.id=NEW.outcome_id AND co.kind='grade' AND co.is_current AND co.result=NEW.result)
 OR (NEW.term_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM academic_terms t JOIN academic_years y ON y.id=t.year_id WHERE t.id=NEW.term_id AND y.operation_id=NEW.operation_id))
 THEN RAISE EXCEPTION 'official grade context mismatch' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER official_academic_grades_context BEFORE INSERT OR UPDATE OR DELETE ON official_academic_grades
FOR EACH ROW EXECUTE FUNCTION guard_official_grade_context();
CREATE FUNCTION guard_academic_pin_context() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM academic_record_issuances i JOIN official_academic_grades g
 ON g.student_record_id=i.student_record_id AND g.issuer_id=i.issuer_id AND g.operation_id=i.operation_id
 WHERE i.id=NEW.issuance_id AND g.id=NEW.grade_id)
 THEN RAISE EXCEPTION 'academic issuance pin context mismatch' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER academic_record_grade_pins_context BEFORE INSERT ON academic_record_grade_pins
FOR EACH ROW EXECUTE FUNCTION guard_academic_pin_context();
CREATE FUNCTION guard_credit_award_context() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE g official_academic_grades%ROWTYPE;
BEGIN
 IF NEW.credits<0 OR (NEW.grade_id IS NULL)=(NEW.recognition_id IS NULL) THEN
 RAISE EXCEPTION 'credit requires one qualifying source' USING ERRCODE='check_violation'; END IF;
 IF NEW.grade_id IS NOT NULL THEN
 SELECT * INTO g FROM official_academic_grades WHERE id=NEW.grade_id FOR UPDATE;
 IF g.id IS NULL OR g.student_record_id<>NEW.student_record_id OR g.issuer_id<>NEW.issuer_id OR g.operation_id<>NEW.operation_id
 OR NOT g.is_current OR NOT EXISTS(SELECT 1 FROM class_grade_checkpoints WHERE id=g.grade_checkpoint_id AND kind='final')
 OR EXISTS(SELECT 1 FROM credit_awards ca JOIN official_academic_grades prior ON prior.id=ca.grade_id
 WHERE ca.student_record_id=g.student_record_id AND prior.class_enrollment_id=g.class_enrollment_id AND prior.grade_checkpoint_id=g.grade_checkpoint_id)
 THEN RAISE EXCEPTION 'credit award source invalid or already awarded' USING ERRCODE='check_violation'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER credit_awards_context BEFORE INSERT ON credit_awards
FOR EACH ROW EXECUTE FUNCTION guard_credit_award_context();
CREATE TRIGGER credit_awards_immutable BEFORE UPDATE OR DELETE ON credit_awards
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();

-- Serialize each benefit ledger at its parent; do not count held units twice.
CREATE FUNCTION guard_benefit_entry() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE b learner_benefits%ROWTYPE; prior learner_benefit_entries%ROWTYPE; used numeric; delta numeric;
BEGIN
 SELECT * INTO b FROM learner_benefits WHERE id=NEW.benefit_id FOR UPDATE;
 IF b.id IS NULL OR (NEW.enrollment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM enrollments e WHERE e.id=NEW.enrollment_id AND e.person_id=b.person_id))
 THEN RAISE EXCEPTION 'benefit learner mismatch' USING ERRCODE='check_violation'; END IF;
 IF NEW.kind IN ('reserve','consume') AND (
 NEW.occurred_at<b.valid_from OR (b.valid_to IS NOT NULL AND NEW.occurred_at>=b.valid_to)
 OR (b.entitlement_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM entitlements e WHERE e.id=b.entitlement_id AND e.state='active' AND e.valid_from<=NEW.occurred_at AND (e.valid_to IS NULL OR e.valid_to>NEW.occurred_at) AND e.person_id=b.person_id))
 OR (b.award_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM funding_awards a WHERE a.id=b.award_id AND a.state='active' AND a.valid_from<=NEW.occurred_at AND (a.valid_to IS NULL OR a.valid_to>NEW.occurred_at)))
 ) THEN RAISE EXCEPTION 'benefit not effective' USING ERRCODE='check_violation'; END IF;
 IF NEW.predecessor_id IS NOT NULL THEN
 SELECT * INTO prior FROM learner_benefit_entries WHERE id=NEW.predecessor_id AND benefit_id=b.id;
 IF prior.id IS NULL OR NEW.occurred_at<prior.occurred_at OR NEW.enrollment_id IS DISTINCT FROM prior.enrollment_id
 OR NOT ((NEW.kind IN ('consume','release') AND prior.kind='reserve') OR (NEW.kind='reverse' AND prior.kind='consume'))
 THEN RAISE EXCEPTION 'invalid benefit predecessor' USING ERRCODE='check_violation'; END IF;
 SELECT COALESCE(sum(quantity),0) INTO used FROM learner_benefit_entries WHERE predecessor_id=prior.id;
 IF used+NEW.quantity>prior.quantity THEN RAISE EXCEPTION 'benefit predecessor exhausted' USING ERRCODE='check_violation'; END IF;
 ELSIF NEW.kind IN ('release','reverse') THEN RAISE EXCEPTION 'benefit predecessor required' USING ERRCODE='check_violation'; END IF;
 delta:=CASE WHEN NEW.kind='reserve' OR (NEW.kind='consume' AND NEW.predecessor_id IS NULL) THEN NEW.quantity
 WHEN NEW.kind IN ('release','reverse') THEN -NEW.quantity
 WHEN NEW.kind='adjust' AND NEW.adjustment_direction='decrease' THEN NEW.quantity
 WHEN NEW.kind='adjust' AND NEW.adjustment_direction='increase' THEN -NEW.quantity ELSE 0 END;
 -- Include all posted entries, not a caller-selected historical cutoff.
 IF learner_benefit_remaining(b.id,'infinity'::timestamptz)-delta<0
 THEN RAISE EXCEPTION 'benefit balance exhausted' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER learner_benefit_entries_balance BEFORE INSERT ON learner_benefit_entries
FOR EACH ROW EXECUTE FUNCTION guard_benefit_entry();
CREATE TRIGGER learner_benefit_entries_immutable BEFORE UPDATE OR DELETE ON learner_benefit_entries
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();
