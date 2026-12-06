-- Canonical report cards and typed learning credentials: guardian
-- achievement purposes, teacher finalization, period publication, credential
-- authority, Class and deployment awards, private credential artifacts and
-- read projections.
-- Promoted from candidate SQL; apply only through the numbered migration runner.

-- Source: candidates/achievement-guardian-authority.sql
-- Explicit record-purpose extension; existing attendance/learning/gradebook flags
-- do not automatically disclose report cards or credentials.
CREATE OR REPLACE FUNCTION becomuna_auth.establish_guardian_authority(p_session uuid, p_digest text, p_authority uuid, p_organization uuid, p_guardian uuid, p_dependent uuid, p_scope jsonb)
 RETURNS TABLE(authority_id uuid, guardian_id uuid, dependent_id uuid, scope jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  actor_id uuid;
  existing guardian_authorities%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_authority IS NULL OR p_scope IS NULL OR p_guardian IS NULL OR p_dependent IS NULL
     OR p_guardian = p_dependent THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF jsonb_typeof(p_scope) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'invalid guardian permission scope' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_each(p_scope) AS permission(key, value)
    WHERE permission.key NOT IN (
      'attendance', 'conference', 'custody', 'enrollment', 'gradebook',
      'health', 'instruction', 'learning', 'purchase', 'support', 'academic_records', 'credentials'
    ) OR jsonb_typeof(permission.value) IS DISTINCT FROM 'boolean'
  ) THEN
    RAISE EXCEPTION 'invalid guardian permission scope' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM persons WHERE id = p_guardian AND status = 'active')
     OR NOT EXISTS (SELECT 1 FROM persons WHERE id = p_dependent AND status = 'active') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_dependent
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND (ra.valid_from <= now() OR ra.valid_from = 'infinity'::timestamptz)
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- Serialize identical authority IDs before checking the replay payload.
  PERFORM pg_advisory_xact_lock(hashtextextended('guardian-authority:' || p_authority::text, 0));
  SELECT * INTO existing FROM guardian_authorities WHERE id = p_authority;
  IF FOUND THEN
    IF existing.guardian_id IS DISTINCT FROM p_guardian
       OR existing.dependent_id IS DISTINCT FROM p_dependent
       OR existing.scope IS DISTINCT FROM p_scope THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO guardian_authorities (
      id, guardian_id, dependent_id, scope, verified_by, valid_from
    ) VALUES (
      p_authority, p_guardian, p_dependent, p_scope, actor_id, clock_timestamp()
    );
  END IF;
  authority_id := p_authority;
  guardian_id := p_guardian;
  dependent_id := p_dependent;
  scope := p_scope;
  RETURN NEXT;
END $function$;

