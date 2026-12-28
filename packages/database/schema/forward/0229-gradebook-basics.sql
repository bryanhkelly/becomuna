-- Gradebook basics (WS-GRADEBOOK, slice 1).
--
-- Extends the one gradebook. It adds:
--   1. gradebook items for work done outside Becomuna, and results recorded
--      without an online submission: scored, missing, excused, ungraded and
--      feedback only;
--   2. grading settings (missing, ungraded and undated work) with an
--      organization default it may lock;
--   3. a class result for noncredit learners, which needs no institutional
--      academic record capability and never becomes an official grade;
--   4. a current grade, for class staff and for whoever may read the
--      learner's released grades.
-- A policy recorded before this keeps its meaning: total points, missing work
-- blocks, excused work is left out.

-- ---------------------------------------------------------------------------
-- 1. Work done outside Becomuna
-- ---------------------------------------------------------------------------

ALTER TABLE public.gradebook_items ADD COLUMN IF NOT EXISTS counts_at timestamptz;
ALTER TABLE public.gradebook_items DROP CONSTRAINT IF EXISTS gradebook_items_counts_at_manual;
ALTER TABLE public.gradebook_items ADD CONSTRAINT gradebook_items_counts_at_manual
  CHECK (counts_at IS NULL OR (assignment_id IS NULL AND administration_id IS NULL
    AND activity_id IS NULL AND max_points > 0));
COMMENT ON COLUMN public.gradebook_items.counts_at IS
  'When work done outside Becomuna was due or took place; places it in a grading window';

CREATE FUNCTION becomuna_auth.create_gradebook_item(
  p_session uuid, p_digest text, p_class uuid, p_item uuid,
  p_title text, p_category text, p_max_points numeric, p_counts_at timestamptz
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; existing public.gradebook_items%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_learning_staff(p_session,p_digest,p_class);
  IF p_item IS NULL OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 200
    OR p_category IS NULL OR p_category NOT IN ('offline_work','participation','presentation','other')
    OR p_max_points IS NULL OR p_max_points<=0 OR p_max_points>1000000
    OR p_max_points<>round(p_max_points,6)
    OR p_counts_at IS NULL OR NOT isfinite(p_counts_at) THEN
    RAISE EXCEPTION 'invalid gradebook item' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM public.gradebook_items WHERE id=p_item;
  IF FOUND THEN
    IF existing.class_id<>p_class OR existing.title<>btrim(p_title) OR existing.category<>p_category
      OR existing.max_points<>p_max_points OR existing.counts_at IS DISTINCT FROM p_counts_at THEN
      RAISE EXCEPTION 'gradebook item replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN p_item;
  END IF;
  INSERT INTO public.gradebook_items(id,class_id,administration_key,title,category,max_points,counts_at)
  VALUES(p_item,p_class,'none',btrim(p_title),p_category,p_max_points,p_counts_at);
  -- Everyone enrolled when the work took place. Someone who joined later is
  -- included only once a result is recorded for them.
  INSERT INTO public.evaluations(id,item_id,administration_key,class_enrollment_id,class_id)
  SELECT gen_random_uuid(),p_item,'none',ce.id,p_class FROM public.class_enrollments ce
  WHERE ce.class_id=p_class AND ce.state='active' AND ce.credit_mode<>'audit'
    AND ce.starts_at<=greatest(p_counts_at,now()) AND (ce.ends_at IS NULL OR ce.ends_at>p_counts_at);
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,'gradebook.item_created','gradebook_item',p_item,now(),'{}',p_session);
  RETURN p_item;
END $$;

-- As before, and an item for work done outside Becomuna is graded too.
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
 OR (item.assignment_id IS NULL AND item.counts_at IS NULL) OR e.administration_key<>'none'
 OR NOT becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'write_gradebook')
 OR NOT EXISTS(SELECT 1 FROM class_staff_assignments ca WHERE ca.class_id=ce.class_id
 AND ca.person_id=p_actor AND ca.role IN ('teacher','instructor','grader')
 AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now()))
 THEN RAISE EXCEPTION 'grading is not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN e.id;
END $function$
;

-- An assessment's entry needed an accepted result. It may now also be missing,
-- excused or cleared without one; a score still needs the accepted result.
ALTER TABLE public.evaluation_revisions DROP CONSTRAINT IF EXISTS evaluation_revisions_assessed_bundle;
ALTER TABLE public.evaluation_revisions ADD CONSTRAINT evaluation_revisions_assessed_bundle CHECK ((administration_key = 'none' AND administration_id IS NULL AND assessment_result_id IS NULL AND assessment_attempt_id IS NULL AND assessment_purpose IS NULL AND review_id IS NULL AND review_decision IS NULL) OR (administration_id IS NOT NULL AND administration_key = administration_id::text AND assessment_result_id IS NOT NULL AND assessment_attempt_id IS NOT NULL AND assessment_purpose = 'assessed' AND review_id IS NOT NULL AND review_decision = 'accepted') OR (administration_id IS NOT NULL AND administration_key = administration_id::text AND disposition IN ('missing', 'excused', 'ungraded') AND assessment_result_id IS NULL AND assessment_attempt_id IS NULL AND assessment_purpose IS NULL AND review_id IS NULL AND review_decision IS NULL));

CREATE FUNCTION becomuna_auth.assessment_applies(p_administration uuid, p_enrollment uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM public.assessment_administrations ad
    JOIN public.class_enrollments ce ON ce.id=p_enrollment AND ce.class_id=ad.class_id
    WHERE ad.id=p_administration AND ad.purpose='assessed'
      AND (NOT ad.requires_access_grant
        OR EXISTS(SELECT 1 FROM public.assessment_access_grants g WHERE g.administration_id=ad.id
          AND g.class_enrollment_id=ce.id AND g.revoked_at IS NULL)
        OR EXISTS(SELECT 1 FROM public.assessment_attempts t WHERE t.administration_id=ad.id AND t.class_enrollment_id=ce.id)))
$$;

-- What a fixed form is worth. A form with groups may give each learner
-- different questions, so its worth is known only from a result.
CREATE FUNCTION becomuna_auth.assessment_total_points(p_version uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT sum(iv.max_points) FROM public.assessment_version_items vi
  JOIN public.item_versions iv ON iv.id=vi.item_version_id
  WHERE vi.assessment_version_id=p_version
    AND NOT EXISTS(SELECT 1 FROM public.assessment_form_groups f WHERE f.assessment_version_id=p_version)
$$;

-- Closed, past any grace, and never started. A started attempt is left to the
-- teacher, and so is an assessment whose track may not include the learner.
CREATE FUNCTION becomuna_auth.assessment_is_missing(p_administration uuid, p_enrollment uuid, p_grace integer)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM public.assessment_administrations ad WHERE ad.id=p_administration
    AND ad.track_policy_id IS NULL AND ad.closes_at+make_interval(days=>coalesce(p_grace,0))<now()
    AND NOT EXISTS(SELECT 1 FROM public.assessment_attempts t
      WHERE t.administration_id=ad.id AND t.class_enrollment_id=p_enrollment AND t.state<>'voided'))
$$;

