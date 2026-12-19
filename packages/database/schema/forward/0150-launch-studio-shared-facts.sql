-- Launch Studio: one set of site facts for the assistant and the forms.
--
-- The assistant's "Your site" and "Delivery" briefs and the site's setup
-- details now hold the same facts. When a person accepts an answer for one of
-- those facts, the brief writer also saves it to the site, so site settings
-- and the forms show it. A value the site record cannot hold (an email or
-- phone number that is not valid, for example) stays in the brief only. The
-- API shows the site's saved values in those briefs, so a fact saved in a
-- form appears in the assistant's brief too.
--
-- It also adds what the forms need: the site's active in-person space count
-- in the site profile, the person's preferred Launch Studio mode, and a read
-- of the site's setup progress for the Launch Studio sections.

-- ---------------------------------------------------------------------------
-- 1. The site profile, as in 0148, with the count of in-person spaces that
--    keep a site in person.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.get_site_profile_settings(
  p_organization uuid, p_site uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  profile jsonb;
BEGIN
  SELECT jsonb_build_object(
    'siteId',s.id,
    'organizationId',s.owner_id,
    'organizationName',o.name,
    'name',s.name,
    'kind',s.kind,
    'timezone',s.timezone,
    'status',s.status,
    'organizationSlug',o.route_slug,
    'siteSlug',s.route_slug,
    'address',s.address,
    'inPersonSpaces',(
      SELECT count(*)::integer FROM spaces sp
      WHERE sp.site_id=s.id AND sp.kind<>'virtual' AND sp.status<>'retired'
    ),
    'details',jsonb_build_object(
      'description',d.description,
      'communityServed',d.community_served,
      'contactEmail',d.contact_email,
      'contactPhone',d.contact_phone,
      'websiteUrl',d.website_url
    ),
    'profileRevision',(
      SELECT e.id FROM domain_events e
      WHERE e.aggregate_type='site' AND e.aggregate_id=s.id
        AND e.event_kind='site.profile.updated'
      ORDER BY e.occurred_at DESC,e.id DESC LIMIT 1
    )
  ) INTO profile
  FROM sites s JOIN organizations o ON o.id=s.owner_id
  LEFT JOIN site_setup_details d ON d.site_id=s.id
  WHERE s.id=p_site AND s.owner_id=p_organization
    AND EXISTS (
      SELECT 1 FROM entity_refs er WHERE er.site_id=s.id AND er.kind='site'
        AND becomuna_auth.actor_covers(er.id,'manage_organization')
    );
  IF NOT FOUND THEN
    RAISE EXCEPTION 'site unavailable' USING ERRCODE='42501';
  END IF;
  RETURN profile;
END $$;


-- ---------------------------------------------------------------------------
-- 2. The site facts behind the assistant's "Your site" and "Delivery" briefs.
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.launch_site_facts(
  p_organization uuid, p_operation uuid, p_site uuid, p_launch uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE facts jsonb;
BEGIN
  PERFORM becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  SELECT jsonb_build_object(
    'name',s.name,'kind',s.kind,'address',s.address,
    'description',d.description,'communityServed',d.community_served,
    'contactEmail',d.contact_email,'contactPhone',d.contact_phone,
    'websiteUrl',d.website_url
  ) INTO facts
  FROM sites s LEFT JOIN site_setup_details d ON d.site_id=s.id
  WHERE s.id=p_site;
  RETURN facts;
END $$;

-- Saves the accepted brief facts a site record can hold. Called by the brief
-- writer after every brief revision; it changes nothing for other sections.
-- Values the record cannot hold are left in the brief only. A move online
-- waits while the site has in-person spaces that are not retired.
CREATE FUNCTION becomuna_auth.launch_sync_site_facts(
  p_session uuid, p_actor uuid, p_target uuid, p_stream launch_workstreams,
  p_revision launch_brief_revisions
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  site_row sites%ROWTYPE;
  prior_details site_setup_details%ROWTYPE;
  fields jsonb := p_revision.content->'fields';
  touched text[];
  next_name text; next_kind text;
  next_description text; next_community text; next_email text; next_phone text;
  saved_paths text[] := ARRAY[]::text[];
  mapped constant jsonb := '{
    "site_identity": ["site.name","site.description","community.served","contact.email","contact.phone"],
    "delivery": ["delivery.mode"]
  }';

  -- The accepted text of a path, or null when it is not a known text value.
  known text;
BEGIN
  IF NOT mapped ? p_stream.key THEN RETURN; END IF;
  touched := ARRAY(
    SELECT k FROM jsonb_object_keys(p_revision.changes->'set') k
    UNION SELECT jsonb_array_elements_text(p_revision.changes->'clear')
  );
  IF NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(mapped->p_stream.key) m WHERE m = ANY(touched)
  ) THEN
    RETURN;
  END IF;

  SELECT s.* INTO site_row FROM launch_workflows w JOIN sites s ON s.id=w.site_id
  WHERE w.id=p_stream.launch_id FOR UPDATE OF s;
  IF NOT FOUND OR site_row.status NOT IN ('draft','active') THEN RETURN; END IF;
  SELECT * INTO prior_details FROM site_setup_details d WHERE d.site_id=site_row.id;

  next_name := site_row.name; next_kind := site_row.kind;
  next_description := prior_details.description;
  next_community := prior_details.community_served;
  next_email := prior_details.contact_email;
  next_phone := prior_details.contact_phone;

  IF p_stream.key='site_identity' THEN
    IF 'site.name' = ANY(touched) AND fields->'site.name'->>'state'='known'
       AND jsonb_typeof(fields->'site.name'->'value')='string' THEN
      known := btrim(fields->'site.name'->>'value');
      IF length(known) BETWEEN 1 AND 200 AND known IS DISTINCT FROM next_name THEN
        next_name := known; saved_paths := array_append(saved_paths, 'site.name'::text);
      END IF;
    END IF;
    IF 'site.description' = ANY(touched) THEN
      known := CASE WHEN fields->'site.description'->>'state'='known'
        AND jsonb_typeof(fields->'site.description'->'value')='string'
        THEN NULLIF(btrim(fields->'site.description'->>'value'),'') END;
      IF known IS NULL OR length(known)<=2000 THEN
        IF known IS DISTINCT FROM next_description THEN saved_paths := array_append(saved_paths, 'site.description'::text); END IF;
        next_description := known;
      END IF;
    END IF;
    IF 'community.served' = ANY(touched) THEN
      known := CASE WHEN fields->'community.served'->>'state'='known'
        AND jsonb_typeof(fields->'community.served'->'value')='string'
        THEN NULLIF(btrim(fields->'community.served'->>'value'),'') END;
      IF known IS NULL OR length(known)<=500 THEN
        IF known IS DISTINCT FROM next_community THEN saved_paths := array_append(saved_paths, 'community.served'::text); END IF;
        next_community := known;
      END IF;
    END IF;
    IF 'contact.email' = ANY(touched) THEN
      known := CASE WHEN fields->'contact.email'->>'state'='known'
        AND jsonb_typeof(fields->'contact.email'->'value')='string'
        THEN NULLIF(lower(btrim(fields->'contact.email'->>'value')),'') END;
      IF known IS NULL OR (length(known) BETWEEN 3 AND 254
          AND known ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') THEN
        IF known IS DISTINCT FROM next_email THEN saved_paths := array_append(saved_paths, 'contact.email'::text); END IF;
        next_email := known;
      END IF;
    END IF;
    IF 'contact.phone' = ANY(touched) THEN
      known := CASE WHEN fields->'contact.phone'->>'state'='known'
        AND jsonb_typeof(fields->'contact.phone'->'value')='string'
        THEN NULLIF(btrim(fields->'contact.phone'->>'value'),'') END;
      IF known IS NULL OR (length(known) BETWEEN 3 AND 40 AND known ~ '^[0-9+() .-]+$') THEN
        IF known IS DISTINCT FROM next_phone THEN saved_paths := array_append(saved_paths, 'contact.phone'::text); END IF;
        next_phone := known;
      END IF;
    END IF;
  ELSIF 'delivery.mode' = ANY(touched) AND fields->'delivery.mode'->>'state'='known' THEN
    known := CASE fields->'delivery.mode'->>'value'
      WHEN 'physical' THEN 'physical' WHEN 'both' THEN 'physical'
      WHEN 'digital' THEN 'virtual' END;
    IF known IS NOT NULL AND known IS DISTINCT FROM next_kind
       AND NOT (known='virtual' AND EXISTS (
         SELECT 1 FROM spaces sp
         WHERE sp.site_id=site_row.id AND sp.kind<>'virtual' AND sp.status<>'retired'))
    THEN
      next_kind := known; saved_paths := array_append(saved_paths, 'delivery.mode'::text);
    END IF;
  END IF;

  IF cardinality(saved_paths)=0 THEN RETURN; END IF;

  UPDATE sites s SET name=next_name,kind=next_kind,
    address=CASE WHEN next_kind='virtual' THEN NULL ELSE s.address END
  WHERE s.id=site_row.id;
  IF p_stream.key='site_identity' THEN
    INSERT INTO site_setup_details AS d(site_id,updated_at,description,community_served,contact_email,contact_phone,website_url)
    VALUES (site_row.id,clock_timestamp(),next_description,next_community,next_email,next_phone,prior_details.website_url)
    ON CONFLICT (site_id) DO UPDATE SET
      updated_at=EXCLUDED.updated_at,description=EXCLUDED.description,
      community_served=EXCLUDED.community_served,contact_email=EXCLUDED.contact_email,
      contact_phone=EXCLUDED.contact_phone;
  END IF;

  -- Advances the site profile revision, so a form opened before this change
  -- is refused rather than overwriting it.
  INSERT INTO domain_events(id,scope_id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    SELECT gen_random_uuid(),er.id,'site.profile.updated','site',site_row.id,clock_timestamp(),
      jsonb_build_object('actorId',p_actor,'source','launch_brief',
        'briefRevisionId',p_revision.id,'workstream',p_stream.key,'paths',to_jsonb(saved_paths))
    FROM entity_refs er WHERE er.site_id=site_row.id AND er.kind='site';
  INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
    SELECT gen_random_uuid(),p_actor,er.id,'site.setup_details.updated','site',site_row.id,clock_timestamp(),
      jsonb_build_object('source','launch_brief','briefRevisionId',p_revision.id,
        'workstream',p_stream.key,'paths',to_jsonb(saved_paths),
        'priorName',site_row.name,'priorKind',site_row.kind,
        'priorDescription',prior_details.description,'priorCommunityServed',prior_details.community_served,
        'priorContactEmail',prior_details.contact_email,'priorContactPhone',prior_details.contact_phone),
      p_session
    FROM entity_refs er WHERE er.site_id=site_row.id AND er.kind='site';
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.launch_sync_site_facts(uuid,uuid,uuid,launch_workstreams,launch_brief_revisions) FROM PUBLIC, becomuna_app;

-- The only writer of brief revisions, as in 0068, now also saving accepted
-- site facts to the site.
CREATE OR REPLACE FUNCTION becomuna_auth.launch_write_brief(
  p_session uuid,p_actor uuid,p_target uuid,p_stream launch_workstreams,p_id uuid,
  p_changes jsonb,p_proposal uuid,p_assistant boolean
) RETURNS launch_brief_revisions LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE current_fields jsonb; merged jsonb; content_value jsonb; created launch_brief_revisions%ROWTYPE;
BEGIN
  IF p_stream.state NOT IN ('not_started','in_progress','blocked') THEN
    RAISE EXCEPTION 'workstream is under review' USING ERRCODE='check_violation';
  END IF;
  PERFORM becomuna_auth.launch_require_brief_changes(p_stream.launch_id,p_changes,p_assistant);
  SELECT r.content->'fields' INTO current_fields FROM launch_brief_revisions r
    WHERE r.workstream_id=p_stream.id AND r.revision=p_stream.brief_revision;
  current_fields:=coalesce(current_fields,'{}'::jsonb);
  merged:=(current_fields-ARRAY(SELECT jsonb_array_elements_text(p_changes->'clear')))||(p_changes->'set');
  IF merged=current_fields THEN
    RAISE EXCEPTION 'launch brief is unchanged' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS(SELECT 1 FROM launch_decisions d WHERE d.workstream_id=p_stream.id AND d.state='approved'
    AND (merged->d.path) IS DISTINCT FROM d.field) THEN
    RAISE EXCEPTION 'approved decision must be reconsidered first' USING ERRCODE='check_violation';
  END IF;
  content_value:=jsonb_build_object('fields',merged);
  INSERT INTO launch_brief_revisions(id,workstream_id,revision,schema,content,changes,digest,proposal_id,created_by)
  VALUES(p_id,p_stream.id,p_stream.brief_revision+1,'launch-brief/v1',content_value,p_changes,
    encode(sha256(convert_to(content_value::text,'UTF8')),'hex'),p_proposal,p_actor)
  RETURNING * INTO created;
  UPDATE launch_workstreams w SET brief_revision=created.revision,revision=w.revision+1,
    state=CASE WHEN w.state='not_started' THEN 'in_progress' ELSE w.state END,
    updated_by=p_actor,updated_at=clock_timestamp() WHERE w.id=p_stream.id;
  PERFORM becomuna_auth.ws06_record_event(p_session,p_target,'launch_brief.revised','launch_brief_revision',p_id,
    jsonb_build_object('workstream',p_stream.key,'revision',created.revision,'digest',created.digest,
      'proposalId',p_proposal,'paths',(SELECT jsonb_agg(paths.k ORDER BY paths.k) FROM (
        SELECT jsonb_object_keys(p_changes->'set') AS k
        UNION SELECT jsonb_array_elements_text(p_changes->'clear')) paths)));
  PERFORM becomuna_auth.launch_sync_site_facts(p_session,p_actor,p_target,p_stream,created);
  RETURN created;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Setup progress for the Launch Studio sections: the site's website, the
--    organization's invitations and programs, and the operation's classes.
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.launch_setup_progress(
  p_organization uuid, p_operation uuid, p_site uuid, p_launch uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  RETURN jsonb_build_object(
    'websites',(
      SELECT count(DISTINCT w.id)::integer FROM websites w
      JOIN website_bindings b ON b.website_id=w.id
      JOIN entity_refs er ON er.id=b.entity_id AND er.site_id=p_site),
    'publishedWebsites',(
      SELECT count(DISTINCT w.id)::integer FROM websites w
      JOIN website_bindings b ON b.website_id=w.id
      JOIN entity_refs er ON er.id=b.entity_id AND er.site_id=p_site
      WHERE EXISTS (SELECT 1 FROM website_publications p
        WHERE p.website_id=w.id AND p.withdrawn_at IS NULL)),
    'invitationsSent',(
      SELECT count(*)::integer FROM native_access_invitations i
      WHERE i.organization_id=p_organization AND i.revoked_at IS NULL AND i.withdrawn_at IS NULL),
    'invitationsAccepted',(
      SELECT count(*)::integer FROM native_access_invitations i
      WHERE i.organization_id=p_organization AND i.accepted_at IS NOT NULL),
    'programs',(
      SELECT count(*)::integer FROM programs p
      WHERE p.publisher_id=p_organization AND p.status<>'retired'),
    'classes',(
      SELECT count(*)::integer FROM classes c JOIN deployments d ON d.id=c.deployment_id
      WHERE d.operation_id=p_operation AND c.state<>'cancelled')
  );
END $$;

-- ---------------------------------------------------------------------------
-- 4. The person's preferred way to work in Launch Studio.
-- ---------------------------------------------------------------------------

ALTER TABLE public.account_preferences
  ADD COLUMN launch_studio_mode text NOT NULL DEFAULT 'forms',
  ADD CONSTRAINT account_preferences_launch_studio_mode_check
    CHECK (launch_studio_mode IN ('forms','assistant'));

CREATE FUNCTION becomuna_auth.my_launch_studio_mode(p_session uuid, p_digest text)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_self record;
BEGIN
  SELECT * INTO v_self FROM becomuna_auth.account_self_service_principal(p_session, p_digest);
  RETURN coalesce((SELECT p.launch_studio_mode FROM account_preferences p
    WHERE p.person_id=v_self.person_id),'forms');
END $$;

CREATE FUNCTION becomuna_auth.set_my_launch_studio_mode(p_session uuid, p_digest text, p_mode text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_self record; v_at timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO v_self FROM becomuna_auth.account_self_service_principal(p_session, p_digest);
  IF p_mode IS NULL OR p_mode NOT IN ('forms','assistant') THEN
    RAISE EXCEPTION 'launch studio mode is not valid' USING ERRCODE='invalid_parameter_value';
  END IF;
  INSERT INTO account_preferences AS p(person_id,created_at,updated_at,launch_studio_mode)
  VALUES (v_self.person_id,v_at,v_at,p_mode)
  ON CONFLICT (person_id) DO UPDATE SET
    launch_studio_mode=EXCLUDED.launch_studio_mode,
    updated_at=greatest(v_at,p.created_at);
  RETURN p_mode;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.launch_site_facts(uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.launch_setup_progress(uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_launch_studio_mode(uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_my_launch_studio_mode(uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.launch_site_facts(uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.launch_setup_progress(uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_launch_studio_mode(uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_my_launch_studio_mode(uuid,text,text) TO becomuna_app;
