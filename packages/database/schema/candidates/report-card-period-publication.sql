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