-- Records one learner's result for an item, whether or not Becomuna holds the
-- work. An assessment is named by its administration, because it has no
-- gradebook item until its first result; p_new_item is then used. Its score
-- comes from the accepted result, so only the other results are taken here. A score for submitted work goes through grade_submission, which pins
-- the submission. Missing, excused and cleared results are released at once, as
-- record_missing_work does; a score or feedback waits unless p_release.
CREATE FUNCTION becomuna_auth.record_gradebook_result(
  p_session uuid, p_digest text, p_class uuid, p_item uuid, p_class_enrollment uuid,
  p_new_item uuid, p_evaluation uuid, p_revision uuid, p_expected_head integer, p_disposition text,
  p_points numeric, p_feedback text, p_reason text, p_release boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  actor_id uuid; item public.gradebook_items%ROWTYPE; e public.evaluations%ROWTYPE;
  ad public.assessment_administrations%ROWTYPE;
  ce public.class_enrollments%ROWTYPE; prior public.evaluation_revisions%ROWTYPE;
  same public.evaluation_revisions%ROWTYPE; v_due timestamptz; v_submitted boolean:=false;
  v_reason text:=nullif(btrim(p_reason),''); v_feedback text:=nullif(btrim(p_feedback),'');
  v_release boolean;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT * INTO item FROM public.gradebook_items WHERE id=p_item AND class_id=p_class FOR UPDATE;
  SELECT * INTO ce FROM public.class_enrollments WHERE id=p_class_enrollment AND class_id=p_class;
  IF item.id IS NULL THEN
    SELECT * INTO ad FROM public.assessment_administrations
    WHERE id=p_item AND class_id=p_class AND purpose='assessed' AND state IN ('open','closed') FOR UPDATE;
  END IF;
  IF (item.id IS NULL AND ad.id IS NULL) OR item.administration_id IS NOT NULL
    OR ce.id IS NULL OR ce.credit_mode='audit' OR ce.state NOT IN ('active','completed') THEN
    RAISE EXCEPTION 'grading is not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF ad.id IS NOT NULL THEN
    IF NOT becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'write_gradebook')
      OR NOT EXISTS(SELECT 1 FROM public.class_staff_assignments ca WHERE ca.class_id=p_class
        AND ca.person_id=actor_id AND ca.role IN ('teacher','instructor','grader')
        AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())) THEN
      RAISE EXCEPTION 'grading is not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
    IF NOT becomuna_auth.assessment_applies(ad.id,ce.id) THEN
      RAISE EXCEPTION 'work was not assigned to this learner' USING ERRCODE='check_violation';
    END IF;
    IF p_disposition IS NULL OR p_disposition NOT IN ('missing','excused','ungraded') THEN
      RAISE EXCEPTION 'an assessment is scored from its result' USING ERRCODE='check_violation';
    END IF;
    SELECT * INTO item FROM public.gradebook_items WHERE administration_id=ad.id ORDER BY created_at,id LIMIT 1;
    IF item.id IS NULL THEN
      INSERT INTO public.gradebook_items(id,class_id,administration_id,administration_purpose,administration_key,
        title,category,max_points)
      SELECT p_new_item,p_class,ad.id,'assessed',ad.id::text,coalesce(av.configuration->>'title','Assessment'),
        'assessment',becomuna_auth.assessment_total_points(av.id)
      FROM public.assessment_versions av WHERE av.id=ad.assessment_version_id RETURNING * INTO item;
    END IF;
  END IF;
  SELECT * INTO e FROM public.evaluations WHERE item_id=item.id AND class_enrollment_id=ce.id;
  IF e.id IS NULL THEN
    IF item.counts_at IS NULL AND ad.id IS NULL THEN
      RAISE EXCEPTION 'work was not assigned to this learner' USING ERRCODE='check_violation';
    END IF;
    INSERT INTO public.evaluations(id,item_id,administration_key,class_enrollment_id,class_id)
    VALUES(p_evaluation,item.id,item.administration_key,ce.id,p_class) RETURNING * INTO e;
  END IF;
  IF ad.id IS NULL THEN PERFORM becomuna_auth.require_grading_context(e.id,actor_id); END IF;
  IF p_disposition IS NULL OR p_disposition NOT IN ('scored','missing','excused','ungraded','feedback_only')
    OR (p_disposition='scored') IS DISTINCT FROM (p_points IS NOT NULL)
    OR (p_disposition='feedback_only' AND v_feedback IS NULL)
    OR (p_disposition='excused' AND v_reason IS NULL)
    OR char_length(v_reason)>1000 OR p_revision IS NULL OR p_expected_head IS NULL THEN
    RAISE EXCEPTION 'invalid gradebook result' USING ERRCODE='check_violation';
  END IF;
  v_release:=p_disposition IN ('missing','excused','ungraded') OR coalesce(p_release,false);
  SELECT * INTO same FROM public.evaluation_revisions WHERE id=p_revision;
  IF FOUND THEN
    IF same.evaluation_id<>e.id OR same.evaluator_id IS DISTINCT FROM actor_id
      OR same.disposition<>p_disposition OR same.points IS DISTINCT FROM p_points
      OR same.feedback IS DISTINCT FROM v_feedback OR same.override_reason IS DISTINCT FROM v_reason
      OR same.revision<>p_expected_head+1 OR (v_release AND same.released_at IS NULL) THEN
      RAISE EXCEPTION 'gradebook result replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN p_revision;
  END IF;
  IF ad.id IS NOT NULL THEN
    v_due:=ad.closes_at;
    v_submitted:=EXISTS(SELECT 1 FROM public.assessment_attempts t WHERE t.administration_id=ad.id
      AND t.class_enrollment_id=ce.id AND t.state IN ('submitted','evaluated'));
  ELSIF item.assignment_id IS NULL THEN
    v_due:=item.counts_at;
  ELSE
    SELECT rev.due_at,EXISTS(SELECT 1 FROM public.submissions s WHERE s.recipient_id=r.id
      AND s.state IN ('submitted','reviewed','returned')) INTO v_due,v_submitted
    FROM public.assignment_recipients r JOIN public.assignment_revisions rev ON rev.id=r.assignment_revision_id
    WHERE rev.assignment_id=item.assignment_id AND r.class_enrollment_id=ce.id AND rev.published_at IS NOT NULL
    ORDER BY rev.revision DESC LIMIT 1;
  END IF;
  IF v_submitted AND p_disposition IN ('scored','missing','feedback_only') THEN
    RAISE EXCEPTION 'submitted work is graded from its submission' USING ERRCODE='check_violation';
  END IF;
  IF p_disposition='missing' AND (v_due IS NULL OR v_due>=now()) THEN
    RAISE EXCEPTION 'missing work requires past-due assigned work' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO prior FROM public.evaluation_revisions WHERE evaluation_id=e.id ORDER BY revision DESC LIMIT 1;
  IF coalesce(prior.revision,0) IS DISTINCT FROM p_expected_head THEN
    RAISE EXCEPTION 'grade revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  IF prior.id IS NOT NULL AND v_reason IS NULL THEN
    RAISE EXCEPTION 'grade correction requires reason' USING ERRCODE='check_violation';
  END IF;
  IF p_disposition='ungraded' AND prior.id IS NULL THEN
    RAISE EXCEPTION 'there is no result to clear' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO public.evaluation_revisions(id,evaluation_id,class_enrollment_id,class_id,administration_key,administration_id,
    revision,points,feedback,state,evaluator_id,recorded_at,disposition,override_reason,released_at)
  VALUES(p_revision,e.id,ce.id,p_class,item.administration_key,item.administration_id,coalesce(prior.revision,0)+1,p_points,v_feedback,'finalized',
    actor_id,now(),p_disposition,v_reason,CASE WHEN v_release THEN now() END);
  RETURN p_revision;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Grading settings
