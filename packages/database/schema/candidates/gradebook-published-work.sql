-- Candidate, not registered (WS-GRADEBOOK, slice 5): published work can be put
-- right, learners who join later get it, and teachers comment on what was
-- handed in.
--
-- * An assignment given to the whole class also goes to learners who join
--   before it is due. A teacher can give any assignment to a learner without it.
-- * A correction to a published assignment is a new revision. Its learners move
--   to it, so what they handed in, their results and reopenings stay with them.
-- * Offline work can be corrected. Assignments and offline work can be removed
--   from the class and put back; nothing recorded is deleted.
-- * Teachers comment on part of a written answer or on a page of a file, and
--   keep comments they use often.
--
-- The API already running names the columns it reads and is not affected.

ALTER TABLE public.assignments ADD COLUMN IF NOT EXISTS for_everyone boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.assignments.for_everyone IS 'Learners who join the class before it is due receive it too';
ALTER TABLE public.gradebook_items ADD COLUMN IF NOT EXISTS removed_at timestamptz;
COMMENT ON COLUMN public.gradebook_items.removed_at IS 'When the class stopped counting this work; its results are kept';
ALTER TABLE public.submission_annotations ADD COLUMN IF NOT EXISTS removed_at timestamptz;
COMMENT ON COLUMN public.submission_annotations.removed_at IS 'When its author took the comment back';

CREATE TABLE public.teacher_saved_comments (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  body text NOT NULL,
  CONSTRAINT teacher_saved_comments_body_check CHECK (length(btrim(body)) BETWEEN 1 AND 2000)
);
CREATE INDEX teacher_saved_comments_person_idx ON public.teacher_saved_comments(person_id, id);
COMMENT ON TABLE public.teacher_saved_comments IS 'Feedback a teacher keeps to use again; only they see it';
ALTER TABLE public.teacher_saved_comments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.teacher_saved_comments FROM PUBLIC, becomuna_app;

-- ---------------------------------------------------------------------------
-- 1. Learners who join later
-- ---------------------------------------------------------------------------

