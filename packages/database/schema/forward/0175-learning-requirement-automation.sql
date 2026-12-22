-- 0175-learning-requirement-automation: learning requirements follow
-- enrollments and class outcomes.
--
-- 0087 and 0090 meant to provision a program enrollment's learning
-- requirements and to apply class outcomes to them automatically. A December
-- 15 checksum correction reduced both forward artifacts to a comment, so none
-- of it reached a database: provision_enrollment_learning_requirements calls a
-- helper that was never created, enrolling assigns nothing, and completing a
-- class or finalizing a period grade meets nothing until someone reconciles by
-- hand. This restores the behavior with triggers instead of replacing
-- ensure_program_enrollment, record_class_completion and
-- finalize_teacher_period_grade, so every path that enrolls a learner or
-- records an outcome is covered and later changes to those commands stay.

-- ---------------------------------------------------------------------------
-- 1. Provision an enrollment's requirements (no session gate; callers gate).
-- ---------------------------------------------------------------------------

-- As candidates/learning-requirement-provision-core.sql. A pending or active
-- program enrollment gets one live assignment per requirement of its
-- offering version; an existing live assignment is kept and returned.
CREATE OR REPLACE FUNCTION becomuna_auth.provision_learning_requirements_for_enrollment(
  p_enrollment uuid, p_assigned_by uuid
) RETURNS TABLE (assignment_id uuid, requirement_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  en enrollments%ROWTYPE;
  dep deployments%ROWTYPE;
  req_id uuid;
  prior learner_requirement_assignments%ROWTYPE;
  new_id uuid;
BEGIN
  SELECT * INTO en FROM enrollments WHERE id = p_enrollment FOR UPDATE;
  IF en.id IS NULL OR en.state NOT IN ('pending', 'active') THEN
    RETURN;
  END IF;
  SELECT * INTO dep FROM deployments WHERE id = en.deployment_id;
  FOR req_id IN
    SELECT lr.id FROM learning_requirements lr
    WHERE lr.offering_version_id = dep.offering_version_id
    ORDER BY lr.id
  LOOP
    SELECT * INTO prior FROM learner_requirement_assignments
    WHERE enrollment_id = en.id
      AND requirement_id = req_id
      AND state NOT IN ('cancelled', 'expired')
    ORDER BY created_at DESC, id DESC
    LIMIT 1;
    IF FOUND THEN
      RETURN QUERY SELECT prior.id, prior.requirement_id, prior.state;
      CONTINUE;
    END IF;
    new_id := gen_random_uuid();
    INSERT INTO learner_requirement_assignments(
      id, enrollment_id, requirement_id, assigned_by, due_at, state)
    VALUES (new_id, en.id, req_id, p_assigned_by, NULL, 'assigned');
    RETURN QUERY SELECT new_id, req_id, 'assigned'::text;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.provision_learning_requirements_for_enrollment(uuid,uuid)
  FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 2. A new program enrollment is assigned its offering's requirements.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.provision_learning_requirements_on_enrollment()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.provision_learning_requirements_for_enrollment(NEW.id, NULL);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.provision_learning_requirements_on_enrollment() FROM PUBLIC;

CREATE TRIGGER provision_learning_requirements_on_enrollment
AFTER INSERT ON public.enrollments
FOR EACH ROW WHEN (NEW.state IN ('pending', 'active'))
EXECUTE FUNCTION becomuna_auth.provision_learning_requirements_on_enrollment();

-- ---------------------------------------------------------------------------
-- 3. A new current class outcome meets the requirements it matches.
-- ---------------------------------------------------------------------------

-- apply_outcome_to_learner_requirements (0085) only moves assigned
-- requirements of the learner's program enrollment to satisfied, and
-- satisfies linked admission offer conditions (0173), so it is safe to run on
-- every current outcome, including class completions and finalized grades.
CREATE OR REPLACE FUNCTION becomuna_auth.apply_learning_requirements_on_outcome()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.apply_outcome_to_learner_requirements(NEW.id);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.apply_learning_requirements_on_outcome() FROM PUBLIC;

CREATE TRIGGER apply_learning_requirements_on_outcome
AFTER INSERT ON public.class_outcomes
FOR EACH ROW WHEN (NEW.is_current)
EXECUTE FUNCTION becomuna_auth.apply_learning_requirements_on_outcome();

-- ---------------------------------------------------------------------------
-- 4. Backfill what the triggers would have done.
-- ---------------------------------------------------------------------------

DO $backfill$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT id FROM enrollments WHERE state IN ('pending', 'active') ORDER BY id LOOP
    PERFORM becomuna_auth.provision_learning_requirements_for_enrollment(r.id, NULL);
  END LOOP;
  FOR r IN SELECT id FROM class_outcomes WHERE is_current ORDER BY decided_at, id LOOP
    PERFORM becomuna_auth.apply_outcome_to_learner_requirements(r.id);
  END LOOP;
END
$backfill$;