CREATE FUNCTION becomuna_auth.can_guardian_read_achievement(
  p_subject uuid,p_operation uuid,p_purpose text
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT coalesce(
    p_subject IS NOT NULL AND p_operation IS NOT NULL
    AND p_subject<>becomuna_auth.actor()
    AND p_purpose IN ('academic_records','credentials')
    AND EXISTS (
      SELECT 1 FROM public.guardian_authorities ga
      WHERE ga.guardian_id=becomuna_auth.actor() AND ga.dependent_id=p_subject
        AND ga.revoked_at IS NULL AND ga.valid_from<=transaction_timestamp()
        AND (ga.valid_to IS NULL OR ga.valid_to>transaction_timestamp())
        AND ga.scope @> jsonb_build_object(p_purpose,true)
    )
    AND EXISTS (
      SELECT 1 FROM public.role_assignments ra
      JOIN public.roles r ON r.id=ra.role_id AND r.code='guardian'
      JOIN public.role_permissions rp ON rp.role_id=r.id
      JOIN public.permissions perm ON perm.id=rp.permission_id AND perm.code='guardian_relationship'
      WHERE ra.person_id=becomuna_auth.actor()
        AND ra.revoked_at IS NULL AND ra.valid_from<=transaction_timestamp()
        AND (ra.valid_to IS NULL OR ra.valid_to>transaction_timestamp())
        AND becomuna_auth.scope_matches(ra.scope_id,p_operation,NULL,NULL)
    ),false)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.can_guardian_read_achievement(uuid,uuid,text) FROM PUBLIC;
-- Only the restricted record projections and notification commands call this helper.

-- Source: candidates/report-card-teacher-finalization.sql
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

-- Source: candidates/report-card-period-publication.sql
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

CREATE FUNCTION becomuna_auth.report_card_configuration_scope(
 p_session uuid,p_digest text,p_operation uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid;
BEGIN
 actor_id:=becomuna_auth.require_operation_actor(p_session,p_digest,p_operation,NULL,NULL,'issue_academic_record');
 IF NOT EXISTS(SELECT 1 FROM public.operation_capabilities cap
   WHERE cap.operation_id=p_operation AND cap.capability_code='institutional_academic_record' AND cap.enabled) THEN
   RAISE EXCEPTION 'academic record capability unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 RETURN actor_id;
END $$;

CREATE FUNCTION becomuna_auth.list_report_card_periods(
 p_session uuid,p_digest text,p_operation uuid,p_limit integer,p_after uuid
) RETURNS TABLE(period_id uuid,term_id uuid,term_name text,year_name text,code text,title text,
 starts_on date,ends_on date,posting_opens_at timestamptz,posting_closes_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.report_card_configuration_scope(p_session,p_digest,p_operation);
 RETURN QUERY SELECT gp.id,t.id,t.name,y.name,gp.code,gp.title,gp.starts_on,gp.ends_on,gp.posting_opens_at,gp.posting_closes_at
 FROM public.grading_periods gp JOIN public.academic_terms t ON t.id=gp.term_id
 JOIN public.academic_years y ON y.id=t.year_id
 WHERE y.operation_id=p_operation AND (p_after IS NULL OR gp.id>p_after)
 ORDER BY gp.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;

CREATE FUNCTION becomuna_auth.create_report_card_period(
 p_session uuid,p_digest text,p_operation uuid,p_period uuid,p_term uuid,p_code text,p_title text,
 p_starts date,p_ends date,p_opens timestamptz,p_closes timestamptz
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; term_row public.academic_terms%ROWTYPE; existing public.grading_periods%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.report_card_configuration_scope(p_session,p_digest,p_operation);
 SELECT t.* INTO term_row FROM public.academic_terms t JOIN public.academic_years y ON y.id=t.year_id
 WHERE t.id=p_term AND y.operation_id=p_operation FOR UPDATE OF t;
 IF term_row.id IS NULL THEN RAISE EXCEPTION 'academic term unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_period IS NULL OR p_code IS NULL OR p_code !~ '^[a-zA-Z0-9_-]{1,40}$'
 OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 200
 OR p_starts IS NULL OR p_ends IS NULL OR NOT isfinite(p_starts) OR NOT isfinite(p_ends)
 OR p_starts>p_ends OR p_starts<term_row.starts_on OR p_ends>term_row.ends_on
 OR (p_opens IS NOT NULL AND NOT isfinite(p_opens)) OR (p_closes IS NOT NULL AND NOT isfinite(p_closes))
 OR (p_opens IS NOT NULL AND p_closes IS NOT NULL AND p_opens>=p_closes) THEN
  RAISE EXCEPTION 'invalid grading period' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO existing FROM public.grading_periods WHERE id=p_period;
 IF FOUND THEN
  IF existing.term_id<>p_term OR existing.code<>p_code OR existing.title<>btrim(p_title)
   OR existing.starts_on<>p_starts OR existing.ends_on<>p_ends
   OR existing.posting_opens_at IS DISTINCT FROM p_opens OR existing.posting_closes_at IS DISTINCT FROM p_closes THEN
   RAISE EXCEPTION 'grading period replay conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN p_period;
 END IF;
 INSERT INTO public.grading_periods(id,term_id,code,title,starts_on,ends_on,posting_opens_at,posting_closes_at)
 VALUES(p_period,p_term,p_code,btrim(p_title),p_starts,p_ends,p_opens,p_closes);
 INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),actor_id,'report_card.period_created','grading_period',p_period,now(),'{}',p_session);
 RETURN p_period;
END $$;

CREATE FUNCTION becomuna_auth.list_report_card_checkpoints(
 p_session uuid,p_digest text,p_operation uuid,p_class uuid,p_limit integer,p_after uuid
) RETURNS TABLE(checkpoint_id uuid,period_id uuid,period_title text,title text,kind text,
 window_start timestamptz,window_end timestamptz,posting_opens_at timestamptz,posting_closes_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.report_card_configuration_scope(p_session,p_digest,p_operation);
 IF NOT EXISTS(SELECT 1 FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id
   WHERE c.id=p_class AND d.operation_id=p_operation) THEN
   RAISE EXCEPTION 'Class unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 RETURN QUERY SELECT cp.id,gp.id,gp.title,cp.title,cp.kind,cp.window_start,cp.window_end,gp.posting_opens_at,gp.posting_closes_at
 FROM public.class_grade_checkpoints cp JOIN public.grading_periods gp ON gp.id=cp.grading_period_id
 JOIN public.academic_terms t ON t.id=gp.term_id JOIN public.academic_years y ON y.id=t.year_id
 WHERE cp.class_id=p_class AND y.operation_id=p_operation AND (p_after IS NULL OR cp.id>p_after)
 ORDER BY cp.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;

CREATE FUNCTION becomuna_auth.create_report_card_checkpoint(
 p_session uuid,p_digest text,p_operation uuid,p_class uuid,p_checkpoint uuid,p_period uuid,p_code text,p_title text,
 p_kind text,p_timezone text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; gp public.grading_periods%ROWTYPE; existing public.class_grade_checkpoints%ROWTYPE;
  start_at timestamptz; end_at timestamptz; dep_id uuid;
BEGIN
 actor_id:=becomuna_auth.report_card_configuration_scope(p_session,p_digest,p_operation);
 SELECT c.deployment_id INTO dep_id FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id
  WHERE c.id=p_class AND d.operation_id=p_operation AND c.state IN ('planned','active','completed') FOR UPDATE OF c;
 SELECT g.* INTO gp FROM public.grading_periods g JOIN public.academic_terms t ON t.id=g.term_id
  JOIN public.academic_years y ON y.id=t.year_id WHERE g.id=p_period AND y.operation_id=p_operation;
 IF dep_id IS NULL OR gp.id IS NULL THEN RAISE EXCEPTION 'Class or period unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 -- The operator chooses one explicit local calendar zone from the deployment sites.
 -- For online deployments without sites, require a valid IANA zone explicitly.
 IF p_timezone IS NULL OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=p_timezone)
 OR (EXISTS(SELECT 1 FROM public.deployment_sites WHERE deployment_id=dep_id)
 AND NOT EXISTS(SELECT 1 FROM public.deployment_sites ds JOIN public.sites s ON s.id=ds.site_id
    WHERE ds.deployment_id=dep_id AND s.timezone=p_timezone)) THEN
   RAISE EXCEPTION 'grading calendar timezone unavailable' USING ERRCODE='check_violation';
 END IF;
 start_at:=gp.starts_on::timestamp AT TIME ZONE p_timezone;
 end_at:=(gp.ends_on+1)::timestamp AT TIME ZONE p_timezone;
 IF p_checkpoint IS NULL OR p_code IS NULL OR p_code !~ '^[a-zA-Z0-9_-]{1,40}$'
  OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 200
  OR p_kind IS NULL OR p_kind NOT IN ('interim','final') THEN
  RAISE EXCEPTION 'invalid grade checkpoint' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO existing FROM public.class_grade_checkpoints WHERE id=p_checkpoint;
 IF FOUND THEN
  IF existing.class_id<>p_class OR existing.grading_period_id IS DISTINCT FROM p_period OR existing.code<>p_code
  OR existing.title<>btrim(p_title) OR existing.kind<>p_kind OR existing.window_start IS DISTINCT FROM start_at
  OR existing.window_end IS DISTINCT FROM end_at THEN
   RAISE EXCEPTION 'checkpoint replay conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN p_checkpoint;
 END IF;
 IF EXISTS(SELECT 1 FROM public.class_grade_checkpoints cp WHERE cp.class_id=p_class AND cp.grading_period_id=p_period) THEN
  RAISE EXCEPTION 'Class already has a checkpoint for this period' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO public.class_grade_checkpoints(id,class_id,code,title,kind,window_start,window_end,grading_period_id)
 VALUES(p_checkpoint,p_class,p_code,btrim(p_title),p_kind,start_at,end_at,p_period);
 INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),actor_id,'report_card.checkpoint_created','class_grade_checkpoint',p_checkpoint,now(),
   jsonb_build_object('timezone',p_timezone),p_session);
 RETURN p_checkpoint;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.report_card_configuration_scope(uuid,text,uuid),
 becomuna_auth.list_report_card_periods(uuid,text,uuid,integer,uuid),
 becomuna_auth.create_report_card_period(uuid,text,uuid,uuid,uuid,text,text,date,date,timestamptz,timestamptz),
 becomuna_auth.list_report_card_checkpoints(uuid,text,uuid,uuid,integer,uuid),
 becomuna_auth.create_report_card_checkpoint(uuid,text,uuid,uuid,uuid,uuid,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_report_card_periods(uuid,text,uuid,integer,uuid),
 becomuna_auth.create_report_card_period(uuid,text,uuid,uuid,uuid,text,text,date,date,timestamptz,timestamptz),
 becomuna_auth.list_report_card_checkpoints(uuid,text,uuid,uuid,integer,uuid),
 becomuna_auth.create_report_card_checkpoint(uuid,text,uuid,uuid,uuid,uuid,text,text,text,text) TO becomuna_app;

-- Source: candidates/credential-authority-provisioning.sql
-- Unallocated extension of the existing identity/organization role and individual
-- grant lifecycle. Apply after the Class award lifecycle and after owner allocation.
-- Dedicated operation-scoped responsibilities must be assigned by a separate
-- authorized manager; recipient access is separately evidence-backed and revocable.
CREATE OR REPLACE FUNCTION becomuna_auth.staff_role(p_code text, p_scope_kind text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE role_id uuid;
BEGIN
  -- Separate delegated award duties, never implicitly widen existing staff roles.
  IF p_code IN ('credential_author','credential_approver','credential_issuer','credential_revoker') THEN
    IF p_scope_kind IS DISTINCT FROM 'operation' THEN
      RAISE EXCEPTION 'credential responsibility requires operation scope' USING ERRCODE='check_violation';
    END IF;
    role_id:=becomuna_auth.ensure_role(p_code,CASE p_code
      WHEN 'credential_author' THEN 'Credential author'
      WHEN 'credential_approver' THEN 'Credential approver'
      WHEN 'credential_issuer' THEN 'Credential issuer'
      ELSE 'Credential revoker' END);
    PERFORM becomuna_auth.ensure_role_permission(role_id,CASE p_code
      WHEN 'credential_author' THEN 'author_learning_credential'
      WHEN 'credential_approver' THEN 'approve_learning_credential'
      WHEN 'credential_issuer' THEN 'issue_learning_credential'
      ELSE 'revoke_learning_credential' END);
    RETURN role_id;
  END IF;
  IF p_code = 'organization_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('organization_administrator', 'Organization administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    RETURN role_id;
  END IF;
  IF p_code = 'partner_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('partner_administrator', 'Partner administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'coordinate_partner');
    RETURN role_id;
  END IF;
  IF p_code = 'registrar' THEN
    IF p_scope_kind NOT IN ('organization', 'operation', 'site', 'network') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('registrar', 'Registrar');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_catalog');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_catalog');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_enrollment');
    RETURN role_id;
  END IF;
  IF p_code = 'site_leader' THEN
    IF p_scope_kind IS DISTINCT FROM 'site' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('site_leader', 'Site leader');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    RETURN role_id;
  END IF;
  IF p_code = 'room_facilitator' THEN
    IF p_scope_kind NOT IN ('operation', 'site') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('room_facilitator', 'Room facilitator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'facilitate_room');
    RETURN role_id;
  END IF;
  IF p_code = 'teacher' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    SELECT id INTO role_id FROM roles WHERE code = 'teacher';
    IF role_id IS NULL THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
    RETURN role_id;
  END IF;
  IF p_code = 'learner' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('learner', 'Learner');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_learner');
    RETURN role_id;
  END IF;
  IF p_code = 'guardian' THEN
    IF p_scope_kind NOT IN ('organization', 'operation') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('guardian', 'Guardian');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'guardian_relationship');
    RETURN role_id;
  END IF;
  RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.assign_role(
  p_session uuid,
  p_digest text,
  p_assignment uuid,
  p_organization uuid,
  p_person uuid,
  p_role_code text,
  p_scope_kind text,
  p_scope_id uuid
) RETURNS TABLE (
  assignment_id uuid,
  person_id uuid,
  role_code text,
  scope_kind text,
  scope_id uuid,
  state text,
  valid_from timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing role_assignments%ROWTYPE;
  role_id uuid;
  scope_ref uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_assignment IS NULL OR p_role_code NOT IN (
    'teacher', 'registrar', 'organization_administrator', 'partner_administrator',
    'room_facilitator', 'site_leader', 'learner', 'guardian',
    'credential_author','credential_approver','credential_issuer','credential_revoker'
  ) THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF p_role_code IN ('credential_author','credential_approver','credential_issuer','credential_revoker')
     AND p_person=becomuna_auth.actor() THEN
    RAISE EXCEPTION 'independent credential role assignment required' USING ERRCODE='insufficient_privilege';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM persons WHERE id = p_person AND status = 'active') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  scope_ref := becomuna_auth.resolve_scope_ref(p_organization, p_scope_kind, p_scope_id);
  IF NOT becomuna_auth.actor_covers(scope_ref, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  role_id := becomuna_auth.staff_role(p_role_code, p_scope_kind);
  SELECT * INTO existing FROM role_assignments WHERE role_assignments.id = p_assignment;
  IF FOUND THEN
    IF existing.person_id IS DISTINCT FROM p_person OR existing.role_id IS DISTINCT FROM role_id
       OR existing.scope_id IS DISTINCT FROM scope_ref THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO role_assignments (id, person_id, role_id, scope_id, valid_from)
    VALUES (p_assignment, p_person, role_id, scope_ref, clock_timestamp());
    existing.valid_from := clock_timestamp();
    existing.revoked_at := NULL;
  END IF;
  assignment_id := p_assignment;
  person_id := p_person;
  role_code := p_role_code;
  scope_kind := p_scope_kind;
  scope_id := p_scope_id;
  state := CASE WHEN existing.revoked_at IS NOT NULL THEN 'revoked' ELSE 'active' END;
  valid_from := COALESCE(existing.valid_from, clock_timestamp());
  RETURN NEXT;
END $$;

CREATE FUNCTION becomuna_auth.grant_learner_credential_access(
 p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_grant uuid,
 p_enrollment uuid,p_grantee uuid,p_role_assignment uuid,p_permission text,
 p_evidence uuid,p_valid_to timestamptz,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; ce class_enrollments%ROWTYPE; v_class_ref uuid;
 v_permission uuid; prior individual_access_grants%ROWTYPE; v_now timestamptz;
BEGIN
 -- The same operation management authority and serialization boundary as staffing.
 v_actor:=becomuna_auth.require_staff_placement_manager(p_session,p_digest,p_organization,p_operation);
 SELECT * INTO ce FROM class_enrollments WHERE id=p_enrollment AND operation_id=p_operation;
 IF ce.id IS NULL OR p_grantee IS NULL OR p_grantee=v_actor OR p_grantee=ce.person_id THEN
  RAISE EXCEPTION 'learner grant not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 v_class_ref:=becomuna_auth.resolve_scope_ref(p_organization,'class',ce.class_id);
 SELECT id INTO v_permission FROM permissions WHERE code=p_permission
  AND code IN ('issue_learning_credential','revoke_learning_credential');
 IF p_grant IS NULL OR v_permission IS NULL OR p_reason IS NULL
  OR length(btrim(p_reason)) NOT BETWEEN 20 AND 1000
  OR p_valid_to IS NULL OR NOT isfinite(p_valid_to) THEN
  RAISE EXCEPTION 'learner grant declaration invalid' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO prior FROM individual_access_grants WHERE id=p_grant;
 IF FOUND THEN
  IF prior.scope_id IS DISTINCT FROM v_class_ref OR prior.granted_by IS DISTINCT FROM v_actor THEN
   RAISE EXCEPTION 'learner grant not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF prior.subject_id=ce.person_id AND prior.grantee_id=p_grantee
   AND prior.role_assignment_id=p_role_assignment AND prior.permission_id=v_permission
   AND prior.purpose='credential_administration' AND prior.basis='institutional_duty'
   AND prior.evidence_id=p_evidence AND prior.valid_to=p_valid_to
   AND EXISTS (SELECT 1 FROM audit_events a WHERE a.object_id=prior.id
    AND a.action='learner_credential_granted'
    AND a.details->>'classEnrollmentId'=p_enrollment::text
    AND a.details->>'attestation'=btrim(p_reason)) THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'learner grant replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 v_now:=clock_timestamp();
 -- Awards may be issued or withdrawn after completion; do not expire authority
 -- merely because the instructional placement ended. Bound it to the explicit
 -- role interval, evidence and a maximum one-year administrative interval.
 IF p_valid_to<=v_now OR p_valid_to>v_now+interval '365 days'
 OR ce.state NOT IN ('active','completed') THEN
   RAISE EXCEPTION 'learner credential grant interval unavailable' USING ERRCODE='check_violation';
 END IF;
 IF NOT EXISTS (
  SELECT 1 FROM role_assignments ra JOIN role_permissions rp ON rp.role_id=ra.role_id
   JOIN roles r ON r.id=ra.role_id JOIN persons p ON p.id=ra.person_id
  WHERE ra.id=p_role_assignment AND ra.person_id=p_grantee AND p.status='active'
   AND r.code=CASE p_permission WHEN 'issue_learning_credential' THEN 'credential_issuer' ELSE 'credential_revoker' END
   AND rp.permission_id=v_permission AND ra.revoked_at IS NULL
   AND ra.valid_from<=v_now AND (ra.valid_to IS NULL OR ra.valid_to>=p_valid_to)
   AND becomuna_auth.scope_covers(ra.scope_id,v_class_ref)
 ) THEN RAISE EXCEPTION 'learner credential grant not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 -- The manager explicitly attests institutional duty against a verified, restricted,
 -- immutable document version from this operation; a caller-supplied UUID alone is insufficient.
 IF NOT EXISTS (
  SELECT 1 FROM document_versions dv JOIN documents d ON d.id=dv.document_id
   JOIN file_upload_intents u ON u.activated_asset_id=dv.asset_id
   JOIN assets a ON a.id=dv.asset_id
  WHERE dv.id=p_evidence AND d.owner_id=p_organization AND d.classification='restricted'
   AND a.owner_id=p_organization AND a.digest=dv.digest AND u.sha256=dv.digest
   AND u.organization_id=p_organization AND u.operation_id=p_operation
   AND u.state='verified' AND u.verified_at IS NOT NULL AND u.activated_at IS NOT NULL
   AND u.scan_reference IS NOT NULL AND u.recipient_id IS NULL AND u.assignment_revision_id IS NULL
 ) THEN RAISE EXCEPTION 'learner grant evidence unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,
  permission_id,granted_by,purpose,basis,evidence_id,valid_from,valid_to)
 VALUES(p_grant,ce.person_id,p_grantee,v_class_ref,p_role_assignment,v_permission,v_actor,
  'credential_administration','institutional_duty',p_evidence,v_now,p_valid_to);
 INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),v_actor,v_class_ref,'learner_credential_granted','individual_access_grant',p_grant,
  v_now,jsonb_build_object('classEnrollmentId',ce.id,'granteeId',p_grantee,'permission',p_permission,
  'evidenceId',p_evidence,'attestation',btrim(p_reason),'validTo',p_valid_to),p_session);
 RETURN p_grant;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.grant_learner_credential_access(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,uuid,timestamptz,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.grant_learner_credential_access(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,uuid,timestamptz,text) TO becomuna_app;

CREATE FUNCTION becomuna_auth.revoke_learner_credential_access(
 p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_grant uuid,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; g individual_access_grants%ROWTYPE;
BEGIN
 v_actor:=becomuna_auth.require_staff_placement_manager(p_session,p_digest,p_organization,p_operation);
 SELECT a.* INTO g FROM individual_access_grants a JOIN entity_refs er ON er.id=a.scope_id
  JOIN classes c ON c.id=er.class_id JOIN deployments d ON d.id=c.deployment_id
 WHERE a.id=p_grant AND d.operation_id=p_operation AND a.purpose='credential_administration'
  AND a.basis='institutional_duty' FOR UPDATE OF a;
 IF NOT FOUND THEN RAISE EXCEPTION 'learner grant not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 1000 THEN
  RAISE EXCEPTION 'revocation reason required' USING ERRCODE='check_violation';
 END IF;
 IF g.revoked_at IS NOT NULL THEN
  IF g.revoked_by=v_actor AND EXISTS(SELECT 1 FROM audit_events a
   WHERE a.object_id=g.id AND a.action='learner_credential_revoked'
   AND a.details->>'reason'=btrim(p_reason)) THEN RETURN g.id; END IF;
  RAISE EXCEPTION 'learner grant already revoked' USING ERRCODE='unique_violation';
 END IF;
 UPDATE individual_access_grants SET revoked_at=clock_timestamp(),revoked_by=v_actor WHERE id=g.id;
 INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),v_actor,g.scope_id,'learner_credential_revoked','individual_access_grant',g.id,
  clock_timestamp(),jsonb_build_object('reason',btrim(p_reason)),p_session);
 RETURN g.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_learner_credential_access(uuid,text,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_learner_credential_access(uuid,text,uuid,uuid,uuid,text) TO becomuna_app;

-- Manager-only readback of the same grants, including revoked/expired history.
-- This read deliberately does not call the mutating staff placement lock helper.
CREATE FUNCTION becomuna_auth.list_learner_credential_grants(
 p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_limit integer,p_after uuid
) RETURNS TABLE(grant_id uuid,learner_id uuid,learner_name text,grantee_id uuid,grantee_name text,
 class_id uuid,class_title text,permission text,role_assignment_id uuid,evidence_version_id uuid,
 valid_from timestamptz,valid_to timestamptz,revoked_at timestamptz,state text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_workspace_operation(p_operation);
 IF NOT EXISTS(SELECT 1 FROM public.operations o JOIN public.entity_refs er
   ON er.operation_id=o.id AND er.kind='operation'
   WHERE o.id=p_operation AND o.operator_id=p_organization AND o.status='active'
    AND becomuna_auth.actor_covers(er.id,'manage_organization')) THEN
   RAISE EXCEPTION 'credential grant management unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 RETURN QUERY SELECT g.id,g.subject_id,concat_ws(' ',learner.given_name,learner.family_name),
  g.grantee_id,concat_ws(' ',grantee.given_name,grantee.family_name),c.id,c.title,perm.code,
  g.role_assignment_id,g.evidence_id,g.valid_from,g.valid_to,g.revoked_at,
  CASE WHEN g.revoked_at IS NOT NULL OR ra.revoked_at IS NOT NULL THEN 'revoked'
       WHEN g.valid_to<=transaction_timestamp() OR ra.valid_to<=transaction_timestamp() THEN 'expired'
       WHEN g.valid_from>transaction_timestamp() OR ra.valid_from>transaction_timestamp() THEN 'pending'
       WHEN grantee.status<>'active' OR NOT EXISTS(SELECT 1 FROM public.role_permissions rp
          WHERE rp.role_id=ra.role_id AND rp.permission_id=g.permission_id) THEN 'inactive'
       ELSE 'active' END
 FROM public.individual_access_grants g
 JOIN public.entity_refs er ON er.id=g.scope_id AND er.kind='class'
 JOIN public.classes c ON c.id=er.class_id
 JOIN public.deployments d ON d.id=c.deployment_id
 JOIN public.permissions perm ON perm.id=g.permission_id
 JOIN public.role_assignments ra ON ra.id=g.role_assignment_id
 JOIN public.persons learner ON learner.id=g.subject_id
 JOIN public.persons grantee ON grantee.id=g.grantee_id
 WHERE d.operation_id=p_operation AND g.purpose='credential_administration'
  AND g.basis='institutional_duty' AND perm.code IN ('issue_learning_credential','revoke_learning_credential')
  AND (p_after IS NULL OR g.id>p_after)
 ORDER BY g.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.list_learner_credential_grants(uuid,text,uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_learner_credential_grants(uuid,text,uuid,uuid,integer,uuid) TO becomuna_app;

-- Source: candidates/class-completion-award-lifecycle.sql
-- Unallocated candidate: explicit Class-completion awards on the canonical
-- credential ledger. Apply only after allocation/model review and isolated acceptance.
-- Existing generic credential versions remain untyped and are not treated as awards.
ALTER TABLE public.credential_versions
  ADD COLUMN IF NOT EXISTS award_kind text,
  ADD COLUMN IF NOT EXISTS award_class_id uuid REFERENCES public.classes(id),
  ADD COLUMN IF NOT EXISTS award_deployment_id uuid REFERENCES public.deployments(id),
  ADD COLUMN IF NOT EXISTS award_author_id uuid REFERENCES public.persons(id),
  ADD COLUMN IF NOT EXISTS award_approver_id uuid REFERENCES public.persons(id);
DO $constraints$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.credential_versions'::regclass AND conname='credential_versions_class_award_shape') THEN
  ALTER TABLE public.credential_versions ADD CONSTRAINT credential_versions_class_award_shape
  CHECK (
    (award_kind IS NULL AND award_class_id IS NULL AND award_deployment_id IS NULL AND award_author_id IS NULL AND award_approver_id IS NULL)
    OR (award_kind IS NOT NULL AND award_kind IN ('completion_certificate','digital_badge')
        AND num_nonnulls(award_class_id,award_deployment_id)=1 AND award_author_id IS NOT NULL
        AND ((award_class_id IS NOT NULL AND requires_completion AND minimum_verified_minutes IS NULL)
          OR (award_deployment_id IS NOT NULL AND ((requires_completion AND minimum_verified_minutes IS NULL)
            OR (NOT requires_completion AND minimum_verified_minutes IS NOT NULL AND minimum_verified_minutes>0))))
        AND ((state='draft' AND award_approver_id IS NULL)
          OR (state IN ('published','retired') AND award_approver_id IS NOT NULL
              AND award_approver_id<>award_author_id)))
  );
 END IF;
END
$constraints$;
ALTER TABLE public.credential_issuances ADD COLUMN IF NOT EXISTS award_enrollment_id uuid REFERENCES public.enrollments(id);
-- Required native Class pins are part of the immutable deployment credential version.
CREATE TABLE IF NOT EXISTS public.credential_version_class_requirements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  credential_version_id uuid NOT NULL REFERENCES public.credential_versions(id),
  class_id uuid NOT NULL REFERENCES public.classes(id),
  UNIQUE(credential_version_id,class_id)
);
ALTER TABLE public.credential_version_class_requirements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.credential_version_class_requirements FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.guard_credential_class_requirement()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF TG_OP<>'INSERT' THEN
    RAISE EXCEPTION 'credential requirements are immutable' USING ERRCODE='check_violation';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.credential_versions v JOIN public.classes c ON c.id=NEW.class_id
    WHERE v.id=NEW.credential_version_id AND v.award_deployment_id=c.deployment_id AND v.state='draft'
      AND NOT EXISTS(SELECT 1 FROM public.credential_issuances i WHERE i.credential_version_id=v.id)) THEN
    RAISE EXCEPTION 'credential requirement scope mismatch' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER credential_class_requirement_guard BEFORE INSERT OR UPDATE OR DELETE ON public.credential_version_class_requirements
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_credential_class_requirement();
REVOKE ALL ON FUNCTION becomuna_auth.guard_credential_class_requirement() FROM PUBLIC,becomuna_app;
-- No role receives these permissions implicitly. Provision only through the
-- canonical grant mechanism with separately approved issuer authority.
INSERT INTO public.permissions(id,code)
VALUES (gen_random_uuid(),'author_learning_credential'),
       (gen_random_uuid(),'approve_learning_credential'),
       (gen_random_uuid(),'issue_learning_credential'),
       (gen_random_uuid(),'revoke_learning_credential')
ON CONFLICT (code) DO NOTHING;

CREATE FUNCTION becomuna_auth.guard_class_award_version()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.award_kind IS NULL THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'award version identity is immutable' USING ERRCODE='check_violation';
  END IF;
  IF OLD.award_kind IS NULL AND NEW.award_kind IS NULL THEN RETURN NEW; END IF;
  IF OLD.award_kind IS NULL THEN
    RAISE EXCEPTION 'award version identity is immutable' USING ERRCODE='check_violation';
  END IF;
  IF (to_jsonb(NEW)-'state'-'award_approver_id') IS DISTINCT FROM
     (to_jsonb(OLD)-'state'-'award_approver_id')
     OR NOT ((OLD.state='draft' AND NEW.state='published' AND NEW.award_approver_id IS NOT NULL)
          OR (OLD.state='published' AND NEW.state='retired' AND NEW.award_approver_id=OLD.award_approver_id)) THEN
    RAISE EXCEPTION 'invalid award version transition' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER class_award_version_guard BEFORE UPDATE OR DELETE ON public.credential_versions
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_class_award_version();

CREATE FUNCTION becomuna_auth.create_class_award_draft(
  p_session uuid,p_digest text,p_class uuid,p_definition uuid,p_version uuid,
  p_revision integer,p_title text,p_kind text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; dep public.deployments%ROWTYPE; cls public.classes%ROWTYPE;
  issuer uuid; def public.credential_definitions%ROWTYPE; ver public.credential_versions%ROWTYPE;
BEGIN
  SELECT * INTO cls FROM public.classes WHERE id=p_class;
  SELECT * INTO dep FROM public.deployments WHERE id=cls.deployment_id;
  IF dep.id IS NULL THEN RAISE EXCEPTION 'award not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  actor_id:=becomuna_auth.require_operation_actor(p_session,p_digest,dep.operation_id,dep.id,cls.id,'author_learning_credential');
  SELECT operator_id INTO issuer FROM public.operations WHERE id=dep.operation_id;
  IF p_definition IS NULL OR p_version IS NULL OR p_revision IS NULL OR p_revision<1
     OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 200
     OR p_kind IS NULL OR p_kind NOT IN ('completion_certificate','digital_badge') THEN
    RAISE EXCEPTION 'invalid award definition' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('class-award:'||p_definition::text,0));
  SELECT * INTO def FROM public.credential_definitions WHERE id=p_definition FOR UPDATE;
  IF def.id IS NULL THEN
    IF p_revision<>1 THEN RAISE EXCEPTION 'first award version must be revision one' USING ERRCODE='check_violation'; END IF;
    INSERT INTO public.credential_definitions(id,issuer_id,title) VALUES(p_definition,issuer,btrim(p_title));
  ELSIF def.issuer_id<>issuer OR def.title<>btrim(p_title)
    OR NOT EXISTS(SELECT 1 FROM public.credential_versions v
                  WHERE v.definition_id=def.id AND v.award_class_id=p_class AND v.award_kind=p_kind)
    OR EXISTS(SELECT 1 FROM public.credential_versions v
              WHERE v.definition_id=def.id AND
                (v.award_class_id IS DISTINCT FROM p_class OR v.award_kind IS DISTINCT FROM p_kind)) THEN
    RAISE EXCEPTION 'award definition not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO ver FROM public.credential_versions WHERE id=p_version;
  IF FOUND THEN
    IF ver.definition_id IS DISTINCT FROM p_definition OR ver.revision IS DISTINCT FROM p_revision
      OR ver.award_kind IS DISTINCT FROM p_kind OR ver.award_class_id IS DISTINCT FROM p_class
      OR ver.award_author_id IS DISTINCT FROM actor_id THEN
      RAISE EXCEPTION 'award draft replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN p_version;
  END IF;
  IF p_revision<>(SELECT coalesce(max(v.revision),0)+1 FROM public.credential_versions v WHERE v.definition_id=p_definition) THEN
    RAISE EXCEPTION 'award revision must advance' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO public.credential_versions(id,definition_id,revision,requires_completion,requirements,state,
    award_kind,award_class_id,award_author_id)
  VALUES(p_version,p_definition,p_revision,true,'{}','draft',p_kind,p_class,actor_id);
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,'credential.draft','credential_version',p_version,now(),'{}',p_session);
  RETURN p_version;
