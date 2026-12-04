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
DECLARE actor_id uuid; rev evaluation_revisions%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO rev FROM evaluation_revisions WHERE id=p_revision;
 PERFORM becomuna_auth.require_grading_context(rev.evaluation_id,actor_id);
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
