-- Shared professional identity and consent-bound publication. Apply with the canonical migration runner.
-- One canonical person, immutable professional presentation versions. Private by default.
CREATE TABLE IF NOT EXISTS "professional_profile_versions" (
  "id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "display_name" text NOT NULL,
  "professional_title" text NOT NULL,
  "biography" text NOT NULL,
  "expertise" text[] NOT NULL DEFAULT '{}'::text[],
  "created_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "professional_profile_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "professional_profile_versions_person_id_revision_key" UNIQUE ("person_id", "revision"),
  CONSTRAINT "professional_profile_versions_revision_check" CHECK (revision > 0),
  CONSTRAINT "professional_profile_versions_display_name_check" CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 200),
  CONSTRAINT "professional_profile_versions_professional_title_check" CHECK (char_length(btrim(professional_title)) BETWEEN 1 AND 200),
  CONSTRAINT "professional_profile_versions_biography_check" CHECK (char_length(biography) <= 4000),
  CONSTRAINT "professional_profile_versions_expertise_check" CHECK (cardinality(expertise) <= 20 AND array_position(expertise, NULL) IS NULL),
  CONSTRAINT "professional_profile_versions_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "professional_profile_versions" IS 'Immutable professional presentation version owned by the canonical person';

ALTER TABLE public.professional_profile_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.professional_profile_versions FROM PUBLIC, becomuna_app;

-- A release pins a specific version, website and canonical consent decision.
-- It is not a new consent system. A single consent decision cannot release a different version.
CREATE TABLE IF NOT EXISTS "professional_profile_publication_releases" (
  "consent_id" uuid NOT NULL,
  "profile_version_id" uuid NOT NULL,
  "website_id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "professional_profile_publication_releases_pkey" PRIMARY KEY ("consent_id"),
  CONSTRAINT "professional_profile_publication_releases_consent_id_fkey" FOREIGN KEY ("consent_id") REFERENCES "consents" ("id"),
  CONSTRAINT "professional_profile_publication_releases_profile_ve_6511c74feb" FOREIGN KEY ("profile_version_id") REFERENCES "professional_profile_versions" ("id"),
  CONSTRAINT "professional_profile_publication_releases_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites" ("id")
);
COMMENT ON TABLE "professional_profile_publication_releases" IS 'Immutable release of a specific professional profile version to a website under a canonical consent decision';
CREATE INDEX IF NOT EXISTS "ix_professional_profile_publication_releases_website_id" ON "professional_profile_publication_releases" ("website_id");
ALTER TABLE public.professional_profile_publication_releases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.professional_profile_publication_releases FROM PUBLIC, becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON public.professional_profile_versions, public.professional_profile_publication_releases FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE TRIGGER professional_profile_version_immutable
BEFORE UPDATE OR DELETE ON public.professional_profile_versions
FOR EACH ROW EXECUTE FUNCTION public.preserve_issued_evidence();
CREATE TRIGGER professional_profile_release_immutable
BEFORE UPDATE OR DELETE ON public.professional_profile_publication_releases
FOR EACH ROW EXECUTE FUNCTION public.preserve_issued_evidence();

