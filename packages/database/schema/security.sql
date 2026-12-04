-- Read-only resource policies for the application reader. Business writes require
-- separately authorized commands; no generic INSERT/UPDATE/DELETE grants.
-- The actor GUC is a trusted-service assertion, NOT an end-user authentication boundary.
-- Never expose this database role or arbitrary SQL to end users.
CREATE SCHEMA IF NOT EXISTS becomuna_auth;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_app') THEN
    CREATE ROLE becomuna_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
  END IF;
END $$;
CREATE FUNCTION becomuna_auth.actor() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN COALESCE(current_setting('becomuna.actor_person_id',true),'') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN current_setting('becomuna.actor_person_id',true)::uuid ELSE NULL END
$$;
CREATE FUNCTION becomuna_auth.scope_matches(p_scope uuid,p_operation uuid,p_deployment uuid,p_class uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM entity_refs s WHERE s.id=p_scope AND
   (s.class_id=p_class OR s.deployment_id=p_deployment OR s.operation_id=p_operation
    OR s.organization_id=(SELECT operator_id FROM operations WHERE id=p_operation)))
$$;
CREATE FUNCTION becomuna_auth.effective_grant(p_subject uuid,p_operation uuid,p_deployment uuid,p_class uuid,p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(
   SELECT 1 FROM individual_access_grants g
   JOIN role_assignments ra ON ra.id=g.role_assignment_id AND ra.person_id=g.grantee_id
   JOIN role_permissions rp ON rp.role_id=ra.role_id AND rp.permission_id=g.permission_id
   JOIN permissions perm ON perm.id=g.permission_id
   WHERE g.subject_id=p_subject AND g.grantee_id=becomuna_auth.actor() AND perm.code=p_permission
     AND g.revoked_at IS NULL AND g.valid_from<=now() AND g.valid_to>now()
     AND ra.revoked_at IS NULL AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
     AND becomuna_auth.scope_matches(g.scope_id,p_operation,p_deployment,p_class)
     AND becomuna_auth.scope_matches(ra.scope_id,p_operation,p_deployment,p_class)
     AND (
       (g.basis='consent' AND EXISTS(SELECT 1 FROM consents c JOIN consent_scopes cs ON cs.id=c.consent_scope_id
         WHERE c.id=g.consent_id AND c.subject_id=g.subject_id AND c.purpose=g.purpose AND cs.purpose=g.purpose
           AND c.is_current AND c.decision='granted' AND c.recorded_at<=now() AND (c.expires_at IS NULL OR c.expires_at>now())
           AND cs.controller_id=(SELECT operator_id FROM operations WHERE id=p_operation)
           AND (cs.recipient_id IS NULL OR cs.recipient_id=(SELECT operator_id FROM operations WHERE id=p_operation))
           AND (cs.scope_id IS NULL OR becomuna_auth.scope_matches(cs.scope_id,p_operation,p_deployment,p_class))))
       OR (g.basis='guardian_authority' AND EXISTS(SELECT 1 FROM guardian_authorities ga
         WHERE ga.id=g.guardian_authority_id AND ga.guardian_id=g.grantee_id AND ga.dependent_id=g.subject_id
           AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now()) AND ga.revoked_at IS NULL))
       OR (g.basis IN ('statutory','institutional_duty','emergency') AND g.evidence_id IS NOT NULL)
     )
 )
