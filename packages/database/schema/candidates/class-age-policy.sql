-- WS-CLASSROOM-CONNECT age-policy candidate.
-- Candidate only: reconcile with the authored logical model and allocate a
-- numbered migration before activation. No runtime grants or route changes.
-- Null/null preserves an unresolved legacy Class; it must be reconciled
-- explicitly rather than silently weakening existing safeguards.
ALTER TABLE public.classes
  ADD COLUMN age_classification text,
  ADD COLUMN authorized_pickup_required boolean,
  ADD CONSTRAINT classes_age_pickup_policy_allowed CHECK (
    (age_classification IS NULL AND authorized_pickup_required IS NULL)
    OR (
      age_classification IS NOT NULL
      AND age_classification IN ('adult_only', 'minor_only', 'all_ages')
      AND authorized_pickup_required IS NOT NULL
      AND (age_classification <> 'adult_only' OR NOT authorized_pickup_required)
    )
  );

-- Internal pure policy evaluator. Callers must obtain the canonical
-- operation-scoped birth date and explicit local eligibility/session date
-- from trusted database state, never a learner-supplied age claim.
-- review_required is a workflow review flag, not physical detention.
CREATE FUNCTION becomuna_auth.evaluate_class_age_policy(
  p_classification text,
  p_pickup_required boolean,
  p_birth_date date,
  p_as_of date,
  p_in_person boolean
) RETURNS TABLE(eligibility text, departure_policy text)
LANGUAGE plpgsql IMMUTABLE SET search_path=public,pg_temp AS $$
DECLARE
  adult boolean;
BEGIN
  IF p_as_of IS NULL OR p_in_person IS NULL THEN
    RAISE EXCEPTION 'age policy requires an evaluation date and attendance context'
      USING ERRCODE='invalid_parameter_value';
  END IF;
  IF p_classification IS NULL AND p_pickup_required IS NULL THEN
    RETURN QUERY SELECT 'review_required'::text, 'review_required'::text;
    RETURN;
  END IF;
  IF p_classification IS NULL
     OR p_classification NOT IN ('adult_only', 'minor_only', 'all_ages')
     OR p_pickup_required IS NULL
     OR (p_classification='adult_only' AND p_pickup_required) THEN
    RAISE EXCEPTION 'invalid class age policy' USING ERRCODE='invalid_parameter_value';
  END IF;
  -- Same age boundary as the existing operation-scoped study-group rule.
  -- Future or missing dates are unresolved, not proof of adulthood.
  IF p_birth_date IS NOT NULL AND p_birth_date<=p_as_of THEN
    adult:=p_birth_date<=p_as_of-interval '18 years';
  END IF;
  eligibility:=CASE
    WHEN p_classification='all_ages' THEN 'eligible'
    WHEN adult IS NULL THEN 'review_required'
    WHEN (p_classification='adult_only' AND adult)
      OR (p_classification='minor_only' AND NOT adult) THEN 'eligible'
    ELSE 'ineligible'
  END;
  departure_policy:=CASE
    WHEN NOT p_in_person THEN 'not_applicable'
    WHEN adult IS TRUE THEN 'self_departure'
    WHEN NOT p_pickup_required THEN 'self_departure'
    WHEN adult IS NULL THEN 'review_required'
    ELSE 'authorized_pickup'
  END;
  RETURN NEXT;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.evaluate_class_age_policy(
  text,boolean,date,date,boolean
) FROM PUBLIC;
