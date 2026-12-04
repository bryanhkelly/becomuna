-- Canonical external resources and virtual meeting associations.
-- Access envelopes are opaque and never returned through metadata commands.
CREATE TABLE IF NOT EXISTS "provider_connections" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "provider" text NOT NULL,
  "account_key" text NOT NULL,
  "credential_reference" text NOT NULL,
  "state" text NOT NULL,
  "scopes" jsonb NOT NULL,
  "authorized_by" uuid NOT NULL,
  "authorized_at" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  CONSTRAINT "provider_connections_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "provider_connections_owner_id_provider_account_key_key" UNIQUE ("owner_id", "provider", "account_key"),
  CONSTRAINT "provider_connections_id_owner_id_provider_key" UNIQUE ("id", "owner_id", "provider"),
  CONSTRAINT "provider_connections_provider_check" CHECK (provider IN ('zoom','teams','google_meet','youtube','vimeo','loom','google_drive','microsoft_files','native')),
  CONSTRAINT "provider_connections_account_check" CHECK (length(account_key) BETWEEN 1 AND 250),
  CONSTRAINT "provider_connections_credential_check" CHECK (length(credential_reference) BETWEEN 1 AND 250),
  CONSTRAINT "provider_connections_state_check" CHECK (state IN ('active','revoked')),
  CONSTRAINT "provider_connections_revocation_check" CHECK ((state='revoked') = (revoked_at IS NOT NULL)),
  CONSTRAINT "provider_connections_scopes_check" CHECK (jsonb_typeof(scopes)='array'),
  CONSTRAINT "provider_connections_revoked_order" CHECK (revoked_at IS NULL OR revoked_at >= authorized_at),
  CONSTRAINT "provider_connections_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "provider_connections_authorized_by_fkey" FOREIGN KEY ("authorized_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "provider_connections" IS 'Organization-owned provider account connection without stored credentials';

CREATE TABLE IF NOT EXISTS "external_resources" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "provider" text NOT NULL,
  "resource_kind" text NOT NULL,
  "external_key" text NOT NULL,
  "connection_id" uuid,
  "created_by" uuid NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "external_resources_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "external_resources_owner_id_provider_resource_kind_e_a7e89da800" UNIQUE ("owner_id", "provider", "resource_kind", "external_key"),
  CONSTRAINT "external_resources_id_owner_id_key" UNIQUE ("id", "owner_id"),
  CONSTRAINT "external_resources_connection_owner_provider" FOREIGN KEY ("connection_id", "owner_id", "provider") REFERENCES "provider_connections" ("id", "owner_id", "provider"),
  CONSTRAINT "external_resources_provider_check" CHECK (provider IN ('zoom','teams','google_meet','youtube','vimeo','loom','google_drive','microsoft_files','web','native')),
  CONSTRAINT "external_resources_kind_check" CHECK (resource_kind IN ('meeting','recording','video','playlist','document','file','website')),
  CONSTRAINT "external_resources_external_key_check" CHECK (length(external_key) BETWEEN 1 AND 512),
  CONSTRAINT "external_resources_state_check" CHECK (state IN ('active','retired')),
  CONSTRAINT "external_resources_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "external_resources_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "external_resources" IS 'Stable organization-owned external resource identity';

