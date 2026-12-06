-- Unallocated teacher grade finalization. A checkpoint uses one published
-- Class grading policy and immutable released evaluation evidence. No browser
-- calculation, inferred missing grade or hard-coded institutional letter scale.
CREATE FUNCTION becomuna_auth.teacher_period_scope(
 p_session uuid,p_digest text,p_class uuid,p_checkpoint uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE cls public.classes%ROWTYPE; dep public.deployments%ROWTYPE; actor_id uuid;
BEGIN
 SELECT * INTO cls FROM public.classes WHERE id=p_class;
 SELECT * INTO dep FROM public.deployments WHERE id=cls.deployment_id;
 actor_id:=becomuna_auth.require_operation_actor(p_session,p_digest,dep.operation_id,dep.id,p_class,'write_gradebook');
 IF cls.id IS NULL OR cls.state NOT IN ('active','completed')
 OR NOT EXISTS(SELECT 1 FROM public.class_staff_assignments a WHERE a.class_id=p_class AND a.person_id=actor_id
  AND a.role IN ('teacher','instructor','grader') AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now()))
 OR NOT EXISTS(SELECT 1 FROM public.operation_capabilities c WHERE c.operation_id=dep.operation_id
  AND c.capability_code='institutional_academic_record' AND c.enabled)
 OR (p_checkpoint IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.class_grade_checkpoints cp
   JOIN public.grading_periods gp ON gp.id=cp.grading_period_id
   JOIN public.academic_terms t ON t.id=gp.term_id JOIN public.academic_years y ON y.id=t.year_id
   WHERE cp.id=p_checkpoint AND cp.class_id=p_class AND y.operation_id=dep.operation_id
    AND cp.window_start IS NOT NULL AND cp.window_end IS NOT NULL)) THEN
  RAISE EXCEPTION 'teacher checkpoint unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 RETURN actor_id;
END $$;