-- ---------------------------------------------------------------------------

-- An organization's defaults, and its own for a program, are kept as revisions;
-- the last one applies to policies set after it. A class keeps the settings it
-- was given. A program revision without settings follows the organization again.
CREATE TABLE public.gradebook_default_revisions (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  program_id uuid REFERENCES public.programs(id),
  revision integer NOT NULL,
  settings jsonb,
  locked boolean NOT NULL,
  set_by uuid NOT NULL REFERENCES public.persons(id),
  CONSTRAINT gradebook_default_revisions_positive_revision CHECK (revision >= 1),
  CONSTRAINT gradebook_default_revisions_settings CHECK (settings IS NOT NULL OR (program_id IS NOT NULL AND NOT locked))
);
COMMENT ON TABLE public.gradebook_default_revisions IS
  'Grading settings an organization gives new class policies, overall or for one program, and whether classes may differ';
CREATE UNIQUE INDEX gradebook_default_revisions_organization ON public.gradebook_default_revisions(organization_id,revision) WHERE (program_id IS NULL);
CREATE UNIQUE INDEX gradebook_default_revisions_program ON public.gradebook_default_revisions(organization_id,program_id,revision) WHERE (program_id IS NOT NULL);
CREATE INDEX ix_gradebook_default_revisions_program_id ON public.gradebook_default_revisions(program_id);
CREATE INDEX ix_gradebook_default_revisions_set_by ON public.gradebook_default_revisions(set_by);