CREATE TABLE IF NOT EXISTS "external_resource_grants" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "resource_id" uuid NOT NULL,
  "grantee_id" uuid NOT NULL,
  "purpose" text NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "granted_by" uuid NOT NULL,
  "revoked_at" timestamptz,
  "revoked_by" uuid,
  CONSTRAINT "external_resource_grants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "external_resource_grants_id_resource_id_grantee_id_key" UNIQUE ("id", "resource_id", "grantee_id"),
  CONSTRAINT "external_resource_grants_purpose_check" CHECK (purpose IN ('instruction','meeting','website','distribution')),
  CONSTRAINT "external_resource_grants_interval_check" CHECK (valid_to IS NULL OR valid_to > valid_from),
  CONSTRAINT "external_resource_grants_revocation_check" CHECK ((revoked_at IS NULL) = (revoked_by IS NULL)),
  CONSTRAINT "external_resource_grants_revoked_order" CHECK (revoked_at IS NULL OR revoked_at >= valid_from),
  CONSTRAINT "external_resource_grants_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "external_resources" ("id"),
  CONSTRAINT "external_resource_grants_grantee_id_fkey" FOREIGN KEY ("grantee_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "external_resource_grants_granted_by_fkey" FOREIGN KEY ("granted_by") REFERENCES "persons" ("id"),
  CONSTRAINT "external_resource_grants_revoked_by_fkey" FOREIGN KEY ("revoked_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "external_resource_grants" IS 'Purpose-specific authorization to use an external resource across organizations';

CREATE TABLE IF NOT EXISTS "external_resource_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "resource_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "canonical_url" text NOT NULL,
  "access_envelope" text,
  "resolution_state" text NOT NULL,
  "access_kind" text NOT NULL,
  "title" text,
  "description" text,
  "duration_seconds" integer,
  "scheduled_start" timestamptz,
  "scheduled_end" timestamptz,
  "resolved_by" uuid NOT NULL,
  "resolved_at" timestamptz NOT NULL,
  CONSTRAINT "external_resource_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "external_resource_versions_resource_id_revision_key" UNIQUE ("resource_id", "revision"),
  CONSTRAINT "external_resource_versions_resource_id_id_key" UNIQUE ("resource_id", "id"),
  CONSTRAINT "external_resource_versions_revision_check" CHECK (revision > 0),
  CONSTRAINT "external_resource_versions_url_check" CHECK (length(canonical_url) BETWEEN 1 AND 4096 AND canonical_url LIKE 'https://%'),
  CONSTRAINT "external_resource_versions_envelope_check" CHECK (access_envelope IS NULL OR (length(access_envelope) BETWEEN 32 AND 12000 AND access_envelope LIKE 'v1.%')),
  CONSTRAINT "external_resource_versions_resolution_check" CHECK (resolution_state IN ('recognized','resolved','restricted','unclassified','unavailable')),
  CONSTRAINT "external_resource_versions_access_check" CHECK (access_kind IN ('unknown','public','authenticated','restricted')),
  CONSTRAINT "external_resource_versions_duration_check" CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  CONSTRAINT "external_resource_versions_schedule_check" CHECK (scheduled_end IS NULL OR (scheduled_start IS NOT NULL AND scheduled_end > scheduled_start)),
  CONSTRAINT "external_resource_versions_title_check" CHECK (title IS NULL OR length(title) <= 300),
  CONSTRAINT "external_resource_versions_description_check" CHECK (description IS NULL OR length(description) <= 4000),
  CONSTRAINT "external_resource_versions_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "external_resources" ("id"),
  CONSTRAINT "external_resource_versions_resolved_by_fkey" FOREIGN KEY ("resolved_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "external_resource_versions" IS 'Immutable resource resolution and separately protected access material';

CREATE TABLE IF NOT EXISTS "virtual_meetings" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "resource_id" uuid NOT NULL,
  "state" text NOT NULL,
  "created_by" uuid NOT NULL,
  CONSTRAINT "virtual_meetings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "virtual_meetings_resource_id_key" UNIQUE ("resource_id"),
  CONSTRAINT "virtual_meetings_id_resource_id_key" UNIQUE ("id", "resource_id"),
  CONSTRAINT "virtual_meetings_resource_owner" FOREIGN KEY ("resource_id", "owner_id") REFERENCES "external_resources" ("id", "owner_id"),
  CONSTRAINT "virtual_meetings_state_check" CHECK (state IN ('active','retired')),
  CONSTRAINT "virtual_meetings_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "virtual_meetings_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "virtual_meetings" IS 'Reusable virtual meeting identity distinct from any local calendar event';

CREATE TABLE IF NOT EXISTS "event_virtual_meetings" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "event_id" uuid NOT NULL,
  "meeting_id" uuid NOT NULL,
  "resource_id" uuid NOT NULL,
  "resource_version_id" uuid NOT NULL,
  "consumer_id" uuid NOT NULL,
  "grant_id" uuid,
  "attached_by" uuid NOT NULL,
  "attached_at" timestamptz NOT NULL,
  "detached_at" timestamptz,
  CONSTRAINT "event_virtual_meetings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "event_virtual_meetings_meeting_resource" FOREIGN KEY ("meeting_id", "resource_id") REFERENCES "virtual_meetings" ("id", "resource_id"),
  CONSTRAINT "event_virtual_meetings_version_resource" FOREIGN KEY ("resource_id", "resource_version_id") REFERENCES "external_resource_versions" ("resource_id", "id"),
  CONSTRAINT "event_virtual_meetings_grant_resource_consumer" FOREIGN KEY ("grant_id", "resource_id", "consumer_id") REFERENCES "external_resource_grants" ("id", "resource_id", "grantee_id"),
  CONSTRAINT "event_virtual_meetings_detachment_order" CHECK (detached_at IS NULL OR detached_at >= attached_at),
  CONSTRAINT "event_virtual_meetings_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "calendar_events" ("id"),
  CONSTRAINT "event_virtual_meetings_consumer_id_fkey" FOREIGN KEY ("consumer_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "event_virtual_meetings_attached_by_fkey" FOREIGN KEY ("attached_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "event_virtual_meetings" IS 'Version-pinned authorized virtual meeting association for a calendar event';

CREATE INDEX IF NOT EXISTS "ix_provider_connections_owner_id" ON "provider_connections" ("owner_id");
CREATE INDEX IF NOT EXISTS "ix_external_resources_owner_id" ON "external_resources" ("owner_id");
CREATE INDEX IF NOT EXISTS "ix_external_resources_connection_id" ON "external_resources" ("connection_id");
CREATE INDEX IF NOT EXISTS "ix_external_resource_grants_resource_id" ON "external_resource_grants" ("resource_id");
CREATE INDEX IF NOT EXISTS "ix_external_resource_grants_grantee_id" ON "external_resource_grants" ("grantee_id");
CREATE INDEX IF NOT EXISTS "ix_external_resource_versions_resolved_by" ON "external_resource_versions" ("resolved_by");
CREATE INDEX IF NOT EXISTS "ix_virtual_meetings_owner_id" ON "virtual_meetings" ("owner_id");
CREATE UNIQUE INDEX IF NOT EXISTS "event_virtual_meetings_one_current" ON "event_virtual_meetings" ("event_id") WHERE (detached_at IS NULL);
CREATE INDEX IF NOT EXISTS "ix_event_virtual_meetings_meeting_id" ON "event_virtual_meetings" ("meeting_id");
CREATE INDEX IF NOT EXISTS "ix_event_virtual_meetings_resource_version_id" ON "event_virtual_meetings" ("resource_version_id");
CREATE INDEX IF NOT EXISTS "ix_event_virtual_meetings_consumer_id" ON "event_virtual_meetings" ("consumer_id");

REVOKE ALL ON TABLE public.provider_connections, public.external_resources, public.external_resource_grants, public.external_resource_versions, public.virtual_meetings, public.event_virtual_meetings FROM PUBLIC, becomuna_app;

-- This first slice is deliberately owner-managed. Instructors and learners
-- will receive event-specific permissions through the consuming domain.
CREATE FUNCTION becomuna_auth.register_external_resource(
  p_session uuid,p_digest text,p_owner uuid,p_resource uuid,p_version uuid,p_provider text,p_kind text,
  p_key text,p_url text,p_access_envelope text,p_resolution text
) RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_existing public.external_resources%ROWTYPE;
  v_version public.external_resource_versions%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT becomuna_auth.actor_has_organization_permission(p_owner,'manage_organization') THEN
    RAISE EXCEPTION 'Resource unavailable' USING ERRCODE='42501';
  END IF;
  IF p_resolution NOT IN ('recognized','unclassified') THEN
    RAISE EXCEPTION 'Initial resolution is recognition only' USING ERRCODE='23514';
  END IF;
  PERFORM 1 FROM public.organizations WHERE id=p_owner AND status='active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Resource unavailable' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_existing FROM public.external_resources WHERE id=p_resource;
  IF FOUND THEN
    IF v_existing.owner_id IS DISTINCT FROM p_owner OR v_existing.provider IS DISTINCT FROM p_provider
      OR v_existing.resource_kind IS DISTINCT FROM p_kind OR v_existing.external_key IS DISTINCT FROM p_key
      OR v_existing.created_by IS DISTINCT FROM v_actor THEN
      RAISE EXCEPTION 'Resource replay conflict' USING ERRCODE='23505';
    END IF;
    SELECT * INTO v_version FROM public.external_resource_versions WHERE id=p_version AND resource_id=p_resource AND revision=1;
    IF NOT FOUND OR v_version.canonical_url IS DISTINCT FROM p_url
      OR v_version.access_envelope IS DISTINCT FROM p_access_envelope
      OR v_version.resolution_state IS DISTINCT FROM p_resolution THEN
      RAISE EXCEPTION 'Resource replay conflict' USING ERRCODE='23505';
    END IF;
    RETURN p_resource;
  END IF;
  INSERT INTO public.external_resources(id,owner_id,provider,resource_kind,external_key,created_by,state)
    VALUES(p_resource,p_owner,p_provider,p_kind,p_key,v_actor,'active');
  INSERT INTO public.external_resource_versions(id,resource_id,revision,canonical_url,access_envelope,resolution_state,access_kind,resolved_by,resolved_at)
    VALUES(p_version,p_resource,1,p_url,p_access_envelope,p_resolution,'unknown',v_actor,clock_timestamp());
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_actor,p_session,'resource.registered','external_resource',p_resource,clock_timestamp(),
      jsonb_build_object('ownerId',p_owner,'versionId',p_version,'provider',p_provider,'kind',p_kind));
  RETURN p_resource;
END $$;

CREATE FUNCTION becomuna_auth.read_external_resource(
  p_session uuid,p_digest text,p_owner uuid,p_resource uuid
) RETURNS TABLE(id uuid,provider text,resource_kind text,external_key text,version_id uuid,revision integer,canonical_url text,resolution_state text,access_kind text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  IF NOT becomuna_auth.actor_has_organization_permission(p_owner,'manage_organization') THEN
    RAISE EXCEPTION 'Resource unavailable' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT r.id,r.provider,r.resource_kind,r.external_key,v.id,v.revision,v.canonical_url,v.resolution_state,v.access_kind
  FROM public.external_resources r JOIN public.external_resource_versions v ON v.resource_id=r.id
  WHERE r.owner_id=p_owner AND r.id=p_resource
  ORDER BY v.revision DESC LIMIT 1;
END $$;

CREATE FUNCTION becomuna_auth.register_virtual_meeting(
  p_session uuid,p_digest text,p_owner uuid,p_resource uuid,p_meeting uuid
) RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest); v_row public.virtual_meetings%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT becomuna_auth.actor_has_organization_permission(p_owner,'manage_organization') THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.external_resources WHERE id=p_resource AND owner_id=p_owner
    AND resource_kind='meeting' AND provider IN ('zoom','teams','google_meet','native') AND state='active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_row FROM public.virtual_meetings WHERE id=p_meeting;
  IF FOUND THEN
    IF v_row.owner_id IS DISTINCT FROM p_owner OR v_row.resource_id IS DISTINCT FROM p_resource THEN
      RAISE EXCEPTION 'Meeting replay conflict' USING ERRCODE='23505';
    END IF;
    RETURN p_meeting;
  END IF;
  INSERT INTO public.virtual_meetings(id,owner_id,resource_id,state,created_by)
    VALUES(p_meeting,p_owner,p_resource,'active',v_actor);
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_actor,p_session,'meeting.registered','virtual_meeting',p_meeting,clock_timestamp(),jsonb_build_object('resourceId',p_resource));
  RETURN p_meeting;
END $$;

CREATE FUNCTION becomuna_auth.attach_event_virtual_meeting(
  p_session uuid,p_digest text,p_owner uuid,p_event uuid,p_meeting uuid,p_version uuid,p_association uuid,p_grant uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_meeting public.virtual_meetings%ROWTYPE;
  v_existing public.event_virtual_meetings%ROWTYPE;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF v_actor IS NULL OR NOT becomuna_auth.actor_has_organization_permission(p_owner,'manage_organization') THEN
    RAISE EXCEPTION 'Event unavailable' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.calendar_events e JOIN public.calendars c ON c.id=e.calendar_id
    JOIN public.operations o ON o.id=c.operation_id
    WHERE e.id=p_event AND o.operator_id=p_owner AND o.status='active' AND e.state='scheduled' FOR UPDATE OF e;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable' USING ERRCODE='42501'; END IF;
  SELECT m.* INTO v_meeting FROM public.virtual_meetings m
    JOIN public.external_resources r ON r.id=m.resource_id
    JOIN public.external_resource_versions v ON v.resource_id=r.id
    WHERE m.id=p_meeting AND m.state='active' AND r.state='active' AND v.id=p_version;
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  IF v_meeting.owner_id=p_owner THEN
    IF p_grant IS NOT NULL THEN RAISE EXCEPTION 'Owner association must not use a grant' USING ERRCODE='23514'; END IF;
  ELSE
    PERFORM 1 FROM public.external_resource_grants
      WHERE id=p_grant AND resource_id=v_meeting.resource_id AND grantee_id=p_owner
        AND purpose='meeting' AND valid_from<=v_now AND (valid_to IS NULL OR valid_to>v_now) AND revoked_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  END IF;
  SELECT * INTO v_existing FROM public.event_virtual_meetings WHERE id=p_association;
  IF FOUND THEN
    IF v_existing.event_id IS DISTINCT FROM p_event OR v_existing.meeting_id IS DISTINCT FROM p_meeting
      OR v_existing.resource_version_id IS DISTINCT FROM p_version OR v_existing.consumer_id IS DISTINCT FROM p_owner
      OR v_existing.grant_id IS DISTINCT FROM p_grant THEN
      RAISE EXCEPTION 'Association replay conflict' USING ERRCODE='23505';
    END IF;
    RETURN p_association;
  END IF;
  INSERT INTO public.event_virtual_meetings(id,event_id,meeting_id,resource_id,resource_version_id,consumer_id,grant_id,attached_by,attached_at)
    VALUES(p_association,p_event,p_meeting,v_meeting.resource_id,p_version,p_owner,p_grant,v_actor,v_now);
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_actor,p_session,'meeting.attached','calendar_event',p_event,v_now,
      jsonb_build_object('meetingId',p_meeting,'associationId',p_association,'versionId',p_version));
  RETURN p_association;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.register_external_resource(uuid,text,uuid,uuid,uuid,text,text,text,text,text,text),
  becomuna_auth.read_external_resource(uuid,text,uuid,uuid),
  becomuna_auth.register_virtual_meeting(uuid,text,uuid,uuid,uuid),
  becomuna_auth.attach_event_virtual_meeting(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.register_external_resource(uuid,text,uuid,uuid,uuid,text,text,text,text,text,text),
  becomuna_auth.read_external_resource(uuid,text,uuid,uuid),
  becomuna_auth.register_virtual_meeting(uuid,text,uuid,uuid,uuid),
  becomuna_auth.attach_event_virtual_meeting(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid)
  TO becomuna_app;