-- Gives a published assignment to one learner who does not have it yet.
CREATE FUNCTION becomuna_auth.give_assignment(p_assignment uuid, p_enrollment uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_revision uuid; item public.gradebook_items%ROWTYPE;
BEGIN
  IF EXISTS(SELECT 1 FROM public.assignment_recipients r JOIN public.assignment_revisions ar ON ar.id=r.assignment_revision_id
    WHERE ar.assignment_id=p_assignment AND r.class_enrollment_id=p_enrollment) THEN RETURN false; END IF;
  SELECT ar.id INTO STRICT v_revision FROM public.assignment_revisions ar
  WHERE ar.assignment_id=p_assignment AND ar.published_at IS NOT NULL ORDER BY ar.revision DESC LIMIT 1;
  SELECT * INTO STRICT item FROM public.gradebook_items WHERE assignment_id=p_assignment AND administration_key='none';
  INSERT INTO public.assignment_recipients(id,assignment_revision_id,class_enrollment_id) VALUES(gen_random_uuid(),v_revision,p_enrollment);
  INSERT INTO public.evaluations(id,item_id,administration_key,class_enrollment_id,class_id)
  VALUES(gen_random_uuid(),item.id,'none',p_enrollment,item.class_id) ON CONFLICT(item_id,class_enrollment_id) DO NOTHING;
  RETURN true;
END $$;

-- The assignments for everyone that a learner has yet to receive and can still
-- hand in on time. Earlier work is not given to them, so it never counts as
-- missing; the teacher may give it with its own date.
CREATE FUNCTION becomuna_auth.give_open_assignments(p_class uuid, p_enrollment uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.give_assignment(a.id,ce.id)
  FROM public.class_enrollments ce JOIN public.assignments a ON a.class_id=ce.class_id AND a.for_everyone AND a.state='published'
  JOIN LATERAL(SELECT x.due_at FROM public.assignment_revisions x WHERE x.assignment_id=a.id AND x.published_at IS NOT NULL
    ORDER BY x.revision DESC LIMIT 1) ar ON true
  WHERE ce.class_id=p_class AND (p_enrollment IS NULL OR ce.id=p_enrollment) AND ce.state='active'
    AND (ce.ends_at IS NULL OR ce.ends_at>now()) AND (ar.due_at IS NULL OR ar.due_at>greatest(now(),ce.starts_at));
END $$;

-- Every way into a class passes here. The lock makes joining and publishing
-- take turns, so neither misses the other.
CREATE FUNCTION becomuna_auth.give_assignments_on_joining()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('class-assignments:'||NEW.class_id::text,0));
  PERFORM becomuna_auth.give_open_assignments(NEW.class_id,NEW.id);
  RETURN NULL;
END $$;
CREATE TRIGGER class_enrollments_open_assignments AFTER INSERT OR UPDATE OF state ON public.class_enrollments
FOR EACH ROW WHEN (NEW.state='active') EXECUTE FUNCTION becomuna_auth.give_assignments_on_joining();

-- Whether learners who join later receive the assignment.
CREATE FUNCTION becomuna_auth.set_assignment_for_everyone(p_session uuid, p_digest text, p_assignment uuid, p_everyone boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE a public.assignments%ROWTYPE;
BEGIN
  SELECT * INTO a FROM public.assignments WHERE id=p_assignment;
  IF a.id IS NULL THEN RAISE EXCEPTION 'learning authoring not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,a.class_id);
  PERFORM pg_advisory_xact_lock(hashtextextended('class-assignments:'||a.class_id::text,0));
  IF p_everyone IS NULL OR a.state<>'published' THEN
    RAISE EXCEPTION 'assignment is not published' USING ERRCODE='check_violation';
  END IF;
  UPDATE public.assignments SET for_everyone=p_everyone WHERE id=a.id AND for_everyone<>p_everyone;
  IF p_everyone THEN PERFORM becomuna_auth.give_open_assignments(a.class_id,NULL); END IF;
  RETURN p_everyone;
END $$;

CREATE FUNCTION becomuna_auth.staff_learners_without_assignment(p_class uuid, p_assignment uuid, p_limit integer, p_after uuid)
RETURNS TABLE(class_enrollment_id uuid,given_name text,family_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT ce.id,p.given_name,p.family_name
  FROM public.assignments a JOIN public.class_enrollments ce ON ce.class_id=a.class_id JOIN public.persons p ON p.id=ce.person_id
  WHERE a.id=p_assignment AND a.class_id=p_class AND a.state='published' AND becomuna_auth.is_class_grader(p_class)
    AND ce.state='active' AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
    AND becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'write_gradebook')
    AND NOT EXISTS(SELECT 1 FROM public.assignment_recipients r JOIN public.assignment_revisions ar ON ar.id=r.assignment_revision_id
      WHERE ar.assignment_id=a.id AND r.class_enrollment_id=ce.id)
    AND (p_after IS NULL OR ce.id>p_after)
  ORDER BY ce.id LIMIT greatest(1,least(coalesce(p_limit,50),101))
$$;

-- Gives the assignment to one learner. Past its due time it also needs the date
-- this learner may hand it in by, kept as a reopening with p_reopening as its id.
CREATE FUNCTION becomuna_auth.give_assignment_to_learner(
  p_session uuid, p_digest text, p_class uuid, p_assignment uuid, p_enrollment uuid, p_reopening uuid, p_note text, p_submit_by timestamptz
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; ce public.class_enrollments%ROWTYPE; v_due timestamptz; v_evaluation uuid; v_given boolean;
BEGIN
  actor_id:=becomuna_auth.require_learning_staff(p_session,p_digest,p_class);
  PERFORM 1 FROM public.assignments WHERE id=p_assignment AND class_id=p_class AND state='published' FOR UPDATE;
  SELECT * INTO ce FROM public.class_enrollments WHERE id=p_enrollment AND class_id=p_class AND state='active'
    AND starts_at<=now() AND (ends_at IS NULL OR ends_at>now());
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.assignments WHERE id=p_assignment AND class_id=p_class AND state='published')
    OR NOT becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'write_gradebook') THEN
    RAISE EXCEPTION 'grading is not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT due_at INTO v_due FROM public.assignment_revisions WHERE assignment_id=p_assignment AND published_at IS NOT NULL
  ORDER BY revision DESC LIMIT 1;
  IF p_submit_by IS NULL AND v_due<=now() THEN
    RAISE EXCEPTION 'choose the date this learner may submit by' USING ERRCODE='check_violation';
  END IF;
  v_given:=becomuna_auth.give_assignment(p_assignment,ce.id);
  IF p_submit_by IS NOT NULL THEN
    SELECT e.id INTO STRICT v_evaluation FROM public.evaluations e JOIN public.gradebook_items i ON i.id=e.item_id
    WHERE i.assignment_id=p_assignment AND e.class_enrollment_id=ce.id;
    -- Checks the date, refuses a learner who already handed work in, and tells them.
    PERFORM becomuna_auth.reopen_assigned_work(p_session,p_digest,p_class,v_evaluation,p_reopening,NULL,p_note,p_submit_by);
  END IF;
  IF v_given THEN
    INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
    VALUES(gen_random_uuid(),actor_id,'assignment.learner_added','assignment',p_assignment,now(),
      jsonb_build_object('classEnrollmentId',ce.id),p_session);
  END IF;
  RETURN ce.id;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Corrections
-- ---------------------------------------------------------------------------

-- New points must hold every score already given and match the rubric.
CREATE FUNCTION becomuna_auth.require_item_points(p_item uuid, p_points numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE item public.gradebook_items%ROWTYPE;
BEGIN
  SELECT * INTO STRICT item FROM public.gradebook_items WHERE id=p_item FOR UPDATE;
  IF p_points IS NULL OR p_points<=0 OR p_points>1000000 OR p_points<>round(p_points,6) THEN
    RAISE EXCEPTION 'invalid gradebook item' USING ERRCODE='check_violation';
  END IF;
  IF item.max_points=p_points THEN RETURN; END IF;
  IF item.rubric_version_id IS NOT NULL THEN
    RAISE EXCEPTION 'the rubric sets the points of this work' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS(SELECT 1 FROM public.evaluations e JOIN LATERAL(SELECT r.points FROM public.evaluation_revisions r
      WHERE r.evaluation_id=e.id ORDER BY r.revision DESC LIMIT 1) v ON true WHERE e.item_id=item.id AND v.points>p_points) THEN
    RAISE EXCEPTION 'a recorded score is above these points' USING ERRCODE='check_violation';
  END IF;
END $$;

CREATE FUNCTION becomuna_auth.correct_published_assignment(
  p_session uuid, p_digest text, p_assignment uuid, p_revision uuid, p_expected_revision integer,
  p_title text, p_instructions text, p_due_at timestamptz, p_max_points numeric
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; a public.assignments%ROWTYPE; r public.assignment_revisions%ROWTYPE; made public.assignment_revisions%ROWTYPE;
  item public.gradebook_items%ROWTYPE;
BEGIN
  SELECT * INTO a FROM public.assignments WHERE id=p_assignment FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'learning authoring not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  actor_id:=becomuna_auth.require_learning_staff(p_session,p_digest,a.class_id);
  IF a.state<>'published' THEN RAISE EXCEPTION 'assignment is not published' USING ERRCODE='check_violation'; END IF;
  SELECT * INTO STRICT item FROM public.gradebook_items WHERE assignment_id=a.id AND administration_key='none' FOR UPDATE;
  SELECT * INTO made FROM public.assignment_revisions WHERE id=p_revision;
  IF FOUND THEN
    IF made.assignment_id<>a.id OR made.revision<>p_expected_revision+1 OR made.instructions<>p_instructions
      OR date_trunc('milliseconds',made.due_at) IS DISTINCT FROM date_trunc('milliseconds',p_due_at) OR a.title<>btrim(p_title) OR item.max_points<>p_max_points THEN
      RAISE EXCEPTION 'assignment correction replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN made.revision;
  END IF;
  SELECT * INTO STRICT r FROM public.assignment_revisions WHERE assignment_id=a.id ORDER BY revision DESC LIMIT 1 FOR UPDATE;
  IF r.revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'assignment revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  IF p_revision IS NULL OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 200
    OR p_instructions IS NULL OR btrim(p_instructions)='' THEN
    RAISE EXCEPTION 'assignment content is required' USING ERRCODE='check_violation';
  END IF;
  -- Readers are shown milliseconds, so an unchanged date comes back without the rest.
  IF p_due_at=date_trunc('milliseconds',r.due_at) THEN p_due_at:=r.due_at; END IF;
  -- A date already past would make everyone's work late without warning.
  IF p_due_at IS DISTINCT FROM r.due_at AND p_due_at<=now() THEN
    RAISE EXCEPTION 'choose a due date that has not passed' USING ERRCODE='check_violation';
  END IF;
  PERFORM becomuna_auth.require_item_points(item.id,p_max_points);
  INSERT INTO public.assignment_revisions(id,assignment_id,revision,instructions,due_at,published_at)
  VALUES(p_revision,a.id,r.revision+1,p_instructions,p_due_at,now()) RETURNING * INTO made;
  INSERT INTO public.assignment_revision_assets(id,revision_id,asset_id,position)
  SELECT gen_random_uuid(),made.id,x.asset_id,x.position FROM public.assignment_revision_assets x WHERE x.revision_id=r.id;
  UPDATE public.assignment_recipients SET assignment_revision_id=made.id WHERE assignment_revision_id=r.id;
  UPDATE public.assignments SET title=btrim(p_title) WHERE id=a.id;
  UPDATE public.gradebook_items SET title=btrim(p_title),max_points=p_max_points WHERE id=item.id;
  -- Work marked missing for the old date is open again.
  IF p_due_at IS DISTINCT FROM r.due_at THEN
    INSERT INTO public.evaluation_revisions(id,evaluation_id,class_enrollment_id,class_id,administration_key,
      revision,state,evaluator_id,recorded_at,disposition,override_reason,released_at)
    SELECT gen_random_uuid(),e.id,e.class_enrollment_id,e.class_id,'none',v.revision+1,'finalized',actor_id,now(),'ungraded',
      'The due date was changed',now()
    FROM public.evaluations e JOIN LATERAL(SELECT x.revision,x.disposition FROM public.evaluation_revisions x
      WHERE x.evaluation_id=e.id ORDER BY x.revision DESC LIMIT 1) v ON v.disposition='missing' WHERE e.item_id=item.id;
    PERFORM becomuna_auth.give_open_assignments(a.class_id,NULL);
  END IF;
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,'assignment.corrected','assignment',a.id,now(),
    jsonb_build_object('revision',made.revision,'fromTitle',a.title,'fromDueAt',r.due_at,'fromPoints',item.max_points),p_session);
  RETURN made.revision;
END $$;

-- Corrects offline work. p_expected holds what the teacher was shown.
CREATE FUNCTION becomuna_auth.correct_gradebook_item(
  p_session uuid, p_digest text, p_class uuid, p_item uuid, p_title text, p_max_points numeric, p_counts_at timestamptz, p_expected jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; item public.gradebook_items%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_learning_staff(p_session,p_digest,p_class);
  SELECT * INTO item FROM public.gradebook_items WHERE id=p_item AND class_id=p_class AND counts_at IS NOT NULL FOR UPDATE;
  IF item.id IS NULL THEN RAISE EXCEPTION 'grading is not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  IF item.removed_at IS NOT NULL OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 200
    OR p_counts_at IS NULL OR NOT isfinite(p_counts_at) THEN
    RAISE EXCEPTION 'invalid gradebook item' USING ERRCODE='check_violation';
  END IF;
  IF (item.title,item.max_points,item.counts_at) IS NOT DISTINCT FROM (btrim(p_title),p_max_points,p_counts_at) THEN RETURN item.id; END IF;
  IF item.title IS DISTINCT FROM p_expected->>'title' OR item.max_points IS DISTINCT FROM (p_expected->>'maxPoints')::numeric
    OR date_trunc('milliseconds',item.counts_at) IS DISTINCT FROM date_trunc('milliseconds',(p_expected->>'countsAt')::timestamptz) THEN
    RAISE EXCEPTION 'gradebook item conflict' USING ERRCODE='serialization_failure';
  END IF;
  PERFORM becomuna_auth.require_item_points(item.id,p_max_points);
  UPDATE public.gradebook_items SET title=btrim(p_title),max_points=p_max_points,counts_at=p_counts_at WHERE id=item.id;
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,'gradebook.item_corrected','gradebook_item',item.id,now(),
    jsonb_build_object('fromTitle',item.title,'fromPoints',item.max_points,'fromCountsAt',item.counts_at),p_session);
  RETURN item.id;
END $$;

-- Takes an assignment or offline work out of the class, or puts it back.
-- Learners stop seeing it and it stops counting. What was handed in and
-- recorded is kept, and grades already final keep it until corrected.
CREATE FUNCTION becomuna_auth.set_graded_work_removed(p_session uuid, p_digest text, p_class uuid, p_item uuid, p_removed boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; item public.gradebook_items%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_learning_staff(p_session,p_digest,p_class);
  PERFORM pg_advisory_xact_lock(hashtextextended('class-assignments:'||p_class::text,0));
  -- The assignment first, the order every other command takes them in.
  PERFORM 1 FROM public.assignments a JOIN public.gradebook_items i ON i.assignment_id=a.id
  WHERE i.id=p_item AND a.class_id=p_class FOR UPDATE OF a;
  SELECT * INTO item FROM public.gradebook_items WHERE id=p_item AND class_id=p_class
    AND (assignment_id IS NOT NULL OR counts_at IS NOT NULL) FOR UPDATE;
  IF item.id IS NULL THEN RAISE EXCEPTION 'grading is not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  IF p_removed IS NULL THEN RAISE EXCEPTION 'invalid gradebook item' USING ERRCODE='check_violation'; END IF;
  IF (item.removed_at IS NOT NULL)=p_removed THEN RETURN p_removed; END IF;
  UPDATE public.gradebook_items SET removed_at=CASE WHEN p_removed THEN now() END WHERE id=item.id;
  UPDATE public.assignments SET state=CASE WHEN p_removed THEN 'withdrawn' ELSE 'published' END WHERE id=item.assignment_id;
  IF NOT p_removed AND item.assignment_id IS NOT NULL THEN PERFORM becomuna_auth.give_open_assignments(p_class,NULL); END IF;
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,CASE WHEN p_removed THEN 'gradebook.item_removed' ELSE 'gradebook.item_restored' END,
    'gradebook_item',item.id,now(),'{}',p_session);
  RETURN p_removed;
END $$;

CREATE FUNCTION becomuna_auth.staff_removed_work(p_class uuid, p_limit integer, p_after uuid)
RETURNS TABLE(item_id uuid,title text,source text,recorded integer,removed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT i.id,i.title,CASE WHEN i.assignment_id IS NOT NULL THEN 'assignment' ELSE 'manual' END,
    (SELECT count(*) FROM public.evaluations e WHERE e.item_id=i.id
      AND EXISTS(SELECT 1 FROM public.evaluation_revisions r WHERE r.evaluation_id=e.id))::integer,i.removed_at
  FROM public.gradebook_items i
  WHERE i.class_id=p_class AND i.removed_at IS NOT NULL AND becomuna_auth.is_class_grader(p_class)
    AND (p_after IS NULL OR i.id>p_after)
  ORDER BY i.id LIMIT greatest(1,least(coalesce(p_limit,50),101))
$$;

-- ---------------------------------------------------------------------------
-- 3. Existing functions, unchanged except that removed work is left out
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.class_current_grade(p_class_enrollment uuid, p_released_only boolean)
 RETURNS TABLE(earned_points numeric, possible_points numeric, percentage numeric, label text, scored_count integer, missing_count integer, excused_count integer, waiting_count integer, breakdown jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  WITH ce AS (SELECT * FROM public.class_enrollments WHERE id=p_class_enrollment),
  pol AS (SELECT r.* FROM ce CROSS JOIN LATERAL becomuna_auth.class_grading_rules(ce.class_id) r),
  settings AS (SELECT coalesce((SELECT rules FROM pol),becomuna_auth.complete_grading_settings('{}')) AS rules),
  work AS (
    SELECT i.id AS source_id,i.title,becomuna_auth.grade_category_of(st.rules,i.category,
        CASE WHEN i.assignment_id IS NOT NULL THEN 'assignment' WHEN i.administration_id IS NOT NULL THEN 'assessment' ELSE 'manual' END) AS category,
      i.max_points,i.extra_credit AS extra,v.id AS revision_id,v.disposition,v.points,
      v.id IS NULL AND i.assignment_id IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM public.evaluation_revisions h WHERE h.evaluation_id=e.id)
        AND coalesce((SELECT becomuna_auth.assigned_work_is_missing(ar.id,ce.id,ar.due_at,(st.rules->>'missingGraceDays')::integer)
          FROM public.assignment_revisions ar WHERE ar.assignment_id=i.assignment_id AND ar.published_at IS NOT NULL
          ORDER BY ar.revision DESC LIMIT 1),false) AS overdue,
      -- Work still ahead, or extra credit, with nothing handed in is not
      -- waiting for anyone.
      coalesce(i.counts_at>now(),false)
        OR (i.extra_credit AND i.administration_id IS NULL
          AND NOT becomuna_auth.graded_work_was_handed_in('assignment',i.assignment_id,ce.id)) OR (i.assignment_id IS NOT NULL
        AND coalesce((SELECT ar.due_at>now() FROM public.assignment_revisions ar
          WHERE ar.assignment_id=i.assignment_id AND ar.published_at IS NOT NULL ORDER BY ar.revision DESC LIMIT 1),true)
        AND NOT EXISTS(SELECT 1 FROM public.assignment_recipients r JOIN public.assignment_revisions ar ON ar.id=r.assignment_revision_id
          JOIN public.submissions s ON s.recipient_id=r.id
          WHERE ar.assignment_id=i.assignment_id AND r.class_enrollment_id=ce.id AND s.state IN ('submitted','returned','reviewed'))) AS ahead
    FROM ce CROSS JOIN settings st JOIN public.evaluations e ON e.class_enrollment_id=ce.id
    JOIN public.gradebook_items i ON i.id=e.item_id AND i.removed_at IS NULL
    LEFT JOIN LATERAL(SELECT r.* FROM public.evaluation_revisions r WHERE r.evaluation_id=e.id AND r.state='finalized'
      AND (NOT p_released_only OR r.released_at<=now()) ORDER BY r.revision DESC LIMIT 1) v ON true
    UNION ALL
    -- Assessments with nothing in the gradebook for this learner yet.
    SELECT ad.id,(SELECT coalesce(av.configuration->>'title','Assessment') FROM public.assessment_versions av WHERE av.id=ad.assessment_version_id),
      becomuna_auth.grade_category_of(st.rules,'assessment','assessment'),
      becomuna_auth.assessment_total_points(ad.assessment_version_id),x.extra,NULL,NULL,NULL,
      becomuna_auth.assessment_is_missing(ad.id,ce.id,(st.rules->>'missingGraceDays')::integer),
      (x.extra OR (ad.state='open' AND (ad.closes_at IS NULL OR ad.closes_at>now())))
        AND NOT EXISTS(SELECT 1 FROM public.assessment_attempts t WHERE t.administration_id=ad.id
          AND t.class_enrollment_id=ce.id AND t.state IN ('submitted','evaluated'))
    FROM ce CROSS JOIN settings st JOIN public.assessment_administrations ad ON ad.class_id=ce.class_id
    CROSS JOIN LATERAL(SELECT EXISTS(SELECT 1 FROM public.gradebook_items i WHERE i.administration_id=ad.id AND i.extra_credit) AS extra) x
    WHERE ad.state IN ('open','closed') AND becomuna_auth.assessment_applies(ad.id,ce.id)
      AND NOT EXISTS(SELECT 1 FROM public.evaluations e JOIN public.gradebook_items i ON i.id=e.item_id
        WHERE i.administration_id=ad.id AND e.class_enrollment_id=ce.id)),
  marked AS (
    SELECT w.*,NOT w.extra AND (coalesce(w.disposition='missing',false) OR w.overdue) AS is_missing,
      NOT w.extra AND (coalesce(w.disposition='missing',false) OR w.overdue) AND st.rules->>'missing' IN ('zero','percent') AS counts_missing,
      st.rules FROM work w CROSS JOIN settings st),
  counted AS (
    SELECT m.*,row_number() OVER (ORDER BY m.title,m.source_id) AS n,
      CASE WHEN m.disposition='scored' THEN m.points
        WHEN m.rules->>'missing'='percent' THEN m.max_points*(m.rules->>'missingPercent')::numeric/100 ELSE 0 END AS earned
    FROM marked m WHERE m.disposition='scored' OR m.counts_missing),
  totals AS (
    SELECT count(*) FILTER (WHERE disposition='scored')::integer AS scored,count(*) FILTER (WHERE is_missing)::integer AS missing,
      count(*) FILTER (WHERE disposition='excused')::integer AS excused,
      count(*) FILTER (WHERE NOT is_missing AND ((disposition IS NULL AND NOT ahead) OR disposition IN ('ungraded','feedback_only')))::integer AS waiting
    FROM marked)
  SELECT g.earned,g.possible,p.pct,
    (SELECT b->>'label' FROM pol,jsonb_array_elements(pol.bands) b WHERE (b->>'minPercent')::numeric<=p.pct
      ORDER BY (b->>'minPercent')::numeric DESC LIMIT 1),
    t.scored,t.missing,t.excused,t.waiting,
    CASE WHEN st.rules ? 'categories' THEN jsonb_build_object('method',st.rules->>'method','categories',g.categories,
      'uncategorized',(SELECT coalesce(jsonb_agg(c.title ORDER BY c.n),'[]') FROM counted c WHERE c.category IS NULL)) END
  FROM totals t CROSS JOIN settings st
  CROSS JOIN LATERAL becomuna_auth.grade_totals(st.rules,(SELECT coalesce(jsonb_agg(jsonb_build_object('n',c.n,'title',c.title,
    'category',c.category,'earned',coalesce(c.earned,0),'possible',CASE WHEN c.extra THEN 0 ELSE coalesce(c.max_points,0) END,'extra',c.extra) ORDER BY c.n),'[]') FROM counted c)) g
  CROSS JOIN LATERAL(SELECT round(g.percentage,2) AS pct) p
$function$
;

CREATE OR REPLACE FUNCTION becomuna_auth.period_grade_evidence(p_class uuid, p_checkpoint uuid, p_enrollment uuid)
 RETURNS TABLE(policy_id uuid, grade_result jsonb, pins uuid[], blockers jsonb, preview_token text, prior_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE rules jsonb; auto_missing boolean; excused boolean; treatment text; adjusted jsonb:='[]'; cp public.class_grade_checkpoints%ROWTYPE; ce public.class_enrollments%ROWTYPE;
 pol public.grading_policy_versions%ROWTYPE; scale public.grading_scale_versions%ROWTYPE;
 item record; ev public.evaluations%ROWTYPE; rev public.evaluation_revisions%ROWTYPE;
 latest_submission uuid; latest_result uuid; latest_attempt uuid; latest_review uuid; reason text;
 work jsonb:='[]'; entry jsonb; totals record; category_key text; pct numeric; label text;
 evidence uuid[]:='{}'; issues jsonb:='[]'; fingerprint jsonb:='[]'; head uuid;
BEGIN
 SELECT * INTO cp FROM public.class_grade_checkpoints WHERE id=p_checkpoint AND class_id=p_class;
 SELECT * INTO ce FROM public.class_enrollments WHERE id=p_enrollment AND class_id=p_class
  AND credit_mode=CASE WHEN cp.grading_period_id IS NULL THEN 'noncredit' ELSE 'credit' END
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
 rules:=becomuna_auth.complete_grading_settings(pol.rules);
 IF pol.id IS NULL OR rules IS NULL
 OR NOT coalesce(becomuna_auth.valid_period_grade_bands(scale.rules->'entries'),false) THEN
  issues:=issues||jsonb_build_array(jsonb_build_object('reason','grading_policy_unavailable'));
 END IF;
 -- Published assignment revisions addressed to this learner, plus assessed
 -- administrations applicable to the learner. Unknown track eligibility or
 -- missing gradebook configuration is a blocker rather than silently dropped.
 FOR item IN
  SELECT a.id AS source_id,'assignment'::text AS source_kind,a.title,ar.id AS source_revision,
    gi.id AS item_id,gi.category,gi.extra_credit,gi.max_points,gi.weight,false AS ambiguous,ar.due_at IS NULL AS unscheduled,ar.due_at
  FROM public.assignments a
  JOIN LATERAL(SELECT x.* FROM public.assignment_revisions x
    WHERE x.assignment_id=a.id AND x.published_at<=transaction_timestamp()
    ORDER BY x.revision DESC LIMIT 1) ar ON true
  LEFT JOIN public.gradebook_items gi ON gi.assignment_id=a.id AND gi.class_id=p_class AND gi.administration_key='none'
  WHERE a.class_id=p_class AND a.state IN ('published','closed')
   AND (ar.due_at IS NULL OR (ar.due_at>=cp.window_start AND ar.due_at<cp.window_end))
   AND EXISTS(SELECT 1 FROM public.assignment_recipients r WHERE r.assignment_revision_id=ar.id AND r.class_enrollment_id=ce.id)
  UNION ALL
  SELECT ad.id,'assessment',coalesce(gi.title,(SELECT av.configuration->>'title' FROM public.assessment_versions av WHERE av.id=ad.assessment_version_id),'Assessed administration'),ad.assessment_version_id,
   gi.id,gi.category,gi.extra_credit,CASE WHEN gi.id IS NULL THEN becomuna_auth.assessment_total_points(ad.assessment_version_id) ELSE gi.max_points END,gi.weight,
   ad.track_policy_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.assessment_attempts at
      WHERE at.administration_id=ad.id AND at.class_enrollment_id=ce.id),ad.closes_at IS NULL,ad.closes_at
  FROM public.assessment_administrations ad
  LEFT JOIN public.gradebook_items gi ON gi.administration_id=ad.id AND gi.class_id=p_class
  WHERE ad.class_id=p_class AND ad.purpose='assessed' AND ad.state IN ('open','closed')
   AND (ad.closes_at IS NULL OR (ad.closes_at>=cp.window_start AND ad.closes_at<cp.window_end))
   AND (NOT ad.requires_access_grant OR EXISTS(SELECT 1 FROM public.assessment_access_grants g
     WHERE g.administration_id=ad.id AND g.class_enrollment_id=ce.id AND g.revoked_at IS NULL
      AND g.valid_from<cp.window_end AND g.valid_to>cp.window_start)
     OR EXISTS(SELECT 1 FROM public.assessment_attempts at WHERE at.administration_id=ad.id AND at.class_enrollment_id=ce.id))
  UNION ALL
  SELECT gi.id,'manual',gi.title,NULL::uuid,gi.id,gi.category,gi.extra_credit,gi.max_points,gi.weight,false,false,gi.counts_at
  FROM public.gradebook_items gi
  WHERE gi.class_id=p_class AND gi.removed_at IS NULL AND gi.counts_at>=cp.window_start AND gi.counts_at<cp.window_end
   AND EXISTS(SELECT 1 FROM public.evaluations e WHERE e.item_id=gi.id AND e.class_enrollment_id=ce.id)
  ORDER BY source_kind,source_id,item_id
 LOOP
  reason:=NULL; treatment:=NULL; entry:=NULL;
  category_key:=becomuna_auth.grade_category_of(rules,item.category,item.source_kind);
  ev:=NULL; rev:=NULL; latest_submission:=NULL; latest_result:=NULL; latest_attempt:=NULL; latest_review:=NULL;
  SELECT * INTO ev FROM public.evaluations e WHERE e.item_id=item.item_id AND e.class_enrollment_id=ce.id;
  SELECT * INTO rev FROM public.evaluation_revisions r WHERE r.evaluation_id=ev.id ORDER BY r.revision DESC LIMIT 1;
  excused:=coalesce(rev.disposition='excused' AND rev.state='finalized' AND rev.released_at<=transaction_timestamp(),false);
  IF NOT excused AND (item.unscheduled OR item.ambiguous) THEN ev:=NULL; rev:=NULL; END IF;
  -- Excused work adds nothing, so nothing else about it needs settling.
  IF excused THEN NULL;
  ELSIF item.unscheduled THEN
   IF rules->>'undated'='exclude' THEN treatment:='undated_left_out'; ELSE reason:='due_date_required'; END IF;
  ELSIF item.ambiguous THEN reason:='assessment_track_requires_review';
  ELSIF item.max_points IS NULL OR (item.item_id IS NULL AND item.source_kind<>'assessment') THEN reason:='gradebook_configuration_missing';
  ELSIF item.weight IS NOT NULL AND item.weight<>1 THEN reason:='weighted_policy_requires_review';
  ELSIF item.max_points=0 THEN CONTINUE;
  ELSE
   -- Assigned work past its due time and any grace, with nothing submitted and
   -- nothing recorded, is missing unless the policy leaves that to the teacher.
   auto_missing:=rev.id IS NULL AND rules->>'missing'<>'block' AND CASE item.source_kind
    WHEN 'assignment' THEN becomuna_auth.assigned_work_is_missing(item.source_revision,ce.id,item.due_at,(rules->>'missingGraceDays')::integer)
    WHEN 'assessment' THEN becomuna_auth.assessment_is_missing(item.source_id,ce.id,(rules->>'missingGraceDays')::integer)
    ELSE false END;
   IF item.extra_credit AND (rev.disposition='missing' OR (rev.id IS NULL
     AND NOT becomuna_auth.graded_work_was_handed_in(item.source_kind,item.source_id,ce.id))) THEN NULL;
   ELSIF auto_missing THEN treatment:='missing_'||(rules->>'missing');
   ELSIF rev.id IS NULL THEN
    IF rules->>'ungraded'='exclude' THEN treatment:='ungraded_left_out'; ELSE reason:='not_graded'; END IF;
   ELSIF rev.state<>'finalized' OR rev.released_at IS NULL OR rev.released_at>transaction_timestamp() THEN reason:='not_released';
   ELSIF rev.disposition='missing' AND rules->>'missing'<>'block' THEN treatment:='missing_'||(rules->>'missing');
   ELSIF rev.disposition IN ('ungraded','feedback_only') AND rules->>'ungraded'='exclude' THEN treatment:='ungraded_left_out';
   ELSIF rev.disposition NOT IN ('scored','excused') THEN reason:='unresolved_'||rev.disposition;
   ELSIF rev.disposition='scored' AND (rev.points IS NULL OR rev.points<0 OR rev.points>item.max_points) THEN reason:='invalid_score';
   ELSIF rev.disposition='scored' AND item.source_kind='assignment' THEN
    SELECT sr.id INTO latest_submission FROM public.assignment_recipients ar
     JOIN public.submissions s ON s.recipient_id=ar.id
     LEFT JOIN LATERAL(SELECT x.id FROM public.submission_revisions x WHERE x.submission_id=s.id ORDER BY x.revision DESC LIMIT 1) sr ON true
     WHERE ar.assignment_revision_id=item.source_revision AND ar.class_enrollment_id=ce.id
     ORDER BY s.attempt_no DESC,s.id DESC LIMIT 1;
    -- Work graded without a submission stays so until one arrives.
    IF latest_submission IS DISTINCT FROM rev.submission_revision_id
     OR (latest_submission IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.submission_revisions sr JOIN public.submissions s ON s.id=sr.submission_id
       WHERE sr.id=latest_submission AND s.state IN ('submitted','returned','reviewed'))) THEN reason:='submission_changed'; END IF;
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
  IF reason IS NULL AND item.max_points>0 THEN
   entry:=CASE WHEN treatment='missing_zero' THEN jsonb_build_object('earned',0)
    WHEN treatment='missing_percent' THEN jsonb_build_object('earned',item.max_points*(rules->>'missingPercent')::numeric/100)
    WHEN treatment IS NULL AND rev.disposition='scored' THEN jsonb_build_object('earned',rev.points) END;
   IF entry IS NOT NULL AND item.extra_credit THEN treatment:='extra_credit'; END IF;
   IF entry IS NOT NULL AND category_key IS NULL AND rules->>'method'='weighted_categories' THEN reason:='category_required'; END IF;
  END IF;
  fingerprint:=fingerprint||jsonb_build_array(jsonb_build_object('source',item.source_id,'revision',item.source_revision,
    'item',item.item_id,'maximum',item.max_points,'weight',item.weight,'evaluation',rev.id,
    'submission',latest_submission,'assessmentResult',latest_result,'review',latest_review,'reason',reason)
    ||CASE WHEN treatment IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('treatment',treatment) END
    ||CASE WHEN category_key IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('category',category_key) END);
  IF reason IS NOT NULL THEN
   issues:=issues||jsonb_build_array(jsonb_build_object('itemId',item.item_id,'title',item.title,'reason',reason));
  ELSE
   IF rev.id IS NOT NULL THEN evidence:=array_append(evidence,rev.id); END IF;
   IF treatment IS NOT NULL THEN
    adjusted:=adjusted||jsonb_build_array(jsonb_build_object('itemId',item.item_id,'title',item.title,'treatment',treatment));
   END IF;
   IF entry IS NOT NULL THEN
    work:=work||jsonb_build_array(entry||jsonb_build_object('n',jsonb_array_length(work)+1,'itemId',item.item_id,'title',item.title,
     'category',category_key,'possible',CASE WHEN item.extra_credit THEN 0 ELSE item.max_points END,'extra',coalesce(item.extra_credit,false)));
   END IF;
  END IF;
 END LOOP;
 SELECT * INTO totals FROM becomuna_auth.grade_totals(coalesce(rules,'{}'),work);
 IF totals.percentage IS NULL THEN issues:=issues||jsonb_build_array(jsonb_build_object('reason','no_scoreable_work')); END IF;
 IF jsonb_array_length(issues)=0 THEN
  pct:=round(totals.percentage,6);
  -- A dropped score is named beside anything else the policy did to the work.
  adjusted:=adjusted||(SELECT coalesce(jsonb_agg(jsonb_build_object('itemId',w.value->'itemId','title',w.value->'title','treatment','dropped_lowest')
    ORDER BY (w.value->>'n')::integer),'[]') FROM jsonb_array_elements(work) w WHERE (w.value->>'n')::integer=ANY(totals.dropped));
  SELECT b->>'label' INTO label FROM jsonb_array_elements(scale.rules->'entries') b
   WHERE (b->>'minPercent')::numeric<=pct ORDER BY (b->>'minPercent')::numeric DESC LIMIT 1;
  grade_result:=jsonb_build_object('grade',label,'percentage',pct,'earnedPoints',totals.earned,'possiblePoints',totals.possible,
    'method',rules->>'method','scaleVersionId',scale.id)
   ||CASE WHEN jsonb_array_length(adjusted)=0 THEN '{}'::jsonb ELSE jsonb_build_object('adjustments',adjusted) END
   ||CASE WHEN rules ? 'categories' THEN jsonb_build_object('categories',totals.categories) ELSE '{}'::jsonb END;
 END IF;
 policy_id:=pol.id; pins:=evidence; blockers:=issues; prior_id:=head;
 preview_token:=md5(jsonb_build_object('checkpoint',cp.id,'enrollment',ce.id,'policy',pol.id,'scale',scale.id,
   'prior',head,'fingerprint',fingerprint,'result',grade_result,'blockers',issues)::text);
 RETURN NEXT;
END $function$
;

CREATE OR REPLACE FUNCTION becomuna_auth.staff_gradebook_items(p_class uuid, p_limit integer, p_after uuid)
 RETURNS TABLE(item_id uuid, title text, category text, source text, max_points numeric, counts_at timestamp with time zone, learners integer, recorded integer, grade_category text, extra_credit boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  SELECT x.item_id,x.title,x.category,x.source,x.max_points,x.counts_at,x.learners,x.recorded,
    becomuna_auth.grade_category_of((SELECT r.rules FROM becomuna_auth.class_grading_rules(p_class) r),x.category,x.source),x.extra_credit
  FROM (
    SELECT i.id AS item_id,i.title,i.category,CASE WHEN i.assignment_id IS NOT NULL THEN 'assignment' ELSE 'manual' END AS source,
      i.max_points,
      coalesce(i.counts_at,(SELECT ar.due_at FROM public.assignment_revisions ar
        WHERE ar.assignment_id=i.assignment_id AND ar.published_at IS NOT NULL ORDER BY ar.revision DESC LIMIT 1)) AS counts_at,
      count(e.id)::integer AS learners,
      count(e.id) FILTER (WHERE EXISTS(SELECT 1 FROM public.evaluation_revisions r WHERE r.evaluation_id=e.id))::integer AS recorded,
      i.extra_credit
    FROM public.gradebook_items i LEFT JOIN public.evaluations e ON e.item_id=i.id
    WHERE i.class_id=p_class AND i.administration_id IS NULL AND i.removed_at IS NULL
    GROUP BY i.id
    UNION ALL
    SELECT ad.id,coalesce(i.title,av.configuration->>'title','Assessment'),coalesce(i.category,'assessment'),'assessment',
      CASE WHEN i.id IS NULL THEN becomuna_auth.assessment_total_points(av.id) ELSE i.max_points END,ad.closes_at,
      (SELECT count(*) FROM public.class_enrollments ce WHERE ce.class_id=p_class AND ce.credit_mode<>'audit'
        AND ce.state IN ('active','completed') AND becomuna_auth.assessment_applies(ad.id,ce.id))::integer,
      (SELECT count(*) FROM public.evaluations e WHERE e.item_id=i.id
        AND EXISTS(SELECT 1 FROM public.evaluation_revisions r WHERE r.evaluation_id=e.id))::integer,
      coalesce(i.extra_credit,false)
    FROM public.assessment_administrations ad JOIN public.assessment_versions av ON av.id=ad.assessment_version_id
    LEFT JOIN LATERAL(SELECT g.* FROM public.gradebook_items g WHERE g.administration_id=ad.id
      ORDER BY g.created_at,g.id LIMIT 1) i ON true
    WHERE ad.class_id=p_class AND ad.purpose='assessed' AND ad.state IN ('open','closed')
  ) x
  WHERE becomuna_auth.is_class_grader(p_class) AND (p_after IS NULL OR x.item_id>p_after)
  ORDER BY x.item_id LIMIT greatest(1,least(coalesce(p_limit,50),101))
$function$
;

CREATE OR REPLACE FUNCTION becomuna_auth.authorized_class_gradebook(p_learner uuid, p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(evaluation_id uuid, item_id uuid, title text, max_points numeric, revision_id uuid, points numeric, level text, feedback text, released_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT e.id,i.id,i.title,i.max_points,v.id,v.points,v.level,v.feedback,v.released_at
 FROM evaluations e JOIN gradebook_items i ON i.id=e.item_id AND i.removed_at IS NULL
 JOIN class_enrollments ce ON ce.id=e.class_enrollment_id
 JOIN LATERAL(
  SELECT x.* FROM evaluation_revisions x
  WHERE x.evaluation_id=e.id AND x.released_at<=now()
  ORDER BY x.revision DESC LIMIT 1
 ) v ON true
 WHERE ce.person_id=p_learner AND ce.class_id=p_class
  AND (p_learner=becomuna_auth.actor()
   OR becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_gradebook')
   OR becomuna_auth.can_guardian_read_gradebook(ce.person_id,ce.operation_id))
  AND (p_after IS NULL OR e.id>p_after)
 ORDER BY e.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),100)
$function$
;

CREATE OR REPLACE FUNCTION becomuna_auth.my_gradebook(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(evaluation_id uuid, item_id uuid, title text, max_points numeric, revision_id uuid, points numeric, level text, feedback text, released_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT e.id,i.id,i.title,i.max_points,v.id,v.points,v.level,v.feedback,v.released_at FROM evaluations e JOIN gradebook_items i ON i.id=e.item_id AND i.removed_at IS NULL JOIN class_enrollments ce ON ce.id=e.class_enrollment_id JOIN LATERAL (SELECT x.* FROM evaluation_revisions x WHERE x.evaluation_id=e.id AND x.released_at<=now() ORDER BY x.revision DESC LIMIT 1) v ON true WHERE ce.person_id=becomuna_auth.actor() AND ce.class_id=p_class AND (p_after IS NULL OR e.id>p_after) ORDER BY e.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$
;

CREATE OR REPLACE FUNCTION becomuna_auth.staff_class_gradebook(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(evaluation_id uuid, item_id uuid, title text, max_points numeric, learner_person_id uuid, given_name text, family_name text, revision_id uuid, revision integer, points numeric, feedback text, disposition text, state text, released_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  SELECT e.id,i.id,i.title,i.max_points,ce.person_id,p.given_name,p.family_name,
         v.id,v.revision,v.points,v.feedback,v.disposition,v.state,v.released_at
  FROM public.evaluations e
  JOIN public.gradebook_items i ON i.id=e.item_id AND i.removed_at IS NULL
  JOIN public.class_enrollments ce ON ce.id=e.class_enrollment_id
  JOIN public.persons p ON p.id=ce.person_id
  JOIN LATERAL (
    SELECT r.* FROM public.evaluation_revisions r WHERE r.evaluation_id=e.id
    ORDER BY r.revision DESC LIMIT 1
  ) v ON true
  WHERE e.class_id=p_class AND (p_after IS NULL OR e.id>p_after)
    AND EXISTS (
      SELECT 1 FROM public.class_staff_assignments ca
      WHERE ca.class_id=p_class AND ca.person_id=becomuna_auth.actor()
        AND ca.role IN ('teacher','instructor','grader')
        AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
    )
    AND becomuna_auth.can_read_evaluation(ce.id,v.released_at)
  ORDER BY e.id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$function$
;

CREATE OR REPLACE FUNCTION becomuna_auth.staff_gradebook_item_results(p_class uuid, p_item uuid, p_limit integer, p_after uuid)
 RETURNS TABLE(class_enrollment_id uuid, learner_person_id uuid, given_name text, family_name text, assigned boolean, submitted boolean, revision_id uuid, expected_head integer, disposition text, points numeric, feedback text, released_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  WITH target AS (
    SELECT i.id,i.assignment_id,NULL::uuid AS administration_id,i.counts_at FROM public.gradebook_items i
    WHERE i.id=p_item AND i.class_id=p_class AND i.administration_id IS NULL AND i.removed_at IS NULL
    UNION ALL
    SELECT (SELECT g.id FROM public.gradebook_items g WHERE g.administration_id=ad.id ORDER BY g.created_at,g.id LIMIT 1),
      NULL,ad.id,NULL
    FROM public.assessment_administrations ad
    WHERE ad.id=p_item AND ad.class_id=p_class AND ad.purpose='assessed' AND ad.state IN ('open','closed'))
  SELECT ce.id,p.id,p.given_name,p.family_name,e.id IS NOT NULL OR i.administration_id IS NOT NULL,
    EXISTS(SELECT 1 FROM public.assignment_recipients r JOIN public.assignment_revisions ar ON ar.id=r.assignment_revision_id
      JOIN public.submissions s ON s.recipient_id=r.id
      WHERE ar.assignment_id=i.assignment_id AND r.class_enrollment_id=ce.id AND s.state IN ('submitted','reviewed','returned'))
    OR EXISTS(SELECT 1 FROM public.assessment_attempts t WHERE t.administration_id=i.administration_id
      AND t.class_enrollment_id=ce.id AND t.state IN ('submitted','evaluated')),
    v.id,coalesce(v.revision,0),v.disposition,v.points,v.feedback,v.released_at
  FROM target i JOIN public.class_enrollments ce ON ce.class_id=p_class
  JOIN public.persons p ON p.id=ce.person_id
  LEFT JOIN public.evaluations e ON e.item_id=i.id AND e.class_enrollment_id=ce.id
  LEFT JOIN LATERAL(SELECT r.* FROM public.evaluation_revisions r WHERE r.evaluation_id=e.id ORDER BY r.revision DESC LIMIT 1) v ON true
  WHERE becomuna_auth.is_class_grader(p_class)
    AND ce.credit_mode<>'audit' AND ce.state IN ('active','completed')
    AND (e.id IS NOT NULL OR i.counts_at IS NOT NULL OR becomuna_auth.assessment_applies(i.administration_id,ce.id))
    AND becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_gradebook')
    AND (p_after IS NULL OR ce.id>p_after)
  ORDER BY ce.id LIMIT greatest(1,least(coalesce(p_limit,50),101))
$function$
;

CREATE OR REPLACE FUNCTION becomuna_auth.staff_outstanding_work(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(evaluation_id uuid, title text, learner_person_id uuid, given_name text, family_name text, due_at timestamp with time zone, expected_head integer, disposition text, released_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  SELECT e.id,i.title,ce.person_id,p.given_name,p.family_name,ar.due_at,
         COALESCE(v.revision,0),v.disposition,v.released_at
  FROM public.evaluations e
  JOIN public.gradebook_items i ON i.id=e.item_id AND i.assignment_id IS NOT NULL AND i.removed_at IS NULL
  JOIN public.class_enrollments ce ON ce.id=e.class_enrollment_id AND ce.state='active'
  JOIN public.persons p ON p.id=ce.person_id
  JOIN LATERAL (
    SELECT r.id AS recipient_id,rev.due_at
    FROM public.assignment_recipients r
    JOIN public.assignment_revisions rev ON rev.id=r.assignment_revision_id
    WHERE rev.assignment_id=i.assignment_id AND r.class_enrollment_id=ce.id
      AND rev.published_at IS NOT NULL
    ORDER BY rev.revision DESC LIMIT 1
  ) ar ON true
  LEFT JOIN LATERAL (
    SELECT r.revision,r.disposition,r.released_at FROM public.evaluation_revisions r
    WHERE r.evaluation_id=e.id ORDER BY r.revision DESC LIMIT 1
  ) v ON true
  WHERE e.class_id=p_class AND e.administration_key='none'
    AND (p_after IS NULL OR e.id>p_after)
    AND ar.due_at IS NOT NULL AND ar.due_at<now()
    AND (v.disposition IS NULL OR v.disposition='missing')
    AND NOT EXISTS (
      SELECT 1 FROM public.submissions s
      WHERE s.recipient_id=ar.recipient_id
        AND s.state IN ('submitted','reviewed','returned'))
    AND EXISTS (
      SELECT 1 FROM public.class_staff_assignments ca
      WHERE ca.class_id=p_class AND ca.person_id=becomuna_auth.actor()
        AND ca.role IN ('teacher','instructor','grader')
        AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now()))
  ORDER BY e.id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$function$
;

CREATE OR REPLACE FUNCTION becomuna_auth.learner_unrecorded_missing_work(p_learner uuid, p_class uuid, p_limit integer, p_after uuid)
 RETURNS TABLE(work_id uuid, kind text, title text, due_at timestamp with time zone, max_points numeric, counts_as text, counts_percent numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  WITH ce AS (
    SELECT e.* FROM becomuna_auth.learner_class_current_grade(p_learner,p_class) g
    JOIN public.class_enrollments e ON e.id=g.class_enrollment_id),
  settings AS (
    SELECT coalesce((
      SELECT becomuna_auth.complete_grading_settings(v.rules)
      FROM public.class_grading_policies b JOIN public.grading_policy_versions v ON v.id=b.policy_version_id
      WHERE b.class_id=p_class
      ORDER BY (b.valid_from<=now() AND (b.valid_to IS NULL OR b.valid_to>now())) DESC,b.valid_from DESC LIMIT 1),
      becomuna_auth.complete_grading_settings('{}')) AS rules),
  missing AS (
    SELECT i.id AS work_id,'assignment'::text AS kind,i.title,ar.due_at,i.max_points
    FROM ce CROSS JOIN settings st
    JOIN public.evaluations e ON e.class_enrollment_id=ce.id
    JOIN public.gradebook_items i ON i.id=e.item_id AND i.removed_at IS NULL
    CROSS JOIN LATERAL (
      SELECT r.id,r.due_at FROM public.assignment_revisions r
      WHERE r.assignment_id=i.assignment_id AND r.published_at IS NOT NULL
      ORDER BY r.revision DESC LIMIT 1) ar
    WHERE NOT EXISTS(SELECT 1 FROM public.evaluation_revisions h WHERE h.evaluation_id=e.id)
      AND becomuna_auth.assigned_work_is_missing(ar.id,ce.id,ar.due_at,(st.rules->>'missingGraceDays')::integer)
    UNION ALL
    SELECT ad.id,'assessment',a.title,ad.closes_at,becomuna_auth.assessment_total_points(ad.assessment_version_id)
    FROM ce CROSS JOIN settings st
    JOIN public.assessment_administrations ad ON ad.class_id=ce.class_id
    JOIN public.assessment_versions av ON av.id=ad.assessment_version_id
    JOIN public.assessments a ON a.id=av.assessment_id
    WHERE ad.state IN ('open','closed') AND becomuna_auth.assessment_applies(ad.id,ce.id)
      AND becomuna_auth.assessment_is_missing(ad.id,ce.id,(st.rules->>'missingGraceDays')::integer)
      AND NOT EXISTS(SELECT 1 FROM public.evaluations e JOIN public.gradebook_items i ON i.id=e.item_id
        WHERE i.administration_id=ad.id AND e.class_enrollment_id=ce.id))
  SELECT m.work_id,m.kind,m.title,m.due_at,m.max_points,
    st.rules->>'missing',(st.rules->>'missingPercent')::numeric
  FROM missing m CROSS JOIN settings st
  WHERE p_after IS NULL OR m.work_id>p_after
  ORDER BY m.work_id LIMIT greatest(1,least(coalesce(p_limit,50),101))
$function$
;

CREATE OR REPLACE FUNCTION becomuna_auth.staff_class_rubrics(p_class uuid, p_limit integer, p_after uuid)
 RETURNS TABLE(item_id uuid, assignment_id uuid, title text, version_id uuid, criteria jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  SELECT i.id,i.assignment_id,i.title,i.rubric_version_id,becomuna_auth.rubric_version_criteria(i.rubric_version_id,true)
  FROM public.gradebook_items i
  WHERE i.class_id=p_class AND i.rubric_version_id IS NOT NULL AND i.removed_at IS NULL AND becomuna_auth.is_class_grader(p_class)
    AND (p_after IS NULL OR i.id>p_after)
  ORDER BY i.id LIMIT greatest(1,least(coalesce(p_limit,50),101))
$function$
;

CREATE OR REPLACE FUNCTION becomuna_auth.learner_class_rubrics(p_learner uuid, p_class uuid, p_limit integer, p_after uuid)
 RETURNS TABLE(item_id uuid, assignment_id uuid, title text, criteria jsonb, scores jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  SELECT i.id,i.assignment_id,i.title,becomuna_auth.rubric_version_criteria(coalesce(s.version_id,i.rubric_version_id),true),s.scores
  FROM public.class_enrollments ce JOIN public.evaluations e ON e.class_enrollment_id=ce.id
  JOIN public.gradebook_items i ON i.id=e.item_id AND i.removed_at IS NULL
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
$function$
;

CREATE OR REPLACE FUNCTION becomuna_auth.require_grading_context(p_evaluation uuid, p_actor uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE e evaluations%ROWTYPE; ce class_enrollments%ROWTYPE; item gradebook_items%ROWTYPE;
BEGIN
 SELECT * INTO e FROM evaluations WHERE id=p_evaluation FOR UPDATE;
 SELECT * INTO ce FROM class_enrollments WHERE id=e.class_enrollment_id;
 SELECT * INTO item FROM gradebook_items WHERE id=e.item_id;
 IF e.id IS NULL OR ce.id IS NULL OR item.class_id IS DISTINCT FROM ce.class_id
 OR item.removed_at IS NOT NULL OR (item.assignment_id IS NULL AND item.counts_at IS NULL) OR e.administration_key<>'none'
 OR NOT becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'write_gradebook')
 OR NOT EXISTS(SELECT 1 FROM class_staff_assignments ca WHERE ca.class_id=ce.class_id
 AND ca.person_id=p_actor AND ca.role IN ('teacher','instructor','grader')
 AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now()))
 THEN RAISE EXCEPTION 'grading is not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN e.id;
END $function$
;

CREATE OR REPLACE FUNCTION becomuna_auth.my_assignments(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(recipient_id uuid, assignment_id uuid, title text, revision_id uuid, instructions jsonb, due_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT ar.id,a.id,a.title,r.id,to_jsonb(r.instructions),r.due_at FROM assignment_recipients ar JOIN class_enrollments ce ON ce.id=ar.class_enrollment_id JOIN assignment_revisions r ON r.id=ar.assignment_revision_id JOIN assignments a ON a.id=r.assignment_id WHERE ce.person_id=becomuna_auth.actor() AND ce.class_id=p_class AND r.published_at<=now() AND a.state<>'withdrawn' AND (p_after IS NULL OR ar.id>p_after) ORDER BY ar.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$
;

CREATE OR REPLACE FUNCTION becomuna_auth.my_assignment_recipient_by_id(p_assignment uuid)
 RETURNS TABLE(recipient_id uuid, assignment_id uuid, title text, revision_id uuid, instructions jsonb, due_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT ar.id, a.id, a.title, r.id, to_jsonb(r.instructions), r.due_at
  FROM assignments a
  JOIN assignment_revisions r ON r.assignment_id = a.id
  JOIN assignment_recipients ar ON ar.assignment_revision_id = r.id
  JOIN class_enrollments ce ON ce.id = ar.class_enrollment_id
  JOIN classes c ON c.id = ce.class_id
  JOIN LATERAL (
    SELECT own.id AS first_class_cursor
    FROM class_enrollments own
    WHERE own.class_id = ce.class_id
      AND own.person_id = becomuna_auth.actor()
    ORDER BY own.id
    LIMIT 1
  ) first_class ON true
  WHERE a.id = p_assignment
    AND ce.person_id = becomuna_auth.actor()
    AND r.published_at <= now() AND a.state <> 'withdrawn'
  ORDER BY first_class.first_class_cursor, ar.id
  LIMIT 1
$function$
;

CREATE OR REPLACE FUNCTION becomuna_auth.class_submissions(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(submission_id uuid, revision_id uuid, recipient_id uuid, assignment_id uuid, evaluation_id uuid, learner_person_id uuid, given_name text, family_name text, state text, revision integer, expected_head integer, points numeric, feedback text, released_at timestamp with time zone, response jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT s.id, sr.id, s.recipient_id, a.id, e.id, ce.person_id, p.given_name, p.family_name, s.state,
         sr.revision,
         COALESCE((SELECT max(v.revision) FROM evaluation_revisions v WHERE v.evaluation_id = e.id), 0),
         head.points, head.feedback, head.released_at, sr.response
  FROM submissions s
  JOIN assignment_recipients ar ON ar.id = s.recipient_id
  JOIN class_enrollments ce ON ce.id = ar.class_enrollment_id
  JOIN persons p ON p.id = ce.person_id
  JOIN assignment_revisions r ON r.id = ar.assignment_revision_id
  JOIN assignments a ON a.id = r.assignment_id AND a.state <> 'withdrawn'
  JOIN LATERAL (
    SELECT x.* FROM submission_revisions x
    WHERE x.submission_id = s.id
    ORDER BY x.revision DESC
    LIMIT 1
  ) sr ON true
  LEFT JOIN gradebook_items i
    ON i.assignment_id = a.id AND i.class_id = ce.class_id AND i.administration_key = 'none'
  LEFT JOIN evaluations e ON e.item_id = i.id AND e.class_enrollment_id = ce.id
  LEFT JOIN LATERAL (
    SELECT v.points, v.feedback, v.released_at
    FROM evaluation_revisions v
    WHERE v.evaluation_id = e.id
    ORDER BY v.revision DESC
    LIMIT 1
  ) head ON true
  WHERE ce.class_id = p_class
    AND (p_after IS NULL OR s.id > p_after)
    AND EXISTS (
      SELECT 1 FROM class_staff_assignments ca
      WHERE ca.class_id = p_class AND ca.person_id = becomuna_auth.actor()
        AND ca.role IN ('teacher', 'instructor', 'grader')
        AND ca.valid_from <= now() AND (ca.valid_to IS NULL OR ca.valid_to > now())
    )
  ORDER BY s.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$function$
;

-- A corrected assignment keeps the files of its earlier revisions.
CREATE OR REPLACE FUNCTION becomuna_auth.check_assignment_asset_binding()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF EXISTS(SELECT 1 FROM public.credential_artifact_uploads x WHERE x.upload_id=NEW.asset_id) THEN
    RAISE EXCEPTION 'credential asset cannot be used as assignment content' USING ERRCODE='insufficient_privilege';
  END IF;
  IF EXISTS (
    SELECT 1 FROM file_upload_intents f WHERE f.activated_asset_id=NEW.asset_id
      AND (f.recipient_id IS NOT NULL OR
        (f.assignment_revision_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.assignment_revisions was JOIN public.assignment_revisions now_on ON now_on.assignment_id=was.assignment_id
          WHERE was.id=f.assignment_revision_id AND now_on.id=NEW.revision_id)))
  ) THEN
    RAISE EXCEPTION 'assignment file scope mismatch' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION becomuna_auth.read_learner_assignment_files(p_session uuid, p_digest text, p_class uuid, p_assignment uuid)
 RETURNS TABLE(asset_id uuid, "position" integer, content_type text, byte_size integer, organization_id uuid, operation_id uuid, sha256 text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid;
BEGIN
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  RETURN QUERY
    SELECT a.asset_id,a.position,f.content_type,f.byte_size,
      f.organization_id,f.operation_id,f.sha256
    FROM assignments assignment
    JOIN assignment_revisions av ON av.assignment_id=assignment.id
    JOIN assignment_recipients ar ON ar.assignment_revision_id=av.id
    JOIN class_enrollments ce ON ce.id=ar.class_enrollment_id
    JOIN assignment_revision_assets a ON a.revision_id=av.id
    JOIN file_upload_intents f ON f.activated_asset_id=a.asset_id
    JOIN operations op ON op.id=ce.operation_id AND op.operator_id=f.organization_id
    WHERE assignment.id=p_assignment AND assignment.class_id=p_class
      AND assignment.state='published' AND av.published_at<=now()
      AND ce.class_id=p_class AND ce.person_id=v_actor AND ce.state='active'
      AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
      AND ce.operation_id=f.operation_id AND op.status='active'
      AND f.recipient_id IS NULL AND f.state='verified'
      AND (f.assignment_revision_id IS NULL OR EXISTS(SELECT 1 FROM public.assignment_revisions was JOIN public.assignment_revisions now_on ON now_on.assignment_id=was.assignment_id
          WHERE was.id=f.assignment_revision_id AND now_on.id=av.id))
    ORDER BY a.position;
END $function$
;

-- As before, with the points and who receives it, for correcting it.
DROP FUNCTION becomuna_auth.staff_class_assignments(uuid,integer,uuid);
CREATE FUNCTION becomuna_auth.staff_class_assignments(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(assignment_id uuid, title text, state text, revision_id uuid, revision integer, instructions text, due_at timestamp with time zone, item_id uuid, max_points numeric, for_everyone boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  SELECT a.id,a.title,a.state,r.id,r.revision,r.instructions,r.due_at,i.id,i.max_points,a.for_everyone
  FROM public.assignments a
  JOIN LATERAL (
    SELECT ar.* FROM public.assignment_revisions ar WHERE ar.assignment_id=a.id
    ORDER BY ar.revision DESC LIMIT 1
  ) r ON true
  LEFT JOIN public.gradebook_items i ON i.assignment_id=a.id AND i.administration_key='none'
  WHERE a.class_id=p_class AND (p_after IS NULL OR a.id>p_after)
    AND EXISTS (
      SELECT 1 FROM public.class_staff_assignments ca
      WHERE ca.class_id=p_class AND ca.person_id=becomuna_auth.actor()
        AND ca.role IN ('teacher','instructor','grader')
        AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
    )
  ORDER BY a.id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$function$
;

-- ---------------------------------------------------------------------------
-- 4. Comments on what was handed in
-- ---------------------------------------------------------------------------

-- p_anchor is {"kind":"text","start":0,"end":5,"quote":"words"}, counted in the
-- UTF-16 units browsers use, or {"kind":"file","assetId":"...","page":2}.
CREATE FUNCTION becomuna_auth.comment_on_submission(
  p_session uuid, p_digest text, p_class uuid, p_submission_revision uuid, p_comment_id uuid, p_anchor jsonb, p_comment text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; answer jsonb; ce public.class_enrollments%ROWTYPE; same public.submission_annotations%ROWTYPE; anchor jsonb;
BEGIN
  actor_id:=becomuna_auth.require_learning_staff(p_session,p_digest,p_class);
  SELECT sr.response INTO answer FROM public.submission_revisions sr JOIN public.submissions s ON s.id=sr.submission_id
  WHERE sr.id=p_submission_revision AND sr.submitted_at IS NOT NULL AND s.state IN ('submitted','reviewed','returned');
  SELECT e.* INTO ce FROM public.submission_revisions sr JOIN public.submissions s ON s.id=sr.submission_id
  JOIN public.assignment_recipients r ON r.id=s.recipient_id JOIN public.class_enrollments e ON e.id=r.class_enrollment_id
  WHERE sr.id=p_submission_revision AND e.class_id=p_class;
  IF answer IS NULL OR ce.id IS NULL
    OR NOT becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'write_gradebook') THEN
    RAISE EXCEPTION 'grading is not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  anchor:=CASE p_anchor->>'kind'
    WHEN 'text' THEN jsonb_build_object('kind','text','start',p_anchor->'start','end',p_anchor->'end','quote',p_anchor->'quote')
    WHEN 'file' THEN jsonb_build_object('kind','file','assetId',p_anchor->'assetId')
      ||CASE WHEN p_anchor->'page' IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('page',p_anchor->'page') END END;
  IF anchor IS NULL OR anchor<>p_anchor OR p_comment_id IS NULL OR p_comment IS NULL OR char_length(btrim(p_comment)) NOT BETWEEN 1 AND 2000
    OR NOT coalesce(CASE anchor->>'kind'
      WHEN 'text' THEN jsonb_typeof(anchor->'start')='number' AND jsonb_typeof(anchor->'end')='number' AND jsonb_typeof(anchor->'quote')='string'
        AND (anchor->>'start')::numeric>=0 AND (anchor->>'end')::numeric>(anchor->>'start')::numeric
        AND char_length(anchor->>'quote')>0 AND position(anchor->>'quote' IN coalesce(answer->>'text',''))>0
      ELSE EXISTS(SELECT 1 FROM public.submission_assets sa WHERE sa.revision_id=p_submission_revision AND sa.asset_id::text=anchor->>'assetId')
        AND (NOT anchor ? 'page' OR (jsonb_typeof(anchor->'page')='number' AND (anchor->>'page')::numeric BETWEEN 1 AND 10000
          AND (anchor->>'page')::numeric=trunc((anchor->>'page')::numeric))) END,false) THEN
    RAISE EXCEPTION 'invalid comment' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO same FROM public.submission_annotations WHERE id=p_comment_id;
  IF FOUND THEN
    IF same.submission_revision_id<>p_submission_revision OR same.author_id<>actor_id OR same.anchor<>anchor
      OR same.comment<>btrim(p_comment) THEN RAISE EXCEPTION 'comment replay conflict' USING ERRCODE='unique_violation'; END IF;
    RETURN same.id;
  END IF;
  INSERT INTO public.submission_annotations(id,submission_revision_id,author_id,anchor,comment)
  VALUES(p_comment_id,p_submission_revision,actor_id,anchor,btrim(p_comment));
  RETURN p_comment_id;
END $$;

CREATE FUNCTION becomuna_auth.remove_submission_comment(p_session uuid, p_digest text, p_class uuid, p_comment_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid;
BEGIN
  actor_id:=becomuna_auth.require_learning_staff(p_session,p_digest,p_class);
  UPDATE public.submission_annotations x SET removed_at=coalesce(x.removed_at,now())
  FROM public.submission_revisions sr,public.submissions s,public.assignment_recipients r,public.class_enrollments ce
  WHERE x.id=p_comment_id AND x.author_id=actor_id AND sr.id=x.submission_revision_id AND s.id=sr.submission_id
    AND r.id=s.recipient_id AND ce.id=r.class_enrollment_id AND ce.class_id=p_class;
  IF NOT FOUND THEN RAISE EXCEPTION 'grading is not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  RETURN p_comment_id;
END $$;

-- A learner sees comments once a grade for that work is released to them, or
-- when it is returned to be done again.
CREATE FUNCTION becomuna_auth.submission_comment_is_shown(p_submission_revision uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM public.evaluation_revisions v WHERE v.submission_revision_id=p_submission_revision AND v.released_at<=now())
    OR EXISTS(SELECT 1 FROM public.submission_revisions sr JOIN public.submissions s ON s.id=sr.submission_id
      WHERE sr.id=p_submission_revision AND s.state='returned')
$$;

CREATE FUNCTION becomuna_auth.staff_submission_comments(p_class uuid, p_submission_revision uuid, p_limit integer, p_after uuid)
RETURNS TABLE(comment_id uuid,anchor jsonb,comment text,author_name text,own boolean,created_at timestamptz,shown boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT x.id,x.anchor,x.comment,concat_ws(' ',p.given_name,p.family_name),x.author_id=becomuna_auth.actor(),x.created_at,
    becomuna_auth.submission_comment_is_shown(x.submission_revision_id)
  FROM public.submission_annotations x JOIN public.persons p ON p.id=x.author_id
  JOIN public.submission_revisions sr ON sr.id=x.submission_revision_id JOIN public.submissions s ON s.id=sr.submission_id
  JOIN public.assignment_recipients r ON r.id=s.recipient_id JOIN public.class_enrollments ce ON ce.id=r.class_enrollment_id
  WHERE x.submission_revision_id=p_submission_revision AND x.removed_at IS NULL AND ce.class_id=p_class
    AND becomuna_auth.is_class_grader(p_class) AND (p_after IS NULL OR x.id>p_after)
  ORDER BY x.id LIMIT greatest(1,least(coalesce(p_limit,50),101))
$$;

CREATE FUNCTION becomuna_auth.learner_submission_comments(p_learner uuid, p_class uuid, p_limit integer, p_after uuid)
RETURNS TABLE(comment_id uuid,assignment_id uuid,assignment_title text,submission_id uuid,anchor jsonb,comment text,author_name text,created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT x.id,a.id,a.title,s.id,x.anchor,x.comment,concat_ws(' ',p.given_name,p.family_name),x.created_at
  FROM public.class_enrollments ce JOIN public.assignment_recipients r ON r.class_enrollment_id=ce.id
  JOIN public.assignment_revisions ar ON ar.id=r.assignment_revision_id JOIN public.assignments a ON a.id=ar.assignment_id AND a.state<>'withdrawn'
  JOIN public.submissions s ON s.recipient_id=r.id JOIN public.submission_revisions sr ON sr.submission_id=s.id
  JOIN public.submission_annotations x ON x.submission_revision_id=sr.id AND x.removed_at IS NULL
  JOIN public.persons p ON p.id=x.author_id
  WHERE ce.person_id=p_learner AND ce.class_id=p_class AND becomuna_auth.submission_comment_is_shown(sr.id)
    AND (p_learner=becomuna_auth.actor()
      OR becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_gradebook')
      OR becomuna_auth.can_guardian_read_gradebook(ce.person_id,ce.operation_id))
    AND (p_after IS NULL OR x.id>p_after)
  ORDER BY x.id LIMIT greatest(1,least(coalesce(p_limit,50),101))
$$;

-- Comments a teacher keeps for themselves, up to 100.
CREATE FUNCTION becomuna_auth.save_teacher_comment(p_session uuid, p_digest text, p_comment_id uuid, p_body text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; same public.teacher_saved_comments%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  IF NOT EXISTS(SELECT 1 FROM public.class_staff_assignments ca WHERE ca.person_id=actor_id AND ca.role IN ('teacher','instructor','grader')
    AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())) THEN
    RAISE EXCEPTION 'grading is not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_comment_id IS NULL OR p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'invalid comment' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('saved-comments:'||actor_id::text,0));
  SELECT * INTO same FROM public.teacher_saved_comments WHERE id=p_comment_id;
  IF FOUND THEN
    IF same.person_id<>actor_id OR same.body<>btrim(p_body) THEN RAISE EXCEPTION 'comment replay conflict' USING ERRCODE='unique_violation'; END IF;
    RETURN same.id;
  END IF;
  SELECT * INTO same FROM public.teacher_saved_comments WHERE person_id=actor_id AND body=btrim(p_body) LIMIT 1;
  IF FOUND THEN RETURN same.id; END IF;
  IF (SELECT count(*) FROM public.teacher_saved_comments WHERE person_id=actor_id)>=100 THEN
    RAISE EXCEPTION 'too many saved comments' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO public.teacher_saved_comments(id,person_id,body) VALUES(p_comment_id,actor_id,btrim(p_body));
  RETURN p_comment_id;
END $$;

CREATE FUNCTION becomuna_auth.remove_teacher_comment(p_session uuid, p_digest text, p_comment_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  DELETE FROM public.teacher_saved_comments WHERE id=p_comment_id AND person_id=actor_id;
  RETURN p_comment_id;
END $$;

CREATE FUNCTION becomuna_auth.my_teacher_comments()
RETURNS TABLE(comment_id uuid,body text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT c.id,c.body FROM public.teacher_saved_comments c WHERE c.person_id=becomuna_auth.actor() ORDER BY lower(c.body),c.id LIMIT 100
$$;

REVOKE ALL ON FUNCTION becomuna_auth.give_assignment(uuid,uuid),
  becomuna_auth.give_open_assignments(uuid,uuid),
  becomuna_auth.give_assignments_on_joining(),
  becomuna_auth.require_item_points(uuid,numeric),
  becomuna_auth.submission_comment_is_shown(uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.set_assignment_for_everyone(uuid,text,uuid,boolean),
  becomuna_auth.staff_learners_without_assignment(uuid,uuid,integer,uuid),
  becomuna_auth.give_assignment_to_learner(uuid,text,uuid,uuid,uuid,uuid,text,timestamptz),
  becomuna_auth.correct_published_assignment(uuid,text,uuid,uuid,integer,text,text,timestamptz,numeric),
  becomuna_auth.correct_gradebook_item(uuid,text,uuid,uuid,text,numeric,timestamptz,jsonb),
  becomuna_auth.set_graded_work_removed(uuid,text,uuid,uuid,boolean),
  becomuna_auth.staff_removed_work(uuid,integer,uuid),
  becomuna_auth.staff_class_assignments(uuid,integer,uuid),
  becomuna_auth.comment_on_submission(uuid,text,uuid,uuid,uuid,jsonb,text),
  becomuna_auth.remove_submission_comment(uuid,text,uuid,uuid),
  becomuna_auth.staff_submission_comments(uuid,uuid,integer,uuid),
  becomuna_auth.learner_submission_comments(uuid,uuid,integer,uuid),
  becomuna_auth.save_teacher_comment(uuid,text,uuid,text),
  becomuna_auth.remove_teacher_comment(uuid,text,uuid),
  becomuna_auth.my_teacher_comments() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_assignment_for_everyone(uuid,text,uuid,boolean),
  becomuna_auth.staff_learners_without_assignment(uuid,uuid,integer,uuid),
  becomuna_auth.give_assignment_to_learner(uuid,text,uuid,uuid,uuid,uuid,text,timestamptz),
  becomuna_auth.correct_published_assignment(uuid,text,uuid,uuid,integer,text,text,timestamptz,numeric),
  becomuna_auth.correct_gradebook_item(uuid,text,uuid,uuid,text,numeric,timestamptz,jsonb),
  becomuna_auth.set_graded_work_removed(uuid,text,uuid,uuid,boolean),
  becomuna_auth.staff_removed_work(uuid,integer,uuid),
  becomuna_auth.staff_class_assignments(uuid,integer,uuid),
  becomuna_auth.comment_on_submission(uuid,text,uuid,uuid,uuid,jsonb,text),
  becomuna_auth.remove_submission_comment(uuid,text,uuid,uuid),
  becomuna_auth.staff_submission_comments(uuid,uuid,integer,uuid),
  becomuna_auth.learner_submission_comments(uuid,uuid,integer,uuid),
  becomuna_auth.save_teacher_comment(uuid,text,uuid,text),
  becomuna_auth.remove_teacher_comment(uuid,text,uuid),
  becomuna_auth.my_teacher_comments() TO becomuna_app;
