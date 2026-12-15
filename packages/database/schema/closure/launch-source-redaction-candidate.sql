-- Unallocated forward correction for #149. Execute only in a transaction
-- on a disposable rehearsal database until WS-00 registers the successor.
-- Preserve all frozen migrations, digest, document lineage, and audit metadata.
LOCK TABLE public.launch_inputs IN ACCESS EXCLUSIVE MODE;

CREATE OR REPLACE FUNCTION becomuna_auth.guard_launch_input() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'launch input is append-only' USING ERRCODE='check_violation';
  END IF;
  -- Only the fixed non-identifying label can repair an already redacted row.
  IF OLD.redacted_at IS NOT NULL AND OLD.label<>'Redacted source'
    AND NEW.label='Redacted source'
    AND (to_jsonb(NEW)-'label') IS NOT DISTINCT FROM (to_jsonb(OLD)-'label') THEN
    RETURN NEW;
  END IF;
  IF OLD.redacted_at IS NOT NULL OR NEW.redacted_at IS NULL
    OR NEW.label<>'Redacted source'
    OR NEW.content IS NOT NULL OR NEW.source_uri IS NOT NULL
    OR (to_jsonb(NEW)-ARRAY['label','content','source_uri','redacted_at','redacted_by','redaction_reason'])
      IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['label','content','source_uri','redacted_at','redacted_by','redaction_reason']) THEN
    RAISE EXCEPTION 'launch input is append-only' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;

UPDATE public.launch_inputs SET label='Redacted source'
WHERE redacted_at IS NOT NULL AND label<>'Redacted source';

CREATE OR REPLACE FUNCTION becomuna_auth.launch_append_input(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,
  p_id uuid,p_workstream text,p_kind text,p_label text,p_content text,p_source_uri text,
  p_document_version uuid,p_observed_at timestamptz,p_rights text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; target uuid; stream_id uuid; input_digest text; existing launch_inputs%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  IF p_workstream IS NOT NULL THEN
    SELECT w.id INTO stream_id FROM launch_workstreams w WHERE w.launch_id=p_launch AND w.key=p_workstream;
    IF stream_id IS NULL THEN RAISE EXCEPTION 'workstream not found' USING ERRCODE='insufficient_privilege'; END IF;
  END IF;
  -- The digest is computed here, never accepted from the caller.
  input_digest:=CASE p_kind
    WHEN 'text' THEN encode(sha256(convert_to(p_content,'UTF8')),'hex')
    WHEN 'url' THEN encode(sha256(convert_to(p_source_uri,'UTF8')),'hex')
    WHEN 'document' THEN (SELECT v.digest FROM document_versions v JOIN documents d ON d.id=v.document_id
      WHERE v.id=p_document_version AND d.owner_id=p_organization) END;
  SELECT * INTO existing FROM launch_inputs i WHERE i.id=p_id;
  IF FOUND THEN
    -- Original free-text label is deliberately irrecoverable. Do not accept
    -- an unverifiable append replay or restore any redacted material.
    IF existing.redacted_at IS NOT NULL THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
    END IF;
    IF existing.launch_id=p_launch AND existing.workstream_id IS NOT DISTINCT FROM stream_id
      AND existing.kind=p_kind AND existing.label=p_label AND existing.digest IS NOT DISTINCT FROM input_digest
      AND existing.document_version_id IS NOT DISTINCT FROM p_document_version
      AND existing.observed_at IS NOT DISTINCT FROM p_observed_at AND existing.rights_basis=p_rights THEN
      RETURN p_id;
    END IF;
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
  END IF;
  PERFORM becomuna_auth.launch_hold_open(p_launch);
  IF input_digest IS NULL THEN
    RAISE EXCEPTION 'launch input source unavailable' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO launch_inputs(id,launch_id,workstream_id,kind,label,content,source_uri,document_version_id,
    digest,observed_at,rights_basis,created_by)
  VALUES(p_id,p_launch,stream_id,p_kind,p_label,p_content,p_source_uri,p_document_version,input_digest,
    p_observed_at,p_rights,actor_id);
  -- Audit the identity of the input, never its private text.
  PERFORM becomuna_auth.ws06_record_event(p_session,target,'launch_input.appended','launch_input',p_id,
    jsonb_build_object('launchId',p_launch,'workstream',p_workstream,'kind',p_kind,'digest',input_digest));
  RETURN p_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.launch_redact_input(
  p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,
  p_input uuid,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; target uuid; existing launch_inputs%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  SELECT * INTO existing FROM launch_inputs i WHERE i.id=p_input AND i.launch_id=p_launch FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'launch input not found' USING ERRCODE='insufficient_privilege'; END IF;
  IF existing.redacted_at IS NOT NULL THEN
    IF existing.redacted_by=actor_id AND existing.redaction_reason=p_reason THEN RETURN p_input; END IF;
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
  END IF;
  UPDATE launch_inputs i SET label='Redacted source',content=NULL,source_uri=NULL,redacted_at=clock_timestamp(),
    redacted_by=actor_id,redaction_reason=p_reason WHERE i.id=p_input;
  PERFORM becomuna_auth.ws06_record_event(p_session,target,'launch_input.redacted','launch_input',p_input,
    jsonb_build_object('launchId',p_launch,'digest',existing.digest));
  RETURN p_input;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.launch_list_inputs(
  p_organization uuid,p_operation uuid,p_site uuid,p_launch uuid,p_input uuid,p_limit integer,p_after uuid
) RETURNS TABLE(id uuid,workstream text,kind text,label text,content text,source_uri text,
  document_version_id uuid,digest text,observed_at timestamptz,rights_basis text,created_by uuid,
  created_at timestamptz,redacted_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  RETURN QUERY SELECT i.id,w.key,i.kind,CASE WHEN i.redacted_at IS NULL THEN i.label ELSE 'Redacted source' END,i.content,i.source_uri,i.document_version_id,i.digest,
    i.observed_at,i.rights_basis,i.created_by,i.created_at,i.redacted_at
  FROM launch_inputs i LEFT JOIN launch_workstreams w ON w.id=i.workstream_id
  WHERE i.launch_id=p_launch AND (p_input IS NULL OR i.id=p_input)
    AND (p_after IS NULL OR (i.created_at,i.id)<(SELECT a.created_at,a.id FROM launch_inputs a
      WHERE a.id=p_after AND a.launch_id=p_launch))
  ORDER BY i.created_at DESC,i.id DESC LIMIT least(greatest(p_limit,1),100);
END $$;

-- Existing function identities and grants are preserved by CREATE OR REPLACE.
-- No new privileges, direct writes, or public access are granted.
