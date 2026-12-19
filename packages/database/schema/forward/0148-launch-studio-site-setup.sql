-- Site setup details shared by Launch Studio and site settings.
--
-- Launch Studio's form sections and site settings save the same site facts
-- through the same command, so neither keeps a second copy the other can edit.
-- This adds the public description and contact details a site sets up, makes
-- the site's address editable and lets a site change between in person and
-- online. Every change advances the site profile revision, which the existing
-- name and time zone command also checks.
--
-- Saving details publishes nothing, opens no enrollment and changes no
-- website: the public website is versioned and published separately.

CREATE TABLE public.site_setup_details (
  site_id uuid PRIMARY KEY REFERENCES public.sites(id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  description text,
  community_served text,
  contact_email text,
  contact_phone text,
  website_url text,
  CONSTRAINT site_setup_details_description_check CHECK (description IS NULL OR (description = btrim(description) AND length(description) BETWEEN 1 AND 2000)),
  CONSTRAINT site_setup_details_community_served_check CHECK (community_served IS NULL OR (community_served = btrim(community_served) AND length(community_served) BETWEEN 1 AND 500)),
  CONSTRAINT site_setup_details_contact_email_check CHECK (contact_email IS NULL OR (contact_email = lower(btrim(contact_email)) AND length(contact_email) BETWEEN 3 AND 254 AND contact_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  CONSTRAINT site_setup_details_contact_phone_check CHECK (contact_phone IS NULL OR (contact_phone = btrim(contact_phone) AND length(contact_phone) BETWEEN 3 AND 40 AND contact_phone ~ '^[0-9+() .-]+$')),
  CONSTRAINT site_setup_details_website_url_check CHECK (website_url IS NULL OR (length(website_url) BETWEEN 9 AND 500 AND website_url ~ '^https://[^[:space:]@/]+[^[:space:]]*$'))
);
REVOKE ALL ON public.site_setup_details FROM PUBLIC, becomuna_app;

-- A site address is an object with line1, city and a two-letter country,
-- and optionally line2, region and postalCode, all text. Nothing else.
CREATE FUNCTION becomuna_auth.site_address_valid(p_address jsonb)
RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=public,pg_temp AS $$
  SELECT p_address IS NULL OR (
    jsonb_typeof(p_address)='object'
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_each(p_address) e
      WHERE e.key NOT IN ('line1','line2','city','region','postalCode','country')
        OR jsonb_typeof(e.value)<>'string'
        OR e.value#>>'{}'<>btrim(e.value#>>'{}')
        OR length(e.value#>>'{}') NOT BETWEEN 1 AND 200
    )
    AND p_address ?& ARRAY['line1','city','country']
    AND p_address->>'country' ~ '^[A-Z]{2}$'
  )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.site_address_valid(jsonb) FROM PUBLIC;

-- The site profile, as before, with the setup details. Revision, authority
-- and the existing keys are unchanged.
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

-- Saves the setup details of a draft or active site: in person or online, the
-- address and the public description and contact. Values are replaced as a
-- whole; null clears one. The caller states the profile it read, so a change
-- made meanwhile in Launch Studio or site settings is never overwritten.
-- A site with active in-person spaces stays in person until they are retired.
CREATE FUNCTION becomuna_auth.update_site_setup_details(
  p_session uuid, p_digest text, p_organization uuid, p_site uuid,
  p_event uuid, p_expected jsonb, p_kind text, p_address jsonb,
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
  next_description text := NULLIF(btrim(p_description),'');
  next_community text := NULLIF(btrim(p_community_served),'');
  next_email text := NULLIF(lower(btrim(p_contact_email)),'');
  next_phone text := NULLIF(btrim(p_contact_phone),'');
  next_url text := NULLIF(btrim(p_website_url),'');
  next_address jsonb := CASE WHEN p_address='{}'::jsonb THEN NULL ELSE p_address END;
BEGIN
  -- Check authority before acquiring the site row lock; the readback also
  -- rechecks authority after locking.
  PERFORM becomuna_auth.get_site_profile_settings(p_organization,p_site);
  IF p_event IS NULL OR p_expected IS NULL OR jsonb_typeof(p_expected)<>'object'
     OR p_kind IS NULL OR p_kind NOT IN ('physical','virtual')
     OR NOT becomuna_auth.site_address_valid(next_address)
  THEN
    RAISE EXCEPTION 'invalid site setup details' USING ERRCODE='23514';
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
    'kind',p_kind,'address',next_address,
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
  IF p_kind='virtual' AND site_row.kind='physical' AND EXISTS (
    SELECT 1 FROM spaces sp
    WHERE sp.site_id=p_site AND sp.kind<>'virtual' AND sp.status<>'retired'
  ) THEN
    RAISE EXCEPTION 'retire the site''s in-person spaces before it moves online' USING ERRCODE='23514';
  END IF;

  SELECT * INTO prior_details FROM site_setup_details d WHERE d.site_id=p_site;
  UPDATE sites s SET kind=p_kind,address=next_address WHERE s.id=p_site;
  INSERT INTO site_setup_details AS d(site_id,updated_at,description,community_served,contact_email,contact_phone,website_url)
  VALUES (p_site,clock_timestamp(),next_description,next_community,next_email,next_phone,next_url)
  ON CONFLICT (site_id) DO UPDATE SET
    updated_at=EXCLUDED.updated_at,description=EXCLUDED.description,
    community_served=EXCLUDED.community_served,contact_email=EXCLUDED.contact_email,
    contact_phone=EXCLUDED.contact_phone,website_url=EXCLUDED.website_url;

  INSERT INTO domain_events(id,scope_id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    SELECT p_event,er.id,'site.profile.updated','site',p_site,clock_timestamp(),payload
    FROM entity_refs er WHERE er.site_id=p_site AND er.kind='site';
  INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
    SELECT gen_random_uuid(),actor_id,er.id,'site.setup_details.updated','site',p_site,clock_timestamp(),
      jsonb_build_object('organizationId',p_organization,'commandId',p_event,
        'priorKind',site_row.kind,'priorAddress',site_row.address,
        'priorDescription',prior_details.description,'priorCommunityServed',prior_details.community_served,
        'priorContactEmail',prior_details.contact_email,'priorContactPhone',prior_details.contact_phone,
        'priorWebsiteUrl',prior_details.website_url)
        || (payload - 'actorId' - 'organizationId' - 'expectedRevision'),p_session
    FROM entity_refs er WHERE er.site_id=p_site AND er.kind='site';

  RETURN becomuna_auth.get_site_profile_settings(p_organization,p_site);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.update_site_setup_details(uuid,text,uuid,uuid,uuid,jsonb,text,jsonb,text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.update_site_setup_details(uuid,text,uuid,uuid,uuid,jsonb,text,jsonb,text,text,text,text,text) TO becomuna_app;