END $$;

CREATE FUNCTION becomuna_auth.transition_class_award_version(
  p_session uuid,p_digest text,p_version uuid,p_next text,p_expected_class uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; ver public.credential_versions%ROWTYPE; def public.credential_definitions%ROWTYPE;
  cls public.classes%ROWTYPE; dep public.deployments%ROWTYPE;
BEGIN
  SELECT * INTO ver FROM public.credential_versions WHERE id=p_version;
  SELECT * INTO cls FROM public.classes WHERE id=ver.award_class_id;
  SELECT * INTO dep FROM public.deployments WHERE id=cls.deployment_id;
  IF ver.award_kind IS NULL OR dep.id IS NULL OR (p_expected_class IS NOT NULL AND ver.award_class_id IS DISTINCT FROM p_expected_class) THEN
    RAISE EXCEPTION 'award not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  actor_id:=becomuna_auth.require_operation_actor(p_session,p_digest,dep.operation_id,dep.id,cls.id,'approve_learning_credential');
  SELECT * INTO def FROM public.credential_definitions WHERE id=ver.definition_id FOR UPDATE;
  SELECT * INTO ver FROM public.credential_versions WHERE id=p_version FOR UPDATE;
  IF def.issuer_id IS DISTINCT FROM (SELECT operator_id FROM public.operations WHERE id=dep.operation_id)
     OR actor_id=ver.award_author_id THEN
    RAISE EXCEPTION 'independent award approval required' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_next IS NULL OR p_next NOT IN ('published','retired') THEN RAISE EXCEPTION 'invalid award transition' USING ERRCODE='check_violation'; END IF;
  IF ver.state=p_next THEN RETURN p_version; END IF;
  IF p_next='published' AND ver.state='draft' THEN
    -- At most one published version of a Class award at any time.
    IF EXISTS(SELECT 1 FROM public.credential_versions v WHERE v.definition_id=def.id AND v.state='published') THEN
      RAISE EXCEPTION 'retire previous award version before publication' USING ERRCODE='check_violation';
    END IF;
    UPDATE public.credential_versions SET state='published',award_approver_id=actor_id WHERE id=p_version;
  ELSIF p_next='retired' AND ver.state='published' THEN
    UPDATE public.credential_versions SET state='retired' WHERE id=p_version;
  ELSE
    RAISE EXCEPTION 'invalid award transition' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,'credential.'||p_next,'credential_version',p_version,now(),'{}',p_session);
  RETURN p_version;
END $$;

CREATE FUNCTION becomuna_auth.issue_class_completion_award(
  p_session uuid,p_digest text,p_version uuid,p_outcome uuid,p_issuance uuid,p_prior uuid DEFAULT NULL,
  p_expected_class uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; ver public.credential_versions%ROWTYPE; def public.credential_definitions%ROWTYPE;
  outcome public.class_outcomes%ROWTYPE; ce public.class_enrollments%ROWTYPE;
  existing public.credential_issuances%ROWTYPE; prior public.credential_issuances%ROWTYPE;
  issued timestamptz;
BEGIN
  SELECT * INTO ver FROM public.credential_versions WHERE id=p_version;
  SELECT * INTO outcome FROM public.class_outcomes WHERE id=p_outcome;
  SELECT * INTO ce FROM public.class_enrollments WHERE id=outcome.class_enrollment_id;
  IF ver.award_kind IS NULL OR ce.id IS NULL OR ver.award_class_id IS DISTINCT FROM ce.class_id
     OR (p_expected_class IS NOT NULL AND ce.class_id IS DISTINCT FROM p_expected_class) THEN
    RAISE EXCEPTION 'award not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  actor_id:=becomuna_auth.require_operation_actor(p_session,p_digest,ce.operation_id,ce.deployment_id,ce.class_id,'issue_learning_credential');
  IF actor_id=ce.person_id OR NOT coalesce(becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'issue_learning_credential'),false) THEN
    RAISE EXCEPTION 'recipient-specific issuer authority required' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO def FROM public.credential_definitions WHERE id=ver.definition_id FOR UPDATE;
  SELECT * INTO ver FROM public.credential_versions WHERE id=p_version FOR SHARE;
  SELECT * INTO ce FROM public.class_enrollments WHERE id=ce.id FOR UPDATE;
  SELECT * INTO outcome FROM public.class_outcomes WHERE id=p_outcome FOR SHARE;
  IF def.issuer_id IS DISTINCT FROM (SELECT operator_id FROM public.operations WHERE id=ce.operation_id) THEN
    RAISE EXCEPTION 'issuer mismatch' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM public.credential_issuances WHERE id=p_issuance;
  IF FOUND THEN
    IF existing.credential_version_id IS DISTINCT FROM p_version OR existing.person_id IS DISTINCT FROM ce.person_id
      OR existing.issued_by IS DISTINCT FROM actor_id OR existing.supersedes_id IS DISTINCT FROM p_prior
      OR NOT EXISTS(SELECT 1 FROM public.credential_outcome_evidence e WHERE e.issuance_id=p_issuance AND e.outcome_id=p_outcome) THEN
      RAISE EXCEPTION 'award issuance replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN p_issuance;
  END IF;
  IF p_issuance IS NULL OR ver.state IS DISTINCT FROM 'published' OR outcome.kind IS DISTINCT FROM 'completion'
     OR NOT outcome.is_current OR outcome.completion_policy_version_id IS NULL OR ce.state<>'completed'
     OR outcome.decided_at>transaction_timestamp() THEN
    RAISE EXCEPTION 'current completed Class decision required' USING ERRCODE='check_violation';
  END IF;
  IF p_prior IS NOT NULL THEN
    SELECT * INTO prior FROM public.credential_issuances WHERE id=p_prior FOR UPDATE;
    IF prior.id IS NULL OR prior.person_id<>ce.person_id OR prior.issuer_id<>def.issuer_id
      OR NOT EXISTS(SELECT 1 FROM public.credential_versions v WHERE v.id=prior.credential_version_id AND v.definition_id=def.id)
      OR NOT EXISTS(SELECT 1 FROM public.credential_outcome_evidence e JOIN public.class_outcomes o ON o.id=e.outcome_id
                    WHERE e.issuance_id=prior.id AND o.class_enrollment_id=ce.id)
      OR EXISTS(SELECT 1 FROM public.credential_issuances n WHERE n.supersedes_id=prior.id) THEN
      RAISE EXCEPTION 'award predecessor mismatch' USING ERRCODE='check_violation';
    END IF;
  END IF;
  -- The definition lock serializes initial issuance and replacement, including
  -- across version revisions. A different idempotency key must not fork a head.
  IF EXISTS(
    SELECT 1 FROM public.credential_issuances i
    JOIN public.credential_versions v ON v.id=i.credential_version_id
    JOIN public.credential_outcome_evidence e ON e.issuance_id=i.id
    JOIN public.class_outcomes o ON o.id=e.outcome_id
    WHERE v.definition_id=def.id AND i.person_id=ce.person_id AND o.class_enrollment_id=ce.id
      AND NOT EXISTS(SELECT 1 FROM public.credential_issuances n WHERE n.supersedes_id=i.id)
      AND i.id IS DISTINCT FROM p_prior
  ) THEN RAISE EXCEPTION 'award head exists; explicit replacement required' USING ERRCODE='unique_violation'; END IF;
  issued:=transaction_timestamp();
  INSERT INTO public.credential_issuances(id,credential_version_id,person_id,issued_by,issued_at,snapshot,
    issuer_id,verification_code,supersedes_id)
  VALUES(p_issuance,p_version,ce.person_id,actor_id,issued,
    jsonb_build_object('kind',ver.award_kind,'title',def.title,'classId',ce.class_id,'outcomeId',p_outcome,
      'issuerName',(SELECT name FROM public.organizations WHERE id=def.issuer_id),
      'classTitle',(SELECT title FROM public.classes WHERE id=ce.class_id),
      'recipientName',(SELECT concat_ws(' ',given_name,family_name) FROM public.persons WHERE id=ce.person_id)),
    def.issuer_id,gen_random_uuid()::text,p_prior);
  INSERT INTO public.credential_outcome_evidence(id,issuance_id,outcome_id)
  VALUES(gen_random_uuid(),p_issuance,p_outcome);
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,'credential.issue','credential_issuance',p_issuance,issued,'{}',p_session);
  RETURN p_issuance;
