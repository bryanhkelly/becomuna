-- Unallocated report-card workflow. Native Class checkpoints and official
-- academic grade decisions are the sole academic record authority.
-- Registrar preview does not promote assignment scores or unfinalized outcomes.
CREATE FUNCTION becomuna_auth.report_card_period_scope(
 p_session uuid,p_digest text,p_operation uuid,p_class uuid,p_checkpoint uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE dep public.deployments%ROWTYPE; term_id uuid;
BEGIN
 SELECT d.* INTO dep FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id WHERE c.id=p_class;
 IF dep.operation_id IS DISTINCT FROM p_operation THEN
  RAISE EXCEPTION 'report card scope unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,p_operation,dep.id,p_class,'issue_academic_record');
 SELECT gp.term_id INTO term_id FROM public.class_grade_checkpoints cp
 JOIN public.grading_periods gp ON gp.id=cp.grading_period_id
 JOIN public.academic_terms t ON t.id=gp.term_id
 JOIN public.academic_years y ON y.id=t.year_id
 WHERE cp.id=p_checkpoint AND cp.class_id=p_class AND y.operation_id=p_operation;
 IF term_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.operation_capabilities cap
  WHERE cap.operation_id=p_operation AND cap.capability_code='institutional_academic_record' AND cap.enabled) THEN
  RAISE EXCEPTION 'report card period unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 RETURN term_id;
END $$;

