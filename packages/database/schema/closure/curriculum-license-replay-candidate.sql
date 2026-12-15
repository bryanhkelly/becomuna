-- Unallocated forward-only candidate: content-license replay binds the entire validity interval.
-- Base: 9f6c4668cb42675a1a21b1ba151da0729f8c72b9. See issue #134.
-- WS-00/commerce owner must reconcile current functions, allocate migration, compile schema,
-- and run restricted-role tests before integration. Do not apply to primary.
-- This bounded correction does not establish supplier delegation, order fulfillment,
-- or new license issuance authority. Those remain separate requirements.

CREATE OR REPLACE FUNCTION becomuna_auth.issue_content_license(
  p_session uuid, p_digest text, p_license uuid, p_course_version uuid,
  p_licensee uuid, p_valid_from timestamptz, p_valid_to timestamptz
) RETURNS TABLE(license_id uuid, status text, valid_to timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; existing content_licenses%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_finance_actor(p_session, p_digest, p_licensee);
  IF p_valid_to IS NOT NULL AND p_valid_to <= p_valid_from THEN
    RAISE EXCEPTION 'license interval is invalid' USING ERRCODE = 'check_violation';
  END IF;
  -- Serialize commands for the same deterministic license identity before read/insert.
  PERFORM pg_advisory_xact_lock(hashtextextended('becomuna/content-license/' || p_license::text,0));
  SELECT * INTO existing FROM content_licenses WHERE id = p_license;
  IF FOUND THEN
    IF existing.course_version_id IS DISTINCT FROM p_course_version
       OR existing.licensee_id IS DISTINCT FROM p_licensee
       OR existing.valid_from IS DISTINCT FROM p_valid_from
       OR existing.valid_to IS DISTINCT FROM p_valid_to THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.status, existing.valid_to;
    RETURN;
  END IF;
  INSERT INTO content_licenses(
    id, course_version_id, licensee_id, valid_from, valid_to, terms, status
  ) VALUES (
    p_license, p_course_version, p_licensee, p_valid_from, p_valid_to, '{}'::jsonb, 'active'
  );
  RETURN QUERY SELECT p_license, 'active'::text, p_valid_to;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.issue_content_license(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_content_license(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz) TO becomuna_app;