-- The full settings, or null when they are not valid. A policy recorded before
-- these settings existed is completed with what it always meant.
CREATE FUNCTION becomuna_auth.complete_grading_settings(p_settings jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE s jsonb; n numeric;
BEGIN
  IF jsonb_typeof(p_settings) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
  s:='{"method":"total_points","missing":"block","missingGraceDays":0,"ungraded":"block","undated":"block","excused":"exclude"}'::jsonb||p_settings;
  IF s-ARRAY['method','missing','missingGraceDays','missingPercent','ungraded','undated','excused']<>'{}'::jsonb
    OR s->>'method' IS DISTINCT FROM 'total_points' OR s->>'excused' IS DISTINCT FROM 'exclude'
    OR coalesce(s->>'missing','') NOT IN ('block','zero','percent','exclude')
    OR coalesce(s->>'ungraded','') NOT IN ('block','exclude')
    OR coalesce(s->>'undated','') NOT IN ('block','exclude')
    OR jsonb_typeof(s->'missingGraceDays') IS DISTINCT FROM 'number'
    OR (s->>'missing'='percent') IS DISTINCT FROM (s ? 'missingPercent') THEN RETURN NULL; END IF;
  n:=(s->>'missingGraceDays')::numeric;
  IF n<0 OR n>90 OR n<>trunc(n) THEN RETURN NULL; END IF;
  IF s ? 'missingPercent' THEN
    IF jsonb_typeof(s->'missingPercent') IS DISTINCT FROM 'number' THEN RETURN NULL; END IF;
    n:=(s->>'missingPercent')::numeric;
    IF n<=0 OR n>=100 OR n<>round(n,2) THEN RETURN NULL; END IF;
  END IF;
  RETURN s;
END $$;

-- What applies to a program's new class policies. An organization that locks its
-- settings overrides its programs.
CREATE FUNCTION becomuna_auth.effective_gradebook_defaults(p_organization uuid, p_program uuid)
RETURNS TABLE(settings jsonb,locked boolean,source text) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT CASE WHEN own.id IS NOT NULL AND own.settings IS NOT NULL AND NOT coalesce(org.locked,false) THEN own.settings
      ELSE coalesce(org.settings,becomuna_auth.complete_grading_settings('{}')) END,
    CASE WHEN coalesce(org.locked,false) THEN true WHEN own.settings IS NOT NULL THEN own.locked ELSE false END,
    CASE WHEN own.settings IS NOT NULL AND NOT coalesce(org.locked,false) THEN 'program' ELSE 'organization' END
  FROM (SELECT 1) one
  LEFT JOIN LATERAL(SELECT * FROM public.gradebook_default_revisions x
    WHERE x.organization_id=p_organization AND x.program_id IS NULL ORDER BY x.revision DESC LIMIT 1) org ON true
  LEFT JOIN LATERAL(SELECT * FROM public.gradebook_default_revisions x
    WHERE x.organization_id=p_organization AND x.program_id=p_program ORDER BY x.revision DESC LIMIT 1) own ON true
$$;

CREATE FUNCTION becomuna_auth.class_program(p_class uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT f.program_id FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id
  JOIN public.offering_versions v ON v.id=d.offering_version_id JOIN public.offerings f ON f.id=v.offering_id
  WHERE c.id=p_class
$$;

-- The settings a new class policy gets: those defaults with the class's own
-- choices over them, unless they are locked.
CREATE FUNCTION becomuna_auth.resolve_grading_settings(p_organization uuid, p_program uuid, p_settings jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE d record; base jsonb; resolved jsonb;
BEGIN
  SELECT * INTO STRICT d FROM becomuna_auth.effective_gradebook_defaults(p_organization,p_program);
  IF p_settings IS NULL THEN RETURN d.settings; END IF;
  base:=d.settings;
  IF p_settings ? 'missing' THEN base:=base-'missingPercent'; END IF;
  resolved:=becomuna_auth.complete_grading_settings(base||p_settings);
  IF resolved IS NULL THEN
    RAISE EXCEPTION 'invalid grading settings' USING ERRCODE='check_violation';
  END IF;
  IF d.locked AND resolved<>d.settings THEN
    RAISE EXCEPTION 'grading settings are locked by the %',d.source USING ERRCODE='check_violation';
  END IF;
  RETURN resolved;
END $$;

-- Whether the actor may see and set these defaults. A program's are for whoever
-- may author it, in the organization that publishes or runs it.
CREATE FUNCTION becomuna_auth.can_set_gradebook_defaults(p_organization uuid, p_program uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT CASE WHEN p_program IS NULL THEN becomuna_auth.actor_has_organization_permission(p_organization,'manage_organization')
    ELSE (becomuna_auth.actor_has_organization_permission(p_organization,'manage_organization')
        OR becomuna_auth.actor_has_organization_permission(p_organization,'write_catalog'))
      AND (EXISTS(SELECT 1 FROM public.programs p WHERE p.id=p_program AND p.publisher_id=p_organization)
        OR EXISTS(SELECT 1 FROM public.offerings f JOIN public.offering_versions v ON v.offering_id=f.id
          JOIN public.deployments d ON d.offering_version_id=v.id JOIN public.operations o ON o.id=d.operation_id
          WHERE f.program_id=p_program AND o.operator_id=p_organization)) END
$$;

CREATE FUNCTION becomuna_auth.set_gradebook_defaults(
  p_session uuid, p_digest text, p_organization uuid, p_program uuid, p_revision_id uuid,
  p_expected integer, p_settings jsonb, p_locked boolean
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; complete jsonb; head integer; existing public.gradebook_default_revisions%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
  IF NOT coalesce(becomuna_auth.can_set_gradebook_defaults(p_organization,p_program),false) THEN
    RAISE EXCEPTION 'gradebook defaults not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  complete:=CASE WHEN p_settings IS NOT NULL THEN becomuna_auth.complete_grading_settings(p_settings) END;
  IF p_revision_id IS NULL OR p_locked IS NULL
    OR (complete IS NULL AND (p_settings IS NOT NULL OR p_program IS NULL OR p_locked)) THEN
    RAISE EXCEPTION 'invalid grading settings' USING ERRCODE='check_violation';
  END IF;
  PERFORM 1 FROM public.organizations WHERE id=p_organization FOR UPDATE;
  SELECT * INTO existing FROM public.gradebook_default_revisions WHERE id=p_revision_id;
  IF FOUND THEN
    IF existing.organization_id<>p_organization OR existing.program_id IS DISTINCT FROM p_program
      OR existing.settings IS DISTINCT FROM complete OR existing.locked<>p_locked
      OR existing.set_by<>actor_id OR existing.revision<>p_expected+1 THEN
      RAISE EXCEPTION 'gradebook defaults replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.revision;
  END IF;
  IF p_program IS NOT NULL AND complete IS NOT NULL
    AND (SELECT d.locked FROM becomuna_auth.effective_gradebook_defaults(p_organization,NULL) d) THEN
    RAISE EXCEPTION 'grading settings are locked by the organization' USING ERRCODE='check_violation';
  END IF;
  SELECT coalesce(max(revision),0) INTO head FROM public.gradebook_default_revisions
  WHERE organization_id=p_organization AND program_id IS NOT DISTINCT FROM p_program;
  IF head IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'gradebook defaults changed' USING ERRCODE='serialization_failure';
  END IF;
  INSERT INTO public.gradebook_default_revisions(id,organization_id,program_id,revision,settings,locked,set_by)
  VALUES(p_revision_id,p_organization,p_program,head+1,complete,p_locked,actor_id);
  RETURN head+1;
END $$;

-- Past its due time and grace, with nothing submitted, and not reopened for the
-- learner until a time still ahead.
CREATE FUNCTION becomuna_auth.assigned_work_is_missing(
  p_revision uuid, p_enrollment uuid, p_due timestamptz, p_grace integer
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT p_due IS NOT NULL AND p_due+make_interval(days=>coalesce(p_grace,0))<now()
    AND NOT EXISTS (
      SELECT 1 FROM public.assignment_recipients r JOIN public.submissions s ON s.recipient_id=r.id
      WHERE r.assignment_revision_id=p_revision AND r.class_enrollment_id=p_enrollment
        AND s.state IN ('submitted','reviewed','returned'))
    AND NOT EXISTS (
      SELECT 1 FROM public.assignment_recipients r
      WHERE r.assignment_revision_id=p_revision AND r.class_enrollment_id=p_enrollment
        AND becomuna_auth.open_reopening(r.id) IS NOT NULL)
$$;

-- As the function without settings, which keeps working for the running API.
CREATE OR REPLACE FUNCTION becomuna_auth.configure_class_period_grading_policy(p_session uuid, p_digest text, p_operation uuid, p_class uuid, p_binding uuid, p_policy uuid, p_policy_version uuid, p_scale uuid, p_scale_version uuid, p_name text, p_bands jsonb, p_from timestamp with time zone, p_to timestamp with time zone, p_settings jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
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
      AND v.rules @> coalesce(p_settings,'{}'))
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
 VALUES(p_policy_version,p_policy,1,p_scale_version,becomuna_auth.resolve_grading_settings(issuer,becomuna_auth.class_program(p_class),p_settings),'published');
 INSERT INTO public.class_grading_policies(id,class_id,policy_version_id,valid_from,valid_to)
 VALUES(p_binding,p_class,p_policy_version,p_from,p_to);
 INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),actor_id,'report_card.policy_configured','class_grading_policy',p_binding,now(),'{}',p_session);
 RETURN p_binding;
END $function$
;

REVOKE ALL ON FUNCTION becomuna_auth.configure_class_period_grading_policy(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,jsonb,timestamptz,timestamptz,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.configure_class_period_grading_policy(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,jsonb,timestamptz,timestamptz,jsonb) TO becomuna_app;

-- As before for a policy recorded earlier. It now also reads the settings, work
-- done outside Becomuna, scores recorded without a submission, and the
-- noncredit learners of a class result. The result names every item the policy
-- counted or left out without a score, so an automatic zero is never silent.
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
 earned numeric:=0; possible numeric:=0; pct numeric; label text;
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
    gi.id AS item_id,gi.max_points,gi.weight,false AS ambiguous,ar.due_at IS NULL AS unscheduled,ar.due_at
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
   gi.id,CASE WHEN gi.id IS NULL THEN becomuna_auth.assessment_total_points(ad.assessment_version_id) ELSE gi.max_points END,gi.weight,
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
  SELECT gi.id,'manual',gi.title,NULL::uuid,gi.id,gi.max_points,gi.weight,false,false,gi.counts_at
  FROM public.gradebook_items gi
  WHERE gi.class_id=p_class AND gi.counts_at>=cp.window_start AND gi.counts_at<cp.window_end
   AND EXISTS(SELECT 1 FROM public.evaluations e WHERE e.item_id=gi.id AND e.class_enrollment_id=ce.id)
  ORDER BY source_kind,source_id,item_id
 LOOP
  reason:=NULL; treatment:=NULL;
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
   IF auto_missing THEN treatment:='missing_'||(rules->>'missing');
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
  fingerprint:=fingerprint||jsonb_build_array(jsonb_build_object('source',item.source_id,'revision',item.source_revision,
    'item',item.item_id,'maximum',item.max_points,'weight',item.weight,'evaluation',rev.id,
    'submission',latest_submission,'assessmentResult',latest_result,'review',latest_review,'reason',reason)
    ||CASE WHEN treatment IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('treatment',treatment) END);
  IF reason IS NOT NULL THEN
   issues:=issues||jsonb_build_array(jsonb_build_object('itemId',item.item_id,'title',item.title,'reason',reason));
  ELSE
   IF rev.id IS NOT NULL THEN evidence:=array_append(evidence,rev.id); END IF;
   IF treatment IS NOT NULL THEN
    adjusted:=adjusted||jsonb_build_array(jsonb_build_object('itemId',item.item_id,'title',item.title,'treatment',treatment));
    IF treatment IN ('missing_zero','missing_percent') THEN
     possible:=possible+item.max_points;
     IF treatment='missing_percent' THEN earned:=earned+item.max_points*(rules->>'missingPercent')::numeric/100; END IF;
    END IF;
   ELSIF rev.disposition='scored' THEN earned:=earned+rev.points; possible:=possible+item.max_points; END IF;
  END IF;
 END LOOP;
 IF possible<=0 THEN issues:=issues||jsonb_build_array(jsonb_build_object('reason','no_scoreable_work')); END IF;
 IF jsonb_array_length(issues)=0 THEN
  pct:=round(100*earned/possible,6);
  SELECT b->>'label' INTO label FROM jsonb_array_elements(scale.rules->'entries') b
   WHERE (b->>'minPercent')::numeric<=pct ORDER BY (b->>'minPercent')::numeric DESC LIMIT 1;
  grade_result:=jsonb_build_object('grade',label,'percentage',pct,'earnedPoints',earned,'possiblePoints',possible,
    'method','total_points','scaleVersionId',scale.id)
   ||CASE WHEN jsonb_array_length(adjusted)=0 THEN '{}'::jsonb ELSE jsonb_build_object('adjustments',adjusted) END;
 END IF;
 policy_id:=pol.id; pins:=evidence; blockers:=issues; prior_id:=head;
 preview_token:=md5(jsonb_build_object('checkpoint',cp.id,'enrollment',ce.id,'policy',pol.id,'scale',scale.id,
   'prior',head,'fingerprint',fingerprint,'result',grade_result,'blockers',issues)::text);
 RETURN NEXT;
END $function$
;

-- ---------------------------------------------------------------------------
-- 3. Class result for noncredit learners
-- ---------------------------------------------------------------------------

-- As before for an academic period, which still needs the institutional academic
-- record capability. A class result has no academic period and does not.
CREATE OR REPLACE FUNCTION becomuna_auth.teacher_period_scope(p_session uuid, p_digest text, p_class uuid, p_checkpoint uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE cls public.classes%ROWTYPE; dep public.deployments%ROWTYPE; actor_id uuid;
BEGIN
 SELECT * INTO cls FROM public.classes WHERE id=p_class;
 SELECT * INTO dep FROM public.deployments WHERE id=cls.deployment_id;
 actor_id:=becomuna_auth.require_operation_actor(p_session,p_digest,dep.operation_id,dep.id,p_class,'write_gradebook');
 IF cls.id IS NULL OR cls.state NOT IN ('active','completed')
 OR NOT EXISTS(SELECT 1 FROM public.class_staff_assignments a WHERE a.class_id=p_class AND a.person_id=actor_id
  AND a.role IN ('teacher','instructor','grader') AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now()))
 OR (p_checkpoint IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.class_grade_checkpoints cp
   WHERE cp.id=p_checkpoint AND cp.class_id=p_class AND cp.grading_period_id IS NULL
    AND cp.window_start IS NOT NULL AND cp.window_end IS NOT NULL)
  AND NOT EXISTS(SELECT 1 FROM public.class_grade_checkpoints cp
   JOIN public.operation_capabilities c ON c.operation_id=dep.operation_id
    AND c.capability_code='institutional_academic_record' AND c.enabled
   JOIN public.grading_periods gp ON gp.id=cp.grading_period_id
   JOIN public.academic_terms t ON t.id=gp.term_id JOIN public.academic_years y ON y.id=t.year_id
   WHERE cp.id=p_checkpoint AND cp.class_id=p_class AND y.operation_id=dep.operation_id
    AND cp.window_start IS NOT NULL AND cp.window_end IS NOT NULL)) THEN
  RAISE EXCEPTION 'teacher checkpoint unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 RETURN actor_id;
END $function$
;

-- As before, and the class result.
CREATE OR REPLACE FUNCTION becomuna_auth.teacher_report_card_checkpoints(p_session uuid, p_digest text, p_class uuid, p_limit integer, p_after uuid)
 RETURNS TABLE(checkpoint_id uuid, title text, period_title text, window_start timestamp with time zone, window_end timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
 PERFORM becomuna_auth.teacher_period_scope(p_session,p_digest,p_class,NULL);
 RETURN QUERY SELECT cp.id,cp.title,coalesce(gp.title,'Class result'),cp.window_start,cp.window_end
 FROM public.class_grade_checkpoints cp LEFT JOIN public.grading_periods gp ON gp.id=cp.grading_period_id
 LEFT JOIN public.academic_terms t ON t.id=gp.term_id LEFT JOIN public.academic_years y ON y.id=t.year_id
 JOIN public.classes c ON c.id=cp.class_id JOIN public.deployments d ON d.id=c.deployment_id
 WHERE cp.class_id=p_class AND (cp.grading_period_id IS NULL OR (y.operation_id=d.operation_id
  AND EXISTS(SELECT 1 FROM public.operation_capabilities cap WHERE cap.operation_id=d.operation_id
   AND cap.capability_code='institutional_academic_record' AND cap.enabled))) AND cp.window_start IS NOT NULL AND cp.window_end IS NOT NULL
 AND (p_after IS NULL OR cp.id>p_after) ORDER BY cp.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $function$
;

-- As before for credit; a class result lists the noncredit learners.
CREATE OR REPLACE FUNCTION becomuna_auth.preview_teacher_period_grades(p_session uuid, p_digest text, p_class uuid, p_checkpoint uuid, p_limit integer, p_after uuid)
 RETURNS TABLE(enrollment_id uuid, learner_name text, policy_id uuid, result jsonb, blockers jsonb, preview_token text, prior_id uuid, state text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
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
 WHERE ce.class_id=p_class AND ce.credit_mode=CASE WHEN cp.grading_period_id IS NULL THEN 'noncredit' ELSE 'credit' END AND ce.state IN ('active','completed')
 AND ce.starts_at<cp.window_end AND (ce.ends_at IS NULL OR ce.ends_at>cp.window_start)
 AND becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'write_gradebook')
 AND (p_after IS NULL OR ce.id>p_after)
 ORDER BY ce.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $function$
;

-- A teacher says when the class's result covers, how percentages read ("Pass"
-- from 70, or letters) and how missing work counts. It may be changed until a
-- result is finalized. A class whose grading the institution set is left alone.
CREATE FUNCTION becomuna_auth.configure_class_result(
  p_session uuid, p_digest text, p_class uuid, p_binding uuid, p_checkpoint uuid,
  p_policy uuid, p_policy_version uuid, p_scale uuid, p_scale_version uuid,
  p_title text, p_bands jsonb, p_from timestamptz, p_to timestamptz, p_settings jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; issuer uuid; cp public.class_grade_checkpoints%ROWTYPE; resolved jsonb;
BEGIN
  actor_id:=becomuna_auth.require_learning_staff(p_session,p_digest,p_class);
  SELECT o.operator_id INTO STRICT issuer FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id
  JOIN public.operations o ON o.id=d.operation_id WHERE c.id=p_class FOR UPDATE OF c;
  IF num_nulls(p_binding,p_checkpoint,p_policy,p_policy_version,p_scale,p_scale_version)>0
    OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 200
    OR NOT coalesce(becomuna_auth.valid_period_grade_bands(p_bands),false)
    OR p_from IS NULL OR NOT isfinite(p_from) OR p_to IS NULL OR NOT isfinite(p_to) OR p_to<=p_from THEN
    RAISE EXCEPTION 'invalid class result' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO cp FROM public.class_grade_checkpoints
  WHERE class_id=p_class AND grading_period_id IS NULL AND code='class-result';
  IF EXISTS(SELECT 1 FROM public.grading_policy_versions WHERE id=p_policy_version) THEN
    IF NOT EXISTS(SELECT 1 FROM public.class_grading_policies b
      JOIN public.grading_policy_versions v ON v.id=b.policy_version_id
      JOIN public.grading_scale_versions sv ON sv.id=v.scale_version_id
      WHERE b.class_id=p_class AND v.id=p_policy_version AND b.valid_from=p_from AND b.valid_to=p_to
        AND sv.rules=jsonb_build_object('entries',p_bands) AND v.rules @> coalesce(p_settings,'{}')
        AND cp.title=btrim(p_title)) THEN
      RAISE EXCEPTION 'class result replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN cp.id;
  END IF;
  IF EXISTS(SELECT 1 FROM public.class_outcomes o WHERE o.grade_checkpoint_id=cp.id) THEN
    RAISE EXCEPTION 'class result is already finalized for a learner' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS(SELECT 1 FROM public.class_grade_checkpoints x WHERE x.class_id=p_class AND x.grading_period_id IS NOT NULL)
    OR (cp.id IS NULL AND EXISTS(SELECT 1 FROM public.class_grading_policies b WHERE b.class_id=p_class)) THEN
    RAISE EXCEPTION 'the institution sets grading for this class' USING ERRCODE='check_violation';
  END IF;
  resolved:=becomuna_auth.resolve_grading_settings(issuer,becomuna_auth.class_program(p_class),p_settings);
  INSERT INTO public.grading_scales(id,owner_id,name,kind) VALUES(p_scale,issuer,btrim(p_title),'letter');
  INSERT INTO public.grading_scale_versions(id,scale_id,revision,rules,state)
  VALUES(p_scale_version,p_scale,1,jsonb_build_object('entries',p_bands),'published');
  INSERT INTO public.grading_policies(id,owner_id,name) VALUES(p_policy,issuer,btrim(p_title));
  INSERT INTO public.grading_policy_versions(id,policy_id,revision,scale_version_id,rules,state)
  VALUES(p_policy_version,p_policy,1,p_scale_version,resolved,'published');
  IF cp.id IS NULL THEN
    INSERT INTO public.class_grade_checkpoints(id,class_id,code,title,kind,window_start,window_end)
    VALUES(p_checkpoint,p_class,'class-result',btrim(p_title),'final',p_from,p_to) RETURNING * INTO cp;
    INSERT INTO public.class_grading_policies(id,class_id,policy_version_id,valid_from,valid_to)
    VALUES(p_binding,p_class,p_policy_version,p_from,p_to);
  ELSE
    UPDATE public.class_grade_checkpoints SET title=btrim(p_title),window_start=p_from,window_end=p_to WHERE id=cp.id;
    UPDATE public.class_grading_policies SET policy_version_id=p_policy_version,valid_from=p_from,valid_to=p_to
    WHERE class_id=p_class;
  END IF;
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,'gradebook.class_result_configured','class_grade_checkpoint',cp.id,now(),
    jsonb_build_object('policyVersionId',p_policy_version),p_session);
  RETURN cp.id;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Reads
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.is_class_grader(p_class uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM public.class_staff_assignments ca
    WHERE ca.class_id=p_class AND ca.person_id=becomuna_auth.actor()
      AND ca.role IN ('teacher','instructor','grader')
      AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now()))
$$;

-- An assessment is listed by its administration, before and after its first result.
CREATE FUNCTION becomuna_auth.staff_gradebook_items(p_class uuid, p_limit integer, p_after uuid)
RETURNS TABLE(item_id uuid,title text,category text,source text,max_points numeric,counts_at timestamptz,
  learners integer,recorded integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT x.* FROM (
    SELECT i.id AS item_id,i.title,i.category,CASE WHEN i.assignment_id IS NOT NULL THEN 'assignment' ELSE 'manual' END,
      i.max_points,
      coalesce(i.counts_at,(SELECT ar.due_at FROM public.assignment_revisions ar
        WHERE ar.assignment_id=i.assignment_id AND ar.published_at IS NOT NULL ORDER BY ar.revision DESC LIMIT 1)),
      count(e.id)::integer,
      count(e.id) FILTER (WHERE EXISTS(SELECT 1 FROM public.evaluation_revisions r WHERE r.evaluation_id=e.id))::integer
    FROM public.gradebook_items i LEFT JOIN public.evaluations e ON e.item_id=i.id
    WHERE i.class_id=p_class AND i.administration_id IS NULL
    GROUP BY i.id
    UNION ALL
    SELECT ad.id,coalesce(i.title,av.configuration->>'title','Assessment'),coalesce(i.category,'assessment'),'assessment',
      CASE WHEN i.id IS NULL THEN becomuna_auth.assessment_total_points(av.id) ELSE i.max_points END,ad.closes_at,
      (SELECT count(*) FROM public.class_enrollments ce WHERE ce.class_id=p_class AND ce.credit_mode<>'audit'
        AND ce.state IN ('active','completed') AND becomuna_auth.assessment_applies(ad.id,ce.id))::integer,
      (SELECT count(*) FROM public.evaluations e WHERE e.item_id=i.id
        AND EXISTS(SELECT 1 FROM public.evaluation_revisions r WHERE r.evaluation_id=e.id))::integer
    FROM public.assessment_administrations ad JOIN public.assessment_versions av ON av.id=ad.assessment_version_id
    LEFT JOIN LATERAL(SELECT g.* FROM public.gradebook_items g WHERE g.administration_id=ad.id
      ORDER BY g.created_at,g.id LIMIT 1) i ON true
    WHERE ad.class_id=p_class AND ad.purpose='assessed' AND ad.state IN ('open','closed')
  ) x
  WHERE becomuna_auth.is_class_grader(p_class) AND (p_after IS NULL OR x.item_id>p_after)
  ORDER BY x.item_id LIMIT greatest(1,least(coalesce(p_limit,50),101))
$$;

-- The learners of one item with the latest result, recorded or not.
CREATE FUNCTION becomuna_auth.staff_gradebook_item_results(p_class uuid, p_item uuid, p_limit integer, p_after uuid)
RETURNS TABLE(class_enrollment_id uuid,learner_person_id uuid,given_name text,family_name text,assigned boolean,
  submitted boolean,revision_id uuid,expected_head integer,disposition text,points numeric,feedback text,released_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  WITH target AS (
    SELECT i.id,i.assignment_id,NULL::uuid AS administration_id,i.counts_at FROM public.gradebook_items i
    WHERE i.id=p_item AND i.class_id=p_class AND i.administration_id IS NULL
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
$$;

-- Where a learner stands today. It is not a final grade: only scored work and
-- work the policy already counts as missing are in it. With p_released_only it
-- uses nothing the learner has not been shown.
CREATE FUNCTION becomuna_auth.class_current_grade(p_class_enrollment uuid, p_released_only boolean)
RETURNS TABLE(earned_points numeric,possible_points numeric,percentage numeric,label text,
  scored_count integer,missing_count integer,excused_count integer,waiting_count integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  WITH ce AS (SELECT * FROM public.class_enrollments WHERE id=p_class_enrollment),
  pol AS (
    SELECT becomuna_auth.complete_grading_settings(v.rules) AS rules,s.rules->'entries' AS bands
    FROM ce JOIN public.class_grading_policies b ON b.class_id=ce.class_id
    JOIN public.grading_policy_versions v ON v.id=b.policy_version_id
    LEFT JOIN public.grading_scale_versions s ON s.id=v.scale_version_id
    ORDER BY (b.valid_from<=now() AND (b.valid_to IS NULL OR b.valid_to>now())) DESC,b.valid_from DESC LIMIT 1),
  settings AS (SELECT coalesce((SELECT rules FROM pol),becomuna_auth.complete_grading_settings('{}')) AS rules),
  work AS (
    SELECT i.max_points,v.id AS revision_id,v.disposition,v.points,
      v.id IS NULL AND i.assignment_id IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM public.evaluation_revisions h WHERE h.evaluation_id=e.id)
        AND coalesce((SELECT becomuna_auth.assigned_work_is_missing(ar.id,ce.id,ar.due_at,(st.rules->>'missingGraceDays')::integer)
          FROM public.assignment_revisions ar WHERE ar.assignment_id=i.assignment_id AND ar.published_at IS NOT NULL
          ORDER BY ar.revision DESC LIMIT 1),false) AS overdue,
      -- Work still ahead, with nothing handed in, is not waiting for anyone.
      coalesce(i.counts_at>now(),false) OR (i.assignment_id IS NOT NULL
        AND coalesce((SELECT ar.due_at>now() FROM public.assignment_revisions ar
          WHERE ar.assignment_id=i.assignment_id AND ar.published_at IS NOT NULL ORDER BY ar.revision DESC LIMIT 1),true)
        AND NOT EXISTS(SELECT 1 FROM public.assignment_recipients r JOIN public.assignment_revisions ar ON ar.id=r.assignment_revision_id
          JOIN public.submissions s ON s.recipient_id=r.id
          WHERE ar.assignment_id=i.assignment_id AND r.class_enrollment_id=ce.id AND s.state IN ('submitted','returned','reviewed'))) AS ahead
    FROM ce CROSS JOIN settings st JOIN public.evaluations e ON e.class_enrollment_id=ce.id
    JOIN public.gradebook_items i ON i.id=e.item_id
    LEFT JOIN LATERAL(SELECT r.* FROM public.evaluation_revisions r WHERE r.evaluation_id=e.id AND r.state='finalized'
      AND (NOT p_released_only OR r.released_at<=now()) ORDER BY r.revision DESC LIMIT 1) v ON true
    UNION ALL
    -- Assessments with nothing in the gradebook for this learner yet.
    SELECT becomuna_auth.assessment_total_points(ad.assessment_version_id),NULL,NULL,NULL,
      becomuna_auth.assessment_is_missing(ad.id,ce.id,(st.rules->>'missingGraceDays')::integer),
      ad.state='open' AND (ad.closes_at IS NULL OR ad.closes_at>now())
        AND NOT EXISTS(SELECT 1 FROM public.assessment_attempts t WHERE t.administration_id=ad.id
          AND t.class_enrollment_id=ce.id AND t.state IN ('submitted','evaluated'))
    FROM ce CROSS JOIN settings st JOIN public.assessment_administrations ad ON ad.class_id=ce.class_id
    WHERE ad.state IN ('open','closed') AND becomuna_auth.assessment_applies(ad.id,ce.id)
      AND NOT EXISTS(SELECT 1 FROM public.evaluations e JOIN public.gradebook_items i ON i.id=e.item_id
        WHERE i.administration_id=ad.id AND e.class_enrollment_id=ce.id)),
  marked AS (
    SELECT w.*,(coalesce(w.disposition='missing',false) OR w.overdue) AS is_missing,
      (coalesce(w.disposition='missing',false) OR w.overdue) AND st.rules->>'missing' IN ('zero','percent') AS counts_missing,
      st.rules FROM work w CROSS JOIN settings st),
  totals AS (
    SELECT coalesce(sum(CASE WHEN disposition='scored' THEN points
        WHEN counts_missing AND rules->>'missing'='percent' THEN max_points*(rules->>'missingPercent')::numeric/100 END),0) AS earned,
      coalesce(sum(max_points) FILTER (WHERE disposition='scored' OR counts_missing),0) AS possible,
      count(*) FILTER (WHERE disposition='scored')::integer AS scored,count(*) FILTER (WHERE is_missing)::integer AS missing,
      count(*) FILTER (WHERE disposition='excused')::integer AS excused,
      count(*) FILTER (WHERE NOT is_missing AND ((disposition IS NULL AND NOT ahead) OR disposition IN ('ungraded','feedback_only')))::integer AS waiting
    FROM marked)
  SELECT t.earned,t.possible,g.pct,
    (SELECT b->>'label' FROM pol,jsonb_array_elements(pol.bands) b WHERE (b->>'minPercent')::numeric<=g.pct
      ORDER BY (b->>'minPercent')::numeric DESC LIMIT 1),
    t.scored,t.missing,t.excused,t.waiting
  FROM totals t CROSS JOIN LATERAL(SELECT CASE WHEN t.possible>0 THEN round(100*t.earned/t.possible,2) END AS pct) g
$$;

CREATE FUNCTION becomuna_auth.staff_class_current_grades(p_class uuid, p_limit integer, p_after uuid)
RETURNS TABLE(class_enrollment_id uuid,learner_person_id uuid,given_name text,family_name text,
  earned_points numeric,possible_points numeric,percentage numeric,label text,
  scored_count integer,missing_count integer,excused_count integer,waiting_count integer,final_label text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT ce.id,p.id,p.given_name,p.family_name,g.earned_points,g.possible_points,g.percentage,g.label,
    g.scored_count,g.missing_count,g.excused_count,g.waiting_count,
    (SELECT o.result->>'grade' FROM public.class_outcomes o JOIN public.class_grade_checkpoints cp ON cp.id=o.grade_checkpoint_id
      WHERE o.class_enrollment_id=ce.id AND o.kind='grade' AND o.is_current AND cp.grading_period_id IS NULL
      ORDER BY o.decided_at DESC LIMIT 1)
  FROM public.class_enrollments ce JOIN public.persons p ON p.id=ce.person_id
  CROSS JOIN LATERAL becomuna_auth.class_current_grade(ce.id,false) g
  WHERE ce.class_id=p_class AND ce.credit_mode<>'audit' AND ce.state IN ('active','completed')
    AND becomuna_auth.is_class_grader(p_class)
    AND becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_gradebook')
    AND (p_after IS NULL OR ce.id>p_after)
  ORDER BY ce.id LIMIT greatest(1,least(coalesce(p_limit,50),101))
$$;

-- For whoever authorized_class_gradebook lets read this learner's grades. Only
-- a class result is shown as final here; an academic grade is shown once the
-- registrar publishes it.
CREATE FUNCTION becomuna_auth.learner_class_current_grade(p_learner uuid, p_class uuid)
RETURNS TABLE(class_enrollment_id uuid,earned_points numeric,possible_points numeric,percentage numeric,label text,
  scored_count integer,missing_count integer,excused_count integer,
  final_label text,final_percentage numeric,finalized_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT ce.id,g.earned_points,g.possible_points,g.percentage,g.label,g.scored_count,g.missing_count,g.excused_count,
    f.result->>'grade',(f.result->>'percentage')::numeric,f.decided_at
  FROM public.class_enrollments ce
  CROSS JOIN LATERAL becomuna_auth.class_current_grade(ce.id,true) g
  LEFT JOIN LATERAL(SELECT o.result,o.decided_at FROM public.class_outcomes o
    JOIN public.class_grade_checkpoints cp ON cp.id=o.grade_checkpoint_id
    WHERE o.class_enrollment_id=ce.id AND o.kind='grade' AND o.is_current AND cp.grading_period_id IS NULL
    ORDER BY o.decided_at DESC LIMIT 1) f ON true
  WHERE ce.person_id=p_learner AND ce.class_id=p_class AND ce.credit_mode<>'audit'
    AND (p_learner=becomuna_auth.actor()
      OR becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_gradebook')
      OR becomuna_auth.can_guardian_read_gradebook(ce.person_id,ce.operation_id))
  ORDER BY (ce.state='active') DESC,ce.starts_at DESC LIMIT 1
$$;

-- What a grader sees before setting up the class result.
CREATE FUNCTION becomuna_auth.class_result_setup(p_class uuid)
RETURNS TABLE(checkpoint_id uuid,title text,valid_from timestamptz,valid_to timestamptz,bands jsonb,settings jsonb,
  finalized boolean,institution_managed boolean,default_settings jsonb,defaults_locked boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT cp.id,cp.title,cp.window_start,cp.window_end,b.bands,b.settings,
    EXISTS(SELECT 1 FROM public.class_outcomes o WHERE o.grade_checkpoint_id=cp.id),
    EXISTS(SELECT 1 FROM public.class_grade_checkpoints x WHERE x.class_id=c.id AND x.grading_period_id IS NOT NULL)
      OR (cp.id IS NULL AND EXISTS(SELECT 1 FROM public.class_grading_policies x WHERE x.class_id=c.id)),
    d.settings,d.locked
  FROM public.classes c JOIN public.deployments dep ON dep.id=c.deployment_id
  JOIN public.operations op ON op.id=dep.operation_id
  CROSS JOIN LATERAL becomuna_auth.effective_gradebook_defaults(op.operator_id,becomuna_auth.class_program(c.id)) d
  LEFT JOIN public.class_grade_checkpoints cp ON cp.class_id=c.id AND cp.grading_period_id IS NULL AND cp.code='class-result'
  LEFT JOIN LATERAL(SELECT s.rules->'entries' AS bands,becomuna_auth.complete_grading_settings(v.rules) AS settings
    FROM public.class_grading_policies x JOIN public.grading_policy_versions v ON v.id=x.policy_version_id
    JOIN public.grading_scale_versions s ON s.id=v.scale_version_id
    WHERE x.class_id=c.id AND cp.id IS NOT NULL AND x.valid_from=cp.window_start LIMIT 1) b ON true
  WHERE c.id=p_class AND becomuna_auth.is_class_grader(p_class)
$$;

-- With p_program, what the program's classes get: its own settings, or the
-- organization's while it has none or they are locked.
CREATE FUNCTION becomuna_auth.gradebook_defaults(p_organization uuid, p_program uuid)
RETURNS TABLE(revision integer,settings jsonb,locked boolean,source text,organization_locked boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT coalesce((SELECT max(x.revision) FROM public.gradebook_default_revisions x
      WHERE x.organization_id=p_organization AND x.program_id IS NOT DISTINCT FROM p_program),0),
    d.settings,d.locked,d.source,
    (SELECT o.locked FROM becomuna_auth.effective_gradebook_defaults(p_organization,NULL) o)
  FROM becomuna_auth.effective_gradebook_defaults(p_organization,p_program) d
  WHERE becomuna_auth.can_set_gradebook_defaults(p_organization,p_program)
$$;

-- The registrar's policy list with the settings each policy was given.
CREATE FUNCTION becomuna_auth.class_period_policies_with_settings(
  p_session uuid, p_digest text, p_operation uuid, p_class uuid, p_limit integer, p_after uuid)
RETURNS TABLE(binding_id uuid,policy_version_id uuid,name text,valid_from timestamptz,valid_to timestamptz,
  method text,bands jsonb,settings jsonb)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT l.*,becomuna_auth.complete_grading_settings(v.rules)
  FROM becomuna_auth.list_class_period_grading_policies(p_session,p_digest,p_operation,p_class,p_limit,p_after) l
  JOIN public.grading_policy_versions v ON v.id=l.policy_version_id ORDER BY l.binding_id
$$;

REVOKE ALL ON TABLE public.gradebook_default_revisions FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.complete_grading_settings(jsonb),
  becomuna_auth.resolve_grading_settings(uuid,uuid,jsonb),
  becomuna_auth.effective_gradebook_defaults(uuid,uuid),
  becomuna_auth.can_set_gradebook_defaults(uuid,uuid),
  becomuna_auth.class_program(uuid),
  becomuna_auth.assessment_applies(uuid,uuid),
  becomuna_auth.assessment_total_points(uuid),
  becomuna_auth.assessment_is_missing(uuid,uuid,integer),
  becomuna_auth.assigned_work_is_missing(uuid,uuid,timestamptz,integer),
  becomuna_auth.is_class_grader(uuid),
  becomuna_auth.class_current_grade(uuid,boolean) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.create_gradebook_item(uuid,text,uuid,uuid,text,text,numeric,timestamptz),
  becomuna_auth.record_gradebook_result(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,integer,text,numeric,text,text,boolean),
  becomuna_auth.set_gradebook_defaults(uuid,text,uuid,uuid,uuid,integer,jsonb,boolean),
  becomuna_auth.configure_class_result(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,jsonb,timestamptz,timestamptz,jsonb),
  becomuna_auth.staff_gradebook_items(uuid,integer,uuid),
  becomuna_auth.staff_gradebook_item_results(uuid,uuid,integer,uuid),
  becomuna_auth.staff_class_current_grades(uuid,integer,uuid),
  becomuna_auth.learner_class_current_grade(uuid,uuid),
  becomuna_auth.class_result_setup(uuid),becomuna_auth.gradebook_defaults(uuid,uuid),
  becomuna_auth.class_period_policies_with_settings(uuid,text,uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_gradebook_item(uuid,text,uuid,uuid,text,text,numeric,timestamptz),
  becomuna_auth.record_gradebook_result(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,integer,text,numeric,text,text,boolean),
  becomuna_auth.set_gradebook_defaults(uuid,text,uuid,uuid,uuid,integer,jsonb,boolean),
  becomuna_auth.configure_class_result(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,jsonb,timestamptz,timestamptz,jsonb),
  becomuna_auth.staff_gradebook_items(uuid,integer,uuid),
  becomuna_auth.staff_gradebook_item_results(uuid,uuid,integer,uuid),
  becomuna_auth.staff_class_current_grades(uuid,integer,uuid),
  becomuna_auth.learner_class_current_grade(uuid,uuid),
  becomuna_auth.class_result_setup(uuid),becomuna_auth.gradebook_defaults(uuid,uuid),
  becomuna_auth.class_period_policies_with_settings(uuid,text,uuid,uuid,integer,uuid) TO becomuna_app;