END $$;

CREATE FUNCTION becomuna_auth.revoke_class_completion_award(
  p_session uuid,p_digest text,p_issuance uuid,p_reason text,p_expected_class uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; award public.credential_issuances%ROWTYPE; ver public.credential_versions%ROWTYPE;
  cls public.classes%ROWTYPE; dep public.deployments%ROWTYPE; def public.credential_definitions%ROWTYPE;
BEGIN
  SELECT * INTO award FROM public.credential_issuances WHERE id=p_issuance;
  SELECT * INTO ver FROM public.credential_versions WHERE id=award.credential_version_id;
  SELECT * INTO cls FROM public.classes WHERE id=ver.award_class_id;
  SELECT * INTO dep FROM public.deployments WHERE id=cls.deployment_id;
  IF award.id IS NULL OR ver.award_kind IS NULL OR dep.id IS NULL
     OR (p_expected_class IS NOT NULL AND ver.award_class_id IS DISTINCT FROM p_expected_class) THEN
    RAISE EXCEPTION 'award not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  actor_id:=becomuna_auth.require_operation_actor(p_session,p_digest,dep.operation_id,dep.id,cls.id,'revoke_learning_credential');
  IF actor_id=award.person_id OR NOT coalesce(becomuna_auth.effective_grant(award.person_id,dep.operation_id,dep.id,cls.id,'revoke_learning_credential'),false) THEN
    RAISE EXCEPTION 'recipient-specific issuer authority required' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO def FROM public.credential_definitions WHERE id=ver.definition_id FOR UPDATE;
  SELECT * INTO award FROM public.credential_issuances WHERE id=p_issuance FOR UPDATE;
  IF award.issuer_id<>def.issuer_id OR def.issuer_id IS DISTINCT FROM (SELECT operator_id FROM public.operations WHERE id=dep.operation_id) THEN
    RAISE EXCEPTION 'issuer mismatch' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'revocation reason required' USING ERRCODE='check_violation';
  END IF;
  IF award.revoked_at IS NOT NULL THEN
    IF award.revoked_by=actor_id AND award.revocation_reason=btrim(p_reason) THEN RETURN p_issuance; END IF;
    RAISE EXCEPTION 'award already revoked' USING ERRCODE='unique_violation';
  END IF;
  UPDATE public.credential_issuances SET revoked_at=clock_timestamp(),revoked_by=actor_id,revocation_reason=btrim(p_reason)
  WHERE id=p_issuance;
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,'credential.revoke','credential_issuance',p_issuance,now(),'{}',p_session);
  RETURN p_issuance;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.guard_class_award_version(),
  becomuna_auth.create_class_award_draft(uuid,text,uuid,uuid,uuid,integer,text,text),
  becomuna_auth.transition_class_award_version(uuid,text,uuid,text,uuid),
  becomuna_auth.issue_class_completion_award(uuid,text,uuid,uuid,uuid,uuid,uuid),
  becomuna_auth.revoke_class_completion_award(uuid,text,uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.create_class_award_draft(uuid,text,uuid,uuid,uuid,integer,text,text),
  becomuna_auth.transition_class_award_version(uuid,text,uuid,text,uuid),
  becomuna_auth.issue_class_completion_award(uuid,text,uuid,uuid,uuid,uuid,uuid),
  becomuna_auth.revoke_class_completion_award(uuid,text,uuid,text,uuid) TO becomuna_app;

-- Preserve issued snapshots and evidence lineage independently of application code.
CREATE FUNCTION becomuna_auth.guard_class_award_issuance()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.credential_versions v
                 WHERE v.id=OLD.credential_version_id AND v.award_kind IS NOT NULL) THEN
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    IF EXISTS (SELECT 1 FROM public.credential_versions v
               WHERE v.id=NEW.credential_version_id AND v.award_kind IS NOT NULL) THEN
      RAISE EXCEPTION 'cannot convert an existing generic credential into an award' USING ERRCODE='check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'issued award is immutable' USING ERRCODE='check_violation';
  END IF;
  IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL
     OR NEW.revoked_by IS NULL OR NEW.revocation_reason IS NULL
     OR (to_jsonb(NEW)-'revoked_at'-'revoked_by'-'revocation_reason')
       IS DISTINCT FROM (to_jsonb(OLD)-'revoked_at'-'revoked_by'-'revocation_reason') THEN
    RAISE EXCEPTION 'only first revocation may change an issued award' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER class_award_issuance_guard BEFORE UPDATE OR DELETE ON public.credential_issuances
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_class_award_issuance();
CREATE FUNCTION becomuna_auth.guard_class_award_pin()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.credential_issuances i
    JOIN public.credential_versions v ON v.id=i.credential_version_id
    WHERE i.id=OLD.issuance_id AND v.award_kind IS NOT NULL) THEN
    RAISE EXCEPTION 'issued award evidence is immutable' USING ERRCODE='check_violation';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  IF EXISTS (SELECT 1 FROM public.credential_issuances i
    JOIN public.credential_versions v ON v.id=i.credential_version_id
    WHERE i.id=NEW.issuance_id AND v.award_kind IS NOT NULL) THEN
    RAISE EXCEPTION 'cannot move evidence into an issued award' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER class_award_outcome_pin_guard BEFORE UPDATE OR DELETE ON public.credential_outcome_evidence
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_class_award_pin();
CREATE TRIGGER class_award_time_pin_guard BEFORE UPDATE OR DELETE ON public.credential_time_pins
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_class_award_pin();
REVOKE ALL ON FUNCTION becomuna_auth.guard_class_award_issuance(),becomuna_auth.guard_class_award_pin()
FROM PUBLIC,becomuna_app;

