-- Organization contact email and default time zone for the approved organization settings page.
-- Existing databases gain the columns here. Fresh schema already declares them from the logical model.
-- A site time zone remains on that site and is the site's own setting.

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS contact_email text,
  ADD COLUMN IF NOT EXISTS settings_timezone text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.organizations'::regclass
      AND conname = 'organizations_contact_email_format'
  ) THEN
    ALTER TABLE public.organizations
      ADD CONSTRAINT organizations_contact_email_format
      CHECK (contact_email IS NULL OR (contact_email = lower(contact_email) AND contact_email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.organizations'::regclass
      AND conname = 'organizations_settings_timezone_allowed'
  ) THEN
    ALTER TABLE public.organizations
      ADD CONSTRAINT organizations_settings_timezone_allowed
      CHECK (settings_timezone IS NULL OR settings_timezone IN ('America/Los_Angeles', 'America/Chicago', 'America/New_York'));
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.get_organization_settings(p_organization uuid)
RETURNS TABLE (
  contact_email text,
  settings_timezone text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_manager(p_organization);
  RETURN QUERY
  SELECT org.contact_email, org.settings_timezone
  FROM organizations org
  WHERE org.id = p_organization;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.update_organization_settings(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_event uuid,
  p_email text,
  p_timezone text
) RETURNS TABLE (
  contact_email text,
  settings_timezone text
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  prior domain_events%ROWTYPE;
  clean_email text := lower(btrim(p_email));
  payload jsonb;
BEGIN
  PERFORM becomuna_auth.require_manager(p_organization);
  IF p_event IS NULL
     OR clean_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
     OR p_timezone NOT IN (
       'America/Los_Angeles',
       'America/Chicago',
       'America/New_York'
     )
  THEN
    RAISE EXCEPTION 'invalid organization settings' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM organizations WHERE id = p_organization) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  payload := jsonb_build_object(
    'actorId', actor_id,
    'organizationId', p_organization,
    'email', clean_email,
    'timezone', p_timezone
  );
  SELECT * INTO prior FROM domain_events WHERE id = p_event;
  IF prior.id IS NOT NULL THEN
    IF prior.event_kind = 'organization_settings_updated'
       AND prior.aggregate_type = 'organization'
       AND prior.aggregate_id = p_organization
       AND prior.payload = payload
    THEN
      RETURN QUERY
      SELECT org.contact_email, org.settings_timezone
      FROM organizations org
      WHERE org.id = p_organization;
      RETURN;
    END IF;
    RAISE EXCEPTION 'organization settings replay conflict' USING ERRCODE = '23505';
  END IF;
  UPDATE organizations
  SET contact_email = clean_email,
      settings_timezone = p_timezone
  WHERE id = p_organization;
  INSERT INTO domain_events(
    id, event_kind, aggregate_type, aggregate_id, occurred_at, payload
  )
  VALUES (
    p_event,
    'organization_settings_updated',
    'organization',
    p_organization,
    clock_timestamp(),
    payload
  );
  RETURN QUERY
  SELECT org.contact_email, org.settings_timezone
  FROM organizations org
  WHERE org.id = p_organization;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.get_organization_settings(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.update_organization_settings(uuid, text, uuid, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.get_organization_settings(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.update_organization_settings(uuid, text, uuid, uuid, text, text) TO becomuna_app;
