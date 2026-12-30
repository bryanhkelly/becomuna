-- Grade categories (WS-GRADEBOOK, slice 4): weighted categories, dropped
-- lowest scores and extra credit.
--
-- A grading policy may name categories, such as Homework 40 and Tests 60.
-- Weighted, each category's percentage counts for its weight, and a category
-- with nothing scored yet leaves its weight to the others. With total points,
-- categories only group work so the lowest scores in one can be dropped.
--
-- Categories live in the policy's versioned settings, so an organization or
-- program may supply and lock them, and a final grade pins the ones it used.
-- Work belongs to the category it was put in (gradebook_items.category), or
-- else to the one that takes its kind.
--
-- Work marked as extra credit adds the points earned on it and nothing to the
-- points possible, so a grade may pass 100%. Not doing it costs nothing: it is
-- never missing, never waited for and never dropped.
--
-- A policy without categories, and a class without extra credit, is calculated
-- exactly as before.

ALTER TABLE public.gradebook_items ADD COLUMN IF NOT EXISTS extra_credit boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.gradebook_items.extra_credit IS 'Points earned are added to the grade; the points possible are not';

-- ---------------------------------------------------------------------------
-- 1. Settings
-- ---------------------------------------------------------------------------

-- The categories in full, or null when they are not valid.
CREATE FUNCTION becomuna_auth.complete_grade_categories(p_categories jsonb, p_weighted boolean)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  c jsonb; kind jsonb; done jsonb:='[]'; keys text[]:='{}'; names text[]:='{}'; kinds text[]:='{}';
  allowed constant text[]:=ARRAY['assignment','assessment','offline_work','participation','presentation','other'];
  total numeric:=0; n numeric;
