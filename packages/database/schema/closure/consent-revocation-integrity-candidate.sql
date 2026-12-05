-- Shared component consent correction candidate; apply only via allocated canonical migration.
-- Preserve the existing command, authorization model and generated API contract.
CREATE OR REPLACE FUNCTION becomuna_auth.revoke_enrollment_consent(
  p_session uuid, p_digest text, p_prior uuid, p_consent uuid
) RETURNS TABLE (
  consent_id uuid, prior_consent_id uuid, subject_id uuid, decision text, is_current boolean
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  prior consents%ROWTYPE;
  existing consents%ROWTYPE;
  scope consent_scopes%ROWTYPE;
  allowed boolean := false;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO prior FROM consents WHERE id = p_prior FOR UPDATE;
  IF prior.id IS NULL OR prior.decision <> 'granted'
     OR prior.purpose IS DISTINCT FROM 'class_enrollment' THEN
    RAISE EXCEPTION 'enrollment consent unavailable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO scope FROM consent_scopes WHERE id = prior.consent_scope_id;
  IF scope.id IS NULL OR scope.purpose IS DISTINCT FROM 'class_enrollment' THEN
    RAISE EXCEPTION 'enrollment consent unavailable' USING ERRCODE = 'check_violation';
  END IF;
  IF actor_id = prior.subject_id THEN
    allowed := true;
  ELSIF EXISTS (
    SELECT 1 FROM guardian_authorities authority
    WHERE authority.guardian_id = actor_id
      AND authority.dependent_id = prior.subject_id
      AND authority.revoked_at IS NULL
      AND authority.valid_from <= now()
      AND (authority.valid_to IS NULL OR authority.valid_to > now())
      AND authority.scope @> '{"enrollment":true}'::jsonb
  ) THEN
    allowed := true;
  ELSIF becomuna_auth.actor_has_organization_permission(scope.controller_id, 'write_enrollment')
     OR becomuna_auth.actor_has_organization_permission(scope.controller_id, 'manage_organization') THEN
    allowed := true;
  END IF;
  IF NOT allowed THEN
    RAISE EXCEPTION 'enrollment consent not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM consents WHERE id = p_consent;
  IF FOUND THEN
    IF existing.supersedes_id IS DISTINCT FROM p_prior
       OR existing.decision IS DISTINCT FROM 'revoked'
       OR existing.subject_id IS DISTINCT FROM prior.subject_id
       OR existing.actor_id IS DISTINCT FROM actor_id
       OR existing.consent_scope_id IS DISTINCT FROM prior.consent_scope_id
       OR existing.purpose IS DISTINCT FROM prior.purpose
       OR existing.policy_revision IS DISTINCT FROM prior.policy_revision THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY
    SELECT existing.id, existing.supersedes_id, existing.subject_id, existing.decision, existing.is_current;
    RETURN;
  END IF;
  IF NOT prior.is_current THEN
    RAISE EXCEPTION 'enrollment consent unavailable' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE consents SET is_current = false WHERE id = p_prior AND is_current;
  INSERT INTO consents(
    id, subject_id, actor_id, purpose, policy_revision, decision, recorded_at,
    is_current, supersedes_id, expires_at, consent_scope_id
  ) VALUES (
    p_consent, prior.subject_id, actor_id, prior.purpose, prior.policy_revision, 'revoked',
    now(), true, prior.id, NULL, prior.consent_scope_id
  );
  RETURN QUERY SELECT p_consent, prior.id, prior.subject_id, 'revoked'::text, true;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_enrollment_consent(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_enrollment_consent(uuid,text,uuid,uuid) TO becomuna_app;
