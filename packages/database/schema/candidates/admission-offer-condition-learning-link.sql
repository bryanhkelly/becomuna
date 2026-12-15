-- Link admission offer conditions to canonical learning requirements.

ALTER TABLE public.admission_offer_conditions
  ADD COLUMN IF NOT EXISTS learning_requirement_id uuid
  REFERENCES public.learning_requirements (id);

CREATE INDEX IF NOT EXISTS admission_offer_conditions_learning_requirement_idx
  ON public.admission_offer_conditions (learning_requirement_id)
  WHERE learning_requirement_id IS NOT NULL;

CREATE OR REPLACE FUNCTION becomuna_auth.satisfy_admission_offer_conditions_for_learning_requirement(
  p_person uuid, p_offering_version uuid, p_requirement uuid
) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
  UPDATE admission_offer_conditions AS c
  SET state = 'satisfied', satisfied_at = clock_timestamp()
  FROM admission_offers AS ao
  JOIN admission_decisions AS ad ON ad.id = ao.decision_id
  JOIN applications AS app ON app.id = ad.application_id
  JOIN deployments AS dep ON dep.id = app.deployment_id
  WHERE c.offer_id = ao.id
    AND c.learning_requirement_id = p_requirement
    AND c.state = 'open'
    AND ao.state = 'pending'
    AND app.person_id = p_person
    AND dep.offering_version_id = p_offering_version;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.satisfy_admission_offer_conditions_for_learning_requirement(
  uuid,uuid,uuid) FROM PUBLIC;