BEGIN
  IF jsonb_typeof(p_categories) IS DISTINCT FROM 'array' OR jsonb_array_length(p_categories) NOT BETWEEN 1 AND 20 THEN RETURN NULL; END IF;
  FOR c IN SELECT value FROM jsonb_array_elements(p_categories) LOOP
    IF jsonb_typeof(c) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
    c:='{"dropLowest":0,"kinds":[]}'::jsonb||c;
    IF c-ARRAY['key','name','weight','dropLowest','kinds']<>'{}'::jsonb
      OR jsonb_typeof(c->'key') IS DISTINCT FROM 'string' OR c->>'key' !~ '^[a-z0-9][a-z0-9-]{0,39}$'
      OR c->>'key'=ANY(allowed) OR c->>'key'=ANY(keys)
      OR jsonb_typeof(c->'name') IS DISTINCT FROM 'string' OR char_length(btrim(c->>'name')) NOT BETWEEN 1 AND 80
      OR lower(btrim(c->>'name'))=ANY(names)
      OR jsonb_typeof(c->'dropLowest') IS DISTINCT FROM 'number' OR jsonb_typeof(c->'kinds') IS DISTINCT FROM 'array'
      OR p_weighted IS DISTINCT FROM (c ? 'weight') THEN RETURN NULL; END IF;
    n:=(c->>'dropLowest')::numeric;
    IF n<0 OR n>20 OR n<>trunc(n) THEN RETURN NULL; END IF;
    IF p_weighted THEN
      IF jsonb_typeof(c->'weight') IS DISTINCT FROM 'number' THEN RETURN NULL; END IF;
      n:=(c->>'weight')::numeric;
      IF n<=0 OR n>100 OR n<>round(n,2) THEN RETURN NULL; END IF;
      total:=total+n;
    END IF;
    -- Each kind of work goes to one category.
    FOR kind IN SELECT value FROM jsonb_array_elements(c->'kinds') LOOP
      IF jsonb_typeof(kind) IS DISTINCT FROM 'string' OR NOT (kind#>>'{}')=ANY(allowed) OR (kind#>>'{}')=ANY(kinds) THEN RETURN NULL; END IF;
      kinds:=kinds||(kind#>>'{}');
    END LOOP;
    keys:=keys||(c->>'key'); names:=names||lower(btrim(c->>'name'));
    done:=done||jsonb_build_array(c||jsonb_build_object('name',btrim(c->>'name')));
  END LOOP;
  IF p_weighted AND total<>100 THEN RETURN NULL; END IF;
  RETURN done;
END $$;

-- The full settings, or null when they are not valid. A policy recorded before
-- these settings existed is completed with what it always meant.
CREATE OR REPLACE FUNCTION becomuna_auth.complete_grading_settings(p_settings jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE s jsonb; n numeric;
BEGIN
  IF jsonb_typeof(p_settings) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
  s:='{"method":"total_points","missing":"block","missingGraceDays":0,"ungraded":"block","undated":"block","excused":"exclude"}'::jsonb||p_settings;
  IF s-ARRAY['method','missing','missingGraceDays','missingPercent','ungraded','undated','excused','categories']<>'{}'::jsonb
    OR coalesce(s->>'method','') NOT IN ('total_points','weighted_categories') OR s->>'excused' IS DISTINCT FROM 'exclude'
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
  IF s ? 'categories' THEN
    s:=jsonb_set(s,'{categories}',coalesce(becomuna_auth.complete_grade_categories(s->'categories',s->>'method'='weighted_categories'),'null'));
    IF s->'categories'='null'::jsonb THEN RETURN NULL; END IF;
  ELSIF s->>'method'='weighted_categories' THEN RETURN NULL; END IF;
  RETURN s;
END $$;

-- Requested settings over the ones they start from, in full, or null when they
-- are not valid. Naming a method or categories replaces both.
CREATE FUNCTION becomuna_auth.merge_grading_settings(p_base jsonb, p_settings jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT becomuna_auth.complete_grading_settings(
    CASE WHEN p_settings ?| ARRAY['method','categories'] THEN x.base-'categories' ELSE x.base END||p_settings)
  FROM (SELECT CASE WHEN p_settings ? 'missing' THEN p_base-'missingPercent' ELSE p_base END AS base) x
$$;

-- The settings a new class policy gets: those defaults with the class's own
-- choices over them, unless they are locked.
CREATE OR REPLACE FUNCTION becomuna_auth.resolve_grading_settings(p_organization uuid, p_program uuid, p_settings jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE d record; resolved jsonb;
BEGIN
  SELECT * INTO STRICT d FROM becomuna_auth.effective_gradebook_defaults(p_organization,p_program);
  IF p_settings IS NULL THEN RETURN d.settings; END IF;
  resolved:=becomuna_auth.merge_grading_settings(d.settings,p_settings);
  IF resolved IS NULL THEN
    RAISE EXCEPTION 'invalid grading settings' USING ERRCODE='check_violation';
  END IF;
  IF d.locked AND resolved<>d.settings THEN
    RAISE EXCEPTION 'grading settings are locked by the %',d.source USING ERRCODE='check_violation';
  END IF;
  RETURN resolved;
END $$;

-- As before; a retry with different categories is a conflict.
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
      AND becomuna_auth.merge_grading_settings(v.rules,coalesce(p_settings,'{}'))=becomuna_auth.complete_grading_settings(v.rules))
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

CREATE OR REPLACE FUNCTION becomuna_auth.configure_class_result(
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
        AND sv.rules=jsonb_build_object('entries',p_bands) AND becomuna_auth.merge_grading_settings(v.rules,coalesce(p_settings,'{}'))=becomuna_auth.complete_grading_settings(v.rules)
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
-- 2. Calculation
-- ---------------------------------------------------------------------------

-- The category work belongs to: the one it was put in, or the one that takes
-- its kind. Work left in a category the policy no longer has goes by where it
-- came from. Null when no category fits, or the policy has none.
CREATE FUNCTION becomuna_auth.grade_category_of(p_rules jsonb, p_category text, p_source text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT c.value->>'key' FROM jsonb_array_elements(p_rules->'categories') WITH ORDINALITY c(value,place)
  WHERE c.value->>'key'=p_category OR c.value->'kinds' ? p_category
    OR (p_category<>ALL(ARRAY['assignment','assessment','offline_work','participation','presentation','other'])
      AND c.value->'kinds' ? CASE p_source WHEN 'manual' THEN 'offline_work' ELSE p_source END)
  ORDER BY (c.value->>'key'=p_category) DESC,(c.value->'kinds' ? p_category) DESC,c.place LIMIT 1
$$;

-- One calculation for the current and the final grade. p_work holds what
-- counts: [{"n":1,"category":"tests","title":"Quiz","earned":8,"possible":10}].
--
-- The scores dropped from a category are the ones whose absence leaves the
-- highest percentage, which with unequal points is not always the lowest
-- percentages. At least one score always stays. dropped lists their "n".
--
-- Extra credit has "extra": true and nothing possible. It joins its category's
-- points once other work there is scored, and is never one of the dropped.
CREATE FUNCTION becomuna_auth.grade_totals(p_rules jsonb, p_work jsonb)
RETURNS TABLE(earned numeric,possible numeric,percentage numeric,categories jsonb,dropped integer[])
LANGUAGE plpgsql IMMUTABLE ROWS 1 SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  weighted boolean:=p_rules->>'method'='weighted_categories';
  c jsonb; keep integer; kept integer[]; next_kept integer[]; ratio numeric; next_ratio numeric;
  c_earned numeric; c_possible numeric; c_extra numeric; c_count integer; score numeric:=0; weights numeric:=0;
BEGIN
  categories:='[]'; dropped:='{}';
  FOR c IN SELECT value FROM jsonb_array_elements(p_rules->'categories') LOOP
    SELECT coalesce(sum(w.earned),0) INTO c_extra
    FROM jsonb_to_recordset(p_work) w(category text,earned numeric,extra boolean) WHERE w.category=c->>'key' AND w.extra;
    SELECT count(*),array_agg(w.n),(c_extra+sum(w.earned))/sum(w.possible) INTO c_count,kept,ratio
    FROM jsonb_to_recordset(p_work) w(n integer,category text,earned numeric,possible numeric)
    WHERE w.category=c->>'key' AND w.possible>0;
    keep:=greatest(1,c_count-(c->>'dropLowest')::integer);
    IF c_count>keep THEN
      -- Keep the scores furthest above the percentage reached so far, until
      -- that no longer raises it.
      FOR i IN 1..100 LOOP
        SELECT array_agg(k.n),(c_extra+sum(k.earned))/sum(k.possible) INTO next_kept,next_ratio FROM (
          SELECT w.* FROM jsonb_to_recordset(p_work) w(n integer,category text,earned numeric,possible numeric)
          WHERE w.category=c->>'key' AND w.possible>0
          ORDER BY w.earned-ratio*w.possible DESC,w.n LIMIT keep) k;
        EXIT WHEN i>1 AND next_ratio<=ratio;
        kept:=next_kept; ratio:=next_ratio;
      END LOOP;
      dropped:=dropped||ARRAY(SELECT w.n FROM jsonb_to_recordset(p_work) w(n integer,category text,possible numeric)
        WHERE w.category=c->>'key' AND w.possible>0 AND w.n<>ALL(kept) ORDER BY w.n);
    END IF;
    SELECT c_extra+coalesce(sum(w.earned),0),coalesce(sum(w.possible),0) INTO c_earned,c_possible
    FROM jsonb_to_recordset(p_work) w(n integer,earned numeric,possible numeric) WHERE w.n=ANY(kept);
    IF weighted AND c_possible>0 THEN
      weights:=weights+(c->>'weight')::numeric;
      score:=score+(c->>'weight')::numeric*c_earned/c_possible;
    END IF;
    categories:=categories||jsonb_build_array(jsonb_build_object('key',c->>'key','name',c->>'name','weight',c->'weight',
      'earnedPoints',c_earned,'possiblePoints',c_possible,
      'percentage',CASE WHEN c_possible>0 THEN round(100*c_earned/c_possible,2) END,
      'dropped',(SELECT coalesce(jsonb_agg(w.title ORDER BY w.n),'[]') FROM jsonb_to_recordset(p_work) w(n integer,category text,title text)
        WHERE w.category=c->>'key' AND w.n=ANY(dropped))));
  END LOOP;
  SELECT coalesce(sum(w.earned),0),coalesce(sum(w.possible),0) INTO earned,possible
  FROM jsonb_to_recordset(p_work) w(n integer,category text,earned numeric,possible numeric)
  WHERE w.n<>ALL(dropped) AND (NOT weighted OR w.category IS NOT NULL);
  percentage:=CASE WHEN weighted THEN 100*score/nullif(weights,0) ELSE 100*earned/nullif(possible,0) END;
  RETURN NEXT;
END $$;

-- Whether the learner turned something in, for work whose result is not
-- recorded yet. Offline work is only ever recorded.
CREATE FUNCTION becomuna_auth.graded_work_was_handed_in(p_kind text, p_source uuid, p_enrollment uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT CASE p_kind
    WHEN 'assignment' THEN EXISTS(SELECT 1 FROM public.assignment_recipients r
      JOIN public.assignment_revisions ar ON ar.id=r.assignment_revision_id JOIN public.submissions s ON s.recipient_id=r.id
      WHERE ar.assignment_id=p_source AND r.class_enrollment_id=p_enrollment AND s.state IN ('submitted','returned','reviewed'))
    WHEN 'assessment' THEN EXISTS(SELECT 1 FROM public.assessment_attempts t WHERE t.administration_id=p_source
      AND t.class_enrollment_id=p_enrollment AND t.state IN ('submitted','evaluated'))
    ELSE false END
$$;

-- As before, except that extra credit is never missing, so nobody is told so.
CREATE OR REPLACE FUNCTION becomuna_auth.assigned_work_is_missing(p_revision uuid, p_enrollment uuid, p_due timestamp with time zone, p_grace integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  SELECT NOT EXISTS(SELECT 1 FROM public.gradebook_items i JOIN public.assignment_revisions x ON x.assignment_id=i.assignment_id
      WHERE x.id=p_revision AND i.extra_credit)
    AND p_due IS NOT NULL AND p_due+make_interval(days=>coalesce(p_grace,0))<now()
    AND NOT EXISTS (
      SELECT 1 FROM public.assignment_recipients r JOIN public.submissions s ON s.recipient_id=r.id
      WHERE r.assignment_revision_id=p_revision AND r.class_enrollment_id=p_enrollment
        AND s.state IN ('submitted','reviewed','returned'))
    AND NOT EXISTS (
      SELECT 1 FROM public.assignment_recipients r
      WHERE r.assignment_revision_id=p_revision AND r.class_enrollment_id=p_enrollment
        AND becomuna_auth.open_reopening(r.id) IS NOT NULL)
$function$
;

CREATE OR REPLACE FUNCTION becomuna_auth.assessment_is_missing(p_administration uuid, p_enrollment uuid, p_grace integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  SELECT EXISTS(SELECT 1 FROM public.assessment_administrations ad WHERE ad.id=p_administration
    AND ad.track_policy_id IS NULL AND ad.closes_at+make_interval(days=>coalesce(p_grace,0))<now()
    AND NOT EXISTS(SELECT 1 FROM public.gradebook_items i WHERE i.administration_id=ad.id AND i.extra_credit)
    AND NOT EXISTS(SELECT 1 FROM public.assessment_attempts t
      WHERE t.administration_id=ad.id AND t.class_enrollment_id=p_enrollment AND t.state<>'voided'))
$function$
;

CREATE OR REPLACE FUNCTION becomuna_auth.record_due_missing_work(p_limit integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_row record; v_count integer := 0;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 1000 THEN
    RAISE EXCEPTION 'Invalid missing work batch' USING ERRCODE='22023';
  END IF;
  FOR v_row IN
    SELECT e.id, e.class_enrollment_id, e.class_id, rule.set_by, ar.recipient_id
      FROM class_missing_work_rules rule
      JOIN classes c ON c.id = rule.class_id AND c.state = 'active'
      JOIN evaluations e ON e.class_id = rule.class_id AND e.administration_key = 'none'
      JOIN gradebook_items i ON i.id = e.item_id AND i.assignment_id IS NOT NULL AND NOT i.extra_credit
      JOIN assignments a ON a.id = i.assignment_id AND a.state = 'published'
      JOIN class_enrollments ce ON ce.id = e.class_enrollment_id AND ce.state = 'active'
      JOIN LATERAL (
        SELECT r.id AS recipient_id, rev.due_at FROM assignment_recipients r
          JOIN assignment_revisions rev ON rev.id = r.assignment_revision_id
         WHERE rev.assignment_id = i.assignment_id AND r.class_enrollment_id = ce.id
           AND rev.published_at IS NOT NULL
         ORDER BY rev.revision DESC LIMIT 1
      ) ar ON true
     WHERE rule.active AND ar.due_at > rule.since
       AND ar.due_at + make_interval(hours => rule.after_hours) < now()
       AND NOT EXISTS (SELECT 1 FROM evaluation_revisions v WHERE v.evaluation_id = e.id)
       AND NOT EXISTS (
         SELECT 1 FROM submissions s JOIN assignment_recipients r ON r.id = s.recipient_id
           JOIN assignment_revisions rev ON rev.id = r.assignment_revision_id
          WHERE rev.assignment_id = i.assignment_id AND r.class_enrollment_id = ce.id
            AND s.state IN ('submitted', 'reviewed', 'returned'))
       AND becomuna_auth.open_reopening(ar.recipient_id) IS NULL
       AND EXISTS (
         SELECT 1 FROM class_staff_assignments ca
          WHERE ca.class_id = c.id AND ca.person_id = rule.set_by
            AND ca.role IN ('teacher', 'instructor', 'grader')
            AND ca.valid_from <= now() AND (ca.valid_to IS NULL OR ca.valid_to > now()))
     ORDER BY e.id LIMIT p_limit
     FOR UPDATE OF e SKIP LOCKED
  LOOP
    -- A submission holds the recipient: wait for it, then look again.
    PERFORM 1 FROM assignment_recipients WHERE id = v_row.recipient_id FOR UPDATE;
    CONTINUE WHEN EXISTS (SELECT 1 FROM submissions s WHERE s.recipient_id = v_row.recipient_id
                            AND s.state IN ('submitted', 'reviewed', 'returned'))
               OR EXISTS (SELECT 1 FROM evaluation_revisions v WHERE v.evaluation_id = v_row.id);
    INSERT INTO evaluation_revisions(id, evaluation_id, class_enrollment_id, class_id,
      administration_key, revision, state, evaluator_id, recorded_at, disposition, released_at)
    VALUES (md5('missing-work-rule:' || v_row.id::text)::uuid, v_row.id, v_row.class_enrollment_id,
      v_row.class_id, 'none', 1, 'finalized', v_row.set_by, now(), 'missing', now());
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END $function$
;

-- As before without categories. With them, the grade follows the categories,
-- names each dropped score, and waits for work a weighted policy cannot place.
-- Extra credit nobody handed in, or marked missing, holds nothing up.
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
  WHERE gi.class_id=p_class AND gi.counts_at>=cp.window_start AND gi.counts_at<cp.window_end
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

-- ---------------------------------------------------------------------------
-- 3. Putting work in a category
-- ---------------------------------------------------------------------------

-- The policy that applies to a class today, or the nearest one. ROWS 1 here and
-- on grade_totals keeps the planner from pricing a grade as a huge query, which
-- made it compile each one (JIT) and take hundreds of times longer.
CREATE FUNCTION becomuna_auth.class_grading_rules(p_class uuid)
RETURNS TABLE(rules jsonb,bands jsonb) LANGUAGE sql STABLE SECURITY DEFINER ROWS 1
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT becomuna_auth.complete_grading_settings(v.rules),s.rules->'entries'
  FROM public.class_grading_policies b
  JOIN public.grading_policy_versions v ON v.id=b.policy_version_id
  LEFT JOIN public.grading_scale_versions s ON s.id=v.scale_version_id
  WHERE b.class_id=p_class
  ORDER BY (b.valid_from<=now() AND (b.valid_to IS NULL OR b.valid_to>now())) DESC,b.valid_from DESC LIMIT 1
$$;

-- Whether any policy of the class, for any of its periods, has the category.
CREATE FUNCTION becomuna_auth.class_has_grade_category(p_class uuid, p_category text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM public.class_grading_policies b JOIN public.grading_policy_versions v ON v.id=b.policy_version_id
    CROSS JOIN LATERAL jsonb_array_elements(v.rules->'categories') c
    WHERE b.class_id=p_class AND c.value->>'key'=p_category)
$$;

-- Moves graded work to one of the class's categories. An assessment is named
-- by its administration, as in record_gradebook_result. Grades already final
-- keep the category they were worked out with until they are corrected.
CREATE FUNCTION becomuna_auth.set_gradebook_item_category(
  p_session uuid, p_digest text, p_class uuid, p_item uuid, p_new_item uuid, p_category text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; item public.gradebook_items%ROWTYPE; ad public.assessment_administrations%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_learning_staff(p_session,p_digest,p_class);
  SELECT * INTO item FROM public.gradebook_items WHERE id=p_item AND class_id=p_class AND administration_id IS NULL FOR UPDATE;
  IF item.id IS NULL THEN
    SELECT * INTO ad FROM public.assessment_administrations
    WHERE id=p_item AND class_id=p_class AND purpose='assessed' AND state IN ('open','closed') FOR UPDATE;
    IF ad.id IS NULL THEN RAISE EXCEPTION 'grading is not authorized' USING ERRCODE='insufficient_privilege'; END IF;
    SELECT * INTO item FROM public.gradebook_items WHERE administration_id=ad.id ORDER BY created_at,id LIMIT 1 FOR UPDATE;
  END IF;
  IF NOT coalesce(becomuna_auth.class_has_grade_category(p_class,p_category),false) THEN
    RAISE EXCEPTION 'choose one of the class''s categories' USING ERRCODE='check_violation';
  END IF;
  IF item.category=p_category THEN RETURN p_category; END IF;
  IF item.id IS NULL THEN
    INSERT INTO public.gradebook_items(id,class_id,administration_id,administration_purpose,administration_key,title,category,max_points)
    SELECT p_new_item,p_class,ad.id,'assessed',ad.id::text,coalesce(av.configuration->>'title','Assessment'),
      p_category,becomuna_auth.assessment_total_points(av.id)
    FROM public.assessment_versions av WHERE av.id=ad.assessment_version_id;
  ELSE
    UPDATE public.gradebook_items SET category=p_category WHERE id=item.id;
  END IF;
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,'gradebook.item_category_changed','gradebook_item',coalesce(item.id,p_new_item),now(),
    jsonb_build_object('from',coalesce(item.category,'assessment'),'to',p_category),p_session);
  RETURN p_category;
END $$;

-- Marks graded work as extra credit, or back. An assessment is named as above.
CREATE FUNCTION becomuna_auth.set_gradebook_item_extra_credit(
  p_session uuid, p_digest text, p_class uuid, p_item uuid, p_new_item uuid, p_extra boolean
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; item public.gradebook_items%ROWTYPE; ad public.assessment_administrations%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_learning_staff(p_session,p_digest,p_class);
  IF p_extra IS NULL THEN RAISE EXCEPTION 'invalid gradebook item' USING ERRCODE='check_violation'; END IF;
  SELECT * INTO item FROM public.gradebook_items WHERE id=p_item AND class_id=p_class AND administration_id IS NULL FOR UPDATE;
  IF item.id IS NULL THEN
    SELECT * INTO ad FROM public.assessment_administrations
    WHERE id=p_item AND class_id=p_class AND purpose='assessed' AND state IN ('open','closed') FOR UPDATE;
    IF ad.id IS NULL THEN RAISE EXCEPTION 'grading is not authorized' USING ERRCODE='insufficient_privilege'; END IF;
    SELECT * INTO item FROM public.gradebook_items WHERE administration_id=ad.id ORDER BY created_at,id LIMIT 1 FOR UPDATE;
  END IF;
  IF coalesce(item.extra_credit,false)=p_extra THEN RETURN p_extra; END IF;
  IF item.id IS NULL THEN
    INSERT INTO public.gradebook_items(id,class_id,administration_id,administration_purpose,administration_key,title,category,max_points,extra_credit)
    SELECT p_new_item,p_class,ad.id,'assessed',ad.id::text,coalesce(av.configuration->>'title','Assessment'),
      'assessment',becomuna_auth.assessment_total_points(av.id),p_extra
    FROM public.assessment_versions av WHERE av.id=ad.assessment_version_id;
  ELSE
    UPDATE public.gradebook_items SET extra_credit=p_extra WHERE id=item.id;
  END IF;
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,'gradebook.item_extra_credit_changed','gradebook_item',coalesce(item.id,p_new_item),now(),
    jsonb_build_object('extraCredit',p_extra),p_session);
  RETURN p_extra;
END $$;

-- As before, and the work may start in one of the class's categories.
CREATE OR REPLACE FUNCTION becomuna_auth.create_gradebook_item(
  p_session uuid, p_digest text, p_class uuid, p_item uuid,
  p_title text, p_category text, p_max_points numeric, p_counts_at timestamptz
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; existing public.gradebook_items%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_learning_staff(p_session,p_digest,p_class);
  IF p_item IS NULL OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 200
    OR p_category IS NULL OR (p_category NOT IN ('offline_work','participation','presentation','other')
      AND NOT becomuna_auth.class_has_grade_category(p_class,p_category))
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

-- ---------------------------------------------------------------------------
-- 4. Reads. Each adds its new columns last; the API already running names the
--    columns it reads and is not affected.
-- ---------------------------------------------------------------------------

-- As before, with the category each piece of work belongs to today and whether
-- it is extra credit.
DROP FUNCTION becomuna_auth.staff_gradebook_items(uuid,integer,uuid);
CREATE FUNCTION becomuna_auth.staff_gradebook_items(p_class uuid, p_limit integer, p_after uuid)
RETURNS TABLE(item_id uuid,title text,category text,source text,max_points numeric,counts_at timestamptz,
  learners integer,recorded integer,grade_category text,extra_credit boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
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
    WHERE i.class_id=p_class AND i.administration_id IS NULL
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
$$;

-- As before, following the policy's categories. breakdown is null without
-- them; otherwise it holds each category and the work that has none.
DROP FUNCTION becomuna_auth.class_current_grade(uuid,boolean);
CREATE FUNCTION becomuna_auth.class_current_grade(p_class_enrollment uuid, p_released_only boolean)
RETURNS TABLE(earned_points numeric,possible_points numeric,percentage numeric,label text,
  scored_count integer,missing_count integer,excused_count integer,waiting_count integer,breakdown jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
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
    JOIN public.gradebook_items i ON i.id=e.item_id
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
$$;

-- As before, and the breakdown.
DROP FUNCTION becomuna_auth.staff_class_current_grades(uuid,integer,uuid);
CREATE FUNCTION becomuna_auth.staff_class_current_grades(p_class uuid, p_limit integer, p_after uuid)
RETURNS TABLE(class_enrollment_id uuid,learner_person_id uuid,given_name text,family_name text,
  earned_points numeric,possible_points numeric,percentage numeric,label text,
  scored_count integer,missing_count integer,excused_count integer,waiting_count integer,final_label text,breakdown jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT ce.id,p.id,p.given_name,p.family_name,g.earned_points,g.possible_points,g.percentage,g.label,
    g.scored_count,g.missing_count,g.excused_count,g.waiting_count,
    (SELECT o.result->>'grade' FROM public.class_outcomes o JOIN public.class_grade_checkpoints cp ON cp.id=o.grade_checkpoint_id
      WHERE o.class_enrollment_id=ce.id AND o.kind='grade' AND o.is_current AND cp.grading_period_id IS NULL
      ORDER BY o.decided_at DESC LIMIT 1),g.breakdown
  FROM public.class_enrollments ce JOIN public.persons p ON p.id=ce.person_id
  CROSS JOIN LATERAL becomuna_auth.class_current_grade(ce.id,false) g
  WHERE ce.class_id=p_class AND ce.credit_mode<>'audit' AND ce.state IN ('active','completed')
    AND becomuna_auth.is_class_grader(p_class)
    AND becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_gradebook')
    AND (p_after IS NULL OR ce.id>p_after)
  ORDER BY ce.id LIMIT greatest(1,least(coalesce(p_limit,50),101))
$$;

-- As before, and the breakdown, from released work only.
DROP FUNCTION becomuna_auth.learner_class_current_grade(uuid,uuid);
CREATE FUNCTION becomuna_auth.learner_class_current_grade(p_learner uuid, p_class uuid)
RETURNS TABLE(class_enrollment_id uuid,earned_points numeric,possible_points numeric,percentage numeric,label text,
  scored_count integer,missing_count integer,excused_count integer,
  final_label text,final_percentage numeric,finalized_at timestamptz,breakdown jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT ce.id,g.earned_points,g.possible_points,g.percentage,g.label,g.scored_count,g.missing_count,g.excused_count,
    f.result->>'grade',(f.result->>'percentage')::numeric,f.decided_at,g.breakdown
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

-- As before, and whether the work is extra credit.
DROP FUNCTION becomuna_auth.released_gradebook(uuid,uuid,integer,uuid);
CREATE FUNCTION becomuna_auth.released_gradebook(p_learner uuid, p_class uuid, p_limit integer, p_after uuid)
RETURNS TABLE(evaluation_id uuid,item_id uuid,title text,max_points numeric,revision_id uuid,points numeric,
  disposition text,feedback text,released_at timestamptz,extra_credit boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT g.evaluation_id,g.item_id,g.title,g.max_points,g.revision_id,g.points,r.disposition::text,g.feedback,g.released_at,i.extra_credit
  FROM becomuna_auth.authorized_class_gradebook(p_learner,p_class,p_limit,p_after) g
  JOIN public.evaluation_revisions r ON r.id=g.revision_id JOIN public.gradebook_items i ON i.id=g.item_id
  ORDER BY g.evaluation_id
$$;

REVOKE ALL ON FUNCTION becomuna_auth.complete_grade_categories(jsonb,boolean),
  becomuna_auth.merge_grading_settings(jsonb,jsonb),
  becomuna_auth.grade_category_of(jsonb,text,text),
  becomuna_auth.grade_totals(jsonb,jsonb),
  becomuna_auth.class_grading_rules(uuid),
  becomuna_auth.class_has_grade_category(uuid,text),
  becomuna_auth.graded_work_was_handed_in(text,uuid,uuid),
  becomuna_auth.class_current_grade(uuid,boolean) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.set_gradebook_item_category(uuid,text,uuid,uuid,uuid,text),
  becomuna_auth.set_gradebook_item_extra_credit(uuid,text,uuid,uuid,uuid,boolean),
  becomuna_auth.released_gradebook(uuid,uuid,integer,uuid),
  becomuna_auth.staff_gradebook_items(uuid,integer,uuid),
  becomuna_auth.staff_class_current_grades(uuid,integer,uuid),
  becomuna_auth.learner_class_current_grade(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_gradebook_item_category(uuid,text,uuid,uuid,uuid,text),
  becomuna_auth.set_gradebook_item_extra_credit(uuid,text,uuid,uuid,uuid,boolean),
  becomuna_auth.released_gradebook(uuid,uuid,integer,uuid),
  becomuna_auth.staff_gradebook_items(uuid,integer,uuid),
  becomuna_auth.staff_class_current_grades(uuid,integer,uuid),
  becomuna_auth.learner_class_current_grade(uuid,uuid) TO becomuna_app;
