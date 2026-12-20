-- Site location and delivery: hybrid sites, a mailing address and rooms that
-- need a place.
--
-- A community learning site teaches in person, online or both. Until now a
-- site was either physical or virtual: the assistant's "both" was saved as
-- physical, an online site lost its address, and an online site had nowhere
-- to receive mail.
--
-- * A site's delivery is in person, hybrid or online. Hybrid is a physical
--   site that also teaches online, so it keeps sites.kind 'physical' and
--   site_setup_details.online_delivery is true. Rooms, scheduling and room
--   reservations treat it exactly as an in-person site. An online site is
--   sites.kind 'virtual'.
-- * site_setup_details.mailing_address is where the site receives mail. An
--   online site must have one. An in-person or hybrid site may leave it
--   empty, meaning mail goes to the physical address.
-- * An in-person or hybrid site must have a physical address. An online site
--   may keep one (an office that is not a learning location); it is no
--   longer cleared when a site moves online. Site addresses are read only by
--   site settings and Launch Studio, never published.
-- * update_site_setup_details takes the delivery and the mailing address in
--   place of the kind. A site still moves online only after its in-person
--   spaces are retired.
-- * The assistant's delivery mode "both" is saved as hybrid.
-- * A new in-person room needs an in-person or hybrid site with a physical
--   address. Online classes get meeting links when they are scheduled, not
--   rooms; existing virtual spaces are kept.

ALTER TABLE public.site_setup_details
  ADD COLUMN mailing_address jsonb,
  ADD COLUMN online_delivery boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT site_setup_details_mailing_address_check
    CHECK (mailing_address IS NULL OR jsonb_typeof(mailing_address) = 'object');

-- The site's delivery as people choose it.
CREATE FUNCTION becomuna_auth.site_delivery(p_kind text, p_online boolean)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=public,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='virtual' THEN 'online'
    WHEN coalesce(p_online,false) THEN 'hybrid'
    ELSE 'in_person'
  END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.site_delivery(text,boolean) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 1. The site profile, as in 0151, with the delivery and the mailing address.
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
    'delivery',becomuna_auth.site_delivery(s.kind,d.online_delivery),
    'timezone',s.timezone,
    'status',s.status,
    'organizationSlug',o.route_slug,
    'siteSlug',s.route_slug,
    'address',s.address,
    'mailingAddress',d.mailing_address,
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
-- 2. Saving the site's setup details with its delivery and addresses.
-- ---------------------------------------------------------------------------

DROP FUNCTION becomuna_auth.update_site_setup_details(uuid,text,uuid,uuid,uuid,jsonb,text,jsonb,text,text,text,text,text);

