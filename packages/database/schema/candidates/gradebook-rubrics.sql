-- Rubrics (WS-GRADEBOOK, slice 4): the criteria a piece of work is scored on.
--
-- A teacher gives assigned or offline work up to 20 criteria whose points add
-- up to the work's own. Changing them starts a new version and leaves earlier
-- scores with the criteria they were given on. Criterion scores belong to one
-- grade revision and are recorded in its transaction, so they always add up to
-- the grade beside them. A learner sees the criteria with the work, and their
-- own criterion scores once that grade is released.
--
-- Only adds: no existing command or read behaves differently.

ALTER TABLE public.rubric_criteria ADD COLUMN IF NOT EXISTS description text;
COMMENT ON COLUMN public.rubric_criteria.description IS 'What earns full or partial points on this criterion';

-- Criteria as they are stored, or null when they are not valid.
CREATE FUNCTION becomuna_auth.complete_rubric_criteria(p_criteria jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE c jsonb; result jsonb:='[]'; points numeric; title text;
BEGIN
  IF jsonb_typeof(p_criteria) IS DISTINCT FROM 'array' OR jsonb_array_length(p_criteria) NOT BETWEEN 1 AND 20 THEN RETURN NULL; END IF;
  FOR c IN SELECT value FROM jsonb_array_elements(p_criteria) LOOP
    IF jsonb_typeof(c)<>'object' OR c-ARRAY['title','description','points']<>'{}'::jsonb
      OR jsonb_typeof(c->'title') IS DISTINCT FROM 'string'
      OR coalesce(jsonb_typeof(c->'description'),'null') NOT IN ('string','null')
      OR coalesce(c->>'points','') !~ '^[0-9]{1,12}(\.[0-9]{1,6})?$' THEN RETURN NULL; END IF;
    title:=btrim(c->>'title'); points:=(c->>'points')::numeric;
    IF char_length(title) NOT BETWEEN 1 AND 200 OR char_length(c->>'description')>2000 OR points<=0 THEN RETURN NULL; END IF;
    result:=result||jsonb_build_array(jsonb_build_object('title',title,'description',nullif(btrim(c->>'description'),''),
      'points',trim_scale(points)));
  END LOOP;
  RETURN result;
END $$;

CREATE FUNCTION becomuna_auth.rubric_version_criteria(p_version uuid, p_with_ids boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT jsonb_agg(jsonb_build_object('title',c.title,'description',c.description,'points',trim_scale(c.max_points))
    ||CASE WHEN p_with_ids THEN jsonb_build_object('id',c.id) ELSE '{}'::jsonb END ORDER BY c.position)
  FROM public.rubric_criteria c WHERE c.rubric_version_id=p_version
$$;

CREATE FUNCTION becomuna_auth.revision_rubric_scores(p_revision uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT jsonb_agg(jsonb_build_object('criterionId',s.criterion_id,'points',trim_scale(s.points),'feedback',s.feedback) ORDER BY c.position)
  FROM public.rubric_scores s JOIN public.rubric_criteria c ON c.id=s.criterion_id WHERE s.evaluation_revision_id=p_revision
$$;

-- An empty list takes the rubric off the work. Returns the version in use.
CREATE FUNCTION becomuna_auth.set_gradebook_item_rubric(
  p_session uuid, p_digest text, p_class uuid, p_item uuid, p_version uuid, p_criteria jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; item public.gradebook_items%ROWTYPE; v_rubric uuid; wanted jsonb; previous uuid;
BEGIN
  actor_id:=becomuna_auth.require_learning_staff(p_session,p_digest,p_class);
  SELECT * INTO item FROM public.gradebook_items WHERE id=p_item AND class_id=p_class AND administration_id IS NULL FOR UPDATE;
  IF item.id IS NULL THEN RAISE EXCEPTION 'grading is not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  previous:=item.rubric_version_id;
  IF p_criteria='[]'::jsonb THEN
    IF previous IS NULL THEN RETURN NULL; END IF;
    UPDATE public.gradebook_items SET rubric_version_id=NULL WHERE id=item.id;
  ELSE
    wanted:=becomuna_auth.complete_rubric_criteria(p_criteria);
    IF p_version IS NULL OR wanted IS NULL THEN RAISE EXCEPTION 'invalid rubric' USING ERRCODE='check_violation'; END IF;
    -- Each piece of work has one rubric of its own, found again by its id.
    v_rubric:=md5('gradebook-item-rubric:'||item.id::text)::uuid;
    IF EXISTS(SELECT 1 FROM public.rubric_versions WHERE id=p_version) THEN
      IF NOT EXISTS(SELECT 1 FROM public.rubric_versions WHERE id=p_version AND rubric_id=v_rubric)
        OR becomuna_auth.rubric_version_criteria(p_version,false) IS DISTINCT FROM wanted THEN
        RAISE EXCEPTION 'rubric replay conflict' USING ERRCODE='unique_violation';
      END IF;
      RETURN p_version;
    END IF;
    IF (SELECT sum((c->>'points')::numeric) FROM jsonb_array_elements(wanted) c) IS DISTINCT FROM item.max_points THEN
      RAISE EXCEPTION 'criteria must add up to the points of the work' USING ERRCODE='check_violation';
    END IF;
    IF previous IS NOT NULL AND becomuna_auth.rubric_version_criteria(previous,false)=wanted THEN RETURN previous; END IF;
    INSERT INTO public.rubrics(id,owner_id,title)
    SELECT v_rubric,op.operator_id,item.title FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id
    JOIN public.operations op ON op.id=d.operation_id WHERE c.id=p_class ON CONFLICT(id) DO NOTHING;
    INSERT INTO public.rubric_versions(id,rubric_id,revision,state)
    SELECT p_version,v_rubric,coalesce(max(v.revision),0)+1,'published' FROM public.rubric_versions v WHERE v.rubric_id=v_rubric;
    INSERT INTO public.rubric_criteria(id,rubric_version_id,title,description,max_points,position)
    SELECT gen_random_uuid(),p_version,c->>'title',c->>'description',(c->>'points')::numeric,n::integer
    FROM jsonb_array_elements(wanted) WITH ORDINALITY x(c,n);
    UPDATE public.gradebook_items SET rubric_version_id=p_version WHERE id=item.id;
    UPDATE public.rubric_versions SET state='retired' WHERE id=previous;
  END IF;
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,'gradebook.rubric_changed','gradebook_item',item.id,now(),
    jsonb_build_object('from',previous,'to',CASE WHEN wanted IS NOT NULL THEN p_version END),p_session);
  RETURN CASE WHEN wanted IS NOT NULL THEN p_version END;
END $$;

-- Called in the transaction that recorded the grade, by whoever recorded it.
-- That command has already decided they may grade this learner's work.
CREATE FUNCTION becomuna_auth.record_rubric_scores(
  p_session uuid, p_digest text, p_revision uuid, p_scores jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; rev public.evaluation_revisions%ROWTYPE; v_version uuid;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT * INTO rev FROM public.evaluation_revisions WHERE id=p_revision AND evaluator_id=actor_id FOR UPDATE;
  IF rev.id IS NULL THEN RAISE EXCEPTION 'grading is not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  IF jsonb_typeof(p_scores) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid rubric scores' USING ERRCODE='check_violation'; END IF;
  -- An exact retry finds the scores already there.
  IF EXISTS(SELECT 1 FROM public.rubric_scores WHERE evaluation_revision_id=rev.id) THEN
    IF jsonb_array_length(p_scores)=(SELECT count(*) FROM public.rubric_scores WHERE evaluation_revision_id=rev.id)
      AND NOT EXISTS(SELECT 1 FROM public.rubric_scores s WHERE s.evaluation_revision_id=rev.id
        AND NOT EXISTS(SELECT 1 FROM jsonb_to_recordset(p_scores) AS w("criterionId" uuid,points numeric,feedback text)
          WHERE w."criterionId"=s.criterion_id AND w.points=s.points AND nullif(btrim(w.feedback),'') IS NOT DISTINCT FROM s.feedback)) THEN
      RETURN rev.id;
    END IF;
    RAISE EXCEPTION 'rubric scores replay conflict' USING ERRCODE='unique_violation';
  END IF;
  -- A grade recorded earlier without them is corrected, never filled in.
  IF rev.recorded_at<>now() THEN
    RAISE EXCEPTION 'rubric scores replay conflict' USING ERRCODE='unique_violation';
  END IF;
  SELECT i.rubric_version_id INTO v_version FROM public.evaluations e JOIN public.gradebook_items i ON i.id=e.item_id
  WHERE e.id=rev.evaluation_id FOR SHARE OF i;
  IF v_version IS NULL OR rev.disposition<>'scored'
    OR (SELECT count(*) FROM public.rubric_criteria WHERE rubric_version_id=v_version)<>jsonb_array_length(p_scores)
    OR (SELECT count(DISTINCT w."criterionId") FROM jsonb_to_recordset(p_scores) AS w("criterionId" uuid,points numeric,feedback text)
        JOIN public.rubric_criteria c ON c.id=w."criterionId" AND c.rubric_version_id=v_version
        WHERE w.points BETWEEN 0 AND c.max_points AND w.points=round(w.points,6) AND coalesce(char_length(w.feedback),0)<=2000)
      <>jsonb_array_length(p_scores) THEN
    RAISE EXCEPTION 'score every criterion of the current rubric' USING ERRCODE='check_violation';
  END IF;
  IF (SELECT sum(w.points) FROM jsonb_to_recordset(p_scores) AS w(points numeric)) IS DISTINCT FROM rev.points THEN
    RAISE EXCEPTION 'criterion scores must add up to the grade' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO public.rubric_scores(id,evaluation_revision_id,criterion_id,points,feedback)
  SELECT gen_random_uuid(),rev.id,w."criterionId",w.points,nullif(btrim(w.feedback),'')
  FROM jsonb_to_recordset(p_scores) AS w("criterionId" uuid,points numeric,feedback text);
  RETURN rev.id;
END $$;

CREATE FUNCTION becomuna_auth.staff_class_rubrics(p_class uuid, p_limit integer, p_after uuid)
RETURNS TABLE(item_id uuid,assignment_id uuid,title text,version_id uuid,criteria jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT i.id,i.assignment_id,i.title,i.rubric_version_id,becomuna_auth.rubric_version_criteria(i.rubric_version_id,true)
  FROM public.gradebook_items i
  WHERE i.class_id=p_class AND i.rubric_version_id IS NOT NULL AND becomuna_auth.is_class_grader(p_class)
    AND (p_after IS NULL OR i.id>p_after)
  ORDER BY i.id LIMIT greatest(1,least(coalesce(p_limit,50),101))
$$;

-- Criterion scores of each learner's latest result, for whoever may read it.
CREATE FUNCTION becomuna_auth.staff_item_rubric_scores(p_class uuid, p_item uuid, p_limit integer, p_after uuid)
RETURNS TABLE(class_enrollment_id uuid,learner_person_id uuid,revision_id uuid,scores jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT ce.id,ce.person_id,v.id,s.scores
  FROM public.gradebook_items i JOIN public.evaluations e ON e.item_id=i.id
  JOIN public.class_enrollments ce ON ce.id=e.class_enrollment_id AND ce.class_id=p_class
  JOIN LATERAL(SELECT r.id FROM public.evaluation_revisions r WHERE r.evaluation_id=e.id ORDER BY r.revision DESC LIMIT 1) v ON true
  CROSS JOIN LATERAL(SELECT becomuna_auth.revision_rubric_scores(v.id) AS scores) s
  WHERE i.id=p_item AND i.class_id=p_class AND s.scores IS NOT NULL AND becomuna_auth.is_class_grader(p_class)
    AND becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_gradebook')
    AND (p_after IS NULL OR ce.id>p_after)
  ORDER BY ce.id LIMIT greatest(1,least(coalesce(p_limit,50),101))
$$;

-- For whoever may read this learner's released grades. A released grade scored
-- on a rubric shows the criteria it was scored on; other work shows today's.
CREATE FUNCTION becomuna_auth.learner_class_rubrics(p_learner uuid, p_class uuid, p_limit integer, p_after uuid)
RETURNS TABLE(item_id uuid,assignment_id uuid,title text,criteria jsonb,scores jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT i.id,i.assignment_id,i.title,becomuna_auth.rubric_version_criteria(coalesce(s.version_id,i.rubric_version_id),true),s.scores
  FROM public.class_enrollments ce JOIN public.evaluations e ON e.class_enrollment_id=ce.id
  JOIN public.gradebook_items i ON i.id=e.item_id
  LEFT JOIN LATERAL(SELECT r.id FROM public.evaluation_revisions r WHERE r.evaluation_id=e.id AND r.released_at<=now()
    ORDER BY r.revision DESC LIMIT 1) v ON true
  LEFT JOIN LATERAL(SELECT becomuna_auth.revision_rubric_scores(v.id) AS scores,
    (SELECT c.rubric_version_id FROM public.rubric_scores x JOIN public.rubric_criteria c ON c.id=x.criterion_id
      WHERE x.evaluation_revision_id=v.id LIMIT 1) AS version_id) s ON true
  WHERE ce.person_id=p_learner AND ce.class_id=p_class AND coalesce(s.version_id,i.rubric_version_id) IS NOT NULL
    AND (v.id IS NOT NULL OR EXISTS(SELECT 1 FROM public.assignment_revisions ar
      WHERE ar.assignment_id=i.assignment_id AND ar.published_at<=now()))
    AND (p_learner=becomuna_auth.actor()
      OR becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_gradebook')
      OR becomuna_auth.can_guardian_read_gradebook(ce.person_id,ce.operation_id))
    AND (p_after IS NULL OR i.id>p_after)
  ORDER BY i.id LIMIT greatest(1,least(coalesce(p_limit,50),101))
$$;

REVOKE ALL ON TABLE public.rubrics,public.rubric_versions,public.rubric_criteria,public.rubric_scores FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.complete_rubric_criteria(jsonb),
  becomuna_auth.rubric_version_criteria(uuid,boolean),
  becomuna_auth.revision_rubric_scores(uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.set_gradebook_item_rubric(uuid,text,uuid,uuid,uuid,jsonb),
  becomuna_auth.record_rubric_scores(uuid,text,uuid,jsonb),
  becomuna_auth.staff_class_rubrics(uuid,integer,uuid),
  becomuna_auth.staff_item_rubric_scores(uuid,uuid,integer,uuid),
  becomuna_auth.learner_class_rubrics(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_gradebook_item_rubric(uuid,text,uuid,uuid,uuid,jsonb),
  becomuna_auth.record_rubric_scores(uuid,text,uuid,jsonb),
  becomuna_auth.staff_class_rubrics(uuid,integer,uuid),
  becomuna_auth.staff_item_rubric_scores(uuid,uuid,integer,uuid),
  becomuna_auth.learner_class_rubrics(uuid,uuid,integer,uuid) TO becomuna_app;
