-- 0179: Site Story consent (WS-06).
-- Whether a site's Site Story may be reused as website copy. A person who
-- manages the site grants or revokes it. Each decision is a `site_story`
-- consent in one scope per site, controlled by the organization, and is
-- appended to the deciding person's lineage. The site's permission is the
-- most recent decision of anyone. Suggestions stay private until an editor
-- applies them and the revision is approved and published; revoking stops
-- future suggestions and does not alter saved revisions.

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_site_story_scope(
  p_organization uuid, p_target uuid
) RETURNS uuid
LANGUAGE sql IMMUTABLE SET search_path TO public, pg_temp
AS $$
  SELECT md5('becomuna-site-story:' || p_organization::text || ':' || p_target::text)::uuid
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_site_story_consent(
  p_organization uuid, p_operation uuid, p_site uuid
) RETURNS TABLE(
  consent_id uuid, decision text, recorded_at timestamptz, actor_id uuid
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid;
BEGIN
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  RETURN QUERY
  SELECT c.id,c.decision,c.recorded_at,c.actor_id
  FROM consents c
  WHERE c.consent_scope_id=becomuna_auth.ws06_site_story_scope(p_organization,target)
    AND c.is_current
  ORDER BY c.recorded_at DESC, c.id DESC
  LIMIT 1;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_record_site_story_consent(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_consent uuid, p_granted boolean
) RETURNS TABLE(
  consent_id uuid, decision text, recorded_at timestamptz, actor_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  actor uuid; target uuid; scope uuid; wanted text;
  existing consents%ROWTYPE; prior consents%ROWTYPE; at timestamptz;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF p_consent IS NULL OR p_granted IS NULL THEN
    RAISE EXCEPTION 'invalid site story consent' USING ERRCODE='23514';
  END IF;
  scope := becomuna_auth.ws06_site_story_scope(p_organization,target);
  wanted := CASE WHEN p_granted THEN 'granted' ELSE 'revoked' END;
  PERFORM pg_advisory_xact_lock(hashtextextended('ws06:site-story:' || scope::text,0));
  SELECT * INTO existing FROM consents c WHERE c.id=p_consent;
  IF FOUND THEN
    IF existing.consent_scope_id IS DISTINCT FROM scope
      OR existing.subject_id IS DISTINCT FROM actor
      OR existing.decision IS DISTINCT FROM wanted THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
    RETURN QUERY SELECT existing.id,existing.decision,existing.recorded_at,existing.actor_id;
    RETURN;
  END IF;
  INSERT INTO consent_scopes(id,controller_id,scope_id,purpose,policy_version)
  VALUES(scope,p_organization,target,'site_story','site-story-website-copy/v1')
  ON CONFLICT (id) DO NOTHING;
  SELECT * INTO prior FROM consents c
  WHERE c.subject_id=actor AND c.consent_scope_id=scope AND c.is_current
  FOR UPDATE;
  at := clock_timestamp();
  IF FOUND THEN
    UPDATE consents SET is_current=false WHERE id=prior.id;
  END IF;
  INSERT INTO consents(
    id,subject_id,actor_id,purpose,policy_revision,decision,recorded_at,
    is_current,supersedes_id,consent_scope_id
  ) VALUES(
    p_consent,actor,actor,'site_story','site-story-website-copy/v1',wanted,at,
    true,prior.id,scope
  );
  PERFORM becomuna_auth.ws06_record_event(
    p_session,target,'site_story_consent.recorded','consent',p_consent,
    jsonb_build_object('decision',wanted,'siteId',p_site)
  );
  RETURN QUERY SELECT p_consent,wanted,at,actor;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_site_story_scope(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_site_story_consent(uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_record_site_story_consent(uuid,text,uuid,uuid,uuid,uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_site_story_consent(uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_record_site_story_consent(uuid,text,uuid,uuid,uuid,uuid,boolean) TO becomuna_app;