-- Editing a profile never changes employment, a role assignment, or a qualification.
-- The canonical command actor, not a supplied person ID, owns this self-service write.
CREATE FUNCTION becomuna_auth.save_my_professional_profile(
  p_session uuid, p_digest text, p_version uuid, p_expected_head uuid,
  p_name text, p_title text, p_biography text, p_expertise text[]
) RETURNS TABLE(id uuid, revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE actor uuid; head public.professional_profile_versions%ROWTYPE;
        prior public.professional_profile_versions%ROWTYPE;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_version IS NULL OR p_name IS NULL OR p_title IS NULL
     OR p_biography IS NULL OR p_expertise IS NULL
     OR char_length(btrim(p_name)) NOT BETWEEN 1 AND 200
     OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 200
     OR char_length(p_biography) > 4000 OR cardinality(p_expertise) > 20
     OR EXISTS (SELECT 1 FROM unnest(p_expertise) AS item(value)
                WHERE value IS NULL OR char_length(btrim(value)) NOT BETWEEN 1 AND 100)
  THEN
    RAISE EXCEPTION 'invalid professional profile' USING ERRCODE = '23514';
  END IF;
  PERFORM 1 FROM public.persons p WHERE p.id = actor AND p.status = 'active' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'professional profile unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT v.* INTO prior FROM public.professional_profile_versions v WHERE v.id = p_version;
  IF FOUND THEN
    IF prior.person_id IS DISTINCT FROM actor
       OR prior.display_name IS DISTINCT FROM btrim(p_name)
       OR prior.professional_title IS DISTINCT FROM btrim(p_title)
       OR prior.biography IS DISTINCT FROM p_biography
       OR prior.expertise IS DISTINCT FROM p_expertise
       OR p_expected_head IS DISTINCT FROM (
         SELECT v.id FROM public.professional_profile_versions v
         WHERE v.person_id = actor AND v.revision = prior.revision - 1
       )
    THEN
      RAISE EXCEPTION 'professional profile payload conflict' USING ERRCODE = '23505';
    END IF;
    RETURN QUERY SELECT prior.id, prior.revision;
    RETURN;
  END IF;
  SELECT v.* INTO head FROM public.professional_profile_versions v
    WHERE v.person_id = actor ORDER BY v.revision DESC LIMIT 1;
  IF p_expected_head IS DISTINCT FROM head.id THEN
    RAISE EXCEPTION 'professional profile revision conflict' USING ERRCODE = '40001';
  END IF;
  INSERT INTO public.professional_profile_versions
    (id, person_id, revision, display_name, professional_title, biography, expertise)
  VALUES (p_version, actor, coalesce(head.revision, 0) + 1, btrim(p_name),
          btrim(p_title), p_biography, p_expertise)
  RETURNING professional_profile_versions.* INTO prior;
  INSERT INTO public.audit_events(id, actor_id, action, object_type, object_id, occurred_at, details, auth_session_id)
  VALUES (gen_random_uuid(), actor, 'professional_profile.version_created', 'professional_profile_version',
          prior.id, clock_timestamp(), jsonb_build_object('revision', prior.revision), p_session);
  RETURN QUERY SELECT prior.id, prior.revision;
END;
$$;

CREATE FUNCTION becomuna_auth.my_professional_profile(p_session uuid, p_digest text)
RETURNS TABLE(id uuid, revision integer, display_name text, professional_title text,
              biography text, expertise text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE actor uuid;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session, p_digest);
  RETURN QUERY SELECT v.id, v.revision, v.display_name, v.professional_title,
                      v.biography, v.expertise
  FROM public.professional_profile_versions v
  JOIN public.persons p ON p.id = v.person_id AND p.status = 'active'
  WHERE v.person_id = actor ORDER BY v.revision DESC LIMIT 1;
END;
$$;

-- The website stores references, never copies of private personnel records.
-- An exact current, self-granted, site-scoped website-publication consent is required.
-- A consent for one organization's site cannot authorize another site's publication.
CREATE FUNCTION becomuna_auth.professional_profile_consent_projection(
  p_website uuid, p_selection jsonb
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE result jsonb;
BEGIN
  IF jsonb_typeof(p_selection) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_selection) AS k(key)
             WHERE key NOT IN ('profileVersionId', 'consentId', 'role')) THEN
    RETURN NULL;
  END IF;
  IF coalesce(p_selection->>'role', '') NOT IN
       ('teacher','faculty','instructor','speaker','mentor','facilitator','leader','expert','author','advisor')
  THEN RETURN NULL; END IF;
  SELECT jsonb_build_object(
    'displayName', v.display_name, 'title', v.professional_title,
    'biography', v.biography, 'expertise', to_jsonb(v.expertise),
    'role', p_selection->>'role'
  ) INTO result
  FROM public.professional_profile_versions v
  JOIN public.persons p ON p.id = v.person_id AND p.status = 'active'
  JOIN public.consents c ON c.subject_id = v.person_id AND c.actor_id = v.person_id
  JOIN public.consent_scopes s ON s.id = c.consent_scope_id
  JOIN public.websites w ON w.id = p_website AND w.status IN ('draft','active')
  WHERE v.id::text = lower(p_selection->>'profileVersionId')
    AND c.id::text = lower(p_selection->>'consentId')
    AND c.decision = 'granted' AND c.is_current
    AND c.purpose = 'professional_profile_publication' AND s.purpose = c.purpose
    AND c.policy_revision = s.policy_version
    AND s.controller_id = w.owner_id
    AND (s.recipient_id IS NULL OR s.recipient_id = w.owner_id)
    AND s.scope_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.website_bindings b
      WHERE b.website_id = w.id AND b.entity_id = s.scope_id
    )
    AND c.recorded_at >= v.created_at
    AND c.recorded_at <= statement_timestamp()
    AND (c.expires_at IS NULL OR c.expires_at > statement_timestamp());
  RETURN result;
