-- 0133-site-device-administration (WS-CLASSROOM-CONNECT).
-- Site device administration for Classroom Connect: who may manage a site's
-- registered classroom devices, the device list, suspension and retirement,
-- site device policy revisions, and device key proof when a registered
-- device pairs with a run. Device keys are never stored, only their SHA-256.

-- Organization administrators manage devices across the organization; site
-- leaders manage the devices of the sites they lead.
INSERT INTO public.permissions(id,code)
VALUES (md5('ws-classroom-connect-permission:manage_devices')::uuid,'manage_devices')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permissions(id,role_id,permission_id)
SELECT md5('ws-classroom-connect-role-permission:'||role.code||':manage_devices')::uuid,role.id,permission.id
FROM public.roles role
JOIN public.permissions permission ON permission.code='manage_devices'
WHERE role.code IN ('organization_administrator','site_leader')
  AND NOT EXISTS(SELECT 1 FROM public.role_permissions rp WHERE rp.role_id=role.id AND rp.permission_id=permission.id);

-- The acting device manager for one active site of the selected operation.
CREATE FUNCTION becomuna_auth.require_site_device_manager(
  p_session uuid,p_digest text,p_site uuid,p_operation uuid,p_organization uuid
) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_site_owner uuid;
BEGIN
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  SELECT s.owner_id INTO v_site_owner
    FROM public.sites s
    JOIN public.operation_sites os ON os.site_id=s.id
    JOIN public.operations o ON o.id=os.operation_id
    WHERE s.id=p_site AND o.id=p_operation AND o.operator_id=p_organization AND o.status='active'
      AND s.status='active' AND os.valid_from<=now() AND (os.valid_to IS NULL OR os.valid_to>now());
  IF NOT FOUND OR NOT (
    becomuna_auth.actor_covers(becomuna_auth.resolve_scope_ref(v_site_owner,'site',p_site),'manage_devices')
    OR becomuna_auth.actor_covers(becomuna_auth.resolve_scope_ref(p_organization,'operation',p_operation),'manage_devices')
    OR becomuna_auth.actor_has_organization_permission(p_organization,'manage_devices')
    OR becomuna_auth.has_role_permission(p_operation,NULL,NULL,'manage_devices')
  ) THEN
    RAISE EXCEPTION 'device administration not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN v_actor;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_site_device_manager(uuid,text,uuid,uuid,uuid) FROM PUBLIC,becomuna_app;

-- Registration keeps its contract; site leaders may now register too, and
-- each registration is audited.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_register_device(
 p_session uuid,p_digest text,p_device uuid,p_site uuid,p_operation uuid,
 p_organization uuid,p_device_digest text,p_label text,p_category text,p_managed boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE prior site_device_registrations%ROWTYPE; v_actor uuid;
BEGIN
 v_actor:=becomuna_auth.require_site_device_manager(p_session,p_digest,p_site,p_operation,p_organization);
 IF p_device_digest IS NULL OR p_device_digest !~ '^[0-9a-f]{64}$' OR p_label IS NULL OR btrim(p_label)=''
  OR p_category IS NULL OR btrim(p_category)='' OR p_managed IS NULL THEN
  RAISE EXCEPTION 'device registration not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO prior FROM site_device_registrations WHERE id=p_device;
 IF prior.id IS NOT NULL THEN
  IF prior.site_id=p_site AND prior.device_key_digest=p_device_digest AND prior.label=p_label
    AND prior.category=p_category AND prior.managed=p_managed AND prior.state='active' THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'device registration replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO site_device_registrations(
  id,site_id,device_key_digest,label,category,managed,state,registered_at
 ) VALUES(p_device,p_site,p_device_digest,p_label,p_category,p_managed,'active',clock_timestamp());
 INSERT INTO audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
  VALUES(gen_random_uuid(),v_actor,p_session,'device.registered','site_device',p_device,clock_timestamp(),
   jsonb_build_object('siteId',p_site,'category',p_category,'managed',p_managed));
 RETURN p_device;
END $$;