$$;
CREATE FUNCTION becomuna_auth.can_read_subject(subject uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT COALESCE(subject=becomuna_auth.actor(),false)
$$;
CREATE FUNCTION becomuna_auth.can_read_resource(p_subject uuid,p_operation uuid,p_deployment uuid,p_class uuid,p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT COALESCE(p_subject=becomuna_auth.actor(),false) OR
   becomuna_auth.effective_grant(p_subject,p_operation,p_deployment,p_class,p_permission)
$$;
CREATE FUNCTION becomuna_auth.can_read_learner(subject uuid,operation uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_resource(subject,operation,NULL,NULL,'read_learner')
$$;
CREATE FUNCTION becomuna_auth.can_read_deployment_person(subject uuid,deployment uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_resource(subject,d.operation_id,d.id,NULL,'read_learner') FROM deployments d WHERE d.id=deployment
$$;
CREATE FUNCTION becomuna_auth.can_read_class_enrollment(enrollment uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_resource(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_learner') FROM class_enrollments ce WHERE ce.id=enrollment
$$;
CREATE FUNCTION becomuna_auth.can_read_class_enrollment_permission(enrollment uuid,p_permission text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_resource(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,p_permission) FROM class_enrollments ce WHERE ce.id=enrollment
$$;
CREATE FUNCTION becomuna_auth.can_read_benefit(benefit uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_subject(b.person_id) FROM learner_benefits b WHERE b.id=benefit
$$;
CREATE FUNCTION becomuna_auth.can_read_presence(subject uuid,enrollment uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_resource(subject,d.operation_id,d.id,NULL,'read_presence') FROM enrollments e JOIN deployments d ON d.id=e.deployment_id WHERE e.id=enrollment AND e.person_id=subject
$$;
CREATE FUNCTION becomuna_auth.can_read_invoice(invoice uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE inv invoices%ROWTYPE;
BEGIN
  SELECT * INTO inv FROM invoices WHERE id=invoice;
  IF NOT FOUND THEN RETURN false; END IF;
  IF inv.payer_person_id IS NOT NULL AND inv.payer_person_id=becomuna_auth.actor() THEN RETURN true; END IF;
  IF inv.payer_person_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM operations o
    WHERE o.operator_id=inv.issuer_id
      AND becomuna_auth.effective_grant(inv.payer_person_id,o.id,NULL,NULL,'read_finance')
  ) THEN RETURN true; END IF;
  IF inv.payer_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM operations o
    WHERE o.operator_id IN (inv.issuer_id,inv.payer_id)
      AND becomuna_auth.has_role_permission(o.id,NULL,NULL,'read_finance')
  ) THEN RETURN true; END IF;
  RETURN false;
END $$;
CREATE FUNCTION becomuna_auth.can_read_obligation(obligation uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE ob financial_obligations%ROWTYPE;
BEGIN
  SELECT * INTO ob FROM financial_obligations WHERE id=obligation;
  IF NOT FOUND THEN RETURN false; END IF;
  IF ob.payer_person_id IS NOT NULL AND ob.payer_person_id=becomuna_auth.actor() THEN RETURN true; END IF;
  IF ob.payer_person_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM operations o
    WHERE o.operator_id=ob.issuer_id
      AND becomuna_auth.effective_grant(ob.payer_person_id,o.id,NULL,NULL,'read_finance')
  ) THEN RETURN true; END IF;
  IF ob.payer_organization_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM operations o
    WHERE o.operator_id IN (ob.issuer_id,ob.payer_organization_id)
      AND becomuna_auth.has_role_permission(o.id,NULL,NULL,'read_finance')
  ) THEN RETURN true; END IF;
  RETURN false;
END $$;
CREATE FUNCTION becomuna_auth.can_read_attendance(participant uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_class_enrollment(sp.class_enrollment_id) FROM session_participants sp WHERE sp.id=participant
$$;
CREATE FUNCTION becomuna_auth.can_read_student_record(student_record uuid,operation uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_resource(r.person_id,operation,NULL,NULL,'read_academic_record') FROM academic_student_records r WHERE r.id=student_record
$$;
CREATE FUNCTION becomuna_auth.can_read_auth_session(p_session uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_subject(s.actor_person_id) FROM auth_sessions s WHERE s.id=p_session
$$;
CREATE FUNCTION becomuna_auth.can_read_submission(p_submission uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_class_enrollment_permission(ar.class_enrollment_id,'read_submission')
 FROM submissions s JOIN assignment_recipients ar ON ar.id=s.recipient_id WHERE s.id=p_submission
$$;
CREATE FUNCTION becomuna_auth.can_read_recipient(p_recipient uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_class_enrollment_permission(ar.class_enrollment_id,'read_submission') FROM assignment_recipients ar WHERE ar.id=p_recipient
$$;
CREATE FUNCTION becomuna_auth.can_read_assessment(p_attempt uuid,p_raw boolean) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT CASE WHEN p_raw AND a.purpose='formative' THEN becomuna_auth.can_read_subject(ce.person_id)
   ELSE becomuna_auth.can_read_resource(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_assessment') END
 FROM assessment_attempts a JOIN class_enrollments ce ON ce.id=a.class_enrollment_id WHERE a.id=p_attempt
$$;
CREATE FUNCTION becomuna_auth.can_read_result(p_result uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_assessment(r.attempt_id,false) FROM assessment_results r WHERE r.id=p_result
$$;
CREATE FUNCTION becomuna_auth.can_read_issuance(p_issuance uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_student_record(i.student_record_id,i.operation_id) FROM academic_record_issuances i WHERE i.id=p_issuance
$$;
CREATE FUNCTION becomuna_auth.can_read_evaluation(p_enrollment uuid,p_released timestamptz) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT (ce.person_id=becomuna_auth.actor() AND p_released IS NOT NULL AND p_released<=now())
   OR becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_gradebook')
 FROM class_enrollments ce WHERE ce.id=p_enrollment
$$;
CREATE FUNCTION becomuna_auth.can_read_conference(p_booking uuid,p_private boolean) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT (NOT p_private AND (b.booker_id=becomuna_auth.actor() OR b.learner_id=becomuna_auth.actor()))
   OR s.organizer_id=becomuna_auth.actor()
 FROM conference_bookings b JOIN conference_slots sl ON sl.id=b.slot_id JOIN conference_series s ON s.id=sl.series_id WHERE b.id=p_booking
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_auth FROM PUBLIC;
GRANT USAGE ON SCHEMA becomuna_auth TO becomuna_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA becomuna_auth TO becomuna_app;
-- Decision helpers taking arbitrary identifiers are trusted command-service interfaces.
-- The invoice helper checks the same payer boundary as direct invoice reads.
CREATE FUNCTION becomuna_auth.invoice_balance(p_line uuid)
RETURNS TABLE(line_amount numeric,allocated numeric,outstanding numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT b.* FROM invoice_lines l CROSS JOIN LATERAL invoice_line_balance(l.id) b
 WHERE l.id=p_line AND becomuna_auth.can_read_invoice(l.invoice_id)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.invoice_balance(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.invoice_balance(uuid) TO becomuna_app;

ALTER TABLE person_operation_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE person_operation_profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON person_operation_profiles FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_learner(person_id,operation_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON person_operation_profiles FROM becomuna_app;
GRANT SELECT ON person_operation_profiles TO becomuna_app;

ALTER TABLE enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollments FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON enrollments FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_deployment_person(person_id,deployment_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON enrollments FROM becomuna_app;
GRANT SELECT ON enrollments TO becomuna_app;

ALTER TABLE class_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE class_enrollments FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON class_enrollments FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_resource(person_id,operation_id,deployment_id,class_id,'read_learner'));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON class_enrollments FROM becomuna_app;
GRANT SELECT ON class_enrollments TO becomuna_app;

ALTER TABLE class_outcomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE class_outcomes FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON class_outcomes FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_class_enrollment(class_enrollment_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON class_outcomes FROM becomuna_app;
GRANT SELECT ON class_outcomes TO becomuna_app;

ALTER TABLE learner_study_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE learner_study_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON learner_study_sessions FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_class_enrollment(class_enrollment_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON learner_study_sessions FROM becomuna_app;
GRANT SELECT ON learner_study_sessions TO becomuna_app;

ALTER TABLE learner_benefits ENABLE ROW LEVEL SECURITY;
ALTER TABLE learner_benefits FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON learner_benefits FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_subject(person_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON learner_benefits FROM becomuna_app;
GRANT SELECT ON learner_benefits TO becomuna_app;

ALTER TABLE learner_benefit_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE learner_benefit_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON learner_benefit_entries FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_benefit(benefit_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON learner_benefit_entries FROM becomuna_app;
GRANT SELECT ON learner_benefit_entries TO becomuna_app;

ALTER TABLE physical_presence ENABLE ROW LEVEL SECURITY;
ALTER TABLE physical_presence FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON physical_presence FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_presence(person_id,enrollment_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON physical_presence FROM becomuna_app;
GRANT SELECT ON physical_presence TO becomuna_app;

ALTER TABLE official_academic_grades ENABLE ROW LEVEL SECURITY;
ALTER TABLE official_academic_grades FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON official_academic_grades FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_student_record(student_record_id,operation_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON official_academic_grades FROM becomuna_app;
GRANT SELECT ON official_academic_grades TO becomuna_app;

ALTER TABLE academic_student_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE academic_student_records FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON academic_student_records FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_subject(person_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON academic_student_records FROM becomuna_app;
GRANT SELECT ON academic_student_records TO becomuna_app;

ALTER TABLE auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON auth_sessions FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_subject(actor_person_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON auth_sessions FROM becomuna_app;
GRANT SELECT ON auth_sessions TO becomuna_app;

ALTER TABLE auth_session_contexts ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_session_contexts FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON auth_session_contexts FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_auth_session(session_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON auth_session_contexts FROM becomuna_app;
GRANT SELECT ON auth_session_contexts TO becomuna_app;

ALTER TABLE learner_activity_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE learner_activity_events FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON learner_activity_events FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_class_enrollment(class_enrollment_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON learner_activity_events FROM becomuna_app;
GRANT SELECT ON learner_activity_events TO becomuna_app;

ALTER TABLE session_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_attendance FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON session_attendance FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_attendance(participant_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON session_attendance FROM becomuna_app;
GRANT SELECT ON session_attendance TO becomuna_app;

ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON invoices FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_invoice(id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON invoices FROM becomuna_app;
GRANT SELECT ON invoices TO becomuna_app;

ALTER TABLE invoice_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON invoice_lines FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_invoice(invoice_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON invoice_lines FROM becomuna_app;
GRANT SELECT ON invoice_lines TO becomuna_app;

ALTER TABLE payment_line_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_line_allocations FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON payment_line_allocations FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_invoice(invoice_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON payment_line_allocations FROM becomuna_app;
GRANT SELECT ON payment_line_allocations TO becomuna_app;

ALTER TABLE financial_obligations ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_obligations FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON financial_obligations FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_obligation(id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON financial_obligations FROM becomuna_app;
GRANT SELECT ON financial_obligations TO becomuna_app;

ALTER TABLE session_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_participants FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON session_participants FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_class_enrollment(class_enrollment_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON session_participants FROM becomuna_app;
GRANT SELECT ON session_participants TO becomuna_app;

ALTER TABLE assignment_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignment_recipients FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON assignment_recipients FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_class_enrollment_permission(class_enrollment_id,'read_submission'));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON assignment_recipients FROM becomuna_app;
GRANT SELECT ON assignment_recipients TO becomuna_app;

ALTER TABLE submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE submissions FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON submissions FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_recipient(recipient_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON submissions FROM becomuna_app;
GRANT SELECT ON submissions TO becomuna_app;

ALTER TABLE submission_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON submission_revisions FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_submission(submission_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON submission_revisions FROM becomuna_app;
GRANT SELECT ON submission_revisions TO becomuna_app;

ALTER TABLE evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE evaluations FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON evaluations FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_class_enrollment_permission(class_enrollment_id,'read_gradebook'));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON evaluations FROM becomuna_app;
GRANT SELECT ON evaluations TO becomuna_app;

ALTER TABLE evaluation_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE evaluation_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON evaluation_revisions FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_evaluation(class_enrollment_id,released_at));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON evaluation_revisions FROM becomuna_app;
GRANT SELECT ON evaluation_revisions TO becomuna_app;

ALTER TABLE assessment_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_attempts FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON assessment_attempts FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_assessment(id,false));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON assessment_attempts FROM becomuna_app;
GRANT SELECT ON assessment_attempts TO becomuna_app;

ALTER TABLE assessment_attempt_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_attempt_items FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON assessment_attempt_items FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_assessment(attempt_id,true));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON assessment_attempt_items FROM becomuna_app;
GRANT SELECT ON assessment_attempt_items TO becomuna_app;

ALTER TABLE assessment_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_responses FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON assessment_responses FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_assessment(attempt_id,true));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON assessment_responses FROM becomuna_app;
GRANT SELECT ON assessment_responses TO becomuna_app;

ALTER TABLE assessment_item_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_item_scores FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON assessment_item_scores FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_assessment(attempt_id,true));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON assessment_item_scores FROM becomuna_app;
GRANT SELECT ON assessment_item_scores TO becomuna_app;

ALTER TABLE assessment_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_results FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON assessment_results FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_assessment(attempt_id,false));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON assessment_results FROM becomuna_app;
GRANT SELECT ON assessment_results TO becomuna_app;

ALTER TABLE assessment_result_score_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_result_score_pins FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON assessment_result_score_pins FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_assessment(attempt_id,true));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON assessment_result_score_pins FROM becomuna_app;
GRANT SELECT ON assessment_result_score_pins TO becomuna_app;

ALTER TABLE assessment_result_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_result_reviews FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON assessment_result_reviews FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_result(result_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON assessment_result_reviews FROM becomuna_app;
GRANT SELECT ON assessment_result_reviews TO becomuna_app;

ALTER TABLE academic_record_issuances ENABLE ROW LEVEL SECURITY;
ALTER TABLE academic_record_issuances FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON academic_record_issuances FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_student_record(student_record_id,operation_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON academic_record_issuances FROM becomuna_app;
GRANT SELECT ON academic_record_issuances TO becomuna_app;

ALTER TABLE academic_record_grade_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE academic_record_grade_pins FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON academic_record_grade_pins FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_issuance(issuance_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON academic_record_grade_pins FROM becomuna_app;
GRANT SELECT ON academic_record_grade_pins TO becomuna_app;

ALTER TABLE credit_awards ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_awards FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON credit_awards FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_student_record(student_record_id,operation_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON credit_awards FROM becomuna_app;
GRANT SELECT ON credit_awards TO becomuna_app;

ALTER TABLE conference_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE conference_bookings FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON conference_bookings FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_conference(id,false));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON conference_bookings FROM becomuna_app;
GRANT SELECT ON conference_bookings TO becomuna_app;

ALTER TABLE conference_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE conference_notes FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON conference_notes FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_conference(booking_id,visibility='staff_private'));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON conference_notes FROM becomuna_app;
GRANT SELECT ON conference_notes TO becomuna_app;

ALTER TABLE session_activity_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_activity_responses FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON session_activity_responses FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_attendance(participant_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON session_activity_responses FROM becomuna_app;
GRANT SELECT ON session_activity_responses TO becomuna_app;

ALTER TABLE verified_learning_time ENABLE ROW LEVEL SECURITY;
ALTER TABLE verified_learning_time FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON verified_learning_time FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_class_enrollment_permission(class_enrollment_id,'read_academic_record'));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON verified_learning_time FROM becomuna_app;
GRANT SELECT ON verified_learning_time TO becomuna_app;

-- Session-backed, scoped write commands. No general table mutation privilege.
-- The trusted service supplies a session identifier and its verified token digest.
-- These commands are SECURITY DEFINER and fail closed on missing/mismatched session.
CREATE FUNCTION becomuna_auth.require_command_actor(p_session uuid,p_token_digest text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s auth_sessions%ROWTYPE; decision record;
BEGIN
 SELECT * INTO s FROM auth_sessions WHERE id=p_session AND token_digest=p_token_digest;
 IF NOT FOUND OR s.actor_person_id IS DISTINCT FROM becomuna_auth.actor() THEN
   RAISE EXCEPTION 'invalid command session' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO decision FROM session_status(s.id,now());
 IF decision.allowed IS DISTINCT FROM true OR decision.represented_person_id IS DISTINCT FROM s.actor_person_id THEN
   RAISE EXCEPTION 'command requires active self context' USING ERRCODE='insufficient_privilege';
 END IF;
 RETURN s.actor_person_id;
END $$;

CREATE FUNCTION becomuna_auth.record_attendance(p_session uuid,p_token_digest text,p_participant uuid,p_revision uuid,p_expected_head uuid,p_state text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; ce class_enrollments%ROWTYPE; sp session_participants%ROWTYPE; prior session_attendance%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_token_digest);
 SELECT * INTO sp FROM session_participants WHERE id=p_participant FOR UPDATE;
 SELECT * INTO ce FROM class_enrollments WHERE id=sp.class_enrollment_id;
 IF NOT FOUND OR NOT becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'write_attendance')
    OR NOT EXISTS(SELECT 1 FROM session_staff WHERE session_id=sp.session_id AND person_id=actor_id) THEN
   RAISE EXCEPTION 'attendance command not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF EXISTS(SELECT 1 FROM session_attendance WHERE id=p_revision AND participant_id=p_participant AND recorded_by=actor_id AND state=p_state AND supersedes_id IS NOT DISTINCT FROM p_expected_head) THEN RETURN p_revision; END IF;
 SELECT * INTO prior FROM session_attendance WHERE participant_id=p_participant AND is_current FOR UPDATE;
 IF prior.id IS DISTINCT FROM p_expected_head THEN RAISE EXCEPTION 'attendance revision conflict' USING ERRCODE='serialization_failure'; END IF;
 IF prior.id IS NOT NULL THEN UPDATE session_attendance SET is_current=false WHERE id=prior.id; END IF;
 INSERT INTO session_attendance(id,participant_id,recorded_by,state,observed_at,supersedes_id,is_current)
 VALUES(p_revision,p_participant,actor_id,p_state,now(),prior.id,true);
 RETURN p_revision;
END $$;

CREATE FUNCTION becomuna_auth.submit_assignment(p_session uuid,p_token_digest text,p_recipient uuid,p_submission uuid,p_revision uuid,p_response jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; recipient assignment_recipients%ROWTYPE; ce class_enrollments%ROWTYPE; ar assignment_revisions%ROWTYPE; a assignments%ROWTYPE; next_attempt integer;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_token_digest);
 SELECT * INTO recipient FROM assignment_recipients WHERE id=p_recipient FOR UPDATE;
 SELECT * INTO ce FROM class_enrollments WHERE id=recipient.class_enrollment_id;
 SELECT * INTO ar FROM assignment_revisions WHERE id=recipient.assignment_revision_id;
 SELECT * INTO a FROM assignments WHERE id=ar.assignment_id;
 IF ce.person_id IS DISTINCT FROM actor_id OR ce.state<>'active' OR a.class_id IS DISTINCT FROM ce.class_id
    OR a.state<>'published' OR ar.published_at IS NULL OR ar.published_at>now()
    OR (ar.due_at IS NOT NULL AND ar.due_at<now()) THEN
   RAISE EXCEPTION 'assignment submission not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF EXISTS(SELECT 1 FROM submissions s JOIN submission_revisions r ON r.submission_id=s.id
   WHERE s.id=p_submission AND s.recipient_id=p_recipient AND r.id=p_revision AND r.response=p_response) THEN RETURN p_submission; END IF;
 SELECT COALESCE(max(attempt_no),0)+1 INTO next_attempt FROM submissions WHERE recipient_id=p_recipient;
 INSERT INTO submissions(id,recipient_id,attempt_no,state) VALUES(p_submission,p_recipient,next_attempt,'submitted');
 INSERT INTO submission_revisions(id,submission_id,revision,response,submitted_at) VALUES(p_revision,p_submission,1,p_response,now());
 RETURN p_submission;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_command_actor(uuid,text) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.record_attendance(uuid,text,uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.submit_assignment(uuid,text,uuid,uuid,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_attendance(uuid,text,uuid,uuid,uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_assignment(uuid,text,uuid,uuid,uuid,jsonb) TO becomuna_app;
-- Session tokens are never readable via the application role.
REVOKE SELECT ON auth_sessions FROM becomuna_app;
GRANT SELECT(id,created_at,account_id,expires_at,revoked_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method,registered_device_id,site_id,device_policy_id,shared_device) ON auth_sessions TO becomuna_app;

-- Authorized guardian, registrar and facilitator commands.
CREATE FUNCTION becomuna_auth.has_role_permission(p_operation uuid,p_deployment uuid,p_class uuid,p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM role_assignments ra JOIN role_permissions rp ON rp.role_id=ra.role_id
 JOIN permissions p ON p.id=rp.permission_id WHERE ra.person_id=becomuna_auth.actor() AND p.code=p_permission
 AND ra.revoked_at IS NULL AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
 AND becomuna_auth.scope_matches(ra.scope_id,p_operation,p_deployment,p_class))
$$;
CREATE FUNCTION becomuna_auth.book_conference(p_session uuid,p_digest text,p_slot uuid,p_learner uuid,p_booking uuid,p_replace uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; sl conference_slots%ROWTYPE; series conference_series%ROWTYPE; ev calendar_events%ROWTYPE; old conference_bookings%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 IF p_learner IS NULL OR (actor_id<>p_learner AND NOT EXISTS(
  SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=actor_id AND ga.dependent_id=p_learner
   AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now()) AND ga.revoked_at IS NULL
   AND ga.scope @> '{"conference":true}'::jsonb
 )) THEN RAISE EXCEPTION 'conference learner not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(SELECT 1 FROM conference_bookings
  WHERE id=p_booking AND slot_id=p_slot AND booker_id=actor_id
   AND learner_id IS NOT DISTINCT FROM p_learner
   AND previous_booking_id IS NOT DISTINCT FROM p_replace
   AND state='booked') THEN RETURN p_booking; END IF;
 IF EXISTS(SELECT 1 FROM conference_bookings WHERE id=p_booking) THEN
  RAISE EXCEPTION 'conference command payload conflict' USING ERRCODE='unique_violation';
 END IF;
 IF p_replace IS NOT NULL THEN
  SELECT * INTO old FROM conference_bookings WHERE id=p_replace FOR UPDATE;
  IF NOT FOUND OR old.booker_id<>actor_id OR old.learner_id IS DISTINCT FROM p_learner THEN
   RAISE EXCEPTION 'conference replacement not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 END IF;
 SELECT * INTO sl FROM conference_slots WHERE id=p_slot FOR UPDATE;
 SELECT * INTO series FROM conference_series WHERE id=sl.series_id;
 SELECT * INTO ev FROM calendar_events WHERE id=sl.event_id;
 IF series.id IS NULL OR NOT EXISTS(SELECT 1 FROM enrollments e JOIN deployments d ON d.id=e.deployment_id
  WHERE e.person_id=p_learner AND d.operation_id=series.operation_id AND e.state='active'
   AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now()))
 THEN RAISE EXCEPTION 'conference operation not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF series.state<>'published' OR ev.state<>'scheduled' OR ev.starts_at<=now() THEN
  RAISE EXCEPTION 'conference is unavailable' USING ERRCODE='check_violation'; END IF;
 IF p_replace IS NOT NULL AND (old.state<>'booked' OR NOT EXISTS(SELECT 1 FROM conference_slots os WHERE os.id=old.slot_id AND os.series_id=series.id)) THEN
  RAISE EXCEPTION 'conference replacement is unavailable' USING ERRCODE='check_violation'; END IF;
 IF p_replace IS NOT NULL THEN UPDATE conference_bookings SET state='cancelled' WHERE id=old.id; END IF;
 IF EXISTS(SELECT 1 FROM conference_bookings WHERE slot_id=sl.id AND learner_id=p_learner AND state='booked') THEN
  RAISE EXCEPTION 'learner already booked' USING ERRCODE='check_violation'; END IF;
 INSERT INTO conference_bookings(id,slot_id,booker_id,learner_id,previous_booking_id,state)
 VALUES(p_booking,sl.id,actor_id,p_learner,p_replace,'booked');
 RETURN p_booking;
END $$;
CREATE FUNCTION becomuna_auth.cancel_conference(p_session uuid,p_digest text,p_booking uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; b conference_bookings%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO b FROM conference_bookings WHERE id=p_booking FOR UPDATE;
 IF NOT FOUND OR b.booker_id<>actor_id THEN RAISE EXCEPTION 'conference cancellation not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF b.state='cancelled' THEN RETURN b.id; END IF;
 IF b.state<>'booked' THEN RAISE EXCEPTION 'conference is not cancellable' USING ERRCODE='check_violation'; END IF;
 UPDATE conference_bookings SET state='cancelled' WHERE id=b.id;
 RETURN b.id;
END $$;
CREATE FUNCTION becomuna_auth.transfer_class(p_session uuid,p_digest text,p_prior uuid,p_target uuid,p_new uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; prior class_enrollments%ROWTYPE; target classes%ROWTYPE; parent enrollments%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO prior FROM class_enrollments WHERE id=p_prior FOR UPDATE;
 SELECT * INTO target FROM classes WHERE id=p_target;
 IF prior.id IS NULL OR target.id IS NULL OR target.deployment_id<>prior.deployment_id OR
   NOT becomuna_auth.effective_grant(prior.person_id,prior.operation_id,prior.deployment_id,prior.class_id,'write_enrollment') OR
   NOT becomuna_auth.effective_grant(prior.person_id,prior.operation_id,prior.deployment_id,target.id,'write_enrollment')
 THEN RAISE EXCEPTION 'class transfer not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(SELECT 1 FROM class_enrollments WHERE id=p_new AND previous_id=prior.id AND class_id=target.id AND person_id=prior.person_id) THEN RETURN p_new; END IF;
 PERFORM id FROM classes WHERE id IN (prior.class_id,target.id) ORDER BY id FOR UPDATE;
 SELECT * INTO target FROM classes WHERE id=p_target;
 SELECT * INTO parent FROM enrollments WHERE id=prior.enrollment_id FOR SHARE;
 IF prior.state<>'active' OR prior.class_id=target.id OR target.state<>'active' OR
  (target.ends_at IS NOT NULL AND target.ends_at<=now()) OR parent.state<>'active' OR
  (parent.ends_at IS NOT NULL AND parent.ends_at<=now()) OR prior.starts_at>=now()
 THEN RAISE EXCEPTION 'class transfer is unavailable' USING ERRCODE='check_violation'; END IF;
 UPDATE class_enrollments SET state='transferred',ends_at=now() WHERE id=prior.id;
 INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,previous_id,deployment_id,operation_id)
 VALUES(p_new,target.id,parent.id,prior.person_id,'active',prior.credit_mode,now(),prior.id,prior.deployment_id,prior.operation_id);
 RETURN p_new;
END $$;
CREATE FUNCTION becomuna_auth.record_room_presence(p_session uuid,p_digest text,p_block uuid,p_enrollment uuid,p_presence uuid,p_depart boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; b supervision_blocks%ROWTYPE; e enrollments%ROWTYPE; d deployments%ROWTYPE; ev calendar_events%ROWTYPE; presence physical_presence%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO b FROM supervision_blocks WHERE id=p_block FOR UPDATE;
 SELECT * INTO e FROM enrollments WHERE id=p_enrollment;
 SELECT * INTO d FROM deployments WHERE id=e.deployment_id;
 SELECT * INTO ev FROM calendar_events WHERE id=b.event_id;
 IF b.id IS NULL OR e.id IS NULL OR d.operation_id<>b.operation_id OR
  NOT becomuna_auth.effective_grant(e.person_id,b.operation_id,d.id,NULL,'write_presence') OR
  NOT EXISTS(SELECT 1 FROM supervision_staff ss JOIN staff_assignments sa ON sa.id=ss.staff_assignment_id
   WHERE ss.block_id=b.id AND ss.person_id=actor_id AND ss.role='primary' AND ss.released_at IS NULL
    AND ss.assigned_at<=clock_timestamp() AND sa.valid_from<=now() AND (sa.valid_to IS NULL OR sa.valid_to>now())
    AND EXISTS(SELECT 1 FROM supervision_duty_events de WHERE de.supervision_staff_id=ss.id AND de.kind='check_in' AND de.occurred_at<=clock_timestamp()))
 THEN RAISE EXCEPTION 'room presence not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO presence FROM physical_presence WHERE id=p_presence FOR UPDATE;
 IF FOUND THEN
  IF presence.block_id<>b.id OR presence.enrollment_id<>e.id THEN RAISE EXCEPTION 'presence record mismatch' USING ERRCODE='insufficient_privilege'; END IF;
  IF p_depart AND presence.departed_at IS NULL THEN UPDATE physical_presence SET departed_at=clock_timestamp() WHERE id=presence.id; END IF;
  RETURN presence.id;
 END IF;
 IF p_depart OR ev.state<>'scheduled' OR now()<ev.starts_at OR now()>=ev.ends_at OR e.state<>'active' THEN
  RAISE EXCEPTION 'room check-in unavailable' USING ERRCODE='check_violation'; END IF;
 PERFORM id FROM persons WHERE id=e.person_id FOR UPDATE;
 INSERT INTO physical_presence(id,block_id,enrollment_id,person_id,recorded_by,arrived_at)
 VALUES(p_presence,b.id,e.id,e.person_id,actor_id,clock_timestamp());
 RETURN p_presence;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.has_role_permission(uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.book_conference(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.cancel_conference(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.transfer_class(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.record_room_presence(uuid,text,uuid,uuid,uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.book_conference(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.cancel_conference(uuid,text,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.transfer_class(uuid,text,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_room_presence(uuid,text,uuid,uuid,uuid,boolean) TO becomuna_app;

-- Assignment-backed grade revisions and release. Assessment-backed scoring uses its own
-- evidence and review path and must not enter this command.
CREATE FUNCTION becomuna_auth.require_grading_context(p_evaluation uuid,p_actor uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE e evaluations%ROWTYPE; ce class_enrollments%ROWTYPE; item gradebook_items%ROWTYPE;
BEGIN
 SELECT * INTO e FROM evaluations WHERE id=p_evaluation FOR UPDATE;
 SELECT * INTO ce FROM class_enrollments WHERE id=e.class_enrollment_id;
 SELECT * INTO item FROM gradebook_items WHERE id=e.item_id;
 IF e.id IS NULL OR ce.id IS NULL OR item.class_id IS DISTINCT FROM ce.class_id
 OR item.assignment_id IS NULL OR e.administration_key<>'none'
 OR NOT becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'write_gradebook')
 OR NOT EXISTS(SELECT 1 FROM class_staff_assignments ca WHERE ca.class_id=ce.class_id
 AND ca.person_id=p_actor AND ca.role IN ('teacher','instructor','grader')
 AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now()))
 THEN RAISE EXCEPTION 'grading is not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN e.id;
END $$;
CREATE FUNCTION becomuna_auth.grade_submission(p_session uuid,p_digest text,p_evaluation uuid,p_submission_revision uuid,p_revision uuid,p_expected_head integer,p_points numeric,p_feedback text,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; e evaluations%ROWTYPE; item gradebook_items%ROWTYPE; prior evaluation_revisions%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_grading_context(p_evaluation,actor_id);
 SELECT * INTO e FROM evaluations WHERE id=p_evaluation;
 SELECT * INTO item FROM gradebook_items WHERE id=e.item_id;
 IF NOT EXISTS(SELECT 1 FROM submission_revisions sr JOIN submissions s ON s.id=sr.submission_id
 JOIN assignment_recipients r ON r.id=s.recipient_id JOIN assignment_revisions ar ON ar.id=r.assignment_revision_id
 WHERE sr.id=p_submission_revision AND ar.assignment_id=item.assignment_id
 AND r.class_enrollment_id=e.class_enrollment_id AND s.state IN ('submitted','reviewed','returned'))
 THEN RAISE EXCEPTION 'submission evidence does not match gradebook item' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM evaluation_revisions v WHERE v.id=p_revision AND v.evaluation_id=e.id
  AND v.submission_revision_id=p_submission_revision AND v.evaluator_id=actor_id
  AND v.points=p_points AND v.feedback IS NOT DISTINCT FROM p_feedback AND v.override_reason IS NOT DISTINCT FROM p_reason)
 THEN RETURN p_revision; END IF;
 SELECT * INTO prior FROM evaluation_revisions WHERE evaluation_id=e.id ORDER BY revision DESC LIMIT 1;
 IF COALESCE(prior.revision,0) IS DISTINCT FROM p_expected_head THEN
 RAISE EXCEPTION 'grade revision conflict' USING ERRCODE='serialization_failure'; END IF;
 IF prior.id IS NOT NULL AND (p_reason IS NULL OR btrim(p_reason)='') THEN
 RAISE EXCEPTION 'grade correction requires reason' USING ERRCODE='check_violation'; END IF;
 INSERT INTO evaluation_revisions(id,evaluation_id,class_enrollment_id,class_id,administration_key,submission_revision_id,
 revision,points,feedback,state,evaluator_id,recorded_at,disposition,override_reason)
 VALUES(p_revision,e.id,e.class_enrollment_id,e.class_id,'none',p_submission_revision,
 COALESCE(prior.revision,0)+1,p_points,p_feedback,'finalized',actor_id,now(),'scored',p_reason);
 RETURN p_revision;
END $$;
CREATE FUNCTION becomuna_auth.release_grade(p_session uuid,p_digest text,p_revision uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; rev evaluation_revisions%ROWTYPE; e evaluations%ROWTYPE;
        c classes%ROWTYPE; d deployments%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO rev FROM evaluation_revisions WHERE id=p_revision;
 SELECT * INTO e FROM evaluations WHERE id=rev.evaluation_id;
 IF rev.assessment_result_id IS NULL THEN
  PERFORM becomuna_auth.require_grading_context(rev.evaluation_id,actor_id);
 ELSE
  SELECT * INTO c FROM classes WHERE id=e.class_id;
  SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
  IF NOT becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_gradebook')
    OR NOT EXISTS(
     SELECT 1 FROM class_staff_assignments ca
     WHERE ca.class_id=c.id AND ca.person_id=actor_id
       AND ca.role IN ('teacher','instructor','grader')
       AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
    )
  THEN RAISE EXCEPTION 'assessment grade release not authorized'
   USING ERRCODE='insufficient_privilege'; END IF;
 END IF;
 IF rev.state<>'finalized' OR EXISTS(SELECT 1 FROM evaluation_revisions n
 WHERE n.evaluation_id=rev.evaluation_id AND n.revision>rev.revision) THEN
 RAISE EXCEPTION 'grade release requires current finalized revision' USING ERRCODE='check_violation'; END IF;
 IF rev.released_at IS NULL THEN UPDATE evaluation_revisions SET released_at=now() WHERE id=rev.id; END IF;
 RETURN rev.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_grading_context(uuid,uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.grade_submission(uuid,text,uuid,uuid,uuid,integer,numeric,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.release_grade(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.grade_submission(uuid,text,uuid,uuid,uuid,integer,numeric,text,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.release_grade(uuid,text,uuid) TO becomuna_app;

-- Session delivery commands operate on native Classes and scheduled Session occurrences.
CREATE FUNCTION becomuna_auth.require_session_staff(p_class_session uuid,p_actor uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s class_sessions%ROWTYPE; c classes%ROWTYPE; d deployments%ROWTYPE;
BEGIN
 SELECT * INTO s FROM class_sessions WHERE id=p_class_session FOR UPDATE;
 SELECT * INTO c FROM classes WHERE id=s.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF s.id IS NULL OR NOT becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'manage_delivery')
 OR NOT EXISTS(SELECT 1 FROM session_staff WHERE session_id=s.id AND person_id=p_actor AND role IN ('teacher','instructor','facilitator'))
 THEN RAISE EXCEPTION 'session management not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF s.delivery_mode='facilitated' AND NOT EXISTS(
 SELECT 1 FROM supervision_blocks b JOIN supervision_staff ss ON ss.block_id=b.id
 JOIN staff_assignments sa ON sa.id=ss.staff_assignment_id
 WHERE b.event_id=s.event_id AND b.operation_id=d.operation_id AND ss.person_id=p_actor
 AND ss.role='primary' AND ss.released_at IS NULL AND sa.valid_from<=now() AND (sa.valid_to IS NULL OR sa.valid_to>now())
 AND (SELECT de.kind FROM supervision_duty_events de WHERE de.supervision_staff_id=ss.id ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1)='check_in')
 THEN RAISE EXCEPTION 'facilitated session requires checked-in primary staff' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN s.id;
END $$;
CREATE FUNCTION becomuna_auth.open_instructional_session(p_session uuid,p_digest text,p_occurrence uuid,p_run uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; s class_sessions%ROWTYPE; ev calendar_events%ROWTYPE; at_time timestamptz:=clock_timestamp();
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_session_staff(p_occurrence,actor_id);
 SELECT * INTO s FROM class_sessions WHERE id=p_occurrence;
 SELECT * INTO ev FROM calendar_events WHERE id=s.event_id;
 IF EXISTS(SELECT 1 FROM session_delivery_runs WHERE id=p_run AND session_id=s.id AND facilitator_id=actor_id AND state='running') THEN RETURN p_run; END IF;
 IF s.state<>'scheduled' OR ev.state<>'scheduled' OR at_time<ev.starts_at OR at_time>=ev.ends_at
 OR NOT EXISTS(SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id
 WHERE c.id=s.class_id AND c.state='active' AND d.state='active'
 AND (c.ends_at IS NULL OR c.ends_at>at_time) AND (d.ends_at IS NULL OR d.ends_at>at_time))
 THEN RAISE EXCEPTION 'scheduled session unavailable' USING ERRCODE='check_violation'; END IF;
 UPDATE class_sessions SET state='in_progress',actual_start=at_time WHERE id=s.id;
 INSERT INTO session_delivery_runs(id,session_id,delivery_mode,facilitator_id,state,started_at)
 VALUES(p_run,s.id,s.delivery_mode,actor_id,'running',at_time);
 RETURN p_run;
END $$;
CREATE FUNCTION becomuna_auth.finish_instructional_session(p_session uuid,p_digest text,p_run uuid,p_event uuid,p_request uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; r session_delivery_runs%ROWTYPE; s class_sessions%ROWTYPE; at_time timestamptz; next_seq bigint;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run;
 PERFORM becomuna_auth.require_session_staff(r.session_id,actor_id);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run FOR UPDATE;
 SELECT * INTO s FROM class_sessions WHERE id=r.session_id;
 IF r.state='ended' AND EXISTS(SELECT 1 FROM session_control_events ev WHERE ev.id=p_event AND ev.run_id=r.id AND ev.request_key=p_request AND ev.actor_id=becomuna_auth.actor() AND ev.command='end') THEN RETURN r.id; END IF;
 IF r.state<>'running' OR s.state<>'in_progress' THEN RAISE EXCEPTION 'delivery is not running' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM supervision_blocks b JOIN physical_presence pp ON pp.block_id=b.id WHERE b.event_id=s.event_id AND pp.departed_at IS NULL)
 THEN RAISE EXCEPTION 'room has learners still checked in' USING ERRCODE='check_violation'; END IF;
 at_time:=clock_timestamp();
 SELECT COALESCE(max(sequence),0)+1 INTO next_seq FROM session_control_events WHERE run_id=r.id;
 INSERT INTO session_control_events(id,run_id,actor_id,sequence,command,occurred_at,request_key)
 VALUES(p_event,r.id,actor_id,next_seq,'end',at_time,p_request);
 UPDATE session_activity_releases SET closed_at=at_time WHERE run_id=r.id AND closed_at IS NULL;
 UPDATE session_delivery_runs SET state='ended',ended_at=at_time,pairing_digest=NULL,pairing_expires_at=NULL WHERE id=r.id;
 UPDATE class_sessions SET state='completed',actual_end=at_time WHERE id=s.id;
 UPDATE calendar_events SET state='completed' WHERE id=s.event_id;
 UPDATE resource_reservations SET state='released' WHERE event_id=s.event_id AND state IN ('held','confirmed');
 RETURN r.id;
END $$;
CREATE FUNCTION becomuna_auth.accept_room_handoff(p_session uuid,p_digest text,p_block uuid,p_outgoing uuid,p_incoming uuid,p_new_primary uuid,p_event uuid,p_request uuid,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; b supervision_blocks%ROWTYPE; outgoing supervision_staff%ROWTYPE; incoming supervision_staff%ROWTYPE; at_time timestamptz;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO b FROM supervision_blocks WHERE id=p_block FOR UPDATE;
 SELECT * INTO outgoing FROM supervision_staff WHERE id=p_outgoing AND block_id=b.id FOR UPDATE;
 SELECT * INTO incoming FROM supervision_staff WHERE id=p_incoming AND block_id=b.id FOR UPDATE;
 IF incoming.id IS NULL OR outgoing.id IS NULL OR incoming.person_id<>actor_id
 OR NOT becomuna_auth.has_role_permission(b.operation_id,NULL,NULL,'manage_supervision')
 THEN RAISE EXCEPTION 'handoff not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(SELECT 1 FROM supervision_staff ss JOIN supervision_duty_events de ON de.handoff_to_id=ss.id
 WHERE ss.id=p_new_primary AND ss.replaces_id=outgoing.id AND ss.person_id=actor_id AND de.id=p_event AND de.request_key=p_request) THEN RETURN p_new_primary; END IF;
 IF outgoing.role<>'primary' OR incoming.role<>'backup' OR outgoing.released_at IS NOT NULL OR incoming.released_at IS NOT NULL
 OR p_reason IS NULL OR btrim(p_reason)='' OR NOT EXISTS(SELECT 1 FROM calendar_events e WHERE e.id=b.event_id AND e.state='scheduled' AND now()>=e.starts_at AND now()<e.ends_at)
 OR NOT EXISTS(SELECT 1 FROM staff_assignments sa WHERE sa.id=incoming.staff_assignment_id AND sa.valid_from<=now() AND (sa.valid_to IS NULL OR sa.valid_to>now()))
 OR (SELECT de.kind FROM supervision_duty_events de WHERE de.supervision_staff_id=incoming.id ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1) IS DISTINCT FROM 'check_in'
 OR (SELECT de.kind FROM supervision_duty_events de WHERE de.supervision_staff_id=outgoing.id ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1) IS DISTINCT FROM 'check_in'
 OR EXISTS(SELECT 1 FROM staffing_eligibility_decisions ed WHERE ed.staff_assignment_id=incoming.staff_assignment_id AND ed.is_current AND (ed.decision<>'eligible' OR (ed.valid_to IS NOT NULL AND ed.valid_to<=now())))
 THEN RAISE EXCEPTION 'handoff requires active eligible checked-in backup and primary' USING ERRCODE='check_violation'; END IF;
 at_time:=clock_timestamp();
 UPDATE supervision_staff SET released_at=at_time WHERE id IN (outgoing.id,incoming.id);
 INSERT INTO supervision_staff(id,block_id,person_id,role,staff_assignment_id,operation_id,assigned_by,assigned_at,replaces_id,reason)
 VALUES(p_new_primary,b.id,actor_id,'primary',incoming.staff_assignment_id,b.operation_id,actor_id,at_time,outgoing.id,p_reason);
 INSERT INTO supervision_duty_events(id,block_id,person_id,kind,occurred_at,recorded_by,supervision_staff_id,staff_assignment_id,handoff_to_id,request_key)
 VALUES(p_event,b.id,outgoing.person_id,'handoff',at_time,actor_id,outgoing.id,outgoing.staff_assignment_id,p_new_primary,p_request);
 -- The new primary's acceptance inherits the checked-in backup's duty; record the new duty explicitly.
 INSERT INTO supervision_duty_events(id,block_id,person_id,kind,occurred_at,recorded_by,supervision_staff_id,staff_assignment_id,request_key)
 VALUES(p_new_primary,b.id,actor_id,'check_in',at_time,actor_id,p_new_primary,incoming.staff_assignment_id,p_new_primary);
 RETURN p_new_primary;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_session_staff(uuid,uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.open_instructional_session(uuid,text,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.finish_instructional_session(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.accept_room_handoff(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.open_instructional_session(uuid,text,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.finish_instructional_session(uuid,text,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.accept_room_handoff(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text) TO becomuna_app;

-- Ordinary fixed-form assessment: no adaptive selection or managed/proctored administration
-- is implied by this interface. Item maxima and content are pinned from the published version.
CREATE FUNCTION becomuna_auth.start_fixed_assessment(p_session uuid,p_digest text,p_admin uuid,p_enrollment uuid,p_attempt uuid,p_grant uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; ce class_enrollments%ROWTYPE; ad assessment_administrations%ROWTYPE; av assessment_versions%ROWTYPE; next_attempt integer;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO ce FROM class_enrollments WHERE id=p_enrollment FOR UPDATE;
 SELECT * INTO ad FROM assessment_administrations WHERE id=p_admin FOR SHARE;
 SELECT * INTO av FROM assessment_versions WHERE id=ad.assessment_version_id;
 IF ce.person_id IS DISTINCT FROM actor_id OR ce.state<>'active' OR ce.class_id IS DISTINCT FROM ad.class_id
 THEN RAISE EXCEPTION 'assessment enrollment not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(SELECT 1 FROM assessment_attempts WHERE id=p_attempt AND administration_id=ad.id AND class_enrollment_id=ce.id AND access_grant_id IS NOT DISTINCT FROM p_grant) THEN RETURN p_attempt; END IF;
 IF NOT EXISTS(SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id JOIN enrollments e ON e.id=ce.enrollment_id
 WHERE c.id=ce.class_id AND c.state='active' AND d.state='active' AND e.state='active'
 AND (c.starts_at IS NULL OR c.starts_at<=now()) AND (c.ends_at IS NULL OR c.ends_at>now())
 AND (d.starts_at IS NULL OR d.starts_at<=now()) AND (d.ends_at IS NULL OR d.ends_at>now())
 AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now()))
 OR ad.state<>'open' OR ad.opens_at>now() OR (ad.closes_at IS NOT NULL AND ad.closes_at<=now()) OR av.state<>'published'
 OR ad.track_policy_id IS NOT NULL OR ad.course_unit_id IS NOT NULL
 OR EXISTS(SELECT 1 FROM assessment_form_groups WHERE assessment_version_id=av.id)
 OR NOT EXISTS(SELECT 1 FROM assessment_version_items WHERE assessment_version_id=av.id)
 OR EXISTS(SELECT 1 FROM assessment_version_items vi JOIN item_versions iv ON iv.id=vi.item_version_id WHERE vi.assessment_version_id=av.id AND (iv.state<>'published' OR iv.max_points<0))
 THEN RAISE EXCEPTION 'fixed-form assessment unavailable' USING ERRCODE='check_violation'; END IF;
 IF ad.requires_access_grant<>(p_grant IS NOT NULL) OR (p_grant IS NOT NULL AND NOT EXISTS(
 SELECT 1 FROM assessment_access_grants ag WHERE ag.id=p_grant AND ag.administration_id=ad.id AND ag.class_enrollment_id=ce.id
 AND ag.revoked_at IS NULL AND ag.valid_from<=now() AND ag.valid_to>now()))
 THEN RAISE EXCEPTION 'assessment access grant required' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT COALESCE(max(attempt_no),0)+1 INTO next_attempt FROM assessment_attempts WHERE administration_id=ad.id AND class_enrollment_id=ce.id;
 IF av.configuration ? 'max_attempts' AND next_attempt>(av.configuration->>'max_attempts')::integer
 THEN RAISE EXCEPTION 'assessment attempt limit reached' USING ERRCODE='check_violation'; END IF;
 INSERT INTO assessment_attempts(id,administration_id,class_enrollment_id,attempt_no,state,started_at,class_id,purpose,requires_access_grant,access_grant_id)
 VALUES(p_attempt,ad.id,ce.id,next_attempt,'started',clock_timestamp(),ce.class_id,ad.purpose,ad.requires_access_grant,p_grant);
 INSERT INTO assessment_attempt_items(id,attempt_id,item_version_id,position,max_points,version_item_id)
 SELECT gen_random_uuid(),p_attempt,iv.id,vi.position,iv.max_points,vi.id FROM assessment_version_items vi
 JOIN item_versions iv ON iv.id=vi.item_version_id WHERE vi.assessment_version_id=av.id;
 RETURN p_attempt;
END $$;
CREATE FUNCTION becomuna_auth.require_learner_attempt(p_session uuid,p_digest text,p_attempt uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; a assessment_attempts%ROWTYPE; ce class_enrollments%ROWTYPE; ad assessment_administrations%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO a FROM assessment_attempts WHERE id=p_attempt FOR UPDATE;
 SELECT * INTO ce FROM class_enrollments WHERE id=a.class_enrollment_id;
 SELECT * INTO ad FROM assessment_administrations WHERE id=a.administration_id;
 IF ce.person_id IS DISTINCT FROM actor_id OR ce.state<>'active' OR a.id IS NULL
 OR (a.requires_access_grant AND NOT EXISTS(SELECT 1 FROM assessment_access_grants g WHERE g.id=a.access_grant_id AND g.revoked_at IS NULL AND g.valid_from<=now() AND g.valid_to>now()))
 THEN RAISE EXCEPTION 'assessment attempt not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF ad.state<>'open' OR (ad.closes_at IS NOT NULL AND ad.closes_at<=now()) THEN
 RAISE EXCEPTION 'assessment administration closed' USING ERRCODE='check_violation'; END IF;
 RETURN a.id;
END $$;
CREATE FUNCTION becomuna_auth.save_assessment_response(p_session uuid,p_digest text,p_attempt uuid,p_item uuid,p_response_id uuid,p_expected_revision integer,p_response jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE head integer;
BEGIN
 PERFORM becomuna_auth.require_learner_attempt(p_session,p_digest,p_attempt);
 IF NOT EXISTS(SELECT 1 FROM assessment_attempt_items WHERE id=p_item AND attempt_id=p_attempt) THEN
 RAISE EXCEPTION 'assessment item not administered' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM assessment_responses WHERE id=p_response_id AND attempt_id=p_attempt AND attempt_item_id=p_item AND response=p_response) THEN RETURN p_response_id; END IF;
 IF (SELECT state FROM assessment_attempts WHERE id=p_attempt)<>'started' THEN RAISE EXCEPTION 'assessment attempt closed' USING ERRCODE='check_violation'; END IF;
 SELECT COALESCE(max(revision),0) INTO head FROM assessment_responses WHERE attempt_item_id=p_item;
 IF head<>p_expected_revision THEN RAISE EXCEPTION 'assessment response revision conflict' USING ERRCODE='serialization_failure'; END IF;
 INSERT INTO assessment_responses(id,attempt_id,attempt_item_id,revision,response,recorded_at)
 VALUES(p_response_id,p_attempt,p_item,head+1,p_response,clock_timestamp());
 RETURN p_response_id;
END $$;
CREATE FUNCTION becomuna_auth.submit_fixed_assessment(p_session uuid,p_digest text,p_attempt uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.require_learner_attempt(p_session,p_digest,p_attempt);
 IF (SELECT state FROM assessment_attempts WHERE id=p_attempt)='submitted' THEN RETURN p_attempt; END IF;
 IF (SELECT state FROM assessment_attempts WHERE id=p_attempt)<>'started' OR EXISTS(
 SELECT 1 FROM assessment_attempt_items ai WHERE ai.attempt_id=p_attempt AND NOT EXISTS(SELECT 1 FROM assessment_responses r WHERE r.attempt_item_id=ai.id))
 THEN RAISE EXCEPTION 'fixed-form attempt requires all responses' USING ERRCODE='check_violation'; END IF;
 UPDATE assessment_attempts SET state='submitted',submitted_at=clock_timestamp() WHERE id=p_attempt;
 RETURN p_attempt;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.start_fixed_assessment(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.require_learner_attempt(uuid,text,uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.save_assessment_response(uuid,text,uuid,uuid,uuid,integer,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.submit_fixed_assessment(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.start_fixed_assessment(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.save_assessment_response(uuid,text,uuid,uuid,uuid,integer,jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_fixed_assessment(uuid,text,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.my_fixed_assessment_items(
  p_session uuid, p_digest text, p_attempt uuid,
  p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL
)
RETURNS TABLE (
  item_id uuid, item_position integer, max_points numeric,
  prompt jsonb, response_revision integer, response jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; after_position integer;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 IF NOT EXISTS(
  SELECT 1 FROM assessment_attempts a
  JOIN class_enrollments ce ON ce.id=a.class_enrollment_id
  JOIN assessment_administrations ad ON ad.id=a.administration_id
  JOIN classes c ON c.id=ce.class_id
  JOIN deployments d ON d.id=ce.deployment_id
  JOIN enrollments e ON e.id=ce.enrollment_id
  WHERE a.id=p_attempt AND ce.person_id=actor_id AND ce.state='active'
    AND a.state='started' AND c.state='active' AND d.state='active' AND e.state='active'
    AND (c.starts_at IS NULL OR c.starts_at<=now()) AND (c.ends_at IS NULL OR c.ends_at>now())
    AND (d.starts_at IS NULL OR d.starts_at<=now()) AND (d.ends_at IS NULL OR d.ends_at>now())
    AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
    AND ad.state='open' AND ad.opens_at<=now() AND (ad.closes_at IS NULL OR ad.closes_at>now())
    AND (NOT a.requires_access_grant OR EXISTS(
      SELECT 1 FROM assessment_access_grants g
      WHERE g.id=a.access_grant_id AND g.administration_id=ad.id
        AND g.class_enrollment_id=ce.id AND g.revoked_at IS NULL
        AND g.valid_from<=now() AND g.valid_to>now()
    ))
 ) THEN RAISE EXCEPTION 'assessment attempt not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_after IS NOT NULL THEN
  SELECT ai.position INTO after_position FROM assessment_attempt_items ai
  WHERE ai.attempt_id=p_attempt AND ai.id=p_after;
  IF NOT FOUND THEN RAISE EXCEPTION 'assessment cursor not found' USING ERRCODE='no_data_found'; END IF;
 END IF;
 RETURN QUERY
  SELECT ai.id,ai.position,ai.max_points,iv.prompt,COALESCE(r.revision,0),r.response
  FROM assessment_attempt_items ai
  JOIN item_versions iv ON iv.id=ai.item_version_id
  LEFT JOIN LATERAL(
    SELECT ar.revision,ar.response FROM assessment_responses ar
    WHERE ar.attempt_id=p_attempt AND ar.attempt_item_id=ai.id
    ORDER BY ar.revision DESC LIMIT 1
  ) r ON true
  WHERE ai.attempt_id=p_attempt AND (p_after IS NULL OR ai.position>after_position)
  ORDER BY ai.position LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),101);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.my_fixed_assessment_items(uuid,text,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_fixed_assessment_items(uuid,text,uuid,integer,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.require_learning_staff(p_session uuid,p_digest text,p_class uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; c classes%ROWTYPE; d deployments%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO c FROM classes WHERE id=p_class;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF c.id IS NULL OR c.state NOT IN ('active','planned')
 OR NOT becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_gradebook')
 OR NOT EXISTS(
   SELECT 1 FROM class_staff_assignments ca
   WHERE ca.class_id=c.id AND ca.person_id=actor_id
     AND ca.role IN ('teacher','instructor','grader')
     AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
 )
 THEN RAISE EXCEPTION 'learning authoring not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN actor_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_learning_staff(uuid,text,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.class_assignment_enrollments(p_class uuid)
RETURNS TABLE(class_enrollment_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT ce.id FROM class_enrollments ce
 JOIN classes c ON c.id=ce.class_id JOIN deployments d ON d.id=c.deployment_id
 WHERE ce.class_id=p_class AND ce.state='active' AND ce.starts_at<=now()
   AND (ce.ends_at IS NULL OR ce.ends_at>now())
   AND becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_gradebook')
   AND EXISTS(
    SELECT 1 FROM class_staff_assignments ca
    WHERE ca.class_id=c.id AND ca.person_id=becomuna_auth.actor()
      AND ca.role IN ('teacher','instructor','grader')
      AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
   )
 ORDER BY ce.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_assignment_enrollments(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_assignment_enrollments(uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.assignment_authoring_context(p_assignment uuid)
RETURNS TABLE(
 assignment_id uuid,class_id uuid,state text,revision integer,revision_id uuid,published_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT a.id,a.class_id,a.state,r.revision,r.id,r.published_at
 FROM assignments a
 JOIN LATERAL(
   SELECT ar.* FROM assignment_revisions ar
   WHERE ar.assignment_id=a.id ORDER BY ar.revision DESC LIMIT 1
 ) r ON true
 JOIN classes c ON c.id=a.class_id
 JOIN deployments d ON d.id=c.deployment_id
 WHERE a.id=p_assignment
 AND becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_gradebook')
 AND EXISTS(
   SELECT 1 FROM class_staff_assignments ca
   WHERE ca.class_id=c.id AND ca.person_id=becomuna_auth.actor()
     AND ca.role IN ('teacher','instructor','grader')
     AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
 )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.assignment_authoring_context(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.assignment_authoring_context(uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.create_assignment(
 p_session uuid,p_digest text,p_class uuid,p_assignment uuid,p_revision uuid,
 p_title text,p_instructions text,p_due_at timestamptz
)
RETURNS TABLE(assignment_id uuid,revision_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,p_class);
 IF p_title IS NULL OR btrim(p_title)='' OR p_instructions IS NULL OR btrim(p_instructions)='' THEN
  RAISE EXCEPTION 'assignment content is required' USING ERRCODE='check_violation';
 END IF;
 IF EXISTS(
   SELECT 1 FROM assignments a JOIN assignment_revisions r ON r.assignment_id=a.id
   WHERE a.id=p_assignment AND a.class_id=p_class AND a.title=p_title AND a.state='draft'
     AND r.id=p_revision AND r.revision=1 AND r.instructions=p_instructions
     AND r.due_at IS NOT DISTINCT FROM p_due_at AND r.published_at IS NULL
 ) THEN RETURN QUERY SELECT p_assignment,p_revision; RETURN; END IF;
 INSERT INTO assignments(id,class_id,title,state) VALUES(p_assignment,p_class,p_title,'draft');
 INSERT INTO assignment_revisions(id,assignment_id,revision,instructions,due_at)
 VALUES(p_revision,p_assignment,1,p_instructions,p_due_at);
 RETURN QUERY SELECT p_assignment,p_revision;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.create_assignment(uuid,text,uuid,uuid,uuid,text,text,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_assignment(uuid,text,uuid,uuid,uuid,text,text,timestamptz) TO becomuna_app;

CREATE FUNCTION becomuna_auth.update_assignment(
 p_session uuid,p_digest text,p_assignment uuid,p_expected_revision integer,
 p_title text,p_instructions text,p_due_at timestamptz
)
RETURNS TABLE(assignment_id uuid,revision_id uuid,revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE a assignments%ROWTYPE; r assignment_revisions%ROWTYPE;
BEGIN
 SELECT * INTO a FROM assignments WHERE id=p_assignment FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'assignment not found' USING ERRCODE='no_data_found'; END IF;
 PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,a.class_id);
 SELECT * INTO r FROM assignment_revisions WHERE assignment_id=a.id ORDER BY revision DESC LIMIT 1 FOR UPDATE;
 IF a.state<>'draft' OR r.published_at IS NOT NULL THEN
  RAISE EXCEPTION 'published assignment is immutable' USING ERRCODE='check_violation';
 END IF;
 IF r.revision<>p_expected_revision THEN
  RAISE EXCEPTION 'assignment revision conflict' USING ERRCODE='serialization_failure';
 END IF;
 IF p_title IS NULL OR btrim(p_title)='' OR p_instructions IS NULL OR btrim(p_instructions)='' THEN
  RAISE EXCEPTION 'assignment content is required' USING ERRCODE='check_violation';
 END IF;
 UPDATE assignments SET title=p_title WHERE id=a.id;
 UPDATE assignment_revisions SET instructions=p_instructions,due_at=p_due_at WHERE id=r.id;
 RETURN QUERY SELECT a.id,r.id,r.revision;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.update_assignment(uuid,text,uuid,integer,text,text,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.update_assignment(uuid,text,uuid,integer,text,text,timestamptz) TO becomuna_app;

CREATE FUNCTION becomuna_auth.publish_assignment(
 p_session uuid,p_digest text,p_assignment uuid,p_revision uuid,p_gradebook_item uuid,
 p_max_points numeric,p_recipients jsonb
)
RETURNS TABLE(assignment_id uuid,revision_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE a assignments%ROWTYPE; r assignment_revisions%ROWTYPE; ce class_enrollments%ROWTYPE;
        recipient record; recipient_count integer;
BEGIN
 SELECT * INTO a FROM assignments WHERE id=p_assignment FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'assignment not found' USING ERRCODE='no_data_found'; END IF;
 PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,a.class_id);
 SELECT * INTO r FROM assignment_revisions WHERE id=p_revision AND assignment_id=a.id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'assignment revision not found' USING ERRCODE='no_data_found'; END IF;
 IF p_recipients IS NULL OR jsonb_typeof(p_recipients)<>'array' OR jsonb_array_length(p_recipients)=0 THEN
  RAISE EXCEPTION 'assignment recipients are required' USING ERRCODE='check_violation';
 END IF;
 IF a.state='published' THEN
  SELECT count(*) INTO recipient_count FROM jsonb_to_recordset(p_recipients)
   AS rec("recipientId" uuid,"classEnrollmentId" uuid,"evaluationId" uuid)
   JOIN assignment_recipients ar ON ar.id=rec."recipientId"
   JOIN evaluations e ON e.id=rec."evaluationId";
  IF r.published_at IS NOT NULL AND recipient_count=jsonb_array_length(p_recipients)
    AND EXISTS(SELECT 1 FROM gradebook_items i WHERE i.id=p_gradebook_item AND i.class_id=a.class_id
      AND i.assignment_id=a.id AND i.max_points=p_max_points)
  THEN RETURN QUERY SELECT a.id,r.id; RETURN; END IF;
  RAISE EXCEPTION 'published assignment conflict' USING ERRCODE='unique_violation';
 END IF;
 IF a.state<>'draft' OR r.published_at IS NOT NULL OR (r.due_at IS NOT NULL AND r.due_at<=now()) THEN
  RAISE EXCEPTION 'assignment is not publishable' USING ERRCODE='check_violation';
 END IF;
 INSERT INTO gradebook_items(id,class_id,assignment_id,administration_key,title,category,max_points)
 VALUES(p_gradebook_item,a.class_id,a.id,'none',a.title,'assignment',p_max_points);
 FOR recipient IN
  SELECT rec."recipientId" AS recipient_id,rec."classEnrollmentId" AS class_enrollment_id,
         rec."evaluationId" AS evaluation_id
  FROM jsonb_to_recordset(p_recipients)
   AS rec("recipientId" uuid,"classEnrollmentId" uuid,"evaluationId" uuid)
 LOOP
  SELECT * INTO ce FROM class_enrollments WHERE id=recipient.class_enrollment_id;
  IF ce.id IS NULL OR ce.class_id<>a.class_id OR ce.state<>'active'
    OR ce.starts_at>now() OR (ce.ends_at IS NOT NULL AND ce.ends_at<=now())
    OR recipient.recipient_id IS NULL OR recipient.evaluation_id IS NULL
  THEN RAISE EXCEPTION 'assignment recipient is invalid' USING ERRCODE='check_violation'; END IF;
  INSERT INTO assignment_recipients(id,assignment_revision_id,class_enrollment_id)
  VALUES(recipient.recipient_id,r.id,ce.id);
  INSERT INTO evaluations(id,item_id,administration_key,class_enrollment_id,class_id)
  VALUES(recipient.evaluation_id,p_gradebook_item,'none',ce.id,a.class_id);
 END LOOP;
 UPDATE assignment_revisions SET published_at=clock_timestamp() WHERE id=r.id;
 UPDATE assignments SET state='published' WHERE id=a.id;
 RETURN QUERY SELECT a.id,r.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.publish_assignment(uuid,text,uuid,uuid,uuid,numeric,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_assignment(uuid,text,uuid,uuid,uuid,numeric,jsonb) TO becomuna_app;

CREATE FUNCTION becomuna_auth.require_active_study_enrollment(
  p_session uuid,p_digest text,p_enrollment uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 IF NOT EXISTS(
   SELECT 1 FROM class_enrollments ce
   JOIN classes c ON c.id=ce.class_id JOIN deployments d ON d.id=ce.deployment_id
   JOIN enrollments e ON e.id=ce.enrollment_id
   WHERE ce.id=p_enrollment AND ce.person_id=actor_id AND ce.state='active'
     AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
     AND c.state='active' AND d.state='active' AND e.state='active'
     AND (c.starts_at IS NULL OR c.starts_at<=now()) AND (c.ends_at IS NULL OR c.ends_at>now())
     AND (d.starts_at IS NULL OR d.starts_at<=now()) AND (d.ends_at IS NULL OR d.ends_at>now())
     AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
 ) THEN RAISE EXCEPTION 'study enrollment not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN actor_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_active_study_enrollment(uuid,text,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.start_learner_study(
 p_session uuid,p_digest text,p_enrollment uuid,p_study uuid,p_client uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.require_active_study_enrollment(p_session,p_digest,p_enrollment);
 IF EXISTS(SELECT 1 FROM learner_study_sessions WHERE id=p_study
   AND class_enrollment_id=p_enrollment AND auth_session_id=p_session AND client_instance_id=p_client)
 THEN RETURN p_study; END IF;
 INSERT INTO learner_study_sessions(
   id,class_enrollment_id,auth_session_id,client_instance_id,started_at,last_activity_at,state
 ) VALUES(p_study,p_enrollment,p_session,p_client,clock_timestamp(),clock_timestamp(),'active');
 RETURN p_study;
END $$;

CREATE FUNCTION becomuna_auth.record_learner_activity(
 p_session uuid,p_digest text,p_study uuid,p_event uuid,p_activity uuid,
 p_key text,p_kind text,p_occurred timestamptz,p_payload jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE st learner_study_sessions%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO st FROM learner_study_sessions WHERE id=p_study FOR UPDATE;
 IF st.id IS NULL OR st.auth_session_id IS DISTINCT FROM p_session THEN
  RAISE EXCEPTION 'study session not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 PERFORM becomuna_auth.require_active_study_enrollment(p_session,p_digest,st.class_enrollment_id);
 IF EXISTS(SELECT 1 FROM learner_activity_events WHERE id=p_event
   AND study_session_id=p_study AND activity_id=p_activity AND client_event_key=p_key
   AND event_kind=p_kind AND occurred_at=p_occurred AND payload=p_payload)
 THEN RETURN p_event; END IF;
 IF st.state<>'active' OR p_occurred IS NULL OR p_occurred<st.last_activity_at
   OR p_occurred>clock_timestamp() OR p_key IS NULL OR btrim(p_key)=''
   OR p_kind IS NULL OR btrim(p_kind)='' OR p_payload IS NULL
 THEN RAISE EXCEPTION 'invalid study activity' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM learner_activity_events WHERE id=p_event
   OR (study_session_id=p_study AND client_event_key=p_key))
 THEN RAISE EXCEPTION 'activity idempotency conflict' USING ERRCODE='unique_violation'; END IF;
 INSERT INTO learner_activity_events(
   id,class_enrollment_id,study_session_id,activity_id,client_event_key,event_kind,occurred_at,payload
 ) VALUES(p_event,st.class_enrollment_id,p_study,p_activity,p_key,p_kind,p_occurred,p_payload);
 RETURN p_event;
END $$;

CREATE FUNCTION becomuna_auth.end_learner_study(
 p_session uuid,p_digest text,p_study uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; st learner_study_sessions%ROWTYPE; ce class_enrollments%ROWTYPE; ended timestamptz;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO st FROM learner_study_sessions WHERE id=p_study FOR UPDATE;
 SELECT * INTO ce FROM class_enrollments WHERE id=st.class_enrollment_id;
 IF st.id IS NULL OR st.auth_session_id IS DISTINCT FROM p_session OR ce.person_id IS DISTINCT FROM actor_id THEN
  RAISE EXCEPTION 'study session not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF st.state='ended' THEN RETURN p_study; END IF;
 IF st.state<>'active' THEN RAISE EXCEPTION 'study session is closed' USING ERRCODE='check_violation'; END IF;
 ended:=clock_timestamp();
 UPDATE learner_study_sessions
 SET state='ended',ended_at=ended,last_activity_at=GREATEST(last_activity_at,LEAST(ended,ended))
 WHERE id=p_study;
 RETURN p_study;
END $$;

CREATE FUNCTION becomuna_auth.complete_learner_activity(
 p_session uuid,p_digest text,p_study uuid,p_activity uuid,p_completion uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; st learner_study_sessions%ROWTYPE; ce class_enrollments%ROWTYPE;
        completed timestamptz; events jsonb;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO st FROM learner_study_sessions WHERE id=p_study FOR SHARE;
 SELECT * INTO ce FROM class_enrollments WHERE id=st.class_enrollment_id;
 IF st.id IS NULL OR st.auth_session_id IS DISTINCT FROM p_session OR ce.person_id IS DISTINCT FROM actor_id THEN
  RAISE EXCEPTION 'study completion not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT max(e.occurred_at),jsonb_agg(e.id ORDER BY e.occurred_at,e.id)
 INTO completed,events
 FROM learner_activity_events e
 WHERE e.study_session_id=st.id AND e.activity_id=p_activity AND e.event_kind='completed';
 IF completed IS NULL THEN RAISE EXCEPTION 'completion event is required' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM activity_completions WHERE id=p_completion
   AND class_enrollment_id=ce.id AND activity_id=p_activity)
 THEN RETURN p_completion; END IF;
 INSERT INTO activity_completions(id,class_enrollment_id,activity_id,completed_at,basis)
 VALUES(p_completion,ce.id,p_activity,completed,jsonb_build_object(
   'source','authenticated_study','studySessionId',st.id,'eventIds',events
 ));
 RETURN p_completion;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.start_learner_study(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.record_learner_activity(uuid,text,uuid,uuid,uuid,text,text,timestamptz,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.end_learner_study(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.complete_learner_activity(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.start_learner_study(uuid,text,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_learner_activity(uuid,text,uuid,uuid,uuid,text,text,timestamptz,jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.end_learner_study(uuid,text,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.complete_learner_activity(uuid,text,uuid,uuid,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.my_class_curriculum(
 p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
)
RETURNS TABLE(
 activity_id uuid,lesson_id uuid,lesson_title text,unit_id uuid,unit_title text,
 activity_title text,kind text,configuration jsonb,lesson_position integer,
 activity_position integer,completed_at timestamptz,asset_ids uuid[]
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT a.id,l.id,l.title,u.id,u.title,a.title,a.kind,a.configuration,l.position,a.position,
        (SELECT min(ac.completed_at) FROM activity_completions ac JOIN class_enrollments own
          ON own.id=ac.class_enrollment_id
         WHERE own.class_id=p_class AND own.person_id=becomuna_auth.actor() AND ac.activity_id=a.id),
        COALESCE((SELECT array_agg(aa.asset_id ORDER BY aa.position,aa.id)
          FROM activity_assets aa WHERE aa.activity_id=a.id),ARRAY[]::uuid[])
 FROM classes c
 JOIN class_curriculum_adoptions cca ON cca.class_id=c.id
  AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
 JOIN course_adoptions ca ON ca.id=cca.adoption_id
 JOIN course_units u ON u.course_version_id=ca.course_version_id
 JOIN lessons l ON l.unit_id=u.id
 JOIN activities a ON a.lesson_id=l.id
 WHERE c.id=p_class AND (p_after IS NULL OR a.id>p_after)
 AND (
   EXISTS(SELECT 1 FROM class_enrollments ce WHERE ce.class_id=c.id
     AND ce.person_id=becomuna_auth.actor() AND ce.state='active'
     AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now()))
   OR EXISTS(SELECT 1 FROM class_staff_assignments ca2 WHERE ca2.class_id=c.id
     AND ca2.person_id=becomuna_auth.actor()
     AND ca2.valid_from<=now() AND (ca2.valid_to IS NULL OR ca2.valid_to>now()))
 )
 ORDER BY a.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),100)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_class_curriculum(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_class_curriculum(uuid,integer,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.my_learning_progress(p_class uuid)
RETURNS TABLE(
 class_enrollment_id uuid,completed_activity_count integer,activity_count integer,
 active_study_seconds integer,verified_learning_minutes numeric
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH own AS (
  SELECT ce.* FROM class_enrollments ce
  WHERE ce.class_id=p_class AND ce.person_id=becomuna_auth.actor() AND ce.state='active'
 )
 SELECT own.id,
  (SELECT count(DISTINCT ac.activity_id)::integer FROM activity_completions ac
   WHERE ac.class_enrollment_id=own.id),
  (SELECT count(*)::integer FROM class_curriculum_adoptions cca
    JOIN course_adoptions ca ON ca.id=cca.adoption_id
    JOIN course_units u ON u.course_version_id=ca.course_version_id
    JOIN lessons l ON l.unit_id=u.id JOIN activities a ON a.lesson_id=l.id
    WHERE cca.class_id=p_class AND cca.valid_from<=now()
      AND (cca.valid_to IS NULL OR cca.valid_to>now())),
  (SELECT COALESCE(sum(EXTRACT(EPOCH FROM (
      COALESCE(st.ended_at,st.last_activity_at)-st.started_at
    ))::integer),0)::integer FROM learner_study_sessions st
    WHERE st.class_enrollment_id=own.id),
  (SELECT COALESCE(sum(v.minutes),0) FROM verified_learning_time v
    WHERE v.class_enrollment_id=own.id AND v.is_current AND v.decision='verified')
 FROM own
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_learning_progress(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_learning_progress(uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.my_lesson_notes(
 p_class uuid,p_lesson uuid DEFAULT NULL,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
)
RETURNS TABLE(note_id uuid,lesson_id uuid,body text,revision integer,updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT n.id,n.lesson_id,n.body,n.revision,n.updated_at
 FROM learner_lesson_notes n JOIN class_enrollments ce ON ce.id=n.class_enrollment_id
 WHERE ce.class_id=p_class AND ce.person_id=becomuna_auth.actor()
   AND (p_lesson IS NULL OR n.lesson_id=p_lesson)
   AND (p_after IS NULL OR n.id>p_after)
 ORDER BY n.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),100)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_lesson_notes(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_lesson_notes(uuid,uuid,integer,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.save_lesson_note(
 p_session uuid,p_digest text,p_enrollment uuid,p_lesson uuid,p_note uuid,
 p_expected_revision integer,p_body text
)
RETURNS TABLE(note_id uuid,revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; ce class_enrollments%ROWTYPE; n learner_lesson_notes%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO ce FROM class_enrollments WHERE id=p_enrollment;
 IF ce.id IS NULL OR ce.person_id IS DISTINCT FROM actor_id OR ce.state<>'active' THEN
  RAISE EXCEPTION 'lesson note not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF NOT EXISTS(
  SELECT 1 FROM class_curriculum_adoptions cca
  JOIN course_adoptions ca ON ca.id=cca.adoption_id
  JOIN course_units u ON u.course_version_id=ca.course_version_id
  JOIN lessons l ON l.unit_id=u.id
  WHERE cca.class_id=ce.class_id AND l.id=p_lesson
    AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
 ) THEN RAISE EXCEPTION 'lesson is not in class curriculum' USING ERRCODE='check_violation'; END IF;
 IF p_body IS NULL OR btrim(p_body)='' THEN
  RAISE EXCEPTION 'lesson note is required' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO n FROM learner_lesson_notes
 WHERE class_enrollment_id=p_enrollment AND lesson_id=p_lesson FOR UPDATE;
 IF n.id IS NOT NULL THEN
  IF n.id=p_note AND n.body=p_body THEN RETURN QUERY SELECT n.id,n.revision; RETURN; END IF;
  IF n.revision<>p_expected_revision THEN
   RAISE EXCEPTION 'lesson note revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  UPDATE learner_lesson_notes SET body=p_body,revision=revision+1,updated_at=clock_timestamp()
  WHERE id=n.id RETURNING id,revision INTO n.id,n.revision;
  RETURN QUERY SELECT n.id,n.revision; RETURN;
 END IF;
 IF p_expected_revision<>0 THEN RAISE EXCEPTION 'lesson note revision conflict' USING ERRCODE='serialization_failure'; END IF;
 INSERT INTO learner_lesson_notes(id,class_enrollment_id,lesson_id,body)
 VALUES(p_note,p_enrollment,p_lesson,p_body) RETURNING id,revision INTO n.id,n.revision;
 RETURN QUERY SELECT n.id,n.revision;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.save_lesson_note(uuid,text,uuid,uuid,uuid,integer,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.save_lesson_note(uuid,text,uuid,uuid,uuid,integer,text) TO becomuna_app;

CREATE FUNCTION becomuna_auth.authorized_class_gradebook(
 p_learner uuid,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
)
RETURNS TABLE(
 evaluation_id uuid,item_id uuid,title text,max_points numeric,revision_id uuid,
 points numeric,level text,feedback text,released_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT e.id,i.id,i.title,i.max_points,v.id,v.points,v.level,v.feedback,v.released_at
 FROM evaluations e JOIN gradebook_items i ON i.id=e.item_id
 JOIN class_enrollments ce ON ce.id=e.class_enrollment_id
 JOIN LATERAL(
  SELECT x.* FROM evaluation_revisions x
  WHERE x.evaluation_id=e.id AND x.released_at<=now()
  ORDER BY x.revision DESC LIMIT 1
 ) v ON true
 WHERE ce.person_id=p_learner AND ce.class_id=p_class
  AND (p_learner=becomuna_auth.actor()
   OR becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_gradebook'))
  AND (p_after IS NULL OR e.id>p_after)
 ORDER BY e.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),100)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.authorized_class_gradebook(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.authorized_class_gradebook(uuid,uuid,integer,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.assessment_scoring_responses(
 p_scoring_assignment uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
)
RETURNS TABLE(
 response_id uuid,attempt_id uuid,attempt_item_id uuid,response_revision integer,
 response jsonb,item_version_id uuid,item_position integer,max_points numeric,
 prompt jsonb,scoring_key jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT r.id,r.attempt_id,r.attempt_item_id,r.revision,r.response,ai.item_version_id,
        ai.position,ai.max_points,iv.prompt,k.scoring_key
 FROM assessment_scoring_assignments sa
 JOIN assessment_attempts a ON a.administration_id=sa.administration_id
 JOIN assessment_attempt_items ai ON ai.attempt_id=a.id
 JOIN LATERAL(
   SELECT ar.* FROM assessment_responses ar
   WHERE ar.attempt_item_id=ai.id ORDER BY ar.revision DESC LIMIT 1
 ) r ON true
 JOIN item_versions iv ON iv.id=ai.item_version_id
 LEFT JOIN item_secure_keys k ON k.item_version_id=iv.id
 WHERE sa.id=p_scoring_assignment AND sa.scorer_id=becomuna_auth.actor()
   AND sa.revoked_at IS NULL AND sa.valid_from<=now()
   AND (sa.valid_to IS NULL OR sa.valid_to>now()) AND a.state IN ('submitted','evaluated')
   AND (p_after IS NULL OR r.id>p_after)
   AND EXISTS(
     SELECT 1 FROM role_assignments ra
     WHERE ra.id=sa.role_assignment_id AND ra.person_id=sa.scorer_id
       AND ra.revoked_at IS NULL AND ra.valid_from<=now()
       AND (ra.valid_to IS NULL OR ra.valid_to>now())
       AND becomuna_auth.scope_matches(
         ra.scope_id,
         (SELECT d.operation_id FROM classes c JOIN deployments d ON d.id=c.deployment_id
          WHERE c.id=a.class_id),
         (SELECT c.deployment_id FROM classes c WHERE c.id=a.class_id),
         a.class_id
       )
   )
 ORDER BY r.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),100)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.assessment_scoring_responses(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.assessment_scoring_responses(uuid,integer,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.score_assessment_response(
 p_session uuid,p_digest text,p_scoring_assignment uuid,p_response uuid,p_score uuid,
 p_expected_revision integer,p_points numeric
)
RETURNS TABLE(score_id uuid,revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; sa assessment_scoring_assignments%ROWTYPE;
        r assessment_responses%ROWTYPE; a assessment_attempts%ROWTYPE;
        c classes%ROWTYPE; d deployments%ROWTYPE; head integer;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO sa FROM assessment_scoring_assignments WHERE id=p_scoring_assignment FOR SHARE;
 SELECT * INTO r FROM assessment_responses WHERE id=p_response FOR SHARE;
 SELECT * INTO a FROM assessment_attempts WHERE id=r.attempt_id FOR SHARE;
 SELECT * INTO c FROM classes WHERE id=a.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF sa.id IS NULL OR sa.scorer_id IS DISTINCT FROM actor_id OR sa.administration_id IS DISTINCT FROM a.administration_id
   OR sa.revoked_at IS NOT NULL OR sa.valid_from>now() OR (sa.valid_to IS NOT NULL AND sa.valid_to<=now())
   OR NOT EXISTS(
    SELECT 1 FROM role_assignments ra
    WHERE ra.id=sa.role_assignment_id AND ra.person_id=actor_id
      AND ra.revoked_at IS NULL AND ra.valid_from<=now()
      AND (ra.valid_to IS NULL OR ra.valid_to>now())
      AND becomuna_auth.scope_matches(ra.scope_id,d.operation_id,d.id,c.id)
   )
 THEN RAISE EXCEPTION 'assessment scorer not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF a.state NOT IN ('submitted','evaluated') OR EXISTS(
   SELECT 1 FROM assessment_responses newer
   WHERE newer.attempt_item_id=r.attempt_item_id AND newer.revision>r.revision
 ) THEN RAISE EXCEPTION 'assessment response is not scorable' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM assessment_item_scores s WHERE s.id=p_score
   AND s.response_id=r.id AND s.evaluator_id=actor_id
   AND s.scoring_assignment_id=sa.id AND s.points=p_points)
 THEN RETURN QUERY SELECT p_score,(SELECT s.revision FROM assessment_item_scores s WHERE s.id=p_score); RETURN; END IF;
 SELECT COALESCE(max(revision),0) INTO head FROM assessment_item_scores WHERE response_id=r.id;
 IF head<>p_expected_revision THEN
  RAISE EXCEPTION 'assessment score revision conflict' USING ERRCODE='serialization_failure';
 END IF;
 INSERT INTO assessment_item_scores(
   id,response_id,attempt_id,attempt_item_id,evaluator_id,points,revision,scored_at,scoring_assignment_id
 ) VALUES(p_score,r.id,r.attempt_id,r.attempt_item_id,actor_id,p_points,head+1,clock_timestamp(),sa.id);
 RETURN QUERY SELECT p_score,head+1;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.score_assessment_response(uuid,text,uuid,uuid,uuid,integer,numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.score_assessment_response(uuid,text,uuid,uuid,uuid,integer,numeric) TO becomuna_app;

CREATE FUNCTION becomuna_auth.finalize_assessment_result(
 p_session uuid,p_digest text,p_attempt uuid,p_result uuid,p_expected_revision integer
)
RETURNS TABLE(result_id uuid,revision integer,points numeric,max_points numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; a assessment_attempts%ROWTYPE; c classes%ROWTYPE; d deployments%ROWTYPE;
        head integer; total numeric; maximum numeric; missing integer;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO a FROM assessment_attempts WHERE id=p_attempt FOR UPDATE;
 SELECT * INTO c FROM classes WHERE id=a.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF a.id IS NULL OR a.state NOT IN ('submitted','evaluated')
 OR NOT EXISTS(
  SELECT 1 FROM assessment_scoring_assignments sa JOIN role_assignments ra
   ON ra.id=sa.role_assignment_id AND ra.person_id=actor_id
  WHERE sa.administration_id=a.administration_id AND sa.scorer_id=actor_id
    AND sa.revoked_at IS NULL AND sa.valid_from<=now()
    AND (sa.valid_to IS NULL OR sa.valid_to>now())
    AND ra.revoked_at IS NULL AND ra.valid_from<=now()
    AND (ra.valid_to IS NULL OR ra.valid_to>now())
    AND becomuna_auth.scope_matches(ra.scope_id,d.operation_id,d.id,c.id)
 )
 THEN RAISE EXCEPTION 'assessment finalization not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(SELECT 1 FROM assessment_results r WHERE r.id=p_result AND r.attempt_id=a.id)
 THEN RETURN QUERY SELECT r.id,r.revision,r.points,r.max_points
  FROM assessment_results r WHERE r.id=p_result; RETURN; END IF;
 SELECT COALESCE(max(revision),0) INTO head FROM assessment_results WHERE attempt_id=a.id;
 IF head<>p_expected_revision THEN
  RAISE EXCEPTION 'assessment result revision conflict' USING ERRCODE='serialization_failure';
 END IF;
 SELECT count(*) INTO missing
 FROM assessment_attempt_items ai
 WHERE ai.attempt_id=a.id AND NOT EXISTS(
   SELECT 1 FROM assessment_responses r
   JOIN assessment_item_scores s ON s.response_id=r.id
   WHERE r.attempt_id=a.id AND r.attempt_item_id=ai.id
     AND NOT EXISTS(
       SELECT 1 FROM assessment_responses newer WHERE newer.attempt_item_id=r.attempt_item_id
        AND newer.revision>r.revision
     )
 );
 IF missing<>0 THEN RAISE EXCEPTION 'all responses require current scores' USING ERRCODE='check_violation'; END IF;
 SELECT sum(s.points),sum(ai.max_points) INTO total,maximum
 FROM assessment_attempt_items ai
 JOIN LATERAL(
   SELECT r.* FROM assessment_responses r
   WHERE r.attempt_item_id=ai.id ORDER BY r.revision DESC LIMIT 1
 ) r ON true
 JOIN LATERAL(
   SELECT s.* FROM assessment_item_scores s
   WHERE s.response_id=r.id ORDER BY s.revision DESC LIMIT 1
 ) s ON true
 WHERE ai.attempt_id=a.id;
 INSERT INTO assessment_results(id,attempt_id,revision,points,max_points,finalized_at,evaluator_id)
 VALUES(p_result,a.id,head+1,total,maximum,clock_timestamp(),actor_id);
 INSERT INTO assessment_result_score_pins(id,result_id,attempt_id,attempt_item_id,item_score_id)
 SELECT gen_random_uuid(),p_result,a.id,ai.id,s.id
 FROM assessment_attempt_items ai
 JOIN LATERAL(
  SELECT r.* FROM assessment_responses r
  WHERE r.attempt_item_id=ai.id ORDER BY r.revision DESC LIMIT 1
 ) r ON true
 JOIN LATERAL(
  SELECT s.* FROM assessment_item_scores s
  WHERE s.response_id=r.id ORDER BY s.revision DESC LIMIT 1
 ) s ON true
 WHERE ai.attempt_id=a.id;
 UPDATE assessment_attempts SET state='evaluated' WHERE id=a.id;
 RETURN QUERY SELECT p_result,head+1,total,maximum;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.finalize_assessment_result(uuid,text,uuid,uuid,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.finalize_assessment_result(uuid,text,uuid,uuid,integer) TO becomuna_app;

CREATE FUNCTION becomuna_auth.review_assessment_result(
 p_session uuid,p_digest text,p_result uuid,p_review uuid,p_role_assignment uuid,
 p_decision text,p_reason text,p_evidence uuid
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; r assessment_results%ROWTYPE; a assessment_attempts%ROWTYPE;
        c classes%ROWTYPE; d deployments%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM assessment_results WHERE id=p_result;
 SELECT * INTO a FROM assessment_attempts WHERE id=r.attempt_id;
 SELECT * INTO c FROM classes WHERE id=a.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF r.id IS NULL OR NOT EXISTS(
   SELECT 1 FROM role_assignments ra
   WHERE ra.id=p_role_assignment AND ra.person_id=actor_id
     AND ra.revoked_at IS NULL AND ra.valid_from<=now()
     AND (ra.valid_to IS NULL OR ra.valid_to>now())
     AND becomuna_auth.scope_matches(ra.scope_id,d.operation_id,d.id,c.id)
 ) OR NOT becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_gradebook')
 OR NOT EXISTS(
   SELECT 1 FROM class_staff_assignments ca
   WHERE ca.class_id=c.id AND ca.person_id=actor_id
    AND ca.role IN ('teacher','instructor','grader')
    AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
 )
 THEN RAISE EXCEPTION 'assessment review not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(SELECT 1 FROM assessment_result_reviews v WHERE v.id=p_review
   AND v.result_id=r.id AND v.reviewer_id=actor_id AND v.reviewer_role_id=p_role_assignment
   AND v.decision=p_decision AND v.reason IS NOT DISTINCT FROM p_reason
   AND v.evidence_id IS NOT DISTINCT FROM p_evidence)
 THEN RETURN p_review; END IF;
 IF p_decision NOT IN ('accepted','returned','rejected') OR (p_decision<>'accepted' AND (p_reason IS NULL OR btrim(p_reason)='')) THEN
  RAISE EXCEPTION 'assessment review decision is invalid' USING ERRCODE='check_violation';
 END IF;
 INSERT INTO assessment_result_reviews(
   id,result_id,reviewer_id,reviewer_role_id,decision,reason,evidence_id,decided_at
 ) VALUES(p_review,r.id,actor_id,p_role_assignment,p_decision,p_reason,p_evidence,clock_timestamp());
 RETURN p_review;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.review_assessment_result(uuid,text,uuid,uuid,uuid,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.review_assessment_result(uuid,text,uuid,uuid,uuid,text,text,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.assessment_result_authoring_context(p_result uuid)
RETURNS TABLE(
 result_id uuid,attempt_id uuid,administration_id uuid,class_enrollment_id uuid,class_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT r.id,a.id,a.administration_id,a.class_enrollment_id,a.class_id
 FROM assessment_results r JOIN assessment_attempts a ON a.id=r.attempt_id
 JOIN classes c ON c.id=a.class_id JOIN deployments d ON d.id=c.deployment_id
 WHERE r.id=p_result
 AND becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_gradebook')
 AND EXISTS(
   SELECT 1 FROM class_staff_assignments ca
   WHERE ca.class_id=c.id AND ca.person_id=becomuna_auth.actor()
     AND ca.role IN ('teacher','instructor','grader')
     AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
 )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.assessment_result_authoring_context(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.assessment_result_authoring_context(uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.adopt_assessment_result(
 p_session uuid,p_digest text,p_result uuid,p_review uuid,p_gradebook_item uuid,
 p_evaluation uuid,p_revision uuid,p_expected_head integer,p_feedback text
)
RETURNS TABLE(evaluation_id uuid,revision_id uuid,revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; result assessment_results%ROWTYPE; a assessment_attempts%ROWTYPE;
        ad assessment_administrations%ROWTYPE; review assessment_result_reviews%ROWTYPE;
        ce class_enrollments%ROWTYPE; item gradebook_items%ROWTYPE; eval evaluations%ROWTYPE;
        prior evaluation_revisions%ROWTYPE; head integer;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO result FROM assessment_results WHERE id=p_result;
 SELECT * INTO a FROM assessment_attempts WHERE id=result.attempt_id;
 SELECT * INTO ad FROM assessment_administrations WHERE id=a.administration_id;
 SELECT * INTO review FROM assessment_result_reviews WHERE id=p_review;
 SELECT * INTO ce FROM class_enrollments WHERE id=a.class_enrollment_id;
 PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,a.class_id);
 IF ad.purpose<>'assessed' OR review.id IS NULL OR review.result_id<>result.id
   OR review.decision<>'accepted' OR (ad.requires_result_review AND review.decision<>'accepted')
 THEN RAISE EXCEPTION 'assessment result is not adopted' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO item FROM gradebook_items WHERE id=p_gradebook_item;
 IF item.id IS NULL THEN
  INSERT INTO gradebook_items(
   id,class_id,administration_id,administration_purpose,administration_key,title,category,max_points
  ) VALUES(
   p_gradebook_item,a.class_id,ad.id,'assessed',ad.id::text,
   (SELECT av.configuration->>'title' FROM assessment_versions av
    WHERE av.id=ad.assessment_version_id),'assessment',result.max_points
  );
  SELECT * INTO item FROM gradebook_items WHERE id=p_gradebook_item;
 ELSIF item.class_id IS DISTINCT FROM a.class_id OR item.administration_id IS DISTINCT FROM ad.id THEN
  RAISE EXCEPTION 'assessment gradebook item conflict' USING ERRCODE='unique_violation';
 END IF;
 SELECT * INTO eval FROM evaluations WHERE id=p_evaluation;
 IF eval.id IS NULL THEN
  INSERT INTO evaluations(id,item_id,administration_key,class_enrollment_id,class_id)
  VALUES(p_evaluation,item.id,ad.id::text,ce.id,ce.class_id);
  SELECT * INTO eval FROM evaluations WHERE id=p_evaluation;
 ELSIF eval.item_id<>item.id OR eval.class_enrollment_id<>ce.id THEN
  RAISE EXCEPTION 'assessment evaluation conflict' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(SELECT 1 FROM evaluation_revisions v WHERE v.id=p_revision
   AND v.evaluation_id=eval.id AND v.assessment_result_id=result.id AND v.review_id=review.id)
 THEN RETURN QUERY SELECT eval.id,p_revision,
  (SELECT v.revision FROM evaluation_revisions v WHERE v.id=p_revision); RETURN; END IF;
 SELECT * INTO prior FROM evaluation_revisions WHERE evaluation_id=eval.id
 ORDER BY revision DESC LIMIT 1;
 head:=COALESCE(prior.revision,0);
 IF head<>p_expected_head THEN
  RAISE EXCEPTION 'grade revision conflict' USING ERRCODE='serialization_failure';
 END IF;
 INSERT INTO evaluation_revisions(
  id,evaluation_id,class_enrollment_id,class_id,administration_key,administration_id,
  revision,assessment_result_id,assessment_attempt_id,assessment_purpose,review_id,
  review_decision,points,state,evaluator_id,recorded_at,disposition,feedback
 ) VALUES(
  p_revision,eval.id,ce.id,ce.class_id,ad.id::text,ad.id,head+1,result.id,a.id,'assessed',
  review.id,'accepted',result.points,'finalized',actor_id,clock_timestamp(),'scored',p_feedback
 );
 RETURN QUERY SELECT eval.id,p_revision,head+1;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.adopt_assessment_result(uuid,text,uuid,uuid,uuid,uuid,uuid,integer,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.adopt_assessment_result(uuid,text,uuid,uuid,uuid,uuid,uuid,integer,text) TO becomuna_app;

CREATE FUNCTION becomuna_auth.author_assessment_item(
 p_session uuid,p_digest text,p_bank uuid,p_item uuid,p_version uuid,p_key uuid,
 p_kind text,p_prompt jsonb,p_max_points numeric,p_scoring_key jsonb
)
RETURNS TABLE(item_id uuid,version_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE bank item_banks%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO bank FROM item_banks WHERE id=p_bank;
 IF bank.id IS NULL OR NOT becomuna_auth.actor_has_organization_permission(bank.owner_id,'write_catalog') THEN
  RAISE EXCEPTION 'assessment item authoring not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF EXISTS(SELECT 1 FROM assessment_items i JOIN item_versions v ON v.item_id=i.id
   JOIN item_secure_keys k ON k.item_version_id=v.id
   WHERE i.id=p_item AND i.bank_id=p_bank AND i.kind=p_kind AND v.id=p_version
     AND v.prompt=p_prompt AND v.max_points=p_max_points AND v.state='draft'
     AND k.id=p_key AND k.scoring_key=p_scoring_key)
 THEN RETURN QUERY SELECT p_item,p_version; RETURN; END IF;
 INSERT INTO assessment_items(id,bank_id,kind) VALUES(p_item,p_bank,p_kind);
 INSERT INTO item_versions(id,item_id,revision,prompt,max_points,state)
 VALUES(p_version,p_item,1,p_prompt,p_max_points,'draft');
 INSERT INTO item_secure_keys(id,item_version_id,scoring_key)
 VALUES(p_key,p_version,p_scoring_key);
 RETURN QUERY SELECT p_item,p_version;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.author_assessment_item(uuid,text,uuid,uuid,uuid,uuid,text,jsonb,numeric,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.author_assessment_item(uuid,text,uuid,uuid,uuid,uuid,text,jsonb,numeric,jsonb) TO becomuna_app;

CREATE FUNCTION becomuna_auth.publish_assessment_item(
 p_session uuid,p_digest text,p_version uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v item_versions%ROWTYPE; bank item_banks%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO v FROM item_versions WHERE id=p_version FOR UPDATE;
 SELECT b.* INTO bank FROM item_banks b
 JOIN assessment_items i ON i.bank_id=b.id WHERE i.id=v.item_id;
 IF bank.id IS NULL OR NOT becomuna_auth.actor_has_organization_permission(bank.owner_id,'write_catalog') THEN
  RAISE EXCEPTION 'assessment item publication not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF v.state='published' THEN RETURN v.id; END IF;
 IF v.state<>'draft' OR NOT EXISTS(SELECT 1 FROM item_secure_keys k WHERE k.item_version_id=v.id) THEN
  RAISE EXCEPTION 'assessment item is not publishable' USING ERRCODE='check_violation';
 END IF;
 UPDATE item_versions SET state='published' WHERE id=v.id;
 RETURN v.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.publish_assessment_item(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_assessment_item(uuid,text,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.author_assessment_form(
 p_session uuid,p_digest text,p_owner uuid,p_assessment uuid,p_version uuid,
 p_title text,p_configuration jsonb,p_items jsonb
)
RETURNS TABLE(assessment_id uuid,version_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE item record; item_count integer;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 IF NOT becomuna_auth.actor_has_organization_permission(p_owner,'write_catalog') THEN
  RAISE EXCEPTION 'assessment authoring not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF p_title IS NULL OR btrim(p_title)='' OR p_configuration IS NULL
   OR jsonb_typeof(p_items)<>'array' OR jsonb_array_length(p_items)=0
 THEN RAISE EXCEPTION 'assessment form is incomplete' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM assessments a JOIN assessment_versions v ON v.assessment_id=a.id
   WHERE a.id=p_assessment AND a.owner_id=p_owner AND a.title=p_title
     AND v.id=p_version AND v.configuration=p_configuration AND v.state='draft')
 THEN RETURN QUERY SELECT p_assessment,p_version; RETURN; END IF;
 INSERT INTO assessments(id,owner_id,title) VALUES(p_assessment,p_owner,p_title);
 INSERT INTO assessment_versions(id,assessment_id,revision,configuration,state)
 VALUES(p_version,p_assessment,1,p_configuration,'draft');
 FOR item IN
  SELECT x."versionItemId" AS version_item_id,x."itemVersionId" AS item_version_id,x.position
  FROM jsonb_to_recordset(p_items)
   AS x("versionItemId" uuid,"itemVersionId" uuid,position integer)
  ORDER BY x.position
 LOOP
  IF item.position<1 OR item.version_item_id IS NULL OR item.item_version_id IS NULL OR NOT EXISTS(
   SELECT 1 FROM item_versions iv JOIN assessment_items i ON i.id=iv.item_id
   JOIN item_banks b ON b.id=i.bank_id
   WHERE iv.id=item.item_version_id AND iv.state='published' AND b.owner_id=p_owner
  ) THEN RAISE EXCEPTION 'assessment item is not available' USING ERRCODE='check_violation'; END IF;
  INSERT INTO assessment_version_items(
   id,assessment_version_id,item_version_id,position
  ) VALUES(item.version_item_id,p_version,item.item_version_id,item.position);
 END LOOP;
 SELECT count(*) INTO item_count FROM assessment_version_items WHERE assessment_version_id=p_version;
 IF item_count<>jsonb_array_length(p_items) THEN
  RAISE EXCEPTION 'assessment item positions are invalid' USING ERRCODE='check_violation';
 END IF;
 RETURN QUERY SELECT p_assessment,p_version;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.author_assessment_form(uuid,text,uuid,uuid,uuid,text,jsonb,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.author_assessment_form(uuid,text,uuid,uuid,uuid,text,jsonb,jsonb) TO becomuna_app;

CREATE FUNCTION becomuna_auth.publish_assessment_form(
 p_session uuid,p_digest text,p_version uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v assessment_versions%ROWTYPE; a assessments%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO v FROM assessment_versions WHERE id=p_version FOR UPDATE;
 SELECT * INTO a FROM assessments WHERE id=v.assessment_id;
 IF a.id IS NULL OR NOT becomuna_auth.actor_has_organization_permission(a.owner_id,'write_catalog') THEN
  RAISE EXCEPTION 'assessment publication not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF v.state='published' THEN RETURN v.id; END IF;
 IF v.state<>'draft' OR NOT EXISTS(SELECT 1 FROM assessment_version_items i
   JOIN item_versions iv ON iv.id=i.item_version_id
   WHERE i.assessment_version_id=v.id AND iv.state='published')
 THEN RAISE EXCEPTION 'assessment form is not publishable' USING ERRCODE='check_violation'; END IF;
 UPDATE assessment_versions SET state='published',published_at=clock_timestamp() WHERE id=v.id;
 RETURN v.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.publish_assessment_form(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_assessment_form(uuid,text,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.create_assessment_administration(
 p_session uuid,p_digest text,p_class uuid,p_version uuid,p_administration uuid,
 p_opens_at timestamptz,p_closes_at timestamptz,p_purpose text,
 p_requires_grant boolean,p_requires_review boolean
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE av assessment_versions%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,p_class);
 SELECT * INTO av FROM assessment_versions WHERE id=p_version;
 IF av.id IS NULL OR av.state<>'published'
   OR p_opens_at IS NULL OR (p_closes_at IS NOT NULL AND p_closes_at<=p_opens_at)
 THEN RAISE EXCEPTION 'assessment administration is not available' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM assessment_administrations a WHERE a.id=p_administration
  AND a.assessment_version_id=p_version AND a.class_id=p_class
  AND a.opens_at=p_opens_at AND a.closes_at IS NOT DISTINCT FROM p_closes_at
  AND a.purpose=p_purpose AND a.requires_access_grant=p_requires_grant
  AND a.requires_result_review=p_requires_review)
 THEN RETURN p_administration; END IF;
 INSERT INTO assessment_administrations(
  id,assessment_version_id,class_id,opens_at,closes_at,state,purpose,
  requires_access_grant,requires_result_review
 ) VALUES(
  p_administration,p_version,p_class,p_opens_at,p_closes_at,'draft',p_purpose,
  p_requires_grant,p_requires_review
 );
 RETURN p_administration;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.create_assessment_administration(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz,text,boolean,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_assessment_administration(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz,text,boolean,boolean) TO becomuna_app;

CREATE FUNCTION becomuna_auth.assessment_administration_authoring_context(
 p_administration uuid
)
RETURNS TABLE(administration_id uuid,class_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT ad.id,ad.class_id
 FROM assessment_administrations ad JOIN classes c ON c.id=ad.class_id
 JOIN deployments d ON d.id=c.deployment_id
 WHERE ad.id=p_administration
 AND becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_gradebook')
 AND EXISTS(
   SELECT 1 FROM class_staff_assignments ca
   WHERE ca.class_id=c.id AND ca.person_id=becomuna_auth.actor()
     AND ca.role IN ('teacher','instructor','grader')
     AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
 )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.assessment_administration_authoring_context(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.assessment_administration_authoring_context(uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.open_assessment_administration(
 p_session uuid,p_digest text,p_administration uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE ad assessment_administrations%ROWTYPE;
BEGIN
 SELECT * INTO ad FROM assessment_administrations WHERE id=p_administration FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'assessment administration not found' USING ERRCODE='no_data_found'; END IF;
 PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,ad.class_id);
 IF ad.state='open' THEN RETURN ad.id; END IF;
 IF ad.state<>'draft' OR (ad.closes_at IS NOT NULL AND ad.closes_at<=now()) THEN
  RAISE EXCEPTION 'assessment administration cannot open' USING ERRCODE='check_violation';
 END IF;
 UPDATE assessment_administrations SET state='open' WHERE id=ad.id;
 RETURN ad.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.open_assessment_administration(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.open_assessment_administration(uuid,text,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.appoint_assessment_scorer(
 p_session uuid,p_digest text,p_administration uuid,p_assignment uuid,p_scorer uuid,
 p_role_assignment uuid,p_valid_from timestamptz,p_valid_to timestamptz
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; ad assessment_administrations%ROWTYPE; c classes%ROWTYPE;
        d deployments%ROWTYPE; op operations%ROWTYPE; role_assignment role_assignments%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO ad FROM assessment_administrations WHERE id=p_administration;
 IF NOT FOUND THEN RAISE EXCEPTION 'assessment administration not found' USING ERRCODE='no_data_found'; END IF;
 PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,ad.class_id);
 SELECT * INTO c FROM classes WHERE id=ad.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 SELECT * INTO op FROM operations WHERE id=d.operation_id;
 SELECT * INTO role_assignment FROM role_assignments WHERE id=p_role_assignment;
 IF role_assignment.id IS NULL OR role_assignment.person_id IS DISTINCT FROM p_scorer
   OR role_assignment.revoked_at IS NOT NULL OR role_assignment.valid_from>now()
   OR (role_assignment.valid_to IS NOT NULL AND role_assignment.valid_to<=now())
   OR NOT becomuna_auth.scope_matches(
     role_assignment.scope_id,d.operation_id,d.id,c.id
   )
   OR p_valid_from IS NULL OR (p_valid_to IS NOT NULL AND p_valid_to<=p_valid_from)
 THEN RAISE EXCEPTION 'assessment scorer appointment is invalid' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM assessment_scoring_assignments a
   WHERE a.id=p_assignment AND a.administration_id=ad.id AND a.scorer_id=p_scorer
     AND a.role_assignment_id=p_role_assignment AND a.valid_from=p_valid_from
     AND a.valid_to IS NOT DISTINCT FROM p_valid_to)
 THEN RETURN p_assignment; END IF;
 INSERT INTO assessment_scoring_assignments(
   id,administration_id,scorer_id,appointing_organization_id,appointed_by,
   role_assignment_id,valid_from,valid_to
 ) VALUES(
   p_assignment,ad.id,p_scorer,op.operator_id,actor_id,p_role_assignment,p_valid_from,p_valid_to
 );
 RETURN p_assignment;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.appoint_assessment_scorer(uuid,text,uuid,uuid,uuid,uuid,timestamptz,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.appoint_assessment_scorer(uuid,text,uuid,uuid,uuid,uuid,timestamptz,timestamptz) TO becomuna_app;

CREATE FUNCTION becomuna_auth.grant_assessment_access(
 p_session uuid,p_digest text,p_administration uuid,p_grant uuid,p_enrollment uuid,
 p_valid_from timestamptz,p_valid_to timestamptz,p_evidence uuid
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; ad assessment_administrations%ROWTYPE; ce class_enrollments%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO ad FROM assessment_administrations WHERE id=p_administration;
 IF ad.id IS NULL THEN RAISE EXCEPTION 'assessment administration not found' USING ERRCODE='no_data_found'; END IF;
 PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,ad.class_id);
 SELECT * INTO ce FROM class_enrollments WHERE id=p_enrollment;
 IF ce.id IS NULL OR ce.class_id<>ad.class_id OR ce.state<>'active'
   OR NOT ad.requires_access_grant OR p_valid_from IS NULL OR p_valid_to IS NULL
   OR p_valid_to<=p_valid_from
 THEN RAISE EXCEPTION 'assessment access grant is invalid' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM assessment_access_grants g WHERE g.id=p_grant
   AND g.administration_id=ad.id AND g.class_enrollment_id=ce.id
   AND g.valid_from=p_valid_from AND g.valid_to=p_valid_to)
 THEN RETURN p_grant; END IF;
 INSERT INTO assessment_access_grants(
  id,administration_id,class_enrollment_id,class_id,granted_by,evidence_id,valid_from,valid_to
 ) VALUES(p_grant,ad.id,ce.id,ce.class_id,actor_id,p_evidence,p_valid_from,p_valid_to);
 RETURN p_grant;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.grant_assessment_access(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.grant_assessment_access(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz,uuid) TO becomuna_app;

-- Academic issuance is scoped to the actual issuing operation and student.
CREATE FUNCTION becomuna_auth.issue_transcript(p_session uuid,p_digest text,p_student uuid,p_operation uuid,p_issuance uuid,p_prior uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; sr academic_student_records%ROWTYPE; cap operation_capabilities%ROWTYPE; prev academic_record_issuances%ROWTYPE; snap jsonb;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO sr FROM academic_student_records WHERE id=p_student FOR UPDATE;
 SELECT * INTO cap FROM operation_capabilities WHERE operation_id=p_operation AND capability_code='institutional_academic_record' AND enabled;
 IF sr.id IS NULL OR cap.id IS NULL OR NOT EXISTS(SELECT 1 FROM operations WHERE id=p_operation AND operator_id=sr.institution_id)
 OR NOT becomuna_auth.effective_grant(sr.person_id,p_operation,NULL,NULL,'issue_academic_record')
 THEN RAISE EXCEPTION 'transcript issuance not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(SELECT 1 FROM academic_record_issuances WHERE id=p_issuance AND student_record_id=sr.id AND operation_id=p_operation AND kind='transcript' AND supersedes_id IS NOT DISTINCT FROM p_prior) THEN RETURN p_issuance; END IF;
 IF p_prior IS NOT NULL THEN
 SELECT * INTO prev FROM academic_record_issuances WHERE id=p_prior FOR UPDATE;
 IF prev.id IS NULL OR prev.student_record_id<>sr.id OR prev.operation_id<>p_operation OR prev.kind<>'transcript'
 OR EXISTS(SELECT 1 FROM academic_record_issuances WHERE supersedes_id=prev.id)
 THEN RAISE EXCEPTION 'transcript correction source mismatch' USING ERRCODE='check_violation'; END IF;
 END IF;
 -- Lock the selected official grades so a correction cannot change the snapshot
 -- between aggregation and pin creation.
 PERFORM id FROM official_academic_grades WHERE student_record_id=sr.id AND operation_id=p_operation AND is_current ORDER BY id FOR UPDATE;
 SELECT jsonb_build_object('student_number',sr.student_number,'grades',COALESCE(jsonb_agg(jsonb_build_object('grade_id',g.id,'class_id',ce.class_id,'result',g.result,'credits',
 (SELECT COALESCE(sum(ca.credits),0) FROM credit_awards ca JOIN official_academic_grades cg ON cg.id=ca.grade_id WHERE cg.student_record_id=g.student_record_id AND cg.class_enrollment_id=g.class_enrollment_id AND cg.grade_checkpoint_id=g.grade_checkpoint_id)) ORDER BY g.id),'[]'::jsonb))
 INTO snap FROM official_academic_grades g JOIN class_enrollments ce ON ce.id=g.class_enrollment_id
 WHERE g.student_record_id=sr.id AND g.operation_id=p_operation AND g.is_current;
 IF jsonb_array_length(snap->'grades')=0 THEN RAISE EXCEPTION 'transcript has no adopted grades' USING ERRCODE='check_violation'; END IF;
 INSERT INTO academic_record_issuances(id,student_record_id,issuer_id,operation_id,operation_capability_id,capability_code,capability_enabled,kind,snapshot,issued_at,supersedes_id)
 VALUES(p_issuance,sr.id,sr.institution_id,p_operation,cap.id,cap.capability_code,true,'transcript',snap,clock_timestamp(),p_prior);
 INSERT INTO academic_record_grade_pins(id,issuance_id,grade_id)
 SELECT gen_random_uuid(),p_issuance,id FROM official_academic_grades WHERE student_record_id=sr.id AND operation_id=p_operation AND is_current;
 RETURN p_issuance;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.issue_transcript(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_transcript(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;
-- Scoped API read projections; actor is asserted by the trusted API transaction.
CREATE OR REPLACE FUNCTION becomuna_auth.my_classes(p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(class_enrollment_id uuid, class_id uuid, title text, enrollment_state text, credit_mode text, delivery_mode text, starts_at timestamp with time zone, ends_at timestamp with time zone, deployment_id uuid, operation_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT ce.id,c.id,c.title,ce.state,ce.credit_mode,c.delivery_mode,c.starts_at,c.ends_at,ce.deployment_id,ce.operation_id FROM class_enrollments ce JOIN classes c ON c.id=ce.class_id WHERE ce.person_id=becomuna_auth.actor() AND (p_after IS NULL OR ce.id>p_after) ORDER BY ce.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_classes(integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_classes(integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.class_schedule(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(session_id uuid, state text, delivery_mode text, event_title text, scheduled_start timestamp with time zone, scheduled_end timestamp with time zone, actual_start timestamp with time zone, actual_end timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT s.id,s.state,s.delivery_mode,e.title,e.starts_at,e.ends_at,s.actual_start,s.actual_end FROM class_sessions s LEFT JOIN calendar_events e ON e.id=s.event_id WHERE s.class_id=p_class AND (p_after IS NULL OR s.id>p_after) AND (EXISTS(SELECT 1 FROM class_enrollments ce WHERE ce.class_id=p_class AND ce.person_id=becomuna_auth.actor() AND ce.state IN ('active','pending') AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())) OR EXISTS(SELECT 1 FROM class_staff_assignments a WHERE a.class_id=p_class AND a.person_id=becomuna_auth.actor() AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now()))) ORDER BY s.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.class_schedule(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_schedule(uuid,integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_assignments(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(recipient_id uuid, assignment_id uuid, title text, revision_id uuid, instructions jsonb, due_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT ar.id,a.id,a.title,r.id,to_jsonb(r.instructions),r.due_at FROM assignment_recipients ar JOIN class_enrollments ce ON ce.id=ar.class_enrollment_id JOIN assignment_revisions r ON r.id=ar.assignment_revision_id JOIN assignments a ON a.id=r.assignment_id WHERE ce.person_id=becomuna_auth.actor() AND ce.class_id=p_class AND r.published_at<=now() AND (p_after IS NULL OR ar.id>p_after) ORDER BY ar.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_assignments(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_assignments(uuid,integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_gradebook(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(evaluation_id uuid, item_id uuid, title text, max_points numeric, revision_id uuid, points numeric, level text, feedback text, released_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT e.id,i.id,i.title,i.max_points,v.id,v.points,v.level,v.feedback,v.released_at FROM evaluations e JOIN gradebook_items i ON i.id=e.item_id JOIN class_enrollments ce ON ce.id=e.class_enrollment_id JOIN LATERAL (SELECT x.* FROM evaluation_revisions x WHERE x.evaluation_id=e.id AND x.released_at<=now() ORDER BY x.revision DESC LIMIT 1) v ON true WHERE ce.person_id=becomuna_auth.actor() AND ce.class_id=p_class AND (p_after IS NULL OR e.id>p_after) ORDER BY e.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_gradebook(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_gradebook(uuid,integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_participation(p_class uuid)
 RETURNS TABLE(allowed boolean, code text, detail text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT d.* FROM classes c JOIN class_enrollments ce ON ce.class_id=c.id CROSS JOIN LATERAL participation_decision(ce.person_id,c.id,now()) d WHERE c.id=p_class AND ce.person_id=becomuna_auth.actor() AND ce.state IN ('pending','active') AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now()) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_participation(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_participation(uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_benefit_balance(p_benefit uuid)
 RETURNS TABLE(benefit_id uuid, unit text, currency text, authorized_quantity numeric, remaining numeric, valid_from timestamp with time zone, valid_to timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT b.id,b.unit,b.currency,b.authorized_quantity,learner_benefit_remaining(b.id,now()),b.valid_from,b.valid_to FROM learner_benefits b WHERE b.id=p_benefit AND b.person_id=becomuna_auth.actor() $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_benefit_balance(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_benefit_balance(uuid) TO becomuna_app;

-- Persona dashboard and personal commerce projections.
CREATE OR REPLACE FUNCTION becomuna_auth.my_teaching_classes(p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(class_id uuid, title text, delivery_mode text, state text, deployment_id uuid, operation_id uuid, starts_at timestamp with time zone, ends_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT c.id,c.title,c.delivery_mode,c.state,c.deployment_id,d.operation_id,c.starts_at,c.ends_at FROM classes c JOIN deployments d ON d.id=c.deployment_id WHERE (p_after IS NULL OR c.id>p_after) AND (EXISTS(SELECT 1 FROM class_staff_assignments a WHERE a.class_id=c.id AND a.person_id=becomuna_auth.actor() AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now())) OR EXISTS(SELECT 1 FROM class_sessions s JOIN session_staff ss ON ss.session_id=s.id WHERE s.class_id=c.id AND ss.person_id=becomuna_auth.actor())) ORDER BY c.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_teaching_classes(integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_teaching_classes(integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.class_roster(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(class_enrollment_id uuid, person_id uuid, given_name text, family_name text, state text, credit_mode text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT ce.id,ce.person_id,p.given_name,p.family_name,ce.state,ce.credit_mode FROM class_enrollments ce JOIN persons p ON p.id=ce.person_id WHERE ce.class_id=p_class AND (p_after IS NULL OR ce.id>p_after) AND becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_learner') ORDER BY ce.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.class_roster(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_roster(uuid,integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_conferences(p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(booking_id uuid, series_id uuid, title text, state text, learner_id uuid, starts_at timestamp with time zone, ends_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT b.id,s.id,s.title,b.state,b.learner_id,e.starts_at,e.ends_at FROM conference_bookings b JOIN conference_slots sl ON sl.id=b.slot_id JOIN conference_series s ON s.id=sl.series_id JOIN calendar_events e ON e.id=sl.event_id WHERE (p_after IS NULL OR b.id>p_after) AND becomuna_auth.can_read_conference(b.id,false) ORDER BY b.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_conferences(integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_conferences(integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_dependents(p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(authority_id uuid, person_id uuid, given_name text, family_name text, scope jsonb, valid_from timestamp with time zone, valid_to timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT g.id,p.id,p.given_name,p.family_name,g.scope,g.valid_from,g.valid_to FROM guardian_authorities g JOIN persons p ON p.id=g.dependent_id WHERE g.guardian_id=becomuna_auth.actor() AND g.revoked_at IS NULL AND g.valid_from<=now() AND (g.valid_to IS NULL OR g.valid_to>now()) AND (p_after IS NULL OR g.id>p_after) ORDER BY g.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_dependents(integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_dependents(integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_supervision(p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(assignment_id uuid, block_id uuid, operation_id uuid, role text, space_name text, starts_at timestamp with time zone, ends_at timestamp with time zone, assigned_at timestamp with time zone, released_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT ss.id,b.id,b.operation_id,ss.role,sp.name,e.starts_at,e.ends_at,ss.assigned_at,ss.released_at FROM supervision_staff ss JOIN supervision_blocks b ON b.id=ss.block_id JOIN calendar_events e ON e.id=b.event_id JOIN spaces sp ON sp.id=b.space_id WHERE ss.person_id=becomuna_auth.actor() AND (p_after IS NULL OR ss.id>p_after) ORDER BY ss.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_supervision(integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_supervision(integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_invoices(p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(invoice_id uuid, issuer_id uuid, currency text, state text, issued_at timestamp with time zone, total numeric, allocated numeric, outstanding numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT i.id,i.issuer_id,i.currency,i.state,i.issued_at,coalesce(b.total,0),coalesce(b.allocated,0),coalesce(b.outstanding,0) FROM invoices i LEFT JOIN LATERAL (SELECT sum(v.line_amount) total,sum(v.allocated) allocated,sum(v.outstanding) outstanding FROM invoice_lines l CROSS JOIN LATERAL invoice_line_balance(l.id) v WHERE l.invoice_id=i.id AND l.invoice_state<>'void') b ON true WHERE i.payer_person_id=becomuna_auth.actor() AND (p_after IS NULL OR i.id>p_after) ORDER BY i.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_invoices(integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_invoices(integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_entitlements(p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(entitlement_id uuid, offering_version_id uuid, title text, state text, valid_from timestamp with time zone, valid_to timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT e.id,e.offering_version_id,o.title,e.state,e.valid_from,e.valid_to FROM entitlements e JOIN offering_versions v ON v.id=e.offering_version_id JOIN offerings o ON o.id=v.offering_id WHERE e.person_id=becomuna_auth.actor() AND (p_after IS NULL OR e.id>p_after) ORDER BY e.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_entitlements(integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_entitlements(integer,uuid) TO becomuna_app;
