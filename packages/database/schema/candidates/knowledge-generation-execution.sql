-- Unallocated migration candidate. Apply only inside the disposable acceptance
-- transaction. No live provider admission, application command grant or runtime
-- login provisioning. The coordinator must integrate the logical model first.
CREATE TABLE public.generation_budgets (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  limit_micros bigint NOT NULL CHECK (limit_micros >= 0),
  reserved_micros bigint NOT NULL DEFAULT 0 CHECK (reserved_micros >= 0),
  committed_micros bigint NOT NULL DEFAULT 0 CHECK (committed_micros >= 0),
  UNIQUE (id,organization_id)
);
CREATE TABLE public.generation_executions (
  id uuid PRIMARY KEY,
  operation_key text NOT NULL UNIQUE CHECK (operation_key ~ '^[A-Za-z0-9_-]{1,128}$'),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  budget_id uuid NOT NULL,
  actor_id uuid NOT NULL REFERENCES public.persons(id),
  source_asset_id uuid NOT NULL REFERENCES public.assets(id),
  source_digest text NOT NULL CHECK (source_digest ~ '^[a-f0-9]{64}$'),
  rights_grant_id uuid NOT NULL REFERENCES public.asset_rights_grants(id),
  connection_id uuid NOT NULL REFERENCES public.provider_connections(id),
  request_digest text NOT NULL CHECK (request_digest ~ '^[a-f0-9]{64}$'),
  configuration_revision text NOT NULL CHECK (configuration_revision ~ '^[A-Za-z0-9_.-]{1,80}$'),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  reserved_micros bigint NOT NULL CHECK (reserved_micros BETWEEN 0 AND 9007199254740991),
  state text NOT NULL DEFAULT 'reserved' CHECK (state IN ('reserved','submitted','uncertain','settled','cancelled')),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  artifact_digest text CHECK (artifact_digest ~ '^[a-f0-9]{64}$'),
  actual_micros bigint CHECK (actual_micros >= 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (budget_id,organization_id) REFERENCES public.generation_budgets(id,organization_id),
  CHECK ((state IN ('settled','cancelled')) = (actual_micros IS NOT NULL)),
  CHECK (state <> 'cancelled' OR actual_micros=0),
  CHECK (state <> 'reserved' OR artifact_digest IS NULL)
);
-- Only a trusted synthetic admission record is accepted. Instruction rights
-- alone do not grant external generation. Native fixture connection is used
-- explicitly; production provider policy is still an integration gate.
CREATE FUNCTION becomuna_auth.generation_fixture_eligible(p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.generation_executions e
    JOIN public.provider_connections c ON c.id=e.connection_id AND c.owner_id=e.organization_id
    JOIN public.assets a ON a.id=e.source_asset_id AND a.owner_id=e.organization_id
    JOIN public.asset_rights_grants g ON g.id=e.rights_grant_id AND g.asset_id=a.id AND g.grantee_id=e.organization_id
    JOIN public.persons p ON p.id=e.actor_id AND p.status='active'
    JOIN public.organizations o ON o.id=e.organization_id AND o.status='active'
    JOIN public.role_assignments ra ON ra.person_id=e.actor_id
    JOIN public.entity_refs scope ON scope.id=ra.scope_id AND scope.kind='organization' AND scope.organization_id=e.organization_id
    JOIN public.role_permissions rp ON rp.role_id=ra.role_id
    JOIN public.permissions perm ON perm.id=rp.permission_id AND perm.code='execute_generation_provider'
    WHERE e.id=p_id AND e.revoked_at IS NULL AND e.expires_at>statement_timestamp()
      AND c.provider='native' AND c.state='active' AND c.revoked_at IS NULL
      AND c.scopes ? 'generation:synthetic' AND a.digest=e.source_digest
      AND g.purpose='instruction' AND g.revoked_at IS NULL
      AND g.valid_from<=statement_timestamp() AND (g.valid_to IS NULL OR g.valid_to>statement_timestamp())
      AND ra.revoked_at IS NULL AND ra.valid_from<=statement_timestamp()
      AND (ra.valid_to IS NULL OR ra.valid_to>statement_timestamp())
  );
$$;

-- Owner-only admission primitive. Any failure rolls back both the reservation
-- and execution insert. No ordinary application grant, no external egress.
CREATE FUNCTION becomuna_auth.reserve_generation_fixture(
  p_id uuid,p_key text,p_org uuid,p_budget uuid,p_actor uuid,p_asset uuid,
  p_source text,p_grant uuid,p_connection uuid,p_request text,p_config text,
  p_expires timestamptz,p_amount bigint
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF p_amount IS NULL OR p_amount<0 OR p_amount>9007199254740991 THEN RETURN false; END IF;
  PERFORM 1 FROM public.generation_budgets b WHERE b.id=p_budget AND b.organization_id=p_org FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF EXISTS(SELECT 1 FROM public.generation_executions e WHERE e.operation_key=p_key OR e.id=p_id) THEN RETURN false; END IF;
  UPDATE public.generation_budgets b SET reserved_micros=b.reserved_micros+p_amount
  WHERE b.id=p_budget AND p_amount<=b.limit_micros-b.committed_micros-b.reserved_micros;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.generation_executions(id,operation_key,organization_id,budget_id,actor_id,source_asset_id,source_digest,rights_grant_id,connection_id,request_digest,configuration_revision,expires_at,reserved_micros)
  VALUES(p_id,p_key,p_org,p_budget,p_actor,p_asset,p_source,p_grant,p_connection,p_request,p_config,p_expires,p_amount);
  IF NOT becomuna_auth.generation_fixture_eligible(p_id) THEN
    RAISE EXCEPTION 'generation admission denied' USING ERRCODE='42501';
  END IF;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.reserved','generation_execution',p_id,clock_timestamp(),jsonb_build_object('reservedMicros',p_amount,'requestDigest',p_request));
  RETURN true;
END $$;

CREATE FUNCTION becomuna_auth.claim_generation_execution(p_key text,p_digest text)
RETURNS TABLE(operation_key text,request_digest text,configuration_revision text,reserved_micros bigint,revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_id uuid; v_execution public.generation_executions%ROWTYPE;
BEGIN
  SELECT e.id INTO v_id FROM public.generation_executions e
  WHERE e.operation_key=p_key AND e.request_digest=p_digest AND e.state='reserved' FOR UPDATE;
  IF NOT FOUND OR NOT becomuna_auth.generation_fixture_eligible(v_id) THEN RETURN; END IF;
  UPDATE public.generation_executions e SET state='submitted',revision=e.revision+1
  WHERE e.id=v_id RETURNING e.* INTO v_execution;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.submitted','generation_execution',v_id,clock_timestamp(),jsonb_build_object('revision',v_execution.revision));
  RETURN QUERY SELECT v_execution.operation_key,v_execution.request_digest,v_execution.configuration_revision,v_execution.reserved_micros,v_execution.revision;
END $$;

CREATE FUNCTION becomuna_auth.record_generation_execution_receipt(
  p_key text,p_digest text,p_config text,p_revision integer,p_artifact text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  IF p_artifact IS NOT NULL AND p_artifact !~ '^[a-f0-9]{64}$' THEN RETURN false; END IF;
  UPDATE public.generation_executions e SET
    state=CASE WHEN p_artifact IS NULL THEN 'uncertain' ELSE 'submitted' END,
    artifact_digest=p_artifact,revision=e.revision+1
  WHERE e.operation_key=p_key AND e.request_digest=p_digest AND e.configuration_revision=p_config
    AND e.revision=p_revision AND e.state='submitted' AND e.artifact_digest IS NULL
  RETURNING e.id INTO v_id;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),CASE WHEN p_artifact IS NULL THEN 'generation.uncertain' ELSE 'generation.receipt_recorded' END,
    'generation_execution',v_id,clock_timestamp(),jsonb_build_object('artifactDigest',p_artifact,'revision',p_revision+1));
  RETURN true;
END $$;

-- Settlement is separate from transport receipt; trusted billing evidence is
-- required by the future canonical billing command. Owner-only in this slice.
CREATE FUNCTION becomuna_auth.settle_generation_fixture(p_key text,p_revision integer,p_actual bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_budget uuid; v_execution public.generation_executions%ROWTYPE;
BEGIN
  IF p_actual IS NULL OR p_actual<0 THEN RETURN false; END IF;
  SELECT e.budget_id INTO v_budget FROM public.generation_executions e WHERE e.operation_key=p_key;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM 1 FROM public.generation_budgets b WHERE b.id=v_budget FOR UPDATE;
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.operation_key=p_key FOR UPDATE;
  IF v_execution.revision<>p_revision OR v_execution.state NOT IN ('submitted','uncertain') THEN RETURN false; END IF;
  UPDATE public.generation_budgets b SET reserved_micros=b.reserved_micros-v_execution.reserved_micros,
    committed_micros=b.committed_micros+p_actual WHERE b.id=v_budget;
  UPDATE public.generation_executions e SET state='settled',actual_micros=p_actual,revision=e.revision+1 WHERE e.id=v_execution.id;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.settled','generation_execution',v_execution.id,clock_timestamp(),jsonb_build_object('actualMicros',p_actual));
  RETURN true;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_generation_worker') THEN
    CREATE ROLE becomuna_generation_worker NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_generation_worker'
    AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication OR rolinherit))
    OR pg_has_role('becomuna_app','becomuna_generation_worker','MEMBER')
    OR pg_has_role('becomuna_generation_worker','becomuna_app','MEMBER')
    OR EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname='becomuna_api_runtime'
      AND pg_has_role(r.oid,'becomuna_generation_worker','MEMBER')) THEN
    RAISE EXCEPTION 'unsafe generation worker role';
  END IF;
END $$;
GRANT USAGE ON SCHEMA becomuna_auth TO becomuna_generation_worker;
REVOKE ALL ON public.generation_budgets,public.generation_executions FROM PUBLIC,becomuna_app,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.generation_fixture_eligible(uuid) FROM PUBLIC,becomuna_app,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.reserve_generation_fixture(uuid,text,uuid,uuid,uuid,uuid,text,uuid,uuid,text,text,timestamptz,bigint) FROM PUBLIC,becomuna_app,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.settle_generation_fixture(text,integer,bigint) FROM PUBLIC,becomuna_app,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.claim_generation_execution(text,text) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.record_generation_execution_receipt(text,text,text,integer,text) FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.claim_generation_execution(text,text) TO becomuna_generation_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_generation_execution_receipt(text,text,text,integer,text) TO becomuna_generation_worker;