CREATE FUNCTION becomuna_auth.list_site_devices(
  p_session uuid,p_digest text,p_site uuid,p_operation uuid,p_organization uuid
) RETURNS TABLE(device_id uuid,label text,category text,managed boolean,state text,
  registered_at timestamptz,last_seen_at timestamptz,open_connections integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_site_device_manager(p_session,p_digest,p_site,p_operation,p_organization);
  RETURN QUERY
    SELECT d.id,d.label,d.category,d.managed,d.state,d.registered_at,d.last_seen_at,
      (SELECT count(*)::integer FROM public.session_device_connections c
        WHERE c.registered_device_id=d.id AND c.disconnected_at IS NULL)
    FROM public.site_device_registrations d
    WHERE d.site_id=p_site
    ORDER BY (d.state='retired'),lower(d.label),d.id
    LIMIT 500;
END $$;

-- Suspension pauses a device; retirement is final. Either ends the device's
-- open run connections so it stops receiving classroom content at once.
CREATE FUNCTION becomuna_auth.set_site_device_state(
  p_session uuid,p_digest text,p_device uuid,p_site uuid,p_operation uuid,
  p_organization uuid,p_state text
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_device public.site_device_registrations%ROWTYPE; v_now timestamptz:=clock_timestamp();
  v_closed integer;
BEGIN
  v_actor:=becomuna_auth.require_site_device_manager(p_session,p_digest,p_site,p_operation,p_organization);
  SELECT * INTO v_device FROM public.site_device_registrations WHERE id=p_device AND site_id=p_site FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'device administration not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_state IS NULL OR p_state NOT IN ('active','suspended','retired') THEN
    RAISE EXCEPTION 'device state is not valid' USING ERRCODE='check_violation';
  END IF;
  IF v_device.state=p_state THEN RETURN p_state; END IF;
  IF v_device.state='retired' THEN
    RAISE EXCEPTION 'a retired device cannot change state' USING ERRCODE='check_violation';
  END IF;
  UPDATE public.site_device_registrations SET state=p_state WHERE id=p_device;
  v_closed:=0;
  IF p_state IN ('suspended','retired') THEN
    UPDATE public.session_device_connections SET disconnected_at=v_now
      WHERE registered_device_id=p_device AND disconnected_at IS NULL;
    GET DIAGNOSTICS v_closed=ROW_COUNT;
  END IF;
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_actor,p_session,'device.state.changed','site_device',p_device,v_now,
      jsonb_build_object('siteId',p_site,'from',v_device.state,'to',p_state,'disconnected',v_closed));
  RETURN p_state;
END $$;

CREATE FUNCTION becomuna_auth.read_site_device_policy(
  p_session uuid,p_digest text,p_site uuid,p_operation uuid,p_organization uuid
) RETURNS TABLE(policy_id uuid,revision integer,shared_device_required boolean,
  managed_assessments_required boolean,idle_timeout_minutes integer,allowed_categories jsonb,
  approved_by uuid,valid_from timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_site_device_manager(p_session,p_digest,p_site,p_operation,p_organization);
  RETURN QUERY
    SELECT p.id,p.revision,p.shared_device_required,p.managed_assessments_required,
      p.idle_timeout_minutes,p.allowed_categories,p.approved_by,p.valid_from
    FROM public.site_device_policies p
    WHERE p.site_id=p_site AND p.valid_from<=clock_timestamp()
      AND (p.valid_to IS NULL OR p.valid_to>clock_timestamp())
    ORDER BY p.revision DESC LIMIT 1;
END $$;

-- A new revision replaces the current policy from now on. Existing run
-- connections keep the revision they paired under; new pairings use this one.
CREATE FUNCTION becomuna_auth.set_site_device_policy(
  p_session uuid,p_digest text,p_policy uuid,p_site uuid,p_operation uuid,p_organization uuid,
  p_expected_revision integer,p_shared_device_required boolean,p_managed_assessments_required boolean,
  p_idle_timeout_minutes integer,p_allowed_categories jsonb
) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_current public.site_device_policies%ROWTYPE; v_prior public.site_device_policies%ROWTYPE;
  v_now timestamptz:=clock_timestamp(); v_revision integer;
BEGIN
  v_actor:=becomuna_auth.require_site_device_manager(p_session,p_digest,p_site,p_operation,p_organization);
  IF p_policy IS NULL OR p_shared_device_required IS NULL OR p_managed_assessments_required IS NULL
    OR p_idle_timeout_minutes IS NULL OR p_idle_timeout_minutes NOT BETWEEN 1 AND 1440
    OR p_allowed_categories IS NULL OR jsonb_typeof(p_allowed_categories)<>'array'
    OR jsonb_array_length(p_allowed_categories) NOT BETWEEN 1 AND 20
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_allowed_categories) c
      WHERE jsonb_typeof(c)<>'string' OR btrim(c #>> '{}')='' OR length(c #>> '{}')>100)
    OR (SELECT count(DISTINCT c #>> '{}') FROM jsonb_array_elements(p_allowed_categories) c)
      <>jsonb_array_length(p_allowed_categories) THEN
    RAISE EXCEPTION 'device policy is not valid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO v_prior FROM public.site_device_policies WHERE id=p_policy;
  IF FOUND THEN
    IF v_prior.site_id=p_site AND v_prior.shared_device_required=p_shared_device_required
      AND v_prior.managed_assessments_required=p_managed_assessments_required
      AND v_prior.idle_timeout_minutes=p_idle_timeout_minutes
      AND v_prior.allowed_categories=p_allowed_categories THEN
      RETURN v_prior.revision;
    END IF;
    RAISE EXCEPTION 'device policy replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  PERFORM 1 FROM public.sites WHERE id=p_site FOR UPDATE;
  SELECT * INTO v_current FROM public.site_device_policies
    WHERE site_id=p_site AND valid_from<=v_now AND (valid_to IS NULL OR valid_to>v_now)
    ORDER BY revision DESC LIMIT 1;
  IF COALESCE(v_current.revision,0) IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'device policy changed' USING ERRCODE='serialization_failure';
  END IF;
  -- A future-dated revision (not authored here) would overlap; refuse.
  IF EXISTS(SELECT 1 FROM public.site_device_policies WHERE site_id=p_site AND valid_from>v_now) THEN
    RAISE EXCEPTION 'device policy changed' USING ERRCODE='serialization_failure';
  END IF;
  IF v_current.id IS NOT NULL THEN
    UPDATE public.site_device_policies SET valid_to=v_now WHERE id=v_current.id;
  END IF;
  SELECT COALESCE(max(revision),0)+1 INTO v_revision FROM public.site_device_policies WHERE site_id=p_site;
  INSERT INTO public.site_device_policies(id,site_id,revision,shared_device_required,managed_assessments_required,
    idle_timeout_minutes,allowed_categories,approved_by,valid_from)
  VALUES(p_policy,p_site,v_revision,p_shared_device_required,p_managed_assessments_required,
    p_idle_timeout_minutes,p_allowed_categories,v_actor,v_now);
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_actor,p_session,'device.policy.revised','site_device_policy',p_policy,v_now,
      jsonb_build_object('siteId',p_site,'revision',v_revision));
  RETURN v_revision;
END $$;

-- A registered device proves its key when it pairs; knowing its id is not
-- enough. Eligibility, site and policy rules are those of instruction_pair_device.
CREATE FUNCTION becomuna_auth.instruction_pair_registered_device(
  p_session uuid,p_digest text,p_run uuid,p_participant uuid,p_connection uuid,
  p_client uuid,p_device uuid,p_pairing_digest text,p_device_digest text
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF p_device_digest IS NULL OR NOT EXISTS(
    SELECT 1 FROM public.site_device_registrations d
    WHERE d.id=p_device AND d.device_key_digest=p_device_digest
  ) THEN
    RAISE EXCEPTION 'device pairing not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN becomuna_auth.instruction_pair_device(p_session,p_digest,p_run,p_participant,
    p_connection,p_client,p_device,p_pairing_digest);
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.list_site_devices(uuid,text,uuid,uuid,uuid),
  becomuna_auth.set_site_device_state(uuid,text,uuid,uuid,uuid,uuid,text),
  becomuna_auth.read_site_device_policy(uuid,text,uuid,uuid,uuid),
  becomuna_auth.set_site_device_policy(uuid,text,uuid,uuid,uuid,uuid,integer,boolean,boolean,integer,jsonb),
  becomuna_auth.instruction_pair_registered_device(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_site_devices(uuid,text,uuid,uuid,uuid),
  becomuna_auth.set_site_device_state(uuid,text,uuid,uuid,uuid,uuid,text),
  becomuna_auth.read_site_device_policy(uuid,text,uuid,uuid,uuid),
  becomuna_auth.set_site_device_policy(uuid,text,uuid,uuid,uuid,uuid,integer,boolean,boolean,integer,jsonb),
  becomuna_auth.instruction_pair_registered_device(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text) TO becomuna_app;
