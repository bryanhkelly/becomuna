-- WS-00 integration candidate. Not an allocated or applied migration.
-- Add the table to the canonical model and compile before allocation.
CREATE TABLE public.file_upload_intents (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  actor_id uuid NOT NULL REFERENCES public.persons(id),
  content_type text NOT NULL CHECK (
    length(content_type) <= 127 AND
    content_type ~ '^[a-z0-9][a-z0-9.+-]*/[a-z0-9][a-z0-9.+-]*$'
  ),
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 104857600),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','verified','cancelled')),
  expires_at timestamptz NOT NULL,
  verified_at timestamptz,
  cancelled_at timestamptz,
  CHECK ((state = 'verified') = (verified_at IS NOT NULL)),
  CHECK ((state = 'cancelled') = (cancelled_at IS NOT NULL))
);

REVOKE ALL ON public.file_upload_intents FROM PUBLIC, becomuna_app;

CREATE FUNCTION becomuna_auth.begin_file_upload(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid,
  p_type text, p_size integer, p_sha text
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_org uuid; v_row public.file_upload_intents%ROWTYPE;
BEGIN
  v_actor := becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog'
  );
  SELECT operator_id INTO STRICT v_org FROM public.operations
    WHERE id=p_operation AND status='active';
  INSERT INTO public.file_upload_intents
    (id,organization_id,operation_id,actor_id,content_type,byte_size,sha256,expires_at)
    VALUES (p_upload,v_org,p_operation,v_actor,p_type,p_size,p_sha,
      now()+interval '15 minutes')
    ON CONFLICT (id) DO NOTHING;
  SELECT * INTO STRICT v_row FROM public.file_upload_intents
    WHERE id=p_upload FOR UPDATE;
  IF v_row.actor_id<>v_actor OR v_row.organization_id<>v_org
    OR v_row.operation_id<>p_operation THEN
    RAISE EXCEPTION 'upload not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF v_row.content_type IS DISTINCT FROM p_type
    OR v_row.byte_size IS DISTINCT FROM p_size
    OR v_row.sha256 IS DISTINCT FROM p_sha THEN
    RAISE EXCEPTION 'upload payload conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN NEXT v_row;
END $$;

CREATE FUNCTION becomuna_auth.read_file_upload(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_org uuid;
BEGIN
  v_actor := becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog'
  );
  SELECT operator_id INTO STRICT v_org FROM public.operations
    WHERE id=p_operation AND status='active';
  RETURN QUERY SELECT * FROM public.file_upload_intents
    WHERE id=p_upload AND operation_id=p_operation
      AND organization_id=v_org AND actor_id=v_actor;
END $$;

-- Only the trusted API runtime invokes this command after verifying provider
-- bytes. This is not a scan clearance or an asset publication command.
CREATE FUNCTION becomuna_auth.verify_file_upload(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_org uuid; v_row public.file_upload_intents%ROWTYPE;
BEGIN
  v_actor := becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog'
  );
  SELECT operator_id INTO STRICT v_org FROM public.operations
    WHERE id=p_operation AND status='active';
  SELECT * INTO v_row FROM public.file_upload_intents
    WHERE id=p_upload AND operation_id=p_operation
      AND organization_id=v_org AND actor_id=v_actor FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'upload not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF v_row.state='verified' THEN
    RETURN NEXT v_row;
    RETURN;
  END IF;
  IF v_row.state<>'pending' OR v_row.expires_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'upload expired' USING ERRCODE='check_violation';
  END IF;
  UPDATE public.file_upload_intents
    SET state='verified',verified_at=clock_timestamp()
    WHERE id=p_upload RETURNING * INTO v_row;
  RETURN NEXT v_row;
END $$;

-- Cancellation is terminal and idempotent. Outstanding signed PUT URLs
-- may still be used until their expiry; reconciliation must not delete the
-- object until every issued URL has expired. Never reopen this identity.
CREATE FUNCTION becomuna_auth.cancel_file_upload(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_org uuid; v_row public.file_upload_intents%ROWTYPE;
BEGIN
  v_actor := becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog'
  );
  SELECT operator_id INTO STRICT v_org FROM public.operations
    WHERE id=p_operation AND status='active';
  SELECT * INTO v_row FROM public.file_upload_intents
    WHERE id=p_upload AND operation_id=p_operation
      AND organization_id=v_org AND actor_id=v_actor FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'upload not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF v_row.state='verified' THEN
    RAISE EXCEPTION 'verified upload cannot be cancelled' USING ERRCODE='check_violation';
  END IF;
  IF v_row.state='pending' THEN
    UPDATE public.file_upload_intents
      SET state='cancelled',cancelled_at=clock_timestamp()
      WHERE id=p_upload RETURNING * INTO v_row;
  END IF;
  RETURN NEXT v_row;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.cancel_file_upload(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.cancel_file_upload(uuid,text,uuid,uuid) TO becomuna_app;

REVOKE ALL ON FUNCTION becomuna_auth.begin_file_upload(uuid,text,uuid,uuid,text,integer,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.read_file_upload(uuid,text,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.verify_file_upload(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.begin_file_upload(uuid,text,uuid,uuid,text,integer,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_file_upload(uuid,text,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.verify_file_upload(uuid,text,uuid,uuid) TO becomuna_app;
