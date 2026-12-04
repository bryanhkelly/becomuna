-- Unallocated Phase 04B candidate. Preserve existing typed evidence tables.
-- Guard exact enrollment lineage on outcome evidence and person lineage on credential evidence.
CREATE FUNCTION becomuna_auth.guard_class_outcome_evidence_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $outcome$
DECLARE expected uuid; actual uuid;
BEGIN
 SELECT class_enrollment_id INTO STRICT expected FROM public.class_outcomes WHERE id=NEW.outcome_id;
 IF NEW.evaluation_revision_id IS NOT NULL THEN
  SELECT class_enrollment_id INTO actual FROM public.evaluation_revisions WHERE id=NEW.evaluation_revision_id;
 ELSIF NEW.attendance_id IS NOT NULL THEN
  SELECT p.class_enrollment_id INTO actual FROM public.session_attendance a JOIN public.session_participants p ON p.id=a.participant_id WHERE a.id=NEW.attendance_id;
 ELSIF NEW.competency_determination_id IS NOT NULL THEN
  SELECT class_enrollment_id INTO actual FROM public.competency_determinations WHERE id=NEW.competency_determination_id;
 ELSIF NEW.activity_completion_id IS NOT NULL THEN
  SELECT class_enrollment_id INTO actual FROM public.activity_completions WHERE id=NEW.activity_completion_id;
 ELSIF NEW.verified_learning_time_id IS NOT NULL THEN
  SELECT class_enrollment_id INTO actual FROM public.verified_learning_time WHERE id=NEW.verified_learning_time_id AND decision='verified';
 ELSIF NEW.correction_request_id IS NOT NULL THEN
  SELECT class_enrollment_id INTO actual FROM public.learning_outcome_correction_requests WHERE id=NEW.correction_request_id;
 END IF;
 IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'outcome evidence enrollment mismatch' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $outcome$;
CREATE FUNCTION becomuna_auth.guard_credential_evidence_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $credential$
DECLARE expected uuid; actual uuid;
BEGIN
 SELECT person_id INTO STRICT expected FROM public.credential_issuances WHERE id=NEW.issuance_id;
 IF TG_TABLE_NAME='credential_outcome_evidence' THEN
  SELECT ce.person_id INTO actual FROM public.class_outcomes o JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id WHERE o.id=NEW.outcome_id;
 ELSIF TG_TABLE_NAME='credential_time_pins' THEN
  SELECT e.person_id INTO actual FROM public.verified_learning_time t JOIN public.enrollments e ON e.id=t.enrollment_id WHERE t.id=NEW.verified_time_id AND t.decision='verified';
 ELSE RAISE EXCEPTION 'unexpected credential evidence source';
 END IF;
 IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'credential evidence learner mismatch' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $credential$;
REVOKE ALL ON FUNCTION becomuna_auth.guard_class_outcome_evidence_lineage(),becomuna_auth.guard_credential_evidence_lineage() FROM PUBLIC,becomuna_app,becomuna_api_runtime;
CREATE TRIGGER class_outcome_evidence_lineage BEFORE INSERT OR UPDATE ON public.class_outcome_evidence FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_class_outcome_evidence_lineage();
CREATE TRIGGER credential_outcome_evidence_lineage BEFORE INSERT OR UPDATE ON public.credential_outcome_evidence FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_credential_evidence_lineage();
CREATE TRIGGER credential_time_pins_lineage BEFORE INSERT OR UPDATE ON public.credential_time_pins FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_credential_evidence_lineage();
