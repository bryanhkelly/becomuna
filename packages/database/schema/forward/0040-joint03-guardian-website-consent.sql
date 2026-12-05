-- JOINT-03: typed guardian authority and current website publication consent.
CREATE OR REPLACE FUNCTION becomuna_auth.establish_guardian_authority(p_session uuid, p_digest text, p_authority uuid, p_organization uuid, p_guardian uuid, p_dependent uuid, p_scope jsonb)
 RETURNS TABLE(authority_id uuid, guardian_id uuid, dependent_id uuid, scope jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  actor_id uuid;
  existing guardian_authorities%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_authority IS NULL OR p_scope IS NULL OR p_guardian IS NULL OR p_dependent IS NULL
     OR p_guardian = p_dependent THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF jsonb_typeof(p_scope) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'invalid guardian permission scope' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_each(p_scope) AS permission(key, value)
    WHERE permission.key NOT IN (
      'attendance', 'conference', 'custody', 'enrollment', 'gradebook',
      'health', 'instruction', 'learning', 'purchase', 'support'
    ) OR jsonb_typeof(permission.value) IS DISTINCT FROM 'boolean'
  ) THEN
    RAISE EXCEPTION 'invalid guardian permission scope' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM persons WHERE id = p_guardian AND status = 'active')
     OR NOT EXISTS (SELECT 1 FROM persons WHERE id = p_dependent AND status = 'active') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_dependent
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND (ra.valid_from <= now() OR ra.valid_from = 'infinity'::timestamptz)
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- Serialize identical authority IDs before checking the replay payload.
  PERFORM pg_advisory_xact_lock(hashtextextended('guardian-authority:' || p_authority::text, 0));
  SELECT * INTO existing FROM guardian_authorities WHERE id = p_authority;
  IF FOUND THEN
    IF existing.guardian_id IS DISTINCT FROM p_guardian
       OR existing.dependent_id IS DISTINCT FROM p_dependent
       OR existing.scope IS DISTINCT FROM p_scope THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO guardian_authorities (
      id, guardian_id, dependent_id, scope, verified_by, valid_from
    ) VALUES (
      p_authority, p_guardian, p_dependent, p_scope, actor_id, clock_timestamp()
    );
  END IF;
  authority_id := p_authority;
  guardian_id := p_guardian;
  dependent_id := p_dependent;
  scope := p_scope;
  RETURN NEXT;
END $function$;

-- Fail closed on missing, malformed, expired, superseded or mismatched consent.
CREATE OR REPLACE FUNCTION becomuna_auth.ws06_site_story_consent_current(p_website uuid, p_content jsonb)
RETURNS boolean LANGUAGE sql STABLE
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
 SELECT CASE WHEN NOT coalesce(p_content ? 'siteStory',false) THEN true
 ELSE EXISTS (
   SELECT 1 FROM public.consents c
   JOIN public.consent_scopes s ON s.id=c.consent_scope_id
   JOIN public.websites w ON w.id=p_website
   WHERE c.id::text=lower(p_content->'siteStory'->>'consentId')
     AND c.subject_id::text=lower(p_content->'siteStory'->>'subjectId')
     AND c.decision='granted' AND c.is_current
     AND c.purpose IN ('site_story','website_publication')
     AND s.purpose=c.purpose AND s.controller_id=w.owner_id
     AND (s.recipient_id IS NULL OR s.recipient_id=w.owner_id)
     AND (s.scope_id IS NULL OR EXISTS (
       SELECT 1 FROM public.website_bindings b
       WHERE b.website_id=w.id AND b.entity_id=s.scope_id
     ))
     AND c.recorded_at<=statement_timestamp()
     AND (c.expires_at IS NULL OR c.expires_at>statement_timestamp())
 ) END
$function$;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_site_story_consent_current(uuid,jsonb) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_disclosable_website_content(p_website uuid,p_content jsonb)
RETURNS jsonb LANGUAGE sql STABLE
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
 SELECT CASE
   WHEN NOT coalesce(p_content ? 'siteStory',false) THEN p_content
   WHEN NOT becomuna_auth.ws06_site_story_consent_current(p_website,p_content)
     THEN p_content-'siteStory'
   ELSE p_content #- '{siteStory,consentId}' #- '{siteStory,subjectId}'
 END