CREATE FUNCTION becomuna_auth.update_site_setup_details(
  p_session uuid, p_digest text, p_organization uuid, p_site uuid,
  p_event uuid, p_expected jsonb, p_delivery text, p_address jsonb,
  p_mailing_address jsonb,
  p_description text, p_community_served text, p_contact_email text,
  p_contact_phone text, p_website_url text
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  site_row sites%ROWTYPE;
  prior_details site_setup_details%ROWTYPE;
  prior domain_events%ROWTYPE;
  current_profile jsonb;
  payload jsonb;
  next_kind text := CASE p_delivery WHEN 'online' THEN 'virtual' ELSE 'physical' END;
  next_online boolean := p_delivery='hybrid';
  next_description text := NULLIF(btrim(p_description),'');
  next_community text := NULLIF(btrim(p_community_served),'');
  next_email text := NULLIF(lower(btrim(p_contact_email)),'');
  next_phone text := NULLIF(btrim(p_contact_phone),'');
  next_url text := NULLIF(btrim(p_website_url),'');
  next_address jsonb := CASE WHEN p_address='{}'::jsonb THEN NULL ELSE p_address END;
  next_mailing jsonb := CASE WHEN p_mailing_address='{}'::jsonb THEN NULL ELSE p_mailing_address END;
BEGIN
  -- Check authority before acquiring the site row lock; the readback also
  -- rechecks authority after locking.
  PERFORM becomuna_auth.get_site_profile_settings(p_organization,p_site);
  IF p_event IS NULL OR p_expected IS NULL OR jsonb_typeof(p_expected)<>'object'
     OR p_delivery IS NULL OR p_delivery NOT IN ('in_person','hybrid','online')
     OR NOT becomuna_auth.site_address_valid(next_address)
     OR NOT becomuna_auth.site_address_valid(next_mailing)
  THEN
    RAISE EXCEPTION 'invalid site setup details' USING ERRCODE='23514';
  END IF;
  -- A site that teaches in person needs the place it teaches; an online site
  -- needs somewhere to receive mail.
  IF next_kind='physical' AND next_address IS NULL THEN
    RAISE EXCEPTION 'an in-person or hybrid site needs a physical address' USING ERRCODE='23514';
  END IF;
  IF next_kind='virtual' AND next_mailing IS NULL THEN
    RAISE EXCEPTION 'an online site needs a mailing address' USING ERRCODE='23514';
  END IF;

  SELECT * INTO site_row FROM sites s
  WHERE s.id=p_site AND s.owner_id=p_organization FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'site unavailable' USING ERRCODE='42501';
  END IF;

  current_profile := becomuna_auth.get_site_profile_settings(p_organization,p_site);
  payload := jsonb_build_object(
    'actorId',actor_id,'organizationId',p_organization,
    'expectedRevision',p_expected->'profileRevision',
    'delivery',p_delivery,'address',next_address,'mailingAddress',next_mailing,
    'description',next_description,'communityServed',next_community,
    'contactEmail',next_email,'contactPhone',next_phone,'websiteUrl',next_url
  );

  SELECT * INTO prior FROM domain_events e WHERE e.id=p_event;
  IF FOUND THEN
    IF prior.aggregate_type='site' AND prior.aggregate_id=p_site
       AND prior.event_kind='site.profile.updated' AND prior.payload=payload THEN
      RETURN current_profile;
    END IF;
    RAISE EXCEPTION 'site setup details replay conflict' USING ERRCODE='23505';
  END IF;

  IF NOT (p_expected ?& ARRAY['siteId','organizationId','profileRevision','status'])
     OR p_expected->'siteId' IS DISTINCT FROM current_profile->'siteId'
     OR p_expected->'organizationId' IS DISTINCT FROM current_profile->'organizationId'
     OR p_expected->'profileRevision' IS DISTINCT FROM current_profile->'profileRevision'
     OR p_expected->'status' IS DISTINCT FROM current_profile->'status'
  THEN
    RAISE EXCEPTION 'site profile revision conflict' USING ERRCODE='40001';
  END IF;

  IF site_row.status NOT IN ('draft','active') THEN
    RAISE EXCEPTION 'site profile is not editable in its current lifecycle state' USING ERRCODE='23514';
  END IF;
  IF next_kind='virtual' AND EXISTS (
    SELECT 1 FROM spaces sp
    WHERE sp.site_id=p_site AND sp.kind<>'virtual' AND sp.status<>'retired'
  ) THEN
    RAISE EXCEPTION 'retire the site''s in-person spaces before it moves online' USING ERRCODE='23514';
  END IF;

  SELECT * INTO prior_details FROM site_setup_details d WHERE d.site_id=p_site;
  UPDATE sites s SET kind=next_kind,address=next_address WHERE s.id=p_site;
  INSERT INTO site_setup_details AS d(site_id,updated_at,description,community_served,
    contact_email,contact_phone,website_url,mailing_address,online_delivery)
  VALUES (p_site,clock_timestamp(),next_description,next_community,next_email,next_phone,
    next_url,next_mailing,next_online)
  ON CONFLICT (site_id) DO UPDATE SET
    updated_at=EXCLUDED.updated_at,description=EXCLUDED.description,
    community_served=EXCLUDED.community_served,contact_email=EXCLUDED.contact_email,
    contact_phone=EXCLUDED.contact_phone,website_url=EXCLUDED.website_url,
    mailing_address=EXCLUDED.mailing_address,online_delivery=EXCLUDED.online_delivery;

  INSERT INTO domain_events(id,scope_id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    SELECT p_event,er.id,'site.profile.updated','site',p_site,clock_timestamp(),payload
    FROM entity_refs er WHERE er.site_id=p_site AND er.kind='site';
  INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
    SELECT gen_random_uuid(),actor_id,er.id,'site.setup_details.updated','site',p_site,clock_timestamp(),
      jsonb_build_object('organizationId',p_organization,'commandId',p_event,
        'priorDelivery',becomuna_auth.site_delivery(site_row.kind,prior_details.online_delivery),
        'priorAddress',site_row.address,'priorMailingAddress',prior_details.mailing_address,
        'priorDescription',prior_details.description,'priorCommunityServed',prior_details.community_served,
        'priorContactEmail',prior_details.contact_email,'priorContactPhone',prior_details.contact_phone,
        'priorWebsiteUrl',prior_details.website_url)
        || (payload - 'actorId' - 'organizationId' - 'expectedRevision'),p_session
    FROM entity_refs er WHERE er.site_id=p_site AND er.kind='site';

  RETURN becomuna_auth.get_site_profile_settings(p_organization,p_site);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.update_site_setup_details(uuid,text,uuid,uuid,uuid,jsonb,text,jsonb,jsonb,text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.update_site_setup_details(uuid,text,uuid,uuid,uuid,jsonb,text,jsonb,jsonb,text,text,text,text,text) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 3. The site facts behind the assistant's briefs, with the delivery.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.launch_site_facts(
  p_organization uuid, p_operation uuid, p_site uuid, p_launch uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE facts jsonb;
BEGIN
  PERFORM becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  SELECT jsonb_build_object(
    'name',s.name,'kind',s.kind,
    'delivery',becomuna_auth.site_delivery(s.kind,d.online_delivery),
    'address',s.address,'mailingAddress',d.mailing_address,
    'description',d.description,'communityServed',d.community_served,
    'contactEmail',d.contact_email,'contactPhone',d.contact_phone,
    'websiteUrl',d.website_url
  ) INTO facts
  FROM sites s LEFT JOIN site_setup_details d ON d.site_id=s.id
  WHERE s.id=p_site;
  RETURN facts;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Saving the assistant's accepted facts, as in 0151. "both" is hybrid, and
--    a move online keeps the site's address.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.launch_sync_site_facts(
  p_session uuid, p_actor uuid, p_target uuid, p_stream launch_workstreams,
  p_revision launch_brief_revisions
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  site_row sites%ROWTYPE;
  prior_details site_setup_details%ROWTYPE;
  fields jsonb := p_revision.content->'fields';
  touched text[];
  next_name text; next_delivery text; prior_delivery text;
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

  next_name := site_row.name;
  prior_delivery := becomuna_auth.site_delivery(site_row.kind,prior_details.online_delivery);
  next_delivery := prior_delivery;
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
      WHEN 'physical' THEN 'in_person' WHEN 'both' THEN 'hybrid'
      WHEN 'digital' THEN 'online' END;
    IF known IS NOT NULL AND known IS DISTINCT FROM next_delivery
       AND NOT (known='online' AND EXISTS (
         SELECT 1 FROM spaces sp
         WHERE sp.site_id=site_row.id AND sp.kind<>'virtual' AND sp.status<>'retired'))
    THEN
      next_delivery := known; saved_paths := array_append(saved_paths, 'delivery.mode'::text);
    END IF;
  END IF;

  IF cardinality(saved_paths)=0 THEN RETURN; END IF;

  UPDATE sites s SET name=next_name,
    kind=CASE WHEN next_delivery='online' THEN 'virtual' ELSE 'physical' END
  WHERE s.id=site_row.id;
  IF p_stream.key='site_identity' THEN
    INSERT INTO site_setup_details AS d(site_id,updated_at,description,community_served,contact_email,contact_phone,website_url)
    VALUES (site_row.id,clock_timestamp(),next_description,next_community,next_email,next_phone,prior_details.website_url)
    ON CONFLICT (site_id) DO UPDATE SET
      updated_at=EXCLUDED.updated_at,description=EXCLUDED.description,
      community_served=EXCLUDED.community_served,contact_email=EXCLUDED.contact_email,
      contact_phone=EXCLUDED.contact_phone;
  ELSIF next_delivery IS DISTINCT FROM prior_delivery THEN
    INSERT INTO site_setup_details AS d(site_id,updated_at,online_delivery)
    VALUES (site_row.id,clock_timestamp(),next_delivery='hybrid')
    ON CONFLICT (site_id) DO UPDATE SET
      updated_at=EXCLUDED.updated_at,online_delivery=EXCLUDED.online_delivery;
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
        'priorName',site_row.name,'priorKind',site_row.kind,'priorDelivery',prior_delivery,
        'priorDescription',prior_details.description,'priorCommunityServed',prior_details.community_served,
        'priorContactEmail',prior_details.contact_email,'priorContactPhone',prior_details.contact_phone),
      p_session
    FROM entity_refs er WHERE er.site_id=site_row.id AND er.kind='site';
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.launch_sync_site_facts(uuid,uuid,uuid,launch_workstreams,launch_brief_revisions) FROM PUBLIC, becomuna_app;

-- ---------------------------------------------------------------------------
-- 5. Rooms need a place: a new in-person space needs an in-person or hybrid
--    site with a physical address. As in 0004 otherwise.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.establish_space(
  p_session uuid,
  p_digest text,
  p_space uuid,
  p_organization uuid,
  p_site uuid,
  p_name text,
  p_kind text,
  p_capacity integer
) RETURNS TABLE (
  id uuid,
  site_id uuid,
  name text,
  kind text,
  status text,
  capacity integer
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing spaces%ROWTYPE;
  cleaned_name text;
  owner uuid;
  site_kind text;
  site_address jsonb;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  cleaned_name := btrim(p_name);
  SELECT sites.owner_id, sites.kind, sites.address INTO owner, site_kind, site_address
  FROM sites WHERE sites.id = p_site;
  IF owner IS DISTINCT FROM p_organization OR p_space IS NULL OR cleaned_name IS NULL OR cleaned_name = ''
     OR p_kind NOT IN ('classroom', 'hall', 'lab', 'office', 'outdoor', 'virtual', 'other')
     OR (p_capacity IS NOT NULL AND p_capacity < 0) THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM spaces WHERE spaces.id = p_space;
  IF FOUND THEN
    IF existing.site_id IS DISTINCT FROM p_site OR existing.name IS DISTINCT FROM cleaned_name
       OR existing.kind IS DISTINCT FROM p_kind OR existing.capacity IS DISTINCT FROM p_capacity THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    id := existing.id;
    site_id := existing.site_id;
    name := existing.name;
    kind := existing.kind;
    status := existing.status;
    capacity := existing.capacity;
    RETURN NEXT;
    RETURN;
  END IF;
  IF p_kind <> 'virtual' AND (site_kind <> 'physical' OR site_address IS NULL) THEN
    RAISE EXCEPTION 'an in-person room needs an in-person or hybrid site with a physical address'
      USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO spaces (id, site_id, name, capacity, kind, status)
  VALUES (p_space, p_site, cleaned_name, p_capacity, p_kind, 'active');
  id := p_space;
  site_id := p_site;
  name := cleaned_name;
  kind := p_kind;
  status := 'active';
  capacity := p_capacity;
  RETURN NEXT;
END $$;
