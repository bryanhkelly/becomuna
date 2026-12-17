-- Standard site administration, independent of Launch Studio.
-- Uses canonical sites and event evidence; no new settings table.
CREATE FUNCTION becomuna_auth.get_site_profile_settings(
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
    'profileRevision',(
      SELECT e.id FROM domain_events e
      WHERE e.aggregate_type='site' AND e.aggregate_id=s.id
        AND e.event_kind='site.profile.updated'
      ORDER BY e.occurred_at DESC,e.id DESC LIMIT 1
    )
  ) INTO profile
  FROM sites s JOIN organizations o ON o.id=s.owner_id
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

CREATE FUNCTION becomuna_auth.update_site_profile_settings(
  p_session uuid, p_digest text, p_organization uuid, p_site uuid,
  p_event uuid, p_expected jsonb, p_name text, p_timezone text
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  site_row sites%ROWTYPE;
  prior domain_events%ROWTYPE;
  current_profile jsonb;
  payload jsonb;
  next_name text := btrim(p_name);
BEGIN
  -- Check authority before acquiring the site row lock; the readback also
  -- rechecks authority after locking. A site grant is not a tenant-wide grant.
  PERFORM becomuna_auth.get_site_profile_settings(p_organization,p_site);
  IF p_event IS NULL OR p_expected IS NULL
     OR jsonb_typeof(p_expected)<>'object'
     OR next_name IS NULL OR length(next_name) NOT BETWEEN 1 AND 200
     OR p_timezone IS NULL OR length(p_timezone)>128
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name=p_timezone)
  THEN
    RAISE EXCEPTION 'invalid site profile settings' USING ERRCODE='23514';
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
    'expectedName',p_expected->'name',
    'expectedTimezone',p_expected->'timezone',
    'expectedStatus',p_expected->'status',
    'name',next_name,'timezone',p_timezone
  );

  SELECT * INTO prior FROM domain_events e WHERE e.id=p_event;
  IF FOUND THEN
    IF prior.aggregate_type='site' AND prior.aggregate_id=p_site
       AND prior.event_kind='site.profile.updated' AND prior.payload=payload THEN
      RETURN current_profile;
    END IF;
    RAISE EXCEPTION 'site profile replay conflict' USING ERRCODE='23505';
  END IF;

  IF NOT (p_expected ?& ARRAY['siteId','organizationId','profileRevision','name','timezone','status'])
     OR p_expected->'siteId' IS DISTINCT FROM current_profile->'siteId'
     OR p_expected->'organizationId' IS DISTINCT FROM current_profile->'organizationId'
     OR p_expected->'profileRevision' IS DISTINCT FROM current_profile->'profileRevision'
     OR p_expected->'name' IS DISTINCT FROM current_profile->'name'
     OR p_expected->'timezone' IS DISTINCT FROM current_profile->'timezone'
     OR p_expected->'status' IS DISTINCT FROM current_profile->'status'
  THEN
    RAISE EXCEPTION 'site profile revision conflict' USING ERRCODE='40001';
  END IF;

  IF site_row.status NOT IN ('draft','active') THEN
    RAISE EXCEPTION 'site profile is not editable in its current lifecycle state' USING ERRCODE='23514';
  END IF;

  UPDATE sites s SET name=next_name,timezone=p_timezone WHERE s.id=p_site;
  INSERT INTO domain_events(id,scope_id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    SELECT p_event,er.id,'site.profile.updated','site',p_site,clock_timestamp(),payload
    FROM entity_refs er WHERE er.site_id=p_site AND er.kind='site';
  INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
    SELECT gen_random_uuid(),actor_id,er.id,'site.profile.updated','site',p_site,clock_timestamp(),
      jsonb_build_object('organizationId',p_organization,'commandId',p_event,
        'priorName',site_row.name,'priorTimezone',site_row.timezone,
        'name',next_name,'timezone',p_timezone),p_session
    FROM entity_refs er WHERE er.site_id=p_site AND er.kind='site';

  RETURN becomuna_auth.get_site_profile_settings(p_organization,p_site);
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.get_site_profile_settings(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.update_site_profile_settings(uuid,text,uuid,uuid,uuid,jsonb,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.get_site_profile_settings(uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.update_site_profile_settings(uuid,text,uuid,uuid,uuid,jsonb,text,text) TO becomuna_app;

-- Self-service role discovery precedes workspace selection.
-- No directory or management permission is conferred by a pending assignment.
CREATE FUNCTION becomuna_auth.list_my_pending_role_assignments(
  p_session uuid, p_digest text, p_limit integer, p_after uuid
) RETURNS TABLE(
  assignment_id uuid, role_code text, role_name text,
  organization_id uuid, organization_name text,
  scope_kind text, scope_id uuid
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session,p_digest);
BEGIN
  RETURN QUERY
    SELECT ra.id,r.code,r.name,o.id,o.name,er.kind,
      COALESCE(er.organization_id,er.operation_id,er.site_id,er.network_id,er.class_id)
    FROM role_assignments ra
    JOIN roles r ON r.id=ra.role_id
    JOIN entity_refs er ON er.id=ra.scope_id
    JOIN organizations o ON o.id=becomuna_auth.organization_of_ref(er.id)
    WHERE ra.person_id=actor_id
      AND ra.valid_from='infinity'::timestamptz
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to>now())
      AND o.status='active'
      AND er.kind IN ('organization','operation','site','network','class')
      AND (p_after IS NULL OR ra.id>p_after)
    ORDER BY ra.id
    LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.list_my_pending_role_assignments(uuid,text,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_my_pending_role_assignments(uuid,text,integer,uuid) TO becomuna_app;