CREATE FUNCTION becomuna_auth.report_card_period_preview(
 p_session uuid,p_digest text,p_operation uuid,p_class uuid,p_checkpoint uuid,p_limit integer,p_after uuid
) RETURNS TABLE(enrollment_id uuid,learner_id uuid,learner_name text,student_record_id uuid,
 outcome_id uuid,prior_grade_id uuid,result jsonb,state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE term_key uuid;
BEGIN
 term_key:=becomuna_auth.report_card_period_scope(p_session,p_digest,p_operation,p_class,p_checkpoint);
 RETURN QUERY SELECT ce.id,ce.person_id,concat_ws(' ',p.given_name,p.family_name),sr.id,o.id,g.id,o.result,
 CASE WHEN sr.id IS NULL THEN 'student_record_missing'
      WHEN o.id IS NULL THEN 'grade_not_finalized'
      WHEN g.outcome_id=o.id THEN 'published'
      WHEN g.id IS NOT NULL THEN 'correction_ready'
      ELSE 'ready' END
 FROM public.class_enrollments ce
 JOIN public.persons p ON p.id=ce.person_id
 JOIN public.operations op ON op.id=ce.operation_id
 JOIN public.class_grade_checkpoints cp ON cp.id=p_checkpoint AND cp.class_id=ce.class_id
 LEFT JOIN public.academic_student_records sr ON sr.person_id=ce.person_id AND sr.institution_id=op.operator_id
 LEFT JOIN public.class_outcomes o ON o.class_enrollment_id=ce.id AND o.grade_checkpoint_id=cp.id
  AND o.kind='grade' AND o.is_current AND o.decided_at<=transaction_timestamp()
 LEFT JOIN public.official_academic_grades g ON g.student_record_id=sr.id AND g.class_enrollment_id=ce.id
  AND g.grade_checkpoint_id=cp.id AND g.is_current
 WHERE ce.class_id=p_class AND ce.operation_id=p_operation AND ce.credit_mode='credit'
 AND ce.state IN ('active','completed')
 AND (cp.window_end IS NULL OR ce.starts_at<cp.window_end)
 AND (cp.window_start IS NULL OR ce.ends_at IS NULL OR ce.ends_at>cp.window_start)
 AND (p_after IS NULL OR ce.id>p_after)
 ORDER BY ce.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;

CREATE FUNCTION becomuna_auth.publish_report_card_period(
 p_session uuid,p_digest text,p_operation uuid,p_class uuid,p_checkpoint uuid,p_rows jsonb
) RETURNS TABLE(grade_id uuid,enrollment_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE term_key uuid; row_data record; actual public.class_outcomes%ROWTYPE;
 prior public.official_academic_grades%ROWTYPE; existing public.official_academic_grades%ROWTYPE;
 cp public.class_grade_checkpoints%ROWTYPE; gp public.grading_periods%ROWTYPE; v_grade uuid;
BEGIN
 term_key:=becomuna_auth.report_card_period_scope(p_session,p_digest,p_operation,p_class,p_checkpoint);
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 100 THEN
   RAISE EXCEPTION 'select between one and 100 report card rows' USING ERRCODE='check_violation';
 END IF;
 IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_rows) x
   WHERE jsonb_typeof(x)<>'object' OR NOT (x ?& ARRAY['enrollmentId','studentRecordId','outcomeId','gradeId','priorGradeId'])
   OR EXISTS (SELECT 1 FROM jsonb_object_keys(x) k WHERE k NOT IN ('enrollmentId','studentRecordId','outcomeId','gradeId','priorGradeId'))) THEN
   RAISE EXCEPTION 'invalid report card declaration' USING ERRCODE='check_violation';
 END IF;
 IF (SELECT count(DISTINCT x->>'enrollmentId') FROM jsonb_array_elements(p_rows) x)<>jsonb_array_length(p_rows)
 OR (SELECT count(DISTINCT x->>'gradeId') FROM jsonb_array_elements(p_rows) x)<>jsonb_array_length(p_rows) THEN
   RAISE EXCEPTION 'duplicate report card row' USING ERRCODE='check_violation';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('report-card-period:'||p_checkpoint::text,0));
 SELECT * INTO cp FROM public.class_grade_checkpoints WHERE id=p_checkpoint FOR SHARE;
 SELECT * INTO gp FROM public.grading_periods WHERE id=cp.grading_period_id FOR SHARE;
 FOR row_data IN SELECT * FROM jsonb_to_recordset(p_rows) AS r(
   "enrollmentId" uuid,"studentRecordId" uuid,"outcomeId" uuid,"gradeId" uuid,"priorGradeId" uuid)
   ORDER BY r."enrollmentId"
 LOOP
   IF row_data."studentRecordId" IS NULL OR row_data."outcomeId" IS NULL OR row_data."gradeId" IS NULL THEN
    RAISE EXCEPTION 'report card identifiers required' USING ERRCODE='check_violation';
   END IF;
   SELECT * INTO existing FROM public.official_academic_grades g WHERE g.id=row_data."gradeId";
   IF FOUND THEN
    IF existing.operation_id<>p_operation OR existing.grade_checkpoint_id<>p_checkpoint
      OR existing.class_enrollment_id<>row_data."enrollmentId" OR existing.student_record_id<>row_data."studentRecordId"
      OR existing.outcome_id<>row_data."outcomeId" OR existing.supersedes_id IS DISTINCT FROM row_data."priorGradeId"
      OR existing.actor_id<>becomuna_auth.actor() THEN
     RAISE EXCEPTION 'report card publication replay conflict' USING ERRCODE='unique_violation';
    END IF;
    grade_id:=existing.id; enrollment_id:=existing.class_enrollment_id; RETURN NEXT; CONTINUE;
   END IF;
   IF (gp.posting_opens_at IS NOT NULL AND gp.posting_opens_at>transaction_timestamp())
     OR (gp.posting_closes_at IS NOT NULL AND gp.posting_closes_at<=transaction_timestamp()) THEN
    RAISE EXCEPTION 'grading period posting window is closed' USING ERRCODE='check_violation';
   END IF;
   PERFORM 1 FROM public.class_enrollments ce JOIN public.academic_student_records sr
    ON sr.person_id=ce.person_id JOIN public.operations op ON op.id=ce.operation_id AND op.operator_id=sr.institution_id
    WHERE ce.id=row_data."enrollmentId" AND sr.id=row_data."studentRecordId"
    AND ce.class_id=p_class AND ce.operation_id=p_operation AND ce.credit_mode='credit'
    AND ce.state IN ('active','completed')
    AND (cp.window_end IS NULL OR ce.starts_at<cp.window_end)
    AND (cp.window_start IS NULL OR ce.ends_at IS NULL OR ce.ends_at>cp.window_start) FOR UPDATE OF ce;
   IF NOT FOUND THEN RAISE EXCEPTION 'report card learner unavailable' USING ERRCODE='insufficient_privilege'; END IF;
   SELECT * INTO actual FROM public.class_outcomes o WHERE o.id=row_data."outcomeId" AND o.class_enrollment_id=row_data."enrollmentId"
    AND o.grade_checkpoint_id=p_checkpoint AND o.kind='grade' AND o.is_current AND o.decided_at<=transaction_timestamp() FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'grade preview is stale or not finalized' USING ERRCODE='serialization_failure'; END IF;
   SELECT * INTO prior FROM public.official_academic_grades g WHERE g.student_record_id=row_data."studentRecordId"
    AND g.class_enrollment_id=row_data."enrollmentId" AND g.grade_checkpoint_id=p_checkpoint AND g.is_current FOR UPDATE;
   IF prior.id IS DISTINCT FROM row_data."priorGradeId" OR prior.outcome_id=actual.id THEN
    RAISE EXCEPTION 'official grade preview is stale or already published' USING ERRCODE='serialization_failure';
   END IF;
   v_grade:=becomuna_auth.adopt_official_grade(p_session,p_digest,row_data."gradeId",
     row_data."studentRecordId",actual.id,term_key,prior.id);
   grade_id:=v_grade; enrollment_id:=row_data."enrollmentId"; RETURN NEXT;
 END LOOP;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.report_card_period_scope(uuid,text,uuid,uuid,uuid),
 becomuna_auth.report_card_period_preview(uuid,text,uuid,uuid,uuid,integer,uuid),
 becomuna_auth.publish_report_card_period(uuid,text,uuid,uuid,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.report_card_period_preview(uuid,text,uuid,uuid,uuid,integer,uuid),
 becomuna_auth.publish_report_card_period(uuid,text,uuid,uuid,uuid,jsonb) TO becomuna_app;
