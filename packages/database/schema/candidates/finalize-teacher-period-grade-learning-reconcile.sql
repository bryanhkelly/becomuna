-- Reconcile program learning requirements when a grade outcome is finalized.

CREATE OR REPLACE FUNCTION becomuna_auth.finalize_teacher_period_grade(
 p_session uuid,p_digest text,p_class uuid,p_checkpoint uuid,p_enrollment uuid,p_outcome uuid,p_token text,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; ce public.class_enrollments%ROWTYPE; existing public.class_outcomes%ROWTYPE;
 e record; prior public.class_outcomes%ROWTYPE; cp public.class_grade_checkpoints%ROWTYPE; gp public.grading_periods%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.teacher_period_scope(p_session,p_digest,p_class,p_checkpoint);
 IF current_setting('transaction_isolation')<>'serializable' THEN
  RAISE EXCEPTION 'grade finalization requires serializable transaction' USING ERRCODE='check_violation'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('report-card-period:'||p_checkpoint::text,0));
 SELECT * INTO ce FROM public.class_enrollments WHERE id=p_enrollment AND class_id=p_class FOR UPDATE;
 IF ce.id IS NULL OR NOT becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'write_gradebook') THEN
  RAISE EXCEPTION 'grade enrollment unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO existing FROM public.class_outcomes WHERE id=p_outcome;
 IF FOUND THEN
  IF existing.class_enrollment_id<>ce.id OR existing.grade_checkpoint_id IS DISTINCT FROM p_checkpoint OR existing.actor_id<>actor_id
  OR NOT EXISTS(SELECT 1 FROM public.audit_events a WHERE a.object_id=p_outcome AND a.action='report_card.grade_finalized'
    AND a.details->>'previewToken'=p_token AND a.details->>'reason' IS NOT DISTINCT FROM nullif(btrim(p_reason),'')) THEN
    RAISE EXCEPTION 'grade finalization replay conflict' USING ERRCODE='unique_violation'; END IF;
  PERFORM becomuna_auth.apply_outcome_to_learner_requirements(p_outcome);
  RETURN p_outcome;
 END IF;
 SELECT * INTO cp FROM public.class_grade_checkpoints WHERE id=p_checkpoint FOR SHARE;
 SELECT * INTO gp FROM public.grading_periods WHERE id=cp.grading_period_id FOR SHARE;
 IF cp.window_end>transaction_timestamp() OR (gp.posting_opens_at IS NOT NULL AND gp.posting_opens_at>transaction_timestamp())
 OR (gp.posting_closes_at IS NOT NULL AND gp.posting_closes_at<=transaction_timestamp()) THEN
  RAISE EXCEPTION 'grade finalization window closed' USING ERRCODE='check_violation'; END IF;
 PERFORM id FROM public.evaluations WHERE class_enrollment_id=ce.id ORDER BY id FOR UPDATE;
 SELECT * INTO e FROM becomuna_auth.period_grade_evidence(p_class,p_checkpoint,ce.id);
 IF e.preview_token IS DISTINCT FROM p_token THEN RAISE EXCEPTION 'grade preview changed' USING ERRCODE='serialization_failure'; END IF;
 IF e.grade_result IS NULL OR jsonb_array_length(e.blockers)>0 THEN RAISE EXCEPTION 'grade evidence incomplete' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO prior FROM public.class_outcomes WHERE id=e.prior_id FOR UPDATE;
 IF prior.id IS NOT NULL THEN
  IF prior.result=e.grade_result AND prior.policy_version_id=e.policy_id AND
    ARRAY(SELECT x.evaluation_revision_id FROM public.class_outcome_evidence x WHERE x.outcome_id=prior.id AND x.evaluation_revision_id IS NOT NULL ORDER BY x.evaluation_revision_id)
    =ARRAY(SELECT unnest(e.pins) ORDER BY 1) THEN RAISE EXCEPTION 'grade already finalized' USING ERRCODE='check_violation'; END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'correction reason required' USING ERRCODE='check_violation'; END IF;
  UPDATE public.class_outcomes SET is_current=false WHERE id=prior.id;
 END IF;
 INSERT INTO public.class_outcomes(id,class_enrollment_id,class_id,kind,result,policy_version_id,actor_id,decided_at,grade_checkpoint_id,supersedes_id)
 VALUES(p_outcome,ce.id,p_class,'grade',e.grade_result,e.policy_id,actor_id,clock_timestamp(),p_checkpoint,prior.id);
 INSERT INTO public.class_outcome_evidence(id,outcome_id,evaluation_revision_id)
 SELECT gen_random_uuid(),p_outcome,x FROM unnest(e.pins) x;
 INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),actor_id,'report_card.grade_finalized','class_outcome',p_outcome,clock_timestamp(),
  jsonb_build_object('previewToken',p_token,'reason',nullif(btrim(p_reason),'')),p_session);
 PERFORM becomuna_auth.apply_outcome_to_learner_requirements(p_outcome);
 RETURN p_outcome;
END $$;