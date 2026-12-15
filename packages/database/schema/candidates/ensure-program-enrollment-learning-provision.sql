-- Ensure program enrollment also provisions offering learning requirements.

CREATE OR REPLACE FUNCTION becomuna_auth.ensure_program_enrollment(
  p_person uuid, p_deployment uuid, p_enrollment uuid, p_offer uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('becomuna/enrollment/' || p_person::text || '/' || p_deployment::text, 0));
  SELECT id INTO v_id FROM enrollments
   WHERE person_id = p_person AND deployment_id = p_deployment AND state IN ('pending','active') FOR UPDATE;
  IF v_id IS NULL THEN
    INSERT INTO enrollments(id,person_id,deployment_id,admission_offer_id,state,starts_at)
    VALUES(p_enrollment,p_person,p_deployment,p_offer,'active',now())
    ON CONFLICT DO NOTHING;
    SELECT id INTO v_id FROM enrollments
     WHERE person_id = p_person AND deployment_id = p_deployment AND state IN ('pending','active') FOR UPDATE;
    IF v_id IS NULL THEN RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation'; END IF;
  END IF;
  IF p_offer IS NOT NULL THEN
    UPDATE enrollments SET admission_offer_id = COALESCE(admission_offer_id,p_offer) WHERE id=v_id;
  END IF;
  PERFORM becomuna_auth.provision_learning_requirements_for_enrollment(v_id, NULL);
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ensure_program_enrollment(uuid,uuid,uuid,uuid) FROM PUBLIC;