-- Explicit workspace preflight for the canonical HTTP commands. The commands
-- themselves independently check authorization and bind the path Class.
CREATE FUNCTION becomuna_auth.class_award_command_scope(
  p_session uuid,p_digest text,p_class uuid,p_permission text
) RETURNS TABLE(organization_id uuid,operation_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE dep public.deployments%ROWTYPE;
BEGIN
  IF p_permission IS NULL OR p_permission NOT IN ('author_learning_credential','approve_learning_credential',
    'issue_learning_credential','revoke_learning_credential') THEN
    RAISE EXCEPTION 'award scope unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT d.* INTO dep FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id WHERE c.id=p_class;
  IF dep.id IS NULL THEN RAISE EXCEPTION 'award scope unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,dep.operation_id,dep.id,p_class,p_permission);
  RETURN QUERY SELECT o.operator_id,o.id FROM public.operations o WHERE o.id=dep.operation_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.class_award_command_scope(uuid,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_award_command_scope(uuid,text,uuid,text) TO becomuna_app;

-- Staff lists use the same explicit permission as the action they enable.
CREATE FUNCTION becomuna_auth.class_award_versions(
  p_session uuid,p_digest text,p_class uuid,p_permission text,p_limit integer,p_after uuid
) RETURNS TABLE(version_id uuid,definition_id uuid,title text,kind text,revision integer,state text,author_id uuid,approver_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.class_award_command_scope(p_session,p_digest,p_class,p_permission);
  RETURN QUERY SELECT v.id,d.id,d.title,v.award_kind,v.revision,v.state,v.award_author_id,v.award_approver_id
  FROM public.credential_versions v JOIN public.credential_definitions d ON d.id=v.definition_id
  WHERE v.award_class_id=p_class AND v.award_kind IS NOT NULL
    AND (p_after IS NULL OR v.id>p_after)
  ORDER BY v.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;
CREATE FUNCTION becomuna_auth.class_award_eligible_outcomes(
  p_session uuid,p_digest text,p_class uuid,p_limit integer,p_after uuid
) RETURNS TABLE(outcome_id uuid,learner_id uuid,learner_name text,completed_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.class_award_command_scope(p_session,p_digest,p_class,'issue_learning_credential');
  RETURN QUERY SELECT o.id,ce.person_id,concat_ws(' ',p.given_name,p.family_name),o.decided_at
  FROM public.class_outcomes o JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
  JOIN public.persons p ON p.id=ce.person_id
  WHERE ce.class_id=p_class AND ce.state='completed' AND o.kind='completion'
    AND o.is_current AND o.completion_policy_version_id IS NOT NULL
    AND o.decided_at<=transaction_timestamp() AND ce.person_id<>becomuna_auth.actor()
    AND becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'issue_learning_credential')
    AND (p_after IS NULL OR o.id>p_after)
  ORDER BY o.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;
CREATE FUNCTION becomuna_auth.class_award_issuances(
  p_session uuid,p_digest text,p_class uuid,p_permission text,p_limit integer,p_after uuid
) RETURNS TABLE(issuance_id uuid,version_id uuid,learner_id uuid,learner_name text,title text,kind text,
  issued_at timestamptz,revoked_at timestamptz,supersedes_id uuid,replaced boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF p_permission IS NULL OR p_permission NOT IN ('issue_learning_credential','revoke_learning_credential') THEN
    RAISE EXCEPTION 'award list unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.class_award_command_scope(p_session,p_digest,p_class,p_permission);
  RETURN QUERY SELECT i.id,v.id,i.person_id,i.snapshot->>'recipientName',i.snapshot->>'title',
    v.award_kind,i.issued_at,i.revoked_at,i.supersedes_id,
    EXISTS(SELECT 1 FROM public.credential_issuances n WHERE n.supersedes_id=i.id)
  FROM public.credential_issuances i JOIN public.credential_versions v ON v.id=i.credential_version_id
  JOIN public.classes c ON c.id=v.award_class_id JOIN public.deployments d ON d.id=c.deployment_id
  WHERE v.award_class_id=p_class AND v.award_kind IS NOT NULL
    AND becomuna_auth.effective_grant(i.person_id,d.operation_id,d.id,c.id,p_permission)
    AND (p_after IS NULL OR i.id>p_after)
  ORDER BY i.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.class_award_versions(uuid,text,uuid,text,integer,uuid),
  becomuna_auth.class_award_eligible_outcomes(uuid,text,uuid,integer,uuid),
  becomuna_auth.class_award_issuances(uuid,text,uuid,text,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_award_versions(uuid,text,uuid,text,integer,uuid),
  becomuna_auth.class_award_eligible_outcomes(uuid,text,uuid,integer,uuid),
  becomuna_auth.class_award_issuances(uuid,text,uuid,text,integer,uuid) TO becomuna_app;

-- Source: candidates/deployment-award-lifecycle.sql
-- Deployment awards use the same definitions, versions, issuances and evidence
-- pins as Class awards. A published definition fixes its required native Classes.
-- Program completion requires current completion of every pinned Class within
-- one program enrollment; activity awards require independent verified time
-- within that enrollment, never mere attendance or estimated study telemetry.
CREATE FUNCTION becomuna_auth.deployment_award_command_scope(
 p_session uuid,p_digest text,p_deployment uuid,p_permission text
) RETURNS TABLE(organization_id uuid,operation_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE dep public.deployments%ROWTYPE;
BEGIN
 IF p_permission IS NULL OR p_permission NOT IN ('author_learning_credential','approve_learning_credential',
 'issue_learning_credential','revoke_learning_credential') THEN
   RAISE EXCEPTION 'award scope unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO dep FROM public.deployments WHERE id=p_deployment;
 IF dep.id IS NULL THEN RAISE EXCEPTION 'award scope unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,dep.operation_id,dep.id,NULL,p_permission);
 RETURN QUERY SELECT o.operator_id,o.id FROM public.operations o WHERE o.id=dep.operation_id;
END $$;

CREATE FUNCTION becomuna_auth.create_deployment_award_draft(
 p_session uuid,p_digest text,p_deployment uuid,p_definition uuid,p_version uuid,p_revision integer,
 p_title text,p_kind text,p_classes uuid[],p_minimum_minutes numeric
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; issuer uuid; def public.credential_definitions%ROWTYPE;
 ver public.credential_versions%ROWTYPE; actual uuid[]; requested uuid[];
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,'author_learning_credential');
 actor_id:=becomuna_auth.actor();
 SELECT o.operator_id INTO STRICT issuer FROM public.deployments d JOIN public.operations o ON o.id=d.operation_id WHERE d.id=p_deployment;
 IF p_definition IS NULL OR p_version IS NULL OR p_revision IS NULL OR p_revision<1
 OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 200
 OR p_kind IS NULL OR p_kind NOT IN ('completion_certificate','digital_badge')
 OR p_classes IS NULL OR cardinality(p_classes) NOT BETWEEN 1 AND 200
 OR array_position(p_classes,NULL::uuid) IS NOT NULL
 OR (p_minimum_minutes IS NOT NULL AND (p_minimum_minutes<=0 OR p_minimum_minutes>1000000
   OR p_minimum_minutes<>round(p_minimum_minutes,6))) THEN
  RAISE EXCEPTION 'invalid deployment award definition' USING ERRCODE='check_violation';
 END IF;
 SELECT array_agg(DISTINCT x ORDER BY x) INTO requested FROM unnest(p_classes) AS t(x);
 IF cardinality(requested)<>cardinality(p_classes) OR EXISTS (
  SELECT 1 FROM unnest(requested) x WHERE NOT EXISTS(
   SELECT 1 FROM public.classes c WHERE c.id=x AND c.deployment_id=p_deployment AND c.state<>'cancelled')
 ) THEN RAISE EXCEPTION 'award Class requirements invalid' USING ERRCODE='check_violation'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('class-award:'||p_definition::text,0));
 SELECT * INTO def FROM public.credential_definitions WHERE id=p_definition FOR UPDATE;
 IF def.id IS NULL THEN
  IF p_revision<>1 THEN RAISE EXCEPTION 'first award version must be revision one' USING ERRCODE='check_violation'; END IF;
  INSERT INTO public.credential_definitions(id,issuer_id,title) VALUES(p_definition,issuer,btrim(p_title));
 ELSIF def.issuer_id<>issuer OR def.title<>btrim(p_title)
 OR NOT EXISTS(SELECT 1 FROM public.credential_versions v WHERE v.definition_id=def.id AND v.award_deployment_id=p_deployment AND v.award_kind=p_kind)
 OR EXISTS(SELECT 1 FROM public.credential_versions v WHERE v.definition_id=def.id AND
  (v.award_deployment_id IS DISTINCT FROM p_deployment OR v.award_kind IS DISTINCT FROM p_kind)) THEN
  RAISE EXCEPTION 'award definition unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO ver FROM public.credential_versions WHERE id=p_version;
 IF FOUND THEN
  SELECT array_agg(r.class_id ORDER BY r.class_id) INTO actual
  FROM public.credential_version_class_requirements r WHERE r.credential_version_id=p_version;
  IF ver.definition_id IS DISTINCT FROM p_definition OR ver.revision IS DISTINCT FROM p_revision
  OR ver.award_deployment_id IS DISTINCT FROM p_deployment OR ver.award_kind IS DISTINCT FROM p_kind
  OR ver.award_author_id IS DISTINCT FROM actor_id OR ver.minimum_verified_minutes IS DISTINCT FROM p_minimum_minutes
  OR actual IS DISTINCT FROM requested THEN RAISE EXCEPTION 'award draft replay conflict' USING ERRCODE='unique_violation'; END IF;
  RETURN p_version;
 END IF;
 IF p_revision<>(SELECT coalesce(max(v.revision),0)+1 FROM public.credential_versions v WHERE v.definition_id=p_definition) THEN
  RAISE EXCEPTION 'award revision must advance' USING ERRCODE='check_violation';
 END IF;
 INSERT INTO public.credential_versions(id,definition_id,revision,requires_completion,requirements,state,
 award_kind,award_deployment_id,award_author_id,minimum_verified_minutes)
 VALUES(p_version,p_definition,p_revision,p_minimum_minutes IS NULL,'{}','draft',
 p_kind,p_deployment,actor_id,p_minimum_minutes);
 INSERT INTO public.credential_version_class_requirements(credential_version_id,class_id)
 SELECT p_version,x FROM unnest(requested) AS t(x);
 INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),actor_id,'credential.draft','credential_version',p_version,now(),'{}',p_session);
 RETURN p_version;
END $$;

CREATE FUNCTION becomuna_auth.transition_deployment_award_version(
 p_session uuid,p_digest text,p_deployment uuid,p_version uuid,p_next text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; ver public.credential_versions%ROWTYPE; def public.credential_definitions%ROWTYPE; issuer uuid;
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,'approve_learning_credential');
 actor_id:=becomuna_auth.actor();
 SELECT o.operator_id INTO STRICT issuer FROM public.deployments d JOIN public.operations o ON o.id=d.operation_id WHERE d.id=p_deployment;
 SELECT * INTO ver FROM public.credential_versions WHERE id=p_version AND award_deployment_id=p_deployment;
 IF ver.id IS NULL THEN RAISE EXCEPTION 'award unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO def FROM public.credential_definitions WHERE id=ver.definition_id FOR UPDATE;
 SELECT * INTO ver FROM public.credential_versions WHERE id=p_version FOR UPDATE;
 IF def.issuer_id<>issuer OR actor_id=ver.award_author_id THEN
  RAISE EXCEPTION 'independent award approval required' USING ERRCODE='insufficient_privilege';
 END IF;
 IF p_next IS NULL OR p_next NOT IN ('published','retired') THEN RAISE EXCEPTION 'invalid award transition' USING ERRCODE='check_violation'; END IF;
 IF ver.state=p_next THEN RETURN p_version; END IF;
 IF p_next='published' AND ver.state='draft' THEN
  IF NOT EXISTS(SELECT 1 FROM public.credential_version_class_requirements WHERE credential_version_id=p_version)
  OR EXISTS(SELECT 1 FROM public.credential_version_class_requirements r JOIN public.classes c ON c.id=r.class_id
    WHERE r.credential_version_id=p_version AND (c.deployment_id<>p_deployment OR c.state='cancelled'))
  OR EXISTS(SELECT 1 FROM public.credential_versions v WHERE v.definition_id=def.id AND v.state='published') THEN
   RAISE EXCEPTION 'award requirements or prior publication unavailable' USING ERRCODE='check_violation';
  END IF;
  UPDATE public.credential_versions SET state='published',award_approver_id=actor_id WHERE id=p_version;
 ELSIF p_next='retired' AND ver.state='published' THEN
  UPDATE public.credential_versions SET state='retired' WHERE id=p_version;
 ELSE RAISE EXCEPTION 'invalid award transition' USING ERRCODE='check_violation'; END IF;
 INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),actor_id,'credential.'||p_next,'credential_version',p_version,now(),'{}',p_session);
 RETURN p_version;
END $$;

-- All required Classes must have recipient-specific authority. A role alone
-- cannot disclose/award learning evidence from an arbitrary learner.
CREATE FUNCTION becomuna_auth.deployment_award_recipient_allowed(p_version uuid,p_enrollment uuid,p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT coalesce(EXISTS (
  SELECT 1 FROM public.credential_versions v JOIN public.enrollments e ON e.id=p_enrollment AND e.deployment_id=v.award_deployment_id
  JOIN public.deployments d ON d.id=e.deployment_id
  WHERE v.id=p_version AND v.award_deployment_id IS NOT NULL AND e.person_id<>becomuna_auth.actor()
  AND EXISTS(SELECT 1 FROM public.credential_version_class_requirements r WHERE r.credential_version_id=v.id)
  AND NOT EXISTS(SELECT 1 FROM public.credential_version_class_requirements r
    WHERE r.credential_version_id=v.id AND NOT becomuna_auth.effective_grant(e.person_id,d.operation_id,d.id,r.class_id,p_permission))
 ),false)
$$;

CREATE FUNCTION becomuna_auth.issue_deployment_award(
 p_session uuid,p_digest text,p_deployment uuid,p_version uuid,p_enrollment uuid,p_issuance uuid,p_prior uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; dep public.deployments%ROWTYPE; ver public.credential_versions%ROWTYPE;
 def public.credential_definitions%ROWTYPE; enr public.enrollments%ROWTYPE;
 prior public.credential_issuances%ROWTYPE; existing public.credential_issuances%ROWTYPE;
 required_count integer; outcomes uuid[]; times uuid[]; minutes numeric;
 issued timestamptz:=transaction_timestamp();
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,'issue_learning_credential');
 actor_id:=becomuna_auth.actor();
 SELECT * INTO dep FROM public.deployments WHERE id=p_deployment;
 SELECT * INTO ver FROM public.credential_versions WHERE id=p_version AND award_deployment_id=p_deployment;
 IF ver.id IS NULL THEN RAISE EXCEPTION 'award unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO def FROM public.credential_definitions WHERE id=ver.definition_id FOR UPDATE;
 SELECT * INTO ver FROM public.credential_versions WHERE id=p_version FOR SHARE;
 SELECT * INTO enr FROM public.enrollments WHERE id=p_enrollment AND deployment_id=p_deployment FOR UPDATE;
 IF enr.id IS NULL OR def.issuer_id IS DISTINCT FROM (SELECT operator_id FROM public.operations WHERE id=dep.operation_id)
 OR NOT becomuna_auth.deployment_award_recipient_allowed(p_version,p_enrollment,'issue_learning_credential') THEN
  RAISE EXCEPTION 'award recipient unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO existing FROM public.credential_issuances WHERE id=p_issuance;
 IF FOUND THEN
  IF existing.credential_version_id IS DISTINCT FROM p_version OR existing.award_enrollment_id IS DISTINCT FROM p_enrollment
  OR existing.issued_by IS DISTINCT FROM actor_id OR existing.supersedes_id IS DISTINCT FROM p_prior THEN
   RAISE EXCEPTION 'award issuance replay conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN p_issuance;
 END IF;
 IF p_issuance IS NULL OR ver.state<>'published' OR enr.state NOT IN ('active','completed') THEN
  RAISE EXCEPTION 'award source unavailable' USING ERRCODE='check_violation';
 END IF;
 -- Lock the relevant evidence heads before reading or pinning them. A later
 -- source correction invalidates the award rather than mutating the snapshot.
 PERFORM ce.id FROM public.class_enrollments ce JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
 WHERE ce.enrollment_id=enr.id AND r.credential_version_id=ver.id ORDER BY ce.id FOR UPDATE OF ce;
 SELECT count(*) INTO required_count FROM public.credential_version_class_requirements r WHERE r.credential_version_id=ver.id;
 IF ver.requires_completion THEN
  PERFORM o.id FROM public.class_outcomes o JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
   JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
   WHERE r.credential_version_id=ver.id AND ce.enrollment_id=enr.id AND o.kind='completion' AND o.is_current
   ORDER BY o.id FOR SHARE OF o;
  -- Select exactly one completed placement per required native Class.
  SELECT array_agg(selected.id ORDER BY selected.id) INTO outcomes FROM (
   SELECT DISTINCT ON (ce.class_id) o.id FROM public.class_outcomes o
   JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
   JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
   WHERE r.credential_version_id=ver.id AND ce.enrollment_id=enr.id AND ce.person_id=enr.person_id
    AND ce.state='completed' AND o.kind='completion' AND o.is_current
    AND o.completion_policy_version_id IS NOT NULL AND o.decided_at<=issued
   ORDER BY ce.class_id,o.decided_at DESC,o.id
  ) selected;
  IF coalesce(cardinality(outcomes),0)<>required_count OR required_count=0 THEN
   RAISE EXCEPTION 'all required Class completion decisions must be current' USING ERRCODE='check_violation';
  END IF;
 ELSE
  PERFORM vt.id FROM public.verified_learning_time vt JOIN public.class_enrollments ce ON ce.id=vt.class_enrollment_id
    JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
    WHERE r.credential_version_id=ver.id AND vt.enrollment_id=enr.id AND vt.is_current
    ORDER BY vt.id FOR SHARE OF vt;
  SELECT array_agg(vt.id ORDER BY vt.id),coalesce(sum(vt.minutes),0) INTO times,minutes
  FROM public.verified_learning_time vt JOIN public.class_enrollments ce ON ce.id=vt.class_enrollment_id
  JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
  WHERE r.credential_version_id=ver.id AND vt.enrollment_id=enr.id AND ce.enrollment_id=enr.id
    AND ce.person_id=enr.person_id AND vt.is_current AND vt.decision='verified'
    AND vt.verified_at<=issued AND vt.verified_by NOT IN (actor_id,enr.person_id);
  IF coalesce(cardinality(times),0)=0 OR minutes<ver.minimum_verified_minutes THEN
   RAISE EXCEPTION 'independently verified activity time requirement unmet' USING ERRCODE='check_violation';
  END IF;
 END IF;
 IF p_prior IS NOT NULL THEN
  SELECT * INTO prior FROM public.credential_issuances WHERE id=p_prior FOR UPDATE;
  IF prior.id IS NULL OR prior.person_id<>enr.person_id OR prior.issuer_id<>def.issuer_id
   OR prior.award_enrollment_id IS DISTINCT FROM enr.id
   OR NOT EXISTS(SELECT 1 FROM public.credential_versions v WHERE v.id=prior.credential_version_id AND v.definition_id=def.id)
   OR EXISTS(SELECT 1 FROM public.credential_issuances n WHERE n.supersedes_id=prior.id) THEN
    RAISE EXCEPTION 'award predecessor mismatch' USING ERRCODE='check_violation';
  END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.credential_issuances i JOIN public.credential_versions v ON v.id=i.credential_version_id
  WHERE v.definition_id=def.id AND i.award_enrollment_id=enr.id
   AND i.id IS DISTINCT FROM p_prior AND NOT EXISTS(SELECT 1 FROM public.credential_issuances n WHERE n.supersedes_id=i.id)) THEN
   RAISE EXCEPTION 'award head exists; explicit replacement required' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO public.credential_issuances(id,credential_version_id,person_id,issued_by,issued_at,snapshot,
 issuer_id,verification_code,supersedes_id,award_enrollment_id)
 VALUES(p_issuance,ver.id,enr.person_id,actor_id,issued,
 jsonb_build_object('kind',ver.award_kind,'title',def.title,'deploymentId',dep.id,
  'source',CASE WHEN ver.requires_completion THEN 'program_completion' ELSE 'verified_activity_time' END,
  'issuerName',(SELECT name FROM public.organizations WHERE id=def.issuer_id),'classTitle',dep.name,
  'recipientName',(SELECT concat_ws(' ',given_name,family_name) FROM public.persons WHERE id=enr.person_id),
  'verifiedMinutes',minutes),
 def.issuer_id,gen_random_uuid()::text,p_prior,enr.id);
 INSERT INTO public.credential_outcome_evidence(id,issuance_id,outcome_id)
 SELECT gen_random_uuid(),p_issuance,x FROM unnest(outcomes) AS t(x);
 INSERT INTO public.credential_time_pins(id,issuance_id,verified_time_id)
 SELECT gen_random_uuid(),p_issuance,x FROM unnest(times) AS t(x);
 INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),actor_id,'credential.issue','credential_issuance',p_issuance,issued,'{}',p_session);
 RETURN p_issuance;
END $$;

CREATE FUNCTION becomuna_auth.revoke_deployment_award(
 p_session uuid,p_digest text,p_deployment uuid,p_issuance uuid,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; award public.credential_issuances%ROWTYPE; ver public.credential_versions%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,'revoke_learning_credential');
 actor_id:=becomuna_auth.actor();
 SELECT * INTO award FROM public.credential_issuances WHERE id=p_issuance;
 SELECT * INTO ver FROM public.credential_versions WHERE id=award.credential_version_id AND award_deployment_id=p_deployment;
 IF ver.id IS NULL OR NOT becomuna_auth.deployment_award_recipient_allowed(ver.id,award.award_enrollment_id,'revoke_learning_credential') THEN
  RAISE EXCEPTION 'award unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 PERFORM 1 FROM public.credential_definitions WHERE id=ver.definition_id FOR UPDATE;
 SELECT * INTO award FROM public.credential_issuances WHERE id=p_issuance FOR UPDATE;
 IF p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 1000 THEN
  RAISE EXCEPTION 'revocation reason required' USING ERRCODE='check_violation';
 END IF;
 IF award.revoked_at IS NOT NULL THEN
  IF award.revoked_by=actor_id AND award.revocation_reason=btrim(p_reason) THEN RETURN p_issuance; END IF;
  RAISE EXCEPTION 'award already revoked' USING ERRCODE='unique_violation';
 END IF;
 UPDATE public.credential_issuances SET revoked_at=clock_timestamp(),revoked_by=actor_id,revocation_reason=btrim(p_reason)
 WHERE id=p_issuance;
 INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),actor_id,'credential.revoke','credential_issuance',p_issuance,now(),'{}',p_session);
 RETURN p_issuance;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.deployment_award_recipient_allowed(uuid,uuid,text),
 becomuna_auth.deployment_award_command_scope(uuid,text,uuid,text),
 becomuna_auth.create_deployment_award_draft(uuid,text,uuid,uuid,uuid,integer,text,text,uuid[],numeric),
 becomuna_auth.transition_deployment_award_version(uuid,text,uuid,uuid,text),
 becomuna_auth.issue_deployment_award(uuid,text,uuid,uuid,uuid,uuid,uuid),
 becomuna_auth.revoke_deployment_award(uuid,text,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.deployment_award_command_scope(uuid,text,uuid,text),
 becomuna_auth.create_deployment_award_draft(uuid,text,uuid,uuid,uuid,integer,text,text,uuid[],numeric),
 becomuna_auth.transition_deployment_award_version(uuid,text,uuid,uuid,text),
 becomuna_auth.issue_deployment_award(uuid,text,uuid,uuid,uuid,uuid,uuid),
 becomuna_auth.revoke_deployment_award(uuid,text,uuid,uuid,text) TO becomuna_app;

CREATE FUNCTION becomuna_auth.deployment_award_versions(
 p_session uuid,p_digest text,p_deployment uuid,p_permission text,p_limit integer,p_after uuid
) RETURNS TABLE(version_id uuid,definition_id uuid,title text,kind text,revision integer,state text,author_id uuid,
 approver_id uuid,required_class_ids uuid[],minimum_minutes text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,p_permission);
 RETURN QUERY SELECT v.id,d.id,d.title,v.award_kind,v.revision,v.state,v.award_author_id,v.award_approver_id,
  ARRAY(SELECT r.class_id FROM public.credential_version_class_requirements r WHERE r.credential_version_id=v.id ORDER BY r.class_id),
  v.minimum_verified_minutes::text
 FROM public.credential_versions v JOIN public.credential_definitions d ON d.id=v.definition_id
 WHERE v.award_deployment_id=p_deployment AND v.award_kind IS NOT NULL AND (p_after IS NULL OR v.id>p_after)
 ORDER BY v.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;

CREATE FUNCTION becomuna_auth.deployment_award_classes(
 p_session uuid,p_digest text,p_deployment uuid,p_permission text,p_limit integer,p_after uuid
) RETURNS TABLE(class_id uuid,title text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,p_permission);
 RETURN QUERY SELECT c.id,c.title FROM public.classes c WHERE c.deployment_id=p_deployment
  AND c.state<>'cancelled' AND (p_after IS NULL OR c.id>p_after)
 ORDER BY c.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;

CREATE FUNCTION becomuna_auth.deployment_award_eligible_enrollments(
 p_session uuid,p_digest text,p_deployment uuid,p_version uuid,p_limit integer,p_after uuid
) RETURNS TABLE(enrollment_id uuid,learner_id uuid,learner_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE ver public.credential_versions%ROWTYPE; actor_id uuid;
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,'issue_learning_credential');
 actor_id:=becomuna_auth.actor();
 SELECT * INTO ver FROM public.credential_versions WHERE id=p_version AND award_deployment_id=p_deployment AND state='published';
 IF ver.id IS NULL THEN RAISE EXCEPTION 'award unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN QUERY SELECT e.id,e.person_id,concat_ws(' ',p.given_name,p.family_name)
 FROM public.enrollments e JOIN public.persons p ON p.id=e.person_id
 WHERE e.deployment_id=p_deployment AND e.state IN ('active','completed')
 AND becomuna_auth.deployment_award_recipient_allowed(p_version,e.id,'issue_learning_credential')
 AND (CASE WHEN ver.requires_completion THEN NOT EXISTS(
  SELECT 1 FROM public.credential_version_class_requirements r WHERE r.credential_version_id=ver.id
  AND NOT EXISTS(SELECT 1 FROM public.class_enrollments ce JOIN public.class_outcomes o ON o.class_enrollment_id=ce.id
    WHERE ce.enrollment_id=e.id AND ce.class_id=r.class_id AND ce.state='completed' AND o.kind='completion'
    AND o.is_current AND o.completion_policy_version_id IS NOT NULL AND o.decided_at<=transaction_timestamp()))
 ELSE (
  SELECT coalesce(sum(vt.minutes),0) FROM public.verified_learning_time vt
  JOIN public.class_enrollments ce ON ce.id=vt.class_enrollment_id
  JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id AND r.credential_version_id=ver.id
  WHERE vt.enrollment_id=e.id AND ce.enrollment_id=e.id AND vt.is_current AND vt.decision='verified'
    AND vt.verified_at<=transaction_timestamp() AND vt.verified_by NOT IN (actor_id,e.person_id)
 )>=ver.minimum_verified_minutes END)
 AND (p_after IS NULL OR e.id>p_after)
 ORDER BY e.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;

CREATE FUNCTION becomuna_auth.deployment_award_issuances(
 p_session uuid,p_digest text,p_deployment uuid,p_permission text,p_limit integer,p_after uuid
) RETURNS TABLE(issuance_id uuid,version_id uuid,learner_id uuid,learner_name text,title text,kind text,
 issued_at timestamptz,revoked_at timestamptz,supersedes_id uuid,replaced boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF p_permission IS NULL OR p_permission NOT IN ('issue_learning_credential','revoke_learning_credential') THEN
  RAISE EXCEPTION 'award list unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,p_permission);
 RETURN QUERY SELECT i.id,v.id,i.person_id,i.snapshot->>'recipientName',i.snapshot->>'title',
 v.award_kind,i.issued_at,i.revoked_at,i.supersedes_id,
 EXISTS(SELECT 1 FROM public.credential_issuances n WHERE n.supersedes_id=i.id)
 FROM public.credential_issuances i JOIN public.credential_versions v ON v.id=i.credential_version_id
 WHERE v.award_deployment_id=p_deployment AND v.award_kind IS NOT NULL
 AND becomuna_auth.deployment_award_recipient_allowed(v.id,i.award_enrollment_id,p_permission)
 AND (p_after IS NULL OR i.id>p_after)
 ORDER BY i.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.deployment_award_versions(uuid,text,uuid,text,integer,uuid),
 becomuna_auth.deployment_award_classes(uuid,text,uuid,text,integer,uuid),
 becomuna_auth.deployment_award_eligible_enrollments(uuid,text,uuid,uuid,integer,uuid),
 becomuna_auth.deployment_award_issuances(uuid,text,uuid,text,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.deployment_award_versions(uuid,text,uuid,text,integer,uuid),
 becomuna_auth.deployment_award_classes(uuid,text,uuid,text,integer,uuid),
 becomuna_auth.deployment_award_eligible_enrollments(uuid,text,uuid,uuid,integer,uuid),
 becomuna_auth.deployment_award_issuances(uuid,text,uuid,text,integer,uuid) TO becomuna_app;

-- Source: candidates/credential-artifact-storage.sql
-- Unallocated private credential artifact consumer of the canonical Files platform.
-- Reuse upload intents, storage verification, scanning, assets, immutable document
-- versions and credential_artifacts. The existing maintenance worker owns expired
-- pending objects. Generic upload, document and catalog attachment paths deny the binding.
CREATE TABLE IF NOT EXISTS public.credential_artifact_uploads (
  upload_id uuid PRIMARY KEY REFERENCES public.file_upload_intents(id),
  issuance_id uuid NOT NULL REFERENCES public.credential_issuances(id),
  document_id uuid NOT NULL UNIQUE,
  document_version_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.credential_artifact_uploads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.credential_artifact_uploads FROM PUBLIC,becomuna_app;
CREATE INDEX IF NOT EXISTS credential_artifact_uploads_issuance_idx ON public.credential_artifact_uploads(issuance_id);

CREATE OR REPLACE FUNCTION becomuna_auth.begin_file_upload(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid,
  p_type text, p_size integer, p_sha text, p_recipient uuid DEFAULT NULL,
  p_assignment_revision uuid DEFAULT NULL
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_org uuid; v_row public.file_upload_intents%ROWTYPE;
BEGIN
  v_actor := becomuna_auth.require_file_upload_actor(
    p_session,p_digest,p_operation,p_recipient,p_assignment_revision
  );
  SELECT operator_id INTO STRICT v_org FROM public.operations
    WHERE id=p_operation AND status='active';
  INSERT INTO public.file_upload_intents
    (id,organization_id,operation_id,actor_id,recipient_id,assignment_revision_id,content_type,byte_size,sha256,expires_at)
    VALUES (p_upload,v_org,p_operation,v_actor,p_recipient,p_assignment_revision,p_type,p_size,p_sha,
      now()+interval '15 minutes')
    ON CONFLICT (id) DO NOTHING;
  SELECT * INTO STRICT v_row FROM public.file_upload_intents
    WHERE id=p_upload FOR UPDATE;
  IF EXISTS(SELECT 1 FROM public.credential_artifact_uploads x WHERE x.upload_id=p_upload) THEN
    RAISE EXCEPTION 'private credential upload unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF v_row.actor_id<>v_actor OR v_row.organization_id<>v_org
    OR v_row.operation_id<>p_operation THEN
    RAISE EXCEPTION 'upload not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF v_row.recipient_id IS DISTINCT FROM p_recipient
    OR v_row.assignment_revision_id IS DISTINCT FROM p_assignment_revision
    OR v_row.content_type IS DISTINCT FROM p_type
    OR v_row.byte_size IS DISTINCT FROM p_size
    OR v_row.sha256 IS DISTINCT FROM p_sha THEN
    RAISE EXCEPTION 'upload payload conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN NEXT v_row;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.read_file_upload(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_org uuid;
BEGIN
  IF EXISTS(SELECT 1 FROM public.credential_artifact_uploads x WHERE x.upload_id=p_upload) THEN
    RAISE EXCEPTION 'private credential upload unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_file_upload_actor(
    p_session,p_digest,p_operation,(
      SELECT recipient_id FROM file_upload_intents
      WHERE id=p_upload AND operation_id=p_operation AND actor_id=v_actor
    ),(
      SELECT assignment_revision_id FROM file_upload_intents
      WHERE id=p_upload AND operation_id=p_operation AND actor_id=v_actor
    )
  );
  SELECT operator_id INTO STRICT v_org FROM public.operations
    WHERE id=p_operation AND status='active';
  RETURN QUERY SELECT * FROM public.file_upload_intents
    WHERE id=p_upload AND operation_id=p_operation
      AND organization_id=v_org AND actor_id=v_actor;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.verify_file_upload(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_org uuid; v_row public.file_upload_intents%ROWTYPE;
BEGIN
  IF EXISTS(SELECT 1 FROM public.credential_artifact_uploads x WHERE x.upload_id=p_upload) THEN
    RAISE EXCEPTION 'private credential upload unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_file_upload_actor(
    p_session,p_digest,p_operation,(
      SELECT recipient_id FROM file_upload_intents
      WHERE id=p_upload AND operation_id=p_operation AND actor_id=v_actor
    ),(
      SELECT assignment_revision_id FROM file_upload_intents
      WHERE id=p_upload AND operation_id=p_operation AND actor_id=v_actor
    )
  );
  SELECT operator_id INTO STRICT v_org FROM public.operations
    WHERE id=p_operation AND status='active';
  SELECT * INTO v_row FROM public.file_upload_intents
    WHERE id=p_upload AND operation_id=p_operation
      AND organization_id=v_org AND actor_id=v_actor FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'upload not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF v_row.state='verified' THEN
    RETURN NEXT v_row;
    RETURN;
  END IF;
  IF v_row.state<>'pending' OR v_row.expires_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'upload expired' USING ERRCODE='check_violation';
  END IF;
  UPDATE public.file_upload_intents
    SET state='verified',verified_at=clock_timestamp()
    WHERE id=p_upload RETURNING * INTO v_row;
  RETURN NEXT v_row;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.cancel_file_upload(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_org uuid; v_row public.file_upload_intents%ROWTYPE;
BEGIN
  IF EXISTS(SELECT 1 FROM public.credential_artifact_uploads x WHERE x.upload_id=p_upload) THEN
    RAISE EXCEPTION 'private credential upload unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_file_upload_actor(
    p_session,p_digest,p_operation,(
      SELECT recipient_id FROM file_upload_intents
      WHERE id=p_upload AND operation_id=p_operation AND actor_id=v_actor
    ),(
      SELECT assignment_revision_id FROM file_upload_intents
      WHERE id=p_upload AND operation_id=p_operation AND actor_id=v_actor
    )
  );
  SELECT operator_id INTO STRICT v_org FROM public.operations
    WHERE id=p_operation AND status='active';
  SELECT * INTO v_row FROM public.file_upload_intents
    WHERE id=p_upload AND operation_id=p_operation
      AND organization_id=v_org AND actor_id=v_actor FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'upload not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF v_row.state='verified' THEN
    RAISE EXCEPTION 'verified upload cannot be cancelled' USING ERRCODE='check_violation';
  END IF;
  IF v_row.state='pending' THEN
    UPDATE public.file_upload_intents
      SET state='cancelled',cancelled_at=clock_timestamp()
      WHERE id=p_upload RETURNING * INTO v_row;
  END IF;
  RETURN NEXT v_row;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.activate_file_upload(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid,
  p_provider text, p_reference text, p_sha text
) RETURNS TABLE(asset_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_org uuid; v_row public.file_upload_intents%ROWTYPE;
  v_key text;
BEGIN
  IF EXISTS(SELECT 1 FROM public.credential_artifact_uploads x WHERE x.upload_id=p_upload) THEN
    RAISE EXCEPTION 'private credential upload unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_file_upload_actor(
    p_session,p_digest,p_operation,(
      SELECT recipient_id FROM file_upload_intents
      WHERE id=p_upload AND operation_id=p_operation AND actor_id=v_actor
    ),(
      SELECT assignment_revision_id FROM file_upload_intents
      WHERE id=p_upload AND operation_id=p_operation AND actor_id=v_actor
    )
  );
  SELECT operator_id INTO STRICT v_org FROM public.operations
    WHERE id=p_operation AND status='active';
  SELECT * INTO v_row FROM public.file_upload_intents
    WHERE id=p_upload AND operation_id=p_operation
      AND organization_id=v_org AND actor_id=v_actor FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'upload not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF v_row.state<>'verified' OR p_sha IS DISTINCT FROM v_row.sha256
    OR p_provider IS NULL OR length(btrim(p_provider)) NOT BETWEEN 1 AND 128
    OR p_reference IS NULL OR length(btrim(p_reference)) NOT BETWEEN 1 AND 512 THEN
    RAISE EXCEPTION 'scan evidence invalid' USING ERRCODE='check_violation';
  END IF;
  IF v_row.activated_asset_id IS NOT NULL THEN
    RETURN QUERY SELECT v_row.activated_asset_id;
    RETURN;
  END IF;
  v_key := 'assets/'||v_org::text||'/'||p_upload::text;
  IF EXISTS (SELECT 1 FROM public.assets WHERE storage_key=v_key) THEN
    RAISE EXCEPTION 'storage identity already registered' USING ERRCODE='unique_violation';
  END IF;
  INSERT INTO public.assets(id,owner_id,storage_key,mime_type,digest,rights_state)
    VALUES(p_upload,v_org,v_key,v_row.content_type,v_row.sha256,'restricted');
  UPDATE public.file_upload_intents
    SET activated_asset_id=p_upload,scan_provider=p_provider,
      scan_reference=p_reference,activated_at=clock_timestamp()
    WHERE id=p_upload;
  RETURN QUERY SELECT p_upload;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.create_uploaded_document_version(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid,
  p_document uuid, p_version uuid, p_title text, p_expected integer
) RETURNS TABLE(document_id uuid, version_id uuid, revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid; v_org uuid; v_upload file_upload_intents%ROWTYPE;
  v_doc documents%ROWTYPE; v_version document_versions%ROWTYPE;
  v_head integer; v_new boolean := false;
BEGIN
  IF EXISTS(SELECT 1 FROM public.credential_artifact_uploads x WHERE x.upload_id=p_upload) THEN
    RAISE EXCEPTION 'private credential upload unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  v_actor := becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog'
  );
  SELECT operator_id INTO STRICT v_org FROM operations
    WHERE id=p_operation AND status='active';
  SELECT * INTO v_upload FROM file_upload_intents
    WHERE id=p_upload AND operation_id=p_operation
      AND organization_id=v_org AND actor_id=v_actor
      AND activated_asset_id IS NOT NULL AND recipient_id IS NULL
      AND assignment_revision_id IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'upload not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_title IS NULL OR length(btrim(p_title)) NOT BETWEEN 1 AND 200
    OR p_expected IS NULL OR p_expected<0 THEN
    RAISE EXCEPTION 'document declaration invalid' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('file-document:'||p_document::text,0));
  SELECT * INTO v_doc FROM documents WHERE id=p_document FOR UPDATE;
  IF NOT FOUND THEN
    IF p_expected<>0 THEN
      RAISE EXCEPTION 'document not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
    INSERT INTO documents(id,owner_id,title,classification)
      VALUES(p_document,v_org,btrim(p_title),'restricted')
      RETURNING * INTO v_doc;
    v_new := true;
  END IF;
  IF v_doc.owner_id<>v_org OR v_doc.classification<>'restricted'
    OR (NOT v_new AND NOT EXISTS (
      SELECT 1 FROM document_versions dv
      JOIN file_upload_intents u ON u.activated_asset_id=dv.asset_id
      WHERE dv.document_id=v_doc.id AND dv.revision=1
        AND u.operation_id=p_operation AND u.actor_id=v_actor
    ))
  THEN
    RAISE EXCEPTION 'document not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF v_doc.title IS DISTINCT FROM btrim(p_title) THEN
    RAISE EXCEPTION 'document title conflict' USING ERRCODE='unique_violation';
  END IF;
  SELECT * INTO v_version FROM document_versions WHERE id=p_version;
  IF FOUND THEN
    IF v_version.document_id<>p_document
      OR v_version.asset_id<>v_upload.activated_asset_id
      OR v_version.digest<>v_upload.sha256
      OR v_version.revision<>p_expected+1 THEN
      RAISE EXCEPTION 'document payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT v_doc.id,v_version.id,v_version.revision;
    RETURN;
  END IF;
  SELECT coalesce(max(dv.revision),0) INTO v_head
    FROM document_versions dv WHERE dv.document_id=p_document;
  IF v_head<>p_expected THEN
    RAISE EXCEPTION 'document revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  INSERT INTO document_versions(id,document_id,revision,asset_id,digest)
    VALUES(p_version,p_document,v_head+1,v_upload.activated_asset_id,v_upload.sha256)
    RETURNING * INTO v_version;
  RETURN QUERY SELECT v_doc.id,v_version.id,v_version.revision;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.reject_learner_asset_reuse()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.credential_artifact_uploads x WHERE x.upload_id=NEW.asset_id) THEN
    IF TG_TABLE_NAME<>'document_versions' THEN
      RAISE EXCEPTION 'credential asset cannot be reused' USING ERRCODE='insufficient_privilege';
    END IF;
    IF NOT EXISTS(SELECT 1 FROM public.credential_artifact_uploads x
      WHERE x.upload_id=NEW.asset_id AND x.document_id=(to_jsonb(NEW)->>'document_id')::uuid
        AND x.document_version_id=NEW.id) THEN
      RAISE EXCEPTION 'credential document identity mismatch' USING ERRCODE='insufficient_privilege';
    END IF;
  END IF;
  IF EXISTS (
    SELECT 1 FROM file_upload_intents f
    WHERE f.activated_asset_id=NEW.asset_id
      AND (f.recipient_id IS NOT NULL OR f.assignment_revision_id IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'assignment-bound file cannot be reused as catalog content'
      USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.check_assignment_asset_binding()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM public.credential_artifact_uploads x WHERE x.upload_id=NEW.asset_id) THEN
    RAISE EXCEPTION 'credential asset cannot be used as assignment content' USING ERRCODE='insufficient_privilege';
  END IF;
  IF EXISTS (
    SELECT 1 FROM file_upload_intents f WHERE f.activated_asset_id=NEW.asset_id
      AND (f.recipient_id IS NOT NULL OR
        (f.assignment_revision_id IS NOT NULL AND f.assignment_revision_id<>NEW.revision_id))
  ) THEN
    RAISE EXCEPTION 'assignment file scope mismatch' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

-- Validate the live authenticated context before looking up a private award.
CREATE FUNCTION becomuna_auth.require_current_credential_artifact(
  p_session uuid,p_digest text,p_issuer uuid,p_issuance uuid,p_recipient uuid,p_operation uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE decision record; op uuid;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.auth_sessions s WHERE s.id=p_session AND s.token_digest=p_digest
     AND s.actor_person_id=becomuna_auth.actor()) THEN
    RAISE EXCEPTION 'invalid command session' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO decision FROM public.session_status(p_session,transaction_timestamp());
  IF decision.allowed IS DISTINCT FROM true OR decision.represented_person_id IS DISTINCT FROM p_recipient THEN
    RAISE EXCEPTION 'credential context unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.my_source_backed_credentials(p_issuer,1,NULL,p_issuance,p_recipient,p_operation)
    WHERE status='current' AND award_kind IS NOT NULL) THEN
    RAISE EXCEPTION 'current credential unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT d.operation_id INTO op FROM public.credential_issuances i
    JOIN public.credential_versions v ON v.id=i.credential_version_id
    LEFT JOIN public.classes c ON c.id=v.award_class_id
    JOIN public.deployments d ON d.id=coalesce(v.award_deployment_id,c.deployment_id)
    JOIN public.operations o ON o.id=d.operation_id AND o.operator_id=p_issuer
    WHERE i.id=p_issuance;
  IF op IS NULL OR (p_operation IS NOT NULL AND op<>p_operation) THEN
    RAISE EXCEPTION 'credential scope unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN op;
END $$;

CREATE FUNCTION becomuna_auth.read_current_credential_artifact(
 p_session uuid,p_digest text,p_issuer uuid,p_issuance uuid,p_recipient uuid,p_operation uuid
) RETURNS TABLE(asset_id uuid,organization_id uuid,content_type text,byte_size integer,sha256 text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.require_current_credential_artifact(p_session,p_digest,p_issuer,p_issuance,p_recipient,p_operation);
 RETURN QUERY SELECT a.id,a.owner_id,a.mime_type,u.byte_size,a.digest
 FROM public.credential_artifacts ca JOIN public.document_versions dv ON dv.id=ca.document_version_id
 JOIN public.assets a ON a.id=dv.asset_id
 JOIN public.credential_artifact_uploads x ON x.upload_id=a.id AND x.issuance_id=ca.issuance_id
   AND x.document_version_id=dv.id AND x.document_id=dv.document_id
 JOIN public.file_upload_intents u ON u.id=x.upload_id AND u.activated_asset_id=a.id
 WHERE ca.issuance_id=p_issuance AND a.owner_id=p_issuer AND dv.digest=a.digest AND u.sha256=a.digest
 AND u.state='verified' AND u.scan_reference IS NOT NULL AND u.activated_at IS NOT NULL
 AND a.mime_type IN ('application/pdf','image/svg+xml')
 ORDER BY ca.id LIMIT 1;
END $$;

CREATE FUNCTION becomuna_auth.reserve_credential_artifact(
 p_session uuid,p_digest text,p_issuer uuid,p_issuance uuid,p_recipient uuid,p_operation uuid,
 p_upload uuid,p_document uuid,p_version uuid,p_type text,p_size integer,p_sha text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE op uuid; kind text;
BEGIN
 op:=becomuna_auth.require_current_credential_artifact(p_session,p_digest,p_issuer,p_issuance,p_recipient,p_operation);
 PERFORM 1 FROM public.credential_issuances WHERE id=p_issuance FOR UPDATE;
 PERFORM becomuna_auth.require_current_credential_artifact(p_session,p_digest,p_issuer,p_issuance,p_recipient,p_operation);
 IF EXISTS(SELECT 1 FROM public.credential_artifacts ca WHERE ca.issuance_id=p_issuance) THEN RETURN false; END IF;
 SELECT v.award_kind INTO kind FROM public.credential_issuances i JOIN public.credential_versions v ON v.id=i.credential_version_id WHERE i.id=p_issuance;
 IF p_upload IS NULL OR p_document IS NULL OR p_version IS NULL OR p_sha IS NULL OR p_sha !~ '^[a-f0-9]{64}$'
  OR p_size IS NULL OR p_size NOT BETWEEN 1 AND 10485760 OR
  p_type IS DISTINCT FROM (CASE kind WHEN 'digital_badge' THEN 'image/svg+xml' ELSE 'application/pdf' END) THEN
  RAISE EXCEPTION 'artifact declaration invalid' USING ERRCODE='check_violation';
 END IF;
 INSERT INTO public.file_upload_intents(id,organization_id,operation_id,actor_id,content_type,byte_size,sha256,expires_at)
 VALUES(p_upload,p_issuer,op,becomuna_auth.actor(),p_type,p_size,p_sha,clock_timestamp()+interval '15 minutes');
 INSERT INTO public.credential_artifact_uploads(upload_id,issuance_id,document_id,document_version_id)
 VALUES(p_upload,p_issuance,p_document,p_version);
 RETURN true;
END $$;

CREATE FUNCTION becomuna_auth.finish_credential_artifact(
 p_session uuid,p_digest text,p_issuer uuid,p_issuance uuid,p_recipient uuid,p_operation uuid,
 p_upload uuid,p_provider text,p_reference text,p_sha text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE op uuid; u public.file_upload_intents%ROWTYPE; x public.credential_artifact_uploads%ROWTYPE;
 existing uuid; format text; stamp timestamptz:=clock_timestamp();
BEGIN
 op:=becomuna_auth.require_current_credential_artifact(p_session,p_digest,p_issuer,p_issuance,p_recipient,p_operation);
 PERFORM 1 FROM public.credential_issuances WHERE id=p_issuance FOR UPDATE;
 PERFORM becomuna_auth.require_current_credential_artifact(p_session,p_digest,p_issuer,p_issuance,p_recipient,p_operation);
 SELECT ca.id INTO existing FROM public.credential_artifacts ca WHERE ca.issuance_id=p_issuance ORDER BY ca.id LIMIT 1;
 IF existing IS NOT NULL THEN RETURN existing; END IF;
 SELECT * INTO x FROM public.credential_artifact_uploads WHERE upload_id=p_upload AND issuance_id=p_issuance;
 SELECT * INTO u FROM public.file_upload_intents WHERE id=p_upload FOR UPDATE;
 IF x.upload_id IS NULL OR u.id IS NULL OR u.actor_id<>becomuna_auth.actor() OR u.organization_id<>p_issuer
   OR u.operation_id<>op OR u.state<>'pending' OR u.expires_at<=stamp
   OR p_sha IS DISTINCT FROM u.sha256 OR p_provider IS NULL OR length(btrim(p_provider)) NOT BETWEEN 1 AND 128
   OR p_reference IS NULL OR length(btrim(p_reference)) NOT BETWEEN 1 AND 512 THEN
   RAISE EXCEPTION 'credential artifact verification unavailable' USING ERRCODE='check_violation';
 END IF;
 UPDATE public.file_upload_intents SET state='verified',verified_at=stamp WHERE id=p_upload;
 INSERT INTO public.assets(id,owner_id,storage_key,mime_type,digest,rights_state)
 VALUES(p_upload,p_issuer,'assets/'||p_issuer::text||'/'||p_upload::text,u.content_type,u.sha256,'restricted');
 UPDATE public.file_upload_intents SET activated_asset_id=p_upload,scan_provider=p_provider,scan_reference=p_reference,activated_at=stamp
 WHERE id=p_upload;
 INSERT INTO public.documents(id,owner_id,title,classification)
 VALUES(x.document_id,p_issuer,'Private learning credential','restricted');
 INSERT INTO public.document_versions(id,document_id,revision,asset_id,digest)
 VALUES(x.document_version_id,x.document_id,1,p_upload,u.sha256);
 format:=CASE u.content_type WHEN 'application/pdf' THEN 'pdf' ELSE 'svg' END;
 existing:=gen_random_uuid();
 INSERT INTO public.credential_artifacts(id,issuance_id,document_version_id,format)
 VALUES(existing,p_issuance,x.document_version_id,format);
 INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),becomuna_auth.actor(),'credential.artifact_materialized','credential_issuance',p_issuance,stamp,
 jsonb_build_object('artifactId',existing,'digest',u.sha256),p_session);
 RETURN existing;
END $$;

CREATE FUNCTION becomuna_auth.guard_private_credential_artifact()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN
   IF EXISTS(SELECT 1 FROM public.credential_issuances i JOIN public.credential_versions v ON v.id=i.credential_version_id
     WHERE i.id=OLD.issuance_id AND v.award_kind IS NOT NULL) THEN
     RAISE EXCEPTION 'issued credential artifact is immutable' USING ERRCODE='check_violation';
   END IF;
   IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.credential_issuances i JOIN public.credential_versions v ON v.id=i.credential_version_id
   WHERE i.id=NEW.issuance_id AND v.award_kind IS NOT NULL) THEN
   PERFORM 1 FROM public.credential_issuances WHERE id=NEW.issuance_id FOR UPDATE;
   IF TG_OP<>'INSERT' OR EXISTS(SELECT 1 FROM public.credential_artifacts ca WHERE ca.issuance_id=NEW.issuance_id)
   OR NOT EXISTS(SELECT 1 FROM public.document_versions dv JOIN public.credential_artifact_uploads x
      ON x.upload_id=dv.asset_id AND x.document_version_id=dv.id AND x.document_id=dv.document_id
      JOIN public.file_upload_intents u ON u.id=x.upload_id AND u.activated_asset_id=x.upload_id
      JOIN public.credential_issuances i ON i.id=x.issuance_id AND i.issuer_id=u.organization_id
      WHERE dv.id=NEW.document_version_id AND x.issuance_id=NEW.issuance_id AND u.sha256=dv.digest
      AND u.state='verified' AND u.scan_reference IS NOT NULL
      AND NEW.format=CASE u.content_type WHEN 'application/pdf' THEN 'pdf' WHEN 'image/svg+xml' THEN 'svg' END) THEN
      RAISE EXCEPTION 'credential artifact source or identity unavailable' USING ERRCODE='check_violation';
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER private_credential_artifact_guard BEFORE INSERT OR UPDATE OR DELETE ON public.credential_artifacts
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_private_credential_artifact();

REVOKE ALL ON FUNCTION becomuna_auth.require_current_credential_artifact(uuid,text,uuid,uuid,uuid,uuid),
 becomuna_auth.read_current_credential_artifact(uuid,text,uuid,uuid,uuid,uuid),
 becomuna_auth.reserve_credential_artifact(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,integer,text),
 becomuna_auth.finish_credential_artifact(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text,text),
 becomuna_auth.guard_private_credential_artifact() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_current_credential_artifact(uuid,text,uuid,uuid,uuid,uuid),
 becomuna_auth.reserve_credential_artifact(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,integer,text),
 becomuna_auth.finish_credential_artifact(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text,text) TO becomuna_app;

-- Source: candidates/report-cards-credential-read-projections.sql
-- Unallocated capability-restoration candidate. Not a deployed migration.
-- Reuse native Class checkpoints and adopted official grades; never calculate
-- official grades from drafts or reinterpret a transcript as a report card.
CREATE FUNCTION becomuna_auth.my_report_card_grades(
  p_operation uuid, p_learner uuid, p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE(
  grade_id uuid, student_record_id uuid, learner_id uuid,
  class_id uuid, class_title text, checkpoint_id uuid, checkpoint_title text,
  checkpoint_kind text, grading_period_id uuid, grading_period_title text,
  term_id uuid, term_name text, year_id uuid, year_name text,
  issuer_id uuid, issuer_name text, result jsonb,
  finalized_at timestamptz, supersedes_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $report_cards$
  SELECT g.id, g.student_record_id, sr.person_id,
    c.id, c.title, cp.id, cp.title, cp.kind, gp.id, gp.title,
    t.id, t.name, y.id, y.name, issuer.id, issuer.name, g.result,
    g.finalized_at, g.supersedes_id
  FROM public.official_academic_grades g
  JOIN public.academic_student_records sr ON sr.id=g.student_record_id
  JOIN public.class_enrollments ce ON ce.id=g.class_enrollment_id
    AND ce.person_id=sr.person_id AND ce.operation_id=g.operation_id
  JOIN public.classes c ON c.id=ce.class_id
  JOIN public.class_grade_checkpoints cp ON cp.id=g.grade_checkpoint_id
    AND cp.class_id=c.id
  JOIN public.organizations issuer ON issuer.id=g.issuer_id
  LEFT JOIN public.academic_terms t ON t.id=g.term_id
  LEFT JOIN public.academic_years y ON y.id=t.year_id AND y.operation_id=g.operation_id
  LEFT JOIN public.grading_periods gp ON gp.id=cp.grading_period_id AND gp.term_id=t.id
  WHERE becomuna_auth.actor() IS NOT NULL
    AND p_operation IS NOT NULL AND p_learner IS NOT NULL
    AND g.operation_id=p_operation AND sr.person_id=p_learner
    AND g.is_current AND g.finalized_at<=transaction_timestamp()
    AND (becomuna_auth.can_read_student_record(sr.id,g.operation_id)
      OR becomuna_auth.can_guardian_read_achievement(sr.person_id,g.operation_id,'academic_records'))
    AND (p_after IS NULL OR g.id>p_after)
  ORDER BY g.id
  LIMIT greatest(1,least(coalesce(p_limit,50),101))
$report_cards$;
REVOKE ALL ON FUNCTION becomuna_auth.my_report_card_grades(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_report_card_grades(uuid,uuid,integer,uuid) TO becomuna_app;

-- Private source-backed credential status. This is intentionally not a public
-- verification endpoint or a grant to read arbitrary recipients. Generic
-- external credentials and untyped award formats require separate disposition.
CREATE FUNCTION becomuna_auth.my_source_backed_credentials(
  p_issuer uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL,
  p_issuance uuid DEFAULT NULL,p_recipient uuid DEFAULT NULL,p_operation uuid DEFAULT NULL
) RETURNS TABLE(
  issuance_id uuid, credential_version_id uuid, person_id uuid,
  issuer_id uuid, issued_at timestamptz, expires_at timestamptz,
  revoked_at timestamptz, supersedes_id uuid, status text,
  award_kind text, title text, class_id uuid, issuer_name text, class_title text, recipient_name text,
  deployment_id uuid, award_source text, verified_minutes text
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $credential_status$
  SELECT i.id,i.credential_version_id,i.person_id,i.issuer_id,
    i.issued_at,i.expires_at,i.revoked_at,i.supersedes_id,
    CASE
      WHEN i.revoked_at IS NOT NULL THEN 'revoked'
      WHEN EXISTS (SELECT 1 FROM public.credential_issuances n
                   WHERE n.supersedes_id=i.id) THEN 'superseded'
      WHEN i.expires_at IS NOT NULL AND i.expires_at<=transaction_timestamp()
        THEN 'expired'
      WHEN v.state NOT IN ('published','retired') OR d.issuer_id<>i.issuer_id
        THEN 'source_invalid'
      WHEN v.requires_completion AND NOT EXISTS (
        SELECT 1 FROM public.credential_outcome_evidence pin
        JOIN public.class_outcomes o ON o.id=pin.outcome_id
        JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
        JOIN public.operations op ON op.id=ce.operation_id
        WHERE pin.issuance_id=i.id AND ce.person_id=i.person_id
          AND op.operator_id=i.issuer_id AND o.kind='completion'
          AND (v.award_class_id IS NULL OR ce.class_id=v.award_class_id)
          AND o.is_current AND o.completion_policy_version_id IS NOT NULL
          AND ce.state='completed' AND o.decided_at<=i.issued_at
      ) THEN 'source_invalid'
      WHEN v.award_deployment_id IS NOT NULL AND (
        NOT EXISTS (SELECT 1 FROM public.enrollments e WHERE e.id=i.award_enrollment_id
          AND e.person_id=i.person_id AND e.deployment_id=v.award_deployment_id
          AND e.state IN ('active','completed'))
        OR NOT EXISTS(SELECT 1 FROM public.credential_version_class_requirements r WHERE r.credential_version_id=v.id)
        OR (v.requires_completion AND EXISTS (
          SELECT 1 FROM public.credential_version_class_requirements r
          WHERE r.credential_version_id=v.id AND NOT EXISTS (
            SELECT 1 FROM public.credential_outcome_evidence pin
            JOIN public.class_outcomes o ON o.id=pin.outcome_id
            JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
            WHERE pin.issuance_id=i.id AND ce.enrollment_id=i.award_enrollment_id
              AND ce.class_id=r.class_id AND ce.state='completed' AND o.kind='completion'
              AND o.is_current AND o.completion_policy_version_id IS NOT NULL
              AND o.decided_at<=i.issued_at
          )
        ))
        OR EXISTS (SELECT 1 FROM public.credential_outcome_evidence pin
          JOIN public.class_outcomes o ON o.id=pin.outcome_id
          JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
          WHERE pin.issuance_id=i.id AND (
            NOT v.requires_completion OR ce.enrollment_id IS DISTINCT FROM i.award_enrollment_id
            OR NOT EXISTS (SELECT 1 FROM public.credential_version_class_requirements r
              WHERE r.credential_version_id=v.id AND r.class_id=ce.class_id)
          ))
        OR EXISTS (SELECT 1 FROM public.credential_time_pins pin
          JOIN public.verified_learning_time vt ON vt.id=pin.verified_time_id
          WHERE pin.issuance_id=i.id AND (
            v.requires_completion OR vt.enrollment_id IS DISTINCT FROM i.award_enrollment_id
            OR vt.verified_by IN (i.issued_by,i.person_id)
            OR NOT EXISTS (SELECT 1 FROM public.class_enrollments ce
              JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
              WHERE ce.id=vt.class_enrollment_id AND r.credential_version_id=v.id
                AND ce.enrollment_id=i.award_enrollment_id)
          ))
      ) THEN 'source_invalid'
      WHEN v.award_kind IS NOT NULL AND (i.snapshot->>'kind' IS DISTINCT FROM v.award_kind
        OR nullif(i.snapshot->>'title','') IS NULL OR nullif(i.snapshot->>'issuerName','') IS NULL
        OR nullif(i.snapshot->>'recipientName','') IS NULL OR nullif(i.snapshot->>'classTitle','') IS NULL)
        THEN 'source_invalid'
      WHEN EXISTS (
        SELECT 1 FROM public.credential_outcome_evidence pin
        JOIN public.class_outcomes o ON o.id=pin.outcome_id
        JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
        JOIN public.operations op ON op.id=ce.operation_id
        WHERE pin.issuance_id=i.id AND (
          NOT o.is_current OR ce.person_id<>i.person_id
          OR op.operator_id<>i.issuer_id OR o.decided_at>i.issued_at
        )
      ) THEN 'source_invalid'
      WHEN EXISTS (
        SELECT 1 FROM public.credential_time_pins pin
        JOIN public.verified_learning_time vt ON vt.id=pin.verified_time_id
        JOIN public.enrollments e ON e.id=vt.enrollment_id
        JOIN public.deployments dep ON dep.id=e.deployment_id
        JOIN public.operations op ON op.id=dep.operation_id
        WHERE pin.issuance_id=i.id AND (
          NOT vt.is_current OR vt.decision<>'verified'
          OR e.person_id<>i.person_id OR op.operator_id<>i.issuer_id
          OR vt.verified_at>i.issued_at
        )
      ) THEN 'source_invalid'
      WHEN NOT v.requires_completion AND NOT EXISTS (
        SELECT 1 FROM public.credential_time_pins pin WHERE pin.issuance_id=i.id
      ) THEN 'source_invalid'
      WHEN v.minimum_verified_minutes IS NOT NULL AND (
        SELECT coalesce(sum(vt.minutes),0)
        FROM public.verified_learning_time vt
        WHERE vt.id IN (SELECT pin.verified_time_id FROM public.credential_time_pins pin
                        WHERE pin.issuance_id=i.id)
      )<v.minimum_verified_minutes THEN 'source_invalid'
      ELSE 'current'
    END,
    v.award_kind, i.snapshot->>'title', v.award_class_id,
    i.snapshot->>'issuerName', i.snapshot->>'classTitle', i.snapshot->>'recipientName',
    v.award_deployment_id,
    CASE WHEN v.award_class_id IS NOT NULL THEN 'class_completion'
         WHEN v.award_deployment_id IS NOT NULL AND v.requires_completion THEN 'program_completion'
         WHEN v.award_deployment_id IS NOT NULL THEN 'verified_activity_time' END,
    i.snapshot->>'verifiedMinutes'
  FROM public.credential_issuances i
  JOIN public.credential_versions v ON v.id=i.credential_version_id
  JOIN public.credential_definitions d ON d.id=v.definition_id
  WHERE becomuna_auth.actor() IS NOT NULL
    AND i.person_id=coalesce(p_recipient,becomuna_auth.actor())
    AND (i.person_id=becomuna_auth.actor() OR (
      v.award_kind IS NOT NULL AND p_operation IS NOT NULL
      AND EXISTS (SELECT 1 FROM public.deployments dp WHERE dp.operation_id=p_operation
          AND (dp.id=v.award_deployment_id OR EXISTS (SELECT 1 FROM public.classes cl WHERE cl.id=v.award_class_id AND cl.deployment_id=dp.id)))
      AND becomuna_auth.can_guardian_read_achievement(i.person_id,p_operation,'credentials')
    ))
    AND (p_operation IS NULL OR EXISTS (
      SELECT 1 FROM public.deployments dp WHERE dp.operation_id=p_operation
        AND (dp.id=v.award_deployment_id OR EXISTS (SELECT 1 FROM public.classes cl WHERE cl.id=v.award_class_id AND cl.deployment_id=dp.id))
    ))
    AND i.issuer_id=p_issuer AND i.issued_at<=transaction_timestamp()
    AND (v.requires_completion OR v.minimum_verified_minutes IS NOT NULL)
    AND (p_after IS NULL OR i.id>p_after)
    AND (p_issuance IS NULL OR i.id=p_issuance)
  ORDER BY i.id
  LIMIT greatest(1,least(coalesce(p_limit,50),101))
$credential_status$;
REVOKE ALL ON FUNCTION becomuna_auth.my_source_backed_credentials(uuid,integer,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_source_backed_credentials(uuid,integer,uuid,uuid,uuid,uuid) TO becomuna_app;