CREATE FUNCTION becomuna_auth.teacher_report_card_checkpoints(
 p_session uuid,p_digest text,p_class uuid,p_limit integer,p_after uuid
) RETURNS TABLE(checkpoint_id uuid,title text,period_title text,window_start timestamptz,window_end timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.teacher_period_scope(p_session,p_digest,p_class,NULL);
 RETURN QUERY SELECT cp.id,cp.title,gp.title,cp.window_start,cp.window_end
 FROM public.class_grade_checkpoints cp JOIN public.grading_periods gp ON gp.id=cp.grading_period_id
 JOIN public.academic_terms t ON t.id=gp.term_id JOIN public.academic_years y ON y.id=t.year_id
 JOIN public.classes c ON c.id=cp.class_id JOIN public.deployments d ON d.id=c.deployment_id
 WHERE cp.class_id=p_class AND y.operation_id=d.operation_id AND cp.window_start IS NOT NULL AND cp.window_end IS NOT NULL
 AND (p_after IS NULL OR cp.id>p_after) ORDER BY cp.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;

-- Explicit policy format. Descending integer/decimal minimum thresholds, with
-- a zero floor. The highest eligible minimum is the letter grade.
CREATE FUNCTION becomuna_auth.valid_period_grade_bands(p_bands jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE b jsonb; n numeric; mins numeric[]:='{}'; labels text[]:='{}';
BEGIN
 IF jsonb_typeof(p_bands) IS DISTINCT FROM 'array' OR jsonb_array_length(p_bands) NOT BETWEEN 1 AND 30 THEN RETURN false; END IF;
 FOR b IN SELECT value FROM jsonb_array_elements(p_bands) LOOP
  IF jsonb_typeof(b) IS DISTINCT FROM 'object' OR jsonb_typeof(b->'label') IS DISTINCT FROM 'string'
   OR jsonb_typeof(b->'minPercent') IS DISTINCT FROM 'number'
   OR length(btrim(b->>'label')) NOT BETWEEN 1 AND 20 THEN RETURN false; END IF;
  n:=(b->>'minPercent')::numeric;
  IF n<0 OR n>100 OR n<>round(n,6) OR n=ANY(mins) OR btrim(b->>'label')=ANY(labels) THEN RETURN false; END IF;
  mins:=array_append(mins,n); labels:=array_append(labels,btrim(b->>'label'));
 END LOOP;
 RETURN 0=ANY(mins);
END $$;

CREATE FUNCTION becomuna_auth.period_grade_evidence(
 p_class uuid,p_checkpoint uuid,p_enrollment uuid
) RETURNS TABLE(policy_id uuid,grade_result jsonb,pins uuid[],blockers jsonb,preview_token text,prior_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE cp public.class_grade_checkpoints%ROWTYPE; ce public.class_enrollments%ROWTYPE;
 pol public.grading_policy_versions%ROWTYPE; scale public.grading_scale_versions%ROWTYPE;
 item record; ev public.evaluations%ROWTYPE; rev public.evaluation_revisions%ROWTYPE;
 latest_submission uuid; latest_result uuid; latest_attempt uuid; latest_review uuid; reason text;
 earned numeric:=0; possible numeric:=0; pct numeric; label text;
 evidence uuid[]:='{}'; issues jsonb:='[]'; fingerprint jsonb:='[]'; head uuid;
BEGIN
 SELECT * INTO cp FROM public.class_grade_checkpoints WHERE id=p_checkpoint AND class_id=p_class;
 SELECT * INTO ce FROM public.class_enrollments WHERE id=p_enrollment AND class_id=p_class AND credit_mode='credit'
  AND state IN ('active','completed');
 IF cp.id IS NULL OR ce.id IS NULL OR cp.window_start IS NULL OR cp.window_end IS NULL
 OR ce.starts_at>=cp.window_end OR (ce.ends_at IS NOT NULL AND ce.ends_at<=cp.window_start) THEN
   RAISE EXCEPTION 'grade enrollment unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT o.id INTO head FROM public.class_outcomes o WHERE o.class_enrollment_id=ce.id AND o.grade_checkpoint_id=cp.id AND o.kind='grade' AND o.is_current;
 SELECT v.* INTO pol FROM public.class_grading_policies a JOIN public.grading_policy_versions v ON v.id=a.policy_version_id
 JOIN public.grading_policies p ON p.id=v.policy_id JOIN public.operations op ON op.id=ce.operation_id AND op.operator_id=p.owner_id
 WHERE a.class_id=p_class AND a.valid_from<=cp.window_start AND (a.valid_to IS NULL OR a.valid_to>=cp.window_end)
  AND v.state IN ('published','retired');
 SELECT v.* INTO scale FROM public.grading_scale_versions v JOIN public.grading_scales s ON s.id=v.scale_id
 JOIN public.operations op ON op.id=ce.operation_id AND op.operator_id=s.owner_id
 WHERE v.id=pol.scale_version_id AND v.state IN ('published','retired');
 IF pol.id IS NULL OR pol.rules->>'method' IS DISTINCT FROM 'total_points'
 OR pol.rules->>'missing' IS DISTINCT FROM 'block' OR pol.rules->>'excused' IS DISTINCT FROM 'exclude'
 OR NOT coalesce(becomuna_auth.valid_period_grade_bands(scale.rules->'entries'),false) THEN
  issues:=issues||jsonb_build_array(jsonb_build_object('reason','grading_policy_unavailable'));
 END IF;
 -- Published assignment revisions addressed to this learner, plus assessed
 -- administrations applicable to the learner. Unknown track eligibility or
 -- missing gradebook configuration is a blocker rather than silently dropped.
 FOR item IN
  SELECT a.id AS source_id,'assignment'::text AS source_kind,a.title,ar.id AS source_revision,
    gi.id AS item_id,gi.max_points,gi.weight,false AS ambiguous,ar.due_at IS NULL AS unscheduled
  FROM public.assignments a
  JOIN LATERAL(SELECT x.* FROM public.assignment_revisions x
    WHERE x.assignment_id=a.id AND x.published_at<=transaction_timestamp()
    ORDER BY x.revision DESC LIMIT 1) ar ON true
  LEFT JOIN public.gradebook_items gi ON gi.assignment_id=a.id AND gi.class_id=p_class AND gi.administration_key='none'
  WHERE a.class_id=p_class AND a.state IN ('published','closed')
   AND (ar.due_at IS NULL OR (ar.due_at>=cp.window_start AND ar.due_at<cp.window_end))
   AND EXISTS(SELECT 1 FROM public.assignment_recipients r WHERE r.assignment_revision_id=ar.id AND r.class_enrollment_id=ce.id)
  UNION ALL
  SELECT ad.id,'assessment',coalesce(gi.title,'Assessed administration'),ad.assessment_version_id,
   gi.id,gi.max_points,gi.weight,
   ad.track_policy_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.assessment_attempts at
      WHERE at.administration_id=ad.id AND at.class_enrollment_id=ce.id),ad.closes_at IS NULL
  FROM public.assessment_administrations ad
  LEFT JOIN public.gradebook_items gi ON gi.administration_id=ad.id AND gi.class_id=p_class
  WHERE ad.class_id=p_class AND ad.purpose='assessed' AND ad.state IN ('open','closed')
   AND (ad.closes_at IS NULL OR (ad.closes_at>=cp.window_start AND ad.closes_at<cp.window_end))
   AND (NOT ad.requires_access_grant OR EXISTS(SELECT 1 FROM public.assessment_access_grants g
     WHERE g.administration_id=ad.id AND g.class_enrollment_id=ce.id AND g.revoked_at IS NULL
      AND g.valid_from<cp.window_end AND g.valid_to>cp.window_start)
     OR EXISTS(SELECT 1 FROM public.assessment_attempts at WHERE at.administration_id=ad.id AND at.class_enrollment_id=ce.id))
  ORDER BY source_kind,source_id,item_id
 LOOP
  reason:=NULL;
  ev:=NULL; rev:=NULL; latest_submission:=NULL; latest_result:=NULL; latest_attempt:=NULL; latest_review:=NULL;
  IF item.unscheduled THEN reason:='due_date_required';
  ELSIF item.ambiguous THEN reason:='assessment_track_requires_review';
  ELSIF item.item_id IS NULL OR item.max_points IS NULL THEN reason:='gradebook_configuration_missing';
  ELSIF item.weight IS NOT NULL AND item.weight<>1 THEN reason:='weighted_policy_requires_review';
  ELSIF item.max_points=0 THEN CONTINUE;
  ELSE
   SELECT * INTO ev FROM public.evaluations e WHERE e.item_id=item.item_id AND e.class_enrollment_id=ce.id;
   SELECT * INTO rev FROM public.evaluation_revisions r WHERE r.evaluation_id=ev.id ORDER BY r.revision DESC LIMIT 1;
   IF rev.id IS NULL THEN reason:='not_graded';
   ELSIF rev.state<>'finalized' OR rev.released_at IS NULL OR rev.released_at>transaction_timestamp() THEN reason:='not_released';
   ELSIF rev.disposition NOT IN ('scored','excused') THEN reason:='unresolved_'||rev.disposition;
   ELSIF rev.disposition='scored' AND (rev.points IS NULL OR rev.points<0 OR rev.points>item.max_points) THEN reason:='invalid_score';
   ELSIF rev.disposition='scored' AND item.source_kind='assignment' THEN
    SELECT sr.id INTO latest_submission FROM public.assignment_recipients ar
     JOIN public.submissions s ON s.recipient_id=ar.id
     LEFT JOIN LATERAL(SELECT x.id FROM public.submission_revisions x WHERE x.submission_id=s.id ORDER BY x.revision DESC LIMIT 1) sr ON true
     WHERE ar.assignment_revision_id=item.source_revision AND ar.class_enrollment_id=ce.id
     ORDER BY s.attempt_no DESC,s.id DESC LIMIT 1;
    IF latest_submission IS NULL OR latest_submission IS DISTINCT FROM rev.submission_revision_id
     OR NOT EXISTS(SELECT 1 FROM public.submission_revisions sr JOIN public.submissions s ON s.id=sr.submission_id
       WHERE sr.id=latest_submission AND s.state IN ('submitted','returned','reviewed')) THEN reason:='submission_changed'; END IF;
   ELSIF rev.disposition='scored' AND item.source_kind='assessment' THEN
    SELECT at.id INTO latest_attempt FROM public.assessment_attempts at
     WHERE at.administration_id=item.source_id AND at.class_enrollment_id=ce.id ORDER BY at.attempt_no DESC,at.id DESC LIMIT 1;
    SELECT ar.id INTO latest_result FROM public.assessment_results ar WHERE ar.attempt_id=latest_attempt
      ORDER BY ar.revision DESC LIMIT 1;
    IF latest_result IS NULL OR latest_result IS DISTINCT FROM rev.assessment_result_id
     OR NOT EXISTS(SELECT 1 FROM public.assessment_attempts at WHERE at.id=latest_attempt AND at.state='evaluated') THEN
      reason:='assessment_result_changed';
    ELSIF EXISTS(SELECT 1 FROM public.assessment_administrations ad WHERE ad.id=item.source_id AND ad.requires_result_review) THEN
     SELECT ar.id INTO latest_review FROM public.assessment_result_reviews ar WHERE ar.result_id=latest_result ORDER BY ar.decided_at DESC,ar.id DESC LIMIT 1;
     IF latest_review IS NULL OR latest_review IS DISTINCT FROM rev.review_id OR NOT EXISTS(
      SELECT 1 FROM public.assessment_result_reviews ar WHERE ar.id=latest_review AND ar.decision='accepted') THEN reason:='assessment_review_required'; END IF;
    END IF;
   END IF;
  END IF;
  fingerprint:=fingerprint||jsonb_build_array(jsonb_build_object('source',item.source_id,'revision',item.source_revision,
    'item',item.item_id,'maximum',item.max_points,'weight',item.weight,'evaluation',rev.id,
    'submission',latest_submission,'assessmentResult',latest_result,'review',latest_review,'reason',reason));
  IF reason IS NOT NULL THEN
   issues:=issues||jsonb_build_array(jsonb_build_object('itemId',item.item_id,'title',item.title,'reason',reason));
  ELSE
   evidence:=array_append(evidence,rev.id);
   IF rev.disposition='scored' THEN earned:=earned+rev.points; possible:=possible+item.max_points; END IF;
  END IF;
 END LOOP;
 IF possible<=0 THEN issues:=issues||jsonb_build_array(jsonb_build_object('reason','no_scoreable_work')); END IF;
 IF jsonb_array_length(issues)=0 THEN
  pct:=round(100*earned/possible,6);
  SELECT b->>'label' INTO label FROM jsonb_array_elements(scale.rules->'entries') b
   WHERE (b->>'minPercent')::numeric<=pct ORDER BY (b->>'minPercent')::numeric DESC LIMIT 1;
  grade_result:=jsonb_build_object('grade',label,'percentage',pct,'earnedPoints',earned,'possiblePoints',possible,
    'method','total_points','scaleVersionId',scale.id);
 END IF;
 policy_id:=pol.id; pins:=evidence; blockers:=issues; prior_id:=head;
 preview_token:=md5(jsonb_build_object('checkpoint',cp.id,'enrollment',ce.id,'policy',pol.id,'scale',scale.id,
   'prior',head,'fingerprint',fingerprint,'result',grade_result,'blockers',issues)::text);
 RETURN NEXT;
END $$;

CREATE FUNCTION becomuna_auth.preview_teacher_period_grades(
 p_session uuid,p_digest text,p_class uuid,p_checkpoint uuid,p_limit integer,p_after uuid
) RETURNS TABLE(enrollment_id uuid,learner_name text,policy_id uuid,result jsonb,blockers jsonb,preview_token text,prior_id uuid,state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.teacher_period_scope(p_session,p_digest,p_class,p_checkpoint);
 RETURN QUERY SELECT ce.id,concat_ws(' ',p.given_name,p.family_name),e.policy_id,e.grade_result,e.blockers,e.preview_token,e.prior_id,
  CASE WHEN jsonb_array_length(e.blockers)>0 THEN 'blocked'
   WHEN o.id IS NULL THEN 'ready'
   WHEN o.result=e.grade_result AND o.policy_version_id=e.policy_id AND
    ARRAY(SELECT x.evaluation_revision_id FROM public.class_outcome_evidence x WHERE x.outcome_id=o.id AND x.evaluation_revision_id IS NOT NULL ORDER BY x.evaluation_revision_id)
    =ARRAY(SELECT unnest(e.pins) ORDER BY 1) THEN 'finalized'
   ELSE 'correction_ready' END
 FROM public.class_enrollments ce JOIN public.persons p ON p.id=ce.person_id
 JOIN public.class_grade_checkpoints cp ON cp.id=p_checkpoint AND cp.class_id=ce.class_id
 CROSS JOIN LATERAL becomuna_auth.period_grade_evidence(p_class,p_checkpoint,ce.id) e
 LEFT JOIN public.class_outcomes o ON o.id=e.prior_id
 WHERE ce.class_id=p_class AND ce.credit_mode='credit' AND ce.state IN ('active','completed')
 AND ce.starts_at<cp.window_end AND (ce.ends_at IS NULL OR ce.ends_at>cp.window_start)
 AND becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'write_gradebook')
 AND (p_after IS NULL OR ce.id>p_after)
 ORDER BY ce.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;

CREATE FUNCTION becomuna_auth.finalize_teacher_period_grade(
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
  RETURN p_outcome;
 END IF;
 SELECT * INTO cp FROM public.class_grade_checkpoints WHERE id=p_checkpoint FOR SHARE;
 SELECT * INTO gp FROM public.grading_periods WHERE id=cp.grading_period_id FOR SHARE;
 IF cp.window_end>transaction_timestamp() OR (gp.posting_opens_at IS NOT NULL AND gp.posting_opens_at>transaction_timestamp())
 OR (gp.posting_closes_at IS NOT NULL AND gp.posting_closes_at<=transaction_timestamp()) THEN
  RAISE EXCEPTION 'grade finalization window closed' USING ERRCODE='check_violation'; END IF;
 -- Lock evaluation heads before rechecking. Canonical grade commands lock
 -- the evaluation before recording a successor; transaction isolation is
 -- required to be serializable for concurrent changes to eligibility.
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
 RETURN p_outcome;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.teacher_period_scope(uuid,text,uuid,uuid),
 becomuna_auth.valid_period_grade_bands(jsonb),becomuna_auth.period_grade_evidence(uuid,uuid,uuid),
 becomuna_auth.teacher_report_card_checkpoints(uuid,text,uuid,integer,uuid),
 becomuna_auth.preview_teacher_period_grades(uuid,text,uuid,uuid,integer,uuid),
 becomuna_auth.finalize_teacher_period_grade(uuid,text,uuid,uuid,uuid,uuid,text,text) FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.teacher_report_card_checkpoints(uuid,text,uuid,integer,uuid),
 becomuna_auth.preview_teacher_period_grades(uuid,text,uuid,uuid,integer,uuid),
 becomuna_auth.finalize_teacher_period_grade(uuid,text,uuid,uuid,uuid,uuid,text,text) TO becomuna_app;

-- Use the existing institutional grading scales, versions and Class policy
-- bindings. No policy may be edited in place after a grade has used it.
CREATE FUNCTION becomuna_auth.configure_class_period_grading_policy(
 p_session uuid,p_digest text,p_operation uuid,p_class uuid,p_binding uuid,p_policy uuid,p_policy_version uuid,
 p_scale uuid,p_scale_version uuid,p_name text,p_bands jsonb,p_from timestamptz,p_to timestamptz
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; issuer uuid; prior public.class_grading_policies%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.report_card_configuration_scope(p_session,p_digest,p_operation);
 SELECT o.operator_id INTO issuer FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id
 JOIN public.operations o ON o.id=d.operation_id WHERE c.id=p_class AND o.id=p_operation FOR UPDATE OF c;
 IF issuer IS NULL THEN RAISE EXCEPTION 'Class unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF num_nulls(p_binding,p_policy,p_policy_version,p_scale,p_scale_version)>0
 OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 200
 OR NOT coalesce(becomuna_auth.valid_period_grade_bands(p_bands),false)
 OR p_from IS NULL OR NOT isfinite(p_from) OR p_to IS NULL OR NOT isfinite(p_to) OR p_to<=p_from THEN
  RAISE EXCEPTION 'invalid grading policy' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO prior FROM public.class_grading_policies WHERE id=p_binding;
 IF FOUND THEN
  IF prior.class_id<>p_class OR prior.policy_version_id<>p_policy_version OR prior.valid_from<>p_from
   OR prior.valid_to IS DISTINCT FROM p_to OR NOT EXISTS(
    SELECT 1 FROM public.grading_policy_versions v JOIN public.grading_policies p ON p.id=v.policy_id
    JOIN public.grading_scale_versions sv ON sv.id=v.scale_version_id JOIN public.grading_scales s ON s.id=sv.scale_id
    WHERE v.id=p_policy_version AND p.id=p_policy AND p.owner_id=issuer AND p.name=btrim(p_name)
      AND s.id=p_scale AND s.owner_id=issuer AND s.name=btrim(p_name) AND sv.id=p_scale_version
      AND sv.rules=jsonb_build_object('entries',p_bands)
      AND v.rules='{"method":"total_points","missing":"block","excused":"exclude"}'::jsonb)
   THEN RAISE EXCEPTION 'grading policy replay conflict' USING ERRCODE='unique_violation'; END IF;
  RETURN p_binding;
 END IF;
 IF EXISTS(SELECT 1 FROM public.class_grade_checkpoints cp JOIN public.class_outcomes o ON o.grade_checkpoint_id=cp.id
  WHERE cp.class_id=p_class AND o.kind='grade' AND (cp.window_start IS NULL OR cp.window_end IS NULL
   OR tstzrange(cp.window_start,cp.window_end,'[)') && tstzrange(p_from,p_to,'[)'))) THEN
  RAISE EXCEPTION 'grading policy cannot change decided periods' USING ERRCODE='check_violation'; END IF;
 INSERT INTO public.grading_scales(id,owner_id,name,kind) VALUES(p_scale,issuer,btrim(p_name),'letter');
 INSERT INTO public.grading_scale_versions(id,scale_id,revision,rules,state)
 VALUES(p_scale_version,p_scale,1,jsonb_build_object('entries',p_bands),'published');
 INSERT INTO public.grading_policies(id,owner_id,name) VALUES(p_policy,issuer,btrim(p_name));
 INSERT INTO public.grading_policy_versions(id,policy_id,revision,scale_version_id,rules,state)
 VALUES(p_policy_version,p_policy,1,p_scale_version,'{"method":"total_points","missing":"block","excused":"exclude"}','published');
 INSERT INTO public.class_grading_policies(id,class_id,policy_version_id,valid_from,valid_to)
 VALUES(p_binding,p_class,p_policy_version,p_from,p_to);
 INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),actor_id,'report_card.policy_configured','class_grading_policy',p_binding,now(),'{}',p_session);
 RETURN p_binding;
END $$;

CREATE FUNCTION becomuna_auth.list_class_period_grading_policies(
 p_session uuid,p_digest text,p_operation uuid,p_class uuid,p_limit integer,p_after uuid
) RETURNS TABLE(binding_id uuid,policy_version_id uuid,name text,valid_from timestamptz,valid_to timestamptz,
 method text,bands jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.report_card_configuration_scope(p_session,p_digest,p_operation);
 IF NOT EXISTS(SELECT 1 FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id
  WHERE c.id=p_class AND d.operation_id=p_operation) THEN
  RAISE EXCEPTION 'Class unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN QUERY SELECT a.id,v.id,p.name,a.valid_from,a.valid_to,v.rules->>'method',s.rules->'entries'
 FROM public.class_grading_policies a JOIN public.grading_policy_versions v ON v.id=a.policy_version_id
 JOIN public.grading_policies p ON p.id=v.policy_id LEFT JOIN public.grading_scale_versions s ON s.id=v.scale_version_id
 WHERE a.class_id=p_class AND (p_after IS NULL OR a.id>p_after)
 ORDER BY a.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.configure_class_period_grading_policy(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,jsonb,timestamptz,timestamptz),
 becomuna_auth.list_class_period_grading_policies(uuid,text,uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.configure_class_period_grading_policy(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,jsonb,timestamptz,timestamptz),
 becomuna_auth.list_class_period_grading_policies(uuid,text,uuid,uuid,integer,uuid) TO becomuna_app;