END;
$$;

-- Only the self-context command actor may pin a release for their own profile.
-- Reusing a consent decision for another website or version conflicts.
CREATE FUNCTION becomuna_auth.release_my_professional_profile(
  p_session uuid, p_digest text, p_website uuid, p_profile_version uuid, p_consent uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE actor uuid; existing public.professional_profile_publication_releases%ROWTYPE;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT EXISTS (
    SELECT 1 FROM public.professional_profile_versions v
    WHERE v.id = p_profile_version AND v.person_id = actor
  ) THEN
    RAISE EXCEPTION 'professional profile unavailable' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.consents c WHERE c.id = p_consent AND c.subject_id = actor FOR UPDATE;
  IF NOT FOUND OR becomuna_auth.professional_profile_consent_projection(
    p_website, jsonb_build_object('profileVersionId', p_profile_version,
                                 'consentId', p_consent, 'role', 'faculty')
  ) IS NULL THEN
    RAISE EXCEPTION 'professional profile requires current publication consent' USING ERRCODE = '23514';
  END IF;
  SELECT r.* INTO existing FROM public.professional_profile_publication_releases r
    WHERE r.consent_id = p_consent;
  IF FOUND THEN
    IF existing.profile_version_id IS DISTINCT FROM p_profile_version
       OR existing.website_id IS DISTINCT FROM p_website THEN
      RAISE EXCEPTION 'professional profile release conflict' USING ERRCODE = '23505';
    END IF;
    RETURN existing.consent_id;
  END IF;
  INSERT INTO public.professional_profile_publication_releases(consent_id, profile_version_id, website_id)
  VALUES (p_consent, p_profile_version, p_website);
  INSERT INTO public.audit_events(id, actor_id, action, object_type, object_id, occurred_at, details, auth_session_id)
  VALUES (gen_random_uuid(), actor, 'professional_profile.release_created', 'professional_profile_version',
          p_profile_version, clock_timestamp(), jsonb_build_object('websiteId', p_website), p_session);
  RETURN p_consent;
END;
$$;

-- Consent is a separate, explicit decision for professional presentation, not
-- a reuse of enrollment, a site story, or general permission to publish.
-- One current decision per person/site; a replacement deliberately withdraws
-- the earlier pinned release for that site. Other sites remain independent.
CREATE FUNCTION becomuna_auth.grant_my_professional_profile_publication(
  p_session uuid, p_digest text, p_website uuid, p_profile_version uuid,
  p_consent uuid, p_expected_prior uuid, p_accepted boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $grant_profile$
DECLARE actor uuid; controller uuid; site_ref uuid; publication_scope uuid;
        scope_row public.consent_scopes%ROWTYPE;
        prior public.consents%ROWTYPE; replay public.consents%ROWTYPE;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_accepted IS DISTINCT FROM true OR p_consent IS NULL THEN
    RAISE EXCEPTION 'explicit professional profile publication consent required' USING ERRCODE = '23514';
  END IF;
  PERFORM 1 FROM public.persons p WHERE p.id = actor AND p.status = 'active' FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.professional_profile_versions v
    WHERE v.id = p_profile_version AND v.person_id = actor
  ) THEN
    RAISE EXCEPTION 'professional profile unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT w.owner_id, b.entity_id INTO controller, site_ref
  FROM public.websites w
  JOIN public.website_bindings b ON b.website_id = w.id
  JOIN public.entity_refs e ON e.id = b.entity_id AND e.kind = 'site'
  JOIN public.sites s ON s.id = e.site_id AND s.owner_id = w.owner_id
  WHERE w.id = p_website AND w.status IN ('draft','active')
    AND s.status IN ('draft','active')
    AND (SELECT count(*) FROM public.website_bindings bindings
         WHERE bindings.website_id = w.id) = 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'professional publication destination unavailable' USING ERRCODE = '42501';
  END IF;
  publication_scope := md5('professional-profile-publication-v1:' || controller::text || ':' || site_ref::text)::uuid;
  INSERT INTO public.consent_scopes(id, controller_id, scope_id, purpose, policy_version)
  VALUES (publication_scope, controller, site_ref, 'professional_profile_publication', 'v1')
  ON CONFLICT (id) DO NOTHING;
  SELECT s.* INTO scope_row FROM public.consent_scopes s WHERE s.id = publication_scope;
  IF scope_row.controller_id IS DISTINCT FROM controller
     OR scope_row.scope_id IS DISTINCT FROM site_ref
     OR scope_row.recipient_id IS NOT NULL
     OR scope_row.purpose IS DISTINCT FROM 'professional_profile_publication'
     OR scope_row.policy_version IS DISTINCT FROM 'v1' THEN
    RAISE EXCEPTION 'professional publication scope conflict' USING ERRCODE = '23505';
  END IF;
  SELECT c.* INTO replay FROM public.consents c WHERE c.id = p_consent;
  IF FOUND THEN
    IF replay.subject_id IS DISTINCT FROM actor OR replay.actor_id IS DISTINCT FROM actor
       OR replay.consent_scope_id IS DISTINCT FROM publication_scope
       OR replay.decision IS DISTINCT FROM 'granted'
       OR replay.supersedes_id IS DISTINCT FROM p_expected_prior
       OR NOT EXISTS (
         SELECT 1 FROM public.professional_profile_publication_releases r
         WHERE r.consent_id = replay.id AND r.website_id = p_website
           AND r.profile_version_id = p_profile_version
       ) THEN
      RAISE EXCEPTION 'professional publication payload conflict' USING ERRCODE = '23505';
    END IF;
    RETURN replay.id;
  END IF;
  SELECT c.* INTO prior FROM public.consents c
  WHERE c.subject_id = actor AND c.consent_scope_id = publication_scope AND c.is_current
  FOR UPDATE;
  IF p_expected_prior IS DISTINCT FROM prior.id THEN
    RAISE EXCEPTION 'professional publication revision conflict' USING ERRCODE = '40001';
  END IF;
  IF prior.id IS NOT NULL THEN
    UPDATE public.consents SET is_current = false WHERE id = prior.id;
  END IF;
  INSERT INTO public.consents(
    id, subject_id, actor_id, purpose, policy_revision, decision,
    recorded_at, supersedes_id, consent_scope_id
  ) VALUES (
    p_consent, actor, actor, 'professional_profile_publication', 'v1', 'granted',
    statement_timestamp(), prior.id, publication_scope
  );
  RETURN becomuna_auth.release_my_professional_profile(
    p_session, p_digest, p_website, p_profile_version, p_consent
  );
END;
$grant_profile$;

CREATE FUNCTION becomuna_auth.revoke_my_professional_profile_publication(
  p_session uuid, p_digest text, p_prior uuid, p_decision uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $revoke_profile$
DECLARE actor uuid; prior public.consents%ROWTYPE; replay public.consents%ROWTYPE;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM 1 FROM public.persons p WHERE p.id = actor FOR UPDATE;
  SELECT c.* INTO prior FROM public.consents c
  JOIN public.professional_profile_publication_releases r ON r.consent_id = c.id
  WHERE c.id = p_prior AND c.subject_id = actor AND c.actor_id = actor
    AND c.purpose = 'professional_profile_publication' AND c.decision = 'granted'
  FOR UPDATE OF c;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'professional publication release unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT c.* INTO replay FROM public.consents c WHERE c.id = p_decision;
  IF FOUND THEN
    IF replay.subject_id IS DISTINCT FROM actor OR replay.actor_id IS DISTINCT FROM actor
       OR replay.consent_scope_id IS DISTINCT FROM prior.consent_scope_id
       OR replay.decision IS DISTINCT FROM 'revoked' OR replay.supersedes_id IS DISTINCT FROM p_prior THEN
      RAISE EXCEPTION 'professional withdrawal payload conflict' USING ERRCODE = '23505';
    END IF;
    RETURN replay.id;
  END IF;
  IF p_decision IS NULL OR NOT prior.is_current THEN
    RAISE EXCEPTION 'professional publication revision conflict' USING ERRCODE = '40001';
  END IF;
  UPDATE public.consents SET is_current = false WHERE id = prior.id;
  INSERT INTO public.consents(
    id, subject_id, actor_id, purpose, policy_revision, decision,
    recorded_at, supersedes_id, consent_scope_id
  ) VALUES (
    p_decision, actor, actor, prior.purpose, prior.policy_revision, 'revoked',
    statement_timestamp(), prior.id, prior.consent_scope_id
  );
  INSERT INTO public.audit_events(id, actor_id, action, object_type, object_id, occurred_at, details, auth_session_id)
  VALUES (gen_random_uuid(), actor, 'professional_profile.release_revoked', 'consent',
          p_decision, clock_timestamp(), jsonb_build_object('priorConsentId', p_prior), p_session);
  RETURN p_decision;
END;
$revoke_profile$;

CREATE FUNCTION becomuna_auth.professional_profile_website_projection(
  p_website uuid, p_selection jsonb
) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT becomuna_auth.professional_profile_consent_projection(p_website, p_selection)
  FROM public.professional_profile_publication_releases r
  WHERE r.website_id = p_website
    AND r.consent_id::text = lower(p_selection->>'consentId')
    AND r.profile_version_id::text = lower(p_selection->>'profileVersionId')
$$;

-- Authorized website managers can discover the exact profile versions released
-- to this website. Internal operational profiles are never returned.
CREATE FUNCTION becomuna_auth.list_website_professional_profiles(
  p_organization uuid, p_operation uuid, p_site uuid, p_website uuid,
  p_limit integer, p_after uuid
) RETURNS TABLE(consent_id uuid, profile_version_id uuid, profile jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE target uuid;
BEGIN
  target := becomuna_auth.ws06_launch_scope(p_organization, p_operation, p_site);
  IF NOT EXISTS (
    SELECT 1 FROM public.websites w JOIN public.website_bindings b ON b.website_id = w.id
    WHERE w.id = p_website AND w.owner_id = p_organization AND b.entity_id = target
  ) THEN
    RAISE EXCEPTION 'website not found' USING ERRCODE = '42501';
  END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 101 THEN
    RAISE EXCEPTION 'invalid professional profile page size' USING ERRCODE = '23514';
  END IF;
  RETURN QUERY
  SELECT r.consent_id, r.profile_version_id, selected.profile - 'role'
  FROM public.professional_profile_publication_releases r
  CROSS JOIN LATERAL (
    SELECT becomuna_auth.professional_profile_website_projection(
      p_website, jsonb_build_object('profileVersionId', r.profile_version_id,
                                   'consentId', r.consent_id, 'role', 'faculty')
    ) AS profile
  ) selected
  WHERE r.website_id = p_website AND selected.profile IS NOT NULL
    AND (p_after IS NULL OR r.consent_id > p_after)
  ORDER BY r.consent_id LIMIT p_limit;
END;
$$;

-- Existing website creation/approval/publication commands still own their lifecycle.
-- Validate references at the persisted revision boundary, including approval/publish.
CREATE FUNCTION becomuna_auth.validate_website_professional_profiles()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE selection jsonb;
BEGIN
  -- A revoked profile must not block retirement of historical website evidence.
  IF TG_OP = 'UPDATE' AND NEW.state = 'retired' AND NEW.content IS NOT DISTINCT FROM OLD.content THEN
    RETURN NEW;
  END IF;
  IF NEW.content ? 'featuredPeople' THEN
    RAISE EXCEPTION 'featuredPeople is a read-only public projection' USING ERRCODE = '23514';
  END IF;
  IF NOT (NEW.content ? 'featuredProfileSelections') THEN RETURN NEW; END IF;
  IF jsonb_typeof(NEW.content->'featuredProfileSelections') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid featured profile selections' USING ERRCODE = '23514';
  END IF;
  IF jsonb_array_length(NEW.content->'featuredProfileSelections') > 30 THEN
    RAISE EXCEPTION 'too many featured profile selections' USING ERRCODE = '23514';
  END IF;
  FOR selection IN SELECT value FROM jsonb_array_elements(NEW.content->'featuredProfileSelections')
  LOOP
    IF becomuna_auth.professional_profile_website_projection(NEW.website_id, selection) IS NULL THEN
      RAISE EXCEPTION 'featured profile requires current publication consent' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER website_professional_profiles_guard
BEFORE INSERT OR UPDATE OF content, state ON public.website_revisions
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.validate_website_professional_profiles();

-- Re-evaluate publication consent on every public or bearer-preview read. Retain
-- original immutable selection evidence for authorized publication history only.
CREATE OR REPLACE FUNCTION becomuna_auth.ws06_disclosable_website_content(p_website uuid, p_content jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE projected jsonb; people jsonb;
BEGIN
  projected := p_content - 'featuredProfileSelections' - 'featuredPeople';
  IF p_content ? 'siteStory' THEN
    IF NOT becomuna_auth.ws06_site_story_consent_current(p_website, p_content) THEN
      projected := projected - 'siteStory';
    ELSE
      projected := projected #- '{siteStory,consentId}' #- '{siteStory,subjectId}';
    END IF;
  END IF;
  IF jsonb_typeof(p_content->'featuredProfileSelections') = 'array' THEN
    SELECT coalesce(jsonb_agg(approved.value ORDER BY selection.ordinality), '[]'::jsonb)
      INTO people
    FROM jsonb_array_elements(p_content->'featuredProfileSelections') WITH ORDINALITY AS selection(value, ordinality)
    CROSS JOIN LATERAL (
      SELECT becomuna_auth.professional_profile_website_projection(p_website, selection.value) AS value
    ) approved
    WHERE approved.value IS NOT NULL;
    IF jsonb_array_length(people) > 0 THEN
      projected := projected || jsonb_build_object('featuredPeople', people);
    END IF;
  END IF;
  RETURN projected;
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.save_my_professional_profile(uuid,text,uuid,uuid,text,text,text,text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_professional_profile(uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.professional_profile_consent_projection(uuid,jsonb) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.release_my_professional_profile(uuid,text,uuid,uuid,uuid) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_website_professional_profiles(uuid,uuid,uuid,uuid,integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.professional_profile_website_projection(uuid,jsonb) FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.validate_website_professional_profiles() FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_disclosable_website_content(uuid,jsonb) FROM PUBLIC, becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.save_my_professional_profile(uuid,text,uuid,uuid,text,text,text,text[]) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_professional_profile(uuid,text) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.grant_my_professional_profile_publication(uuid,text,uuid,uuid,uuid,uuid,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_my_professional_profile_publication(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.grant_my_professional_profile_publication(uuid,text,uuid,uuid,uuid,uuid,boolean) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_my_professional_profile_publication(uuid,text,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_website_professional_profiles(uuid,uuid,uuid,uuid,integer,uuid) TO becomuna_app;