$function$;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_disclosable_website_content(uuid,jsonb) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_create_website_revision(p_session uuid, p_digest text, p_organization uuid, p_operation uuid, p_site uuid, p_website uuid, p_revision_id uuid, p_template_version uuid, p_brand_version uuid, p_content jsonb)
 RETURNS TABLE(id uuid, revision integer, state text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE target uuid; existing website_revisions%ROWTYPE; template website_template_versions%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF NOT EXISTS (
    SELECT 1 FROM websites w JOIN website_bindings b ON b.website_id=w.id
    WHERE w.id=p_website AND w.owner_id=p_organization AND b.entity_id=target
  ) THEN
    RAISE EXCEPTION 'website not found' USING ERRCODE='42501';
  END IF;
  SELECT * INTO template FROM website_template_versions v
  WHERE v.id=p_template_version AND v.state='published';
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM brand_versions bv JOIN brands b ON b.id=bv.brand_id
    WHERE bv.id=p_brand_version AND bv.state='published' AND b.owner_id=p_organization
  ) OR coalesce(p_content,'null'::jsonb)='null'::jsonb THEN
    RAISE EXCEPTION 'invalid website revision inputs' USING ERRCODE='23514';
  END IF;
  IF NOT becomuna_auth.ws06_site_story_consent_current(p_website,p_content) THEN
    RAISE EXCEPTION 'site story requires current publication consent' USING ERRCODE='23514';
  END IF;
  PERFORM 1 FROM websites w WHERE w.id=p_website FOR UPDATE;
  SELECT * INTO existing FROM website_revisions r WHERE r.id=p_revision_id;
  IF FOUND THEN
    IF existing.website_id IS DISTINCT FROM p_website
      OR existing.template_version_id IS DISTINCT FROM p_template_version
      OR existing.brand_version_id IS DISTINCT FROM p_brand_version
      OR existing.content IS DISTINCT FROM p_content THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
  ELSE
    INSERT INTO website_revisions(
      id,website_id,revision,template_version_id,brand_version_id,content,state
    ) VALUES(
      p_revision_id,p_website,
      (SELECT coalesce(max(r.revision),0)+1 FROM website_revisions r WHERE r.website_id=p_website),
      p_template_version,p_brand_version,p_content,'draft'
    ) RETURNING * INTO existing;
    PERFORM becomuna_auth.ws06_record_event(
      p_session,target,'website_revision.created','website_revision',existing.id,
      jsonb_build_object('websiteId',p_website,'revision',existing.revision)
    );
  END IF;
  RETURN QUERY SELECT existing.id,existing.revision,existing.state;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_approve_website_revision(p_session uuid, p_digest text, p_organization uuid, p_operation uuid, p_site uuid, p_website uuid, p_revision_id uuid, p_review_id uuid, p_evidence uuid)
 RETURNS TABLE(id uuid, state text, review_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE actor uuid; target uuid; existing website_revisions%ROWTYPE;
        prior_review publication_review_decisions%ROWTYPE;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  SELECT r.* INTO existing
  FROM website_revisions r JOIN website_bindings b ON b.website_id=r.website_id
  JOIN websites w ON w.id=r.website_id
  WHERE r.id=p_revision_id AND r.website_id=p_website
    AND w.owner_id=p_organization AND b.entity_id=target
  FOR UPDATE;
  IF NOT FOUND OR existing.state NOT IN ('draft','approved') THEN
    RAISE EXCEPTION 'website revision cannot be approved' USING ERRCODE='23514';
  END IF;
  IF NOT becomuna_auth.ws06_site_story_consent_current(p_website,existing.content) THEN
    RAISE EXCEPTION 'site story requires current publication consent' USING ERRCODE='23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM audit_events event
    WHERE event.object_type='website_revision'
      AND event.object_id=existing.id
      AND event.action='website_revision.created'
      AND event.actor_id=actor
  ) THEN
    RAISE EXCEPTION 'website approval requires an independent reviewer'
      USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM document_versions version
    JOIN documents document ON document.id=version.document_id
    WHERE version.id=p_evidence AND document.owner_id=p_organization
  ) THEN
    RAISE EXCEPTION 'publication evidence is outside the organization'
      USING ERRCODE='23514';
  END IF;
  SELECT * INTO prior_review
  FROM publication_review_decisions decision
  WHERE decision.id=p_review_id;
  IF FOUND THEN
    IF prior_review.website_revision_id IS DISTINCT FROM existing.id
      OR prior_review.reviewer_id IS DISTINCT FROM actor
      OR prior_review.decision IS DISTINCT FROM 'approved'
      OR prior_review.claim_key IS DISTINCT FROM 'site_publication'
      OR prior_review.evidence_id IS DISTINCT FROM p_evidence
    THEN
      RAISE EXCEPTION 'publication review payload conflict'
        USING ERRCODE='23505';
    END IF;
  ELSE
    INSERT INTO publication_review_decisions(
    id,website_revision_id,reviewer_id,decision,claim_key,evidence_id,decided_at
    ) VALUES(
      p_review_id,existing.id,actor,'approved','site_publication',p_evidence,clock_timestamp()
    );
  END IF;
  UPDATE website_revisions r SET state='approved'
  WHERE r.id=existing.id RETURNING * INTO existing;
  RETURN QUERY SELECT existing.id,existing.state,p_review_id;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_publish_website(p_session uuid, p_digest text, p_organization uuid, p_operation uuid, p_site uuid, p_website uuid, p_revision_id uuid, p_publication uuid)
 RETURNS TABLE(id uuid, website_revision_id uuid, published_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE actor uuid; target uuid; revision website_revisions%ROWTYPE; publication website_publications%ROWTYPE;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  PERFORM 1 FROM websites w JOIN website_bindings b ON b.website_id=w.id
  WHERE w.id=p_website AND w.owner_id=p_organization AND b.entity_id=target FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'website not found' USING ERRCODE='42501'; END IF;
  SELECT * INTO publication FROM website_publications p WHERE p.id=p_publication;
  IF FOUND THEN
    IF publication.website_id IS DISTINCT FROM p_website
      OR publication.website_revision_id IS DISTINCT FROM p_revision_id THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
    RETURN QUERY SELECT publication.id,publication.website_revision_id,publication.published_at;
    RETURN;
  END IF;
  SELECT * INTO revision FROM website_revisions r
  WHERE r.id=p_revision_id AND r.website_id=p_website AND r.state='approved' FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM publication_review_decisions d
    WHERE d.website_revision_id=revision.id AND d.decision='approved'
      AND d.claim_key='site_publication'
  ) THEN
    RAISE EXCEPTION 'website revision is not approved' USING ERRCODE='23514';
  END IF;
  IF NOT becomuna_auth.ws06_site_story_consent_current(p_website,revision.content) THEN
    RAISE EXCEPTION 'site story requires current publication consent' USING ERRCODE='23514';
  END IF;
  UPDATE website_publications p SET withdrawn_at=clock_timestamp()
  WHERE p.website_id=p_website AND p.withdrawn_at IS NULL;
  UPDATE website_revisions r SET state='published' WHERE r.id=revision.id;
  INSERT INTO website_publications(
    id,website_revision_id,published_by,published_at,website_id
  ) VALUES(p_publication,revision.id,actor,clock_timestamp(),p_website)
  RETURNING * INTO publication;
  UPDATE websites w SET status='active' WHERE w.id=p_website;
  RETURN QUERY SELECT publication.id,publication.website_revision_id,publication.published_at;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_resolve_public_website(p_hostname text)
 RETURNS TABLE(website_id uuid, publication_id uuid, revision_id uuid, revision integer, content jsonb, template_contract jsonb, brand_tokens jsonb, published_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT w.id,p.id,r.id,r.revision,becomuna_auth.ws06_disclosable_website_content(w.id,r.content),t.contract,b.tokens,p.published_at
  FROM website_domains d
  JOIN websites w ON w.id=d.website_id AND w.status='active'
  JOIN website_publications p ON p.website_id=w.id AND p.withdrawn_at IS NULL
  JOIN website_revisions r ON r.id=p.website_revision_id AND r.state='published'
  JOIN website_template_versions t ON t.id=r.template_version_id
  JOIN brand_versions b ON b.id=r.brand_version_id
  WHERE d.hostname=lower(p_hostname) AND d.state='active'
$function$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_resolve_website_preview(p_token_digest text)
 RETURNS TABLE(grant_id uuid, website_id uuid, revision_id uuid, revision integer, content jsonb, template_contract jsonb, brand_tokens jsonb, expires_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT g.id,r.website_id,r.id,r.revision,becomuna_auth.ws06_disclosable_website_content(r.website_id,r.content),t.contract,b.tokens,g.expires_at
  FROM website_preview_grants g
  JOIN website_revisions r ON r.id=g.website_revision_id
  JOIN website_template_versions t ON t.id=r.template_version_id
  JOIN brand_versions b ON b.id=r.brand_version_id
  WHERE g.token_digest=p_token_digest AND g.revoked_at IS NULL
    AND g.expires_at>now() AND r.state IN ('draft','approved')
$function$;
