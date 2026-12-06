-- Unallocated private credential artifact consumer of the canonical Files platform.
-- Reuse upload intents, storage verification, scanning, assets, immutable document
-- versions and credential_artifacts. The existing maintenance worker owns expired
-- pending objects. Generic upload, document and catalog attachment paths deny the binding.
CREATE TABLE IF NOT EXISTS public.credential_artifact_uploads (
  upload_id uuid PRIMARY KEY REFERENCES public.file_upload_intents(id),
  issuance_id uuid NOT NULL REFERENCES public.credential_issuances(id),
  document_id uuid NOT NULL UNIQUE,
  document_version_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.credential_artifact_uploads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.credential_artifact_uploads FROM PUBLIC,becomuna_app;
CREATE INDEX IF NOT EXISTS credential_artifact_uploads_issuance_idx ON public.credential_artifact_uploads(issuance_id);

CREATE OR REPLACE FUNCTION becomuna_auth.begin_file_upload(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid,
  p_type text, p_size integer, p_sha text, p_recipient uuid DEFAULT NULL,
  p_assignment_revision uuid DEFAULT NULL
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_org uuid; v_row public.file_upload_intents%ROWTYPE;
BEGIN
  v_actor := becomuna_auth.require_file_upload_actor(
    p_session,p_digest,p_operation,p_recipient,p_assignment_revision
  );
  SELECT operator_id INTO STRICT v_org FROM public.operations
    WHERE id=p_operation AND status='active';
  INSERT INTO public.file_upload_intents
    (id,organization_id,operation_id,actor_id,recipient_id,assignment_revision_id,content_type,byte_size,sha256,expires_at)
    VALUES (p_upload,v_org,p_operation,v_actor,p_recipient,p_assignment_revision,p_type,p_size,p_sha,
      now()+interval '15 minutes')
    ON CONFLICT (id) DO NOTHING;
  SELECT * INTO STRICT v_row FROM public.file_upload_intents
    WHERE id=p_upload FOR UPDATE;
  IF EXISTS(SELECT 1 FROM public.credential_artifact_uploads x WHERE x.upload_id=p_upload) THEN
    RAISE EXCEPTION 'private credential upload unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF v_row.actor_id<>v_actor OR v_row.organization_id<>v_org
    OR v_row.operation_id<>p_operation THEN
    RAISE EXCEPTION 'upload not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF v_row.recipient_id IS DISTINCT FROM p_recipient
    OR v_row.assignment_revision_id IS DISTINCT FROM p_assignment_revision
    OR v_row.content_type IS DISTINCT FROM p_type
    OR v_row.byte_size IS DISTINCT FROM p_size
    OR v_row.sha256 IS DISTINCT FROM p_sha THEN
    RAISE EXCEPTION 'upload payload conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN NEXT v_row;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.read_file_upload(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_org uuid;
BEGIN
  IF EXISTS(SELECT 1 FROM public.credential_artifact_uploads x WHERE x.upload_id=p_upload) THEN
    RAISE EXCEPTION 'private credential upload unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_file_upload_actor(
    p_session,p_digest,p_operation,(
      SELECT recipient_id FROM file_upload_intents
      WHERE id=p_upload AND operation_id=p_operation AND actor_id=v_actor
    ),(
      SELECT assignment_revision_id FROM file_upload_intents
      WHERE id=p_upload AND operation_id=p_operation AND actor_id=v_actor
    )
  );
  SELECT operator_id INTO STRICT v_org FROM public.operations
    WHERE id=p_operation AND status='active';
  RETURN QUERY SELECT * FROM public.file_upload_intents
    WHERE id=p_upload AND operation_id=p_operation
      AND organization_id=v_org AND actor_id=v_actor;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.verify_file_upload(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_org uuid; v_row public.file_upload_intents%ROWTYPE;
BEGIN
  IF EXISTS(SELECT 1 FROM public.credential_artifact_uploads x WHERE x.upload_id=p_upload) THEN
    RAISE EXCEPTION 'private credential upload unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_file_upload_actor(
    p_session,p_digest,p_operation,(
      SELECT recipient_id FROM file_upload_intents
      WHERE id=p_upload AND operation_id=p_operation AND actor_id=v_actor
    ),(
      SELECT assignment_revision_id FROM file_upload_intents
      WHERE id=p_upload AND operation_id=p_operation AND actor_id=v_actor
    )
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

CREATE OR REPLACE FUNCTION becomuna_auth.cancel_file_upload(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_org uuid; v_row public.file_upload_intents%ROWTYPE;
BEGIN
  IF EXISTS(SELECT 1 FROM public.credential_artifact_uploads x WHERE x.upload_id=p_upload) THEN
    RAISE EXCEPTION 'private credential upload unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_file_upload_actor(
    p_session,p_digest,p_operation,(
      SELECT recipient_id FROM file_upload_intents
      WHERE id=p_upload AND operation_id=p_operation AND actor_id=v_actor
    ),(
      SELECT assignment_revision_id FROM file_upload_intents
      WHERE id=p_upload AND operation_id=p_operation AND actor_id=v_actor
    )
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

CREATE OR REPLACE FUNCTION becomuna_auth.activate_file_upload(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid,
  p_provider text, p_reference text, p_sha text
) RETURNS TABLE(asset_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_org uuid; v_row public.file_upload_intents%ROWTYPE;
  v_key text;
BEGIN
  IF EXISTS(SELECT 1 FROM public.credential_artifact_uploads x WHERE x.upload_id=p_upload) THEN
    RAISE EXCEPTION 'private credential upload unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_file_upload_actor(
    p_session,p_digest,p_operation,(
      SELECT recipient_id FROM file_upload_intents
      WHERE id=p_upload AND operation_id=p_operation AND actor_id=v_actor
    ),(
      SELECT assignment_revision_id FROM file_upload_intents
      WHERE id=p_upload AND operation_id=p_operation AND actor_id=v_actor
    )
  );
  SELECT operator_id INTO STRICT v_org FROM public.operations
    WHERE id=p_operation AND status='active';
  SELECT * INTO v_row FROM public.file_upload_intents
    WHERE id=p_upload AND operation_id=p_operation
      AND organization_id=v_org AND actor_id=v_actor FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'upload not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF v_row.state<>'verified' OR p_sha IS DISTINCT FROM v_row.sha256
    OR p_provider IS NULL OR length(btrim(p_provider)) NOT BETWEEN 1 AND 128
    OR p_reference IS NULL OR length(btrim(p_reference)) NOT BETWEEN 1 AND 512 THEN
    RAISE EXCEPTION 'scan evidence invalid' USING ERRCODE='check_violation';
  END IF;
  IF v_row.activated_asset_id IS NOT NULL THEN
    RETURN QUERY SELECT v_row.activated_asset_id;
    RETURN;
  END IF;
  v_key := 'assets/'||v_org::text||'/'||p_upload::text;
  IF EXISTS (SELECT 1 FROM public.assets WHERE storage_key=v_key) THEN
    RAISE EXCEPTION 'storage identity already registered' USING ERRCODE='unique_violation';
  END IF;
  INSERT INTO public.assets(id,owner_id,storage_key,mime_type,digest,rights_state)
    VALUES(p_upload,v_org,v_key,v_row.content_type,v_row.sha256,'restricted');
  UPDATE public.file_upload_intents
    SET activated_asset_id=p_upload,scan_provider=p_provider,
      scan_reference=p_reference,activated_at=clock_timestamp()
    WHERE id=p_upload;
  RETURN QUERY SELECT p_upload;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.create_uploaded_document_version(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid,
  p_document uuid, p_version uuid, p_title text, p_expected integer
) RETURNS TABLE(document_id uuid, version_id uuid, revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid; v_org uuid; v_upload file_upload_intents%ROWTYPE;
  v_doc documents%ROWTYPE; v_version document_versions%ROWTYPE;
  v_head integer; v_new boolean := false;
BEGIN
  IF EXISTS(SELECT 1 FROM public.credential_artifact_uploads x WHERE x.upload_id=p_upload) THEN
    RAISE EXCEPTION 'private credential upload unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  v_actor := becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog'
  );
  SELECT operator_id INTO STRICT v_org FROM operations
    WHERE id=p_operation AND status='active';
  SELECT * INTO v_upload FROM file_upload_intents
    WHERE id=p_upload AND operation_id=p_operation
      AND organization_id=v_org AND actor_id=v_actor
      AND activated_asset_id IS NOT NULL AND recipient_id IS NULL
      AND assignment_revision_id IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'upload not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_title IS NULL OR length(btrim(p_title)) NOT BETWEEN 1 AND 200
    OR p_expected IS NULL OR p_expected<0 THEN
    RAISE EXCEPTION 'document declaration invalid' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('file-document:'||p_document::text,0));
  SELECT * INTO v_doc FROM documents WHERE id=p_document FOR UPDATE;
  IF NOT FOUND THEN
    IF p_expected<>0 THEN
      RAISE EXCEPTION 'document not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
    INSERT INTO documents(id,owner_id,title,classification)
      VALUES(p_document,v_org,btrim(p_title),'restricted')
      RETURNING * INTO v_doc;
    v_new := true;
  END IF;
  IF v_doc.owner_id<>v_org OR v_doc.classification<>'restricted'
    OR (NOT v_new AND NOT EXISTS (
      SELECT 1 FROM document_versions dv
      JOIN file_upload_intents u ON u.activated_asset_id=dv.asset_id
      WHERE dv.document_id=v_doc.id AND dv.revision=1
        AND u.operation_id=p_operation AND u.actor_id=v_actor
    ))
  THEN
    RAISE EXCEPTION 'document not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF v_doc.title IS DISTINCT FROM btrim(p_title) THEN
    RAISE EXCEPTION 'document title conflict' USING ERRCODE='unique_violation';
  END IF;
  SELECT * INTO v_version FROM document_versions WHERE id=p_version;
  IF FOUND THEN
    IF v_version.document_id<>p_document
      OR v_version.asset_id<>v_upload.activated_asset_id
      OR v_version.digest<>v_upload.sha256
      OR v_version.revision<>p_expected+1 THEN
      RAISE EXCEPTION 'document payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT v_doc.id,v_version.id,v_version.revision;
    RETURN;
  END IF;
  SELECT coalesce(max(dv.revision),0) INTO v_head
    FROM document_versions dv WHERE dv.document_id=p_document;
  IF v_head<>p_expected THEN
    RAISE EXCEPTION 'document revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  INSERT INTO document_versions(id,document_id,revision,asset_id,digest)
    VALUES(p_version,p_document,v_head+1,v_upload.activated_asset_id,v_upload.sha256)
    RETURNING * INTO v_version;
  RETURN QUERY SELECT v_doc.id,v_version.id,v_version.revision;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.reject_learner_asset_reuse()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.credential_artifact_uploads x WHERE x.upload_id=NEW.asset_id) THEN
    IF TG_TABLE_NAME<>'document_versions' THEN
      RAISE EXCEPTION 'credential asset cannot be reused' USING ERRCODE='insufficient_privilege';
    END IF;
    IF NOT EXISTS(SELECT 1 FROM public.credential_artifact_uploads x
      WHERE x.upload_id=NEW.asset_id AND x.document_id=(to_jsonb(NEW)->>'document_id')::uuid
        AND x.document_version_id=NEW.id) THEN
      RAISE EXCEPTION 'credential document identity mismatch' USING ERRCODE='insufficient_privilege';
    END IF;
  END IF;
  IF EXISTS (
    SELECT 1 FROM file_upload_intents f
    WHERE f.activated_asset_id=NEW.asset_id
      AND (f.recipient_id IS NOT NULL OR f.assignment_revision_id IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'assignment-bound file cannot be reused as catalog content'
      USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.check_assignment_asset_binding()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM public.credential_artifact_uploads x WHERE x.upload_id=NEW.asset_id) THEN
    RAISE EXCEPTION 'credential asset cannot be used as assignment content' USING ERRCODE='insufficient_privilege';
  END IF;
  IF EXISTS (
    SELECT 1 FROM file_upload_intents f WHERE f.activated_asset_id=NEW.asset_id
      AND (f.recipient_id IS NOT NULL OR
        (f.assignment_revision_id IS NOT NULL AND f.assignment_revision_id<>NEW.revision_id))
  ) THEN
    RAISE EXCEPTION 'assignment file scope mismatch' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;

-- Validate the live authenticated context before looking up a private award.
CREATE FUNCTION becomuna_auth.require_current_credential_artifact(
  p_session uuid,p_digest text,p_issuer uuid,p_issuance uuid,p_recipient uuid,p_operation uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE decision record; op uuid;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.auth_sessions s WHERE s.id=p_session AND s.token_digest=p_digest
     AND s.actor_person_id=becomuna_auth.actor()) THEN
    RAISE EXCEPTION 'invalid command session' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO decision FROM public.session_status(p_session,transaction_timestamp());
  IF decision.allowed IS DISTINCT FROM true OR decision.represented_person_id IS DISTINCT FROM p_recipient THEN
    RAISE EXCEPTION 'credential context unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.my_source_backed_credentials(p_issuer,1,NULL,p_issuance,p_recipient,p_operation)
    WHERE status='current' AND award_kind IS NOT NULL) THEN
    RAISE EXCEPTION 'current credential unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT d.operation_id INTO op FROM public.credential_issuances i
    JOIN public.credential_versions v ON v.id=i.credential_version_id
    LEFT JOIN public.classes c ON c.id=v.award_class_id
    JOIN public.deployments d ON d.id=coalesce(v.award_deployment_id,c.deployment_id)
    JOIN public.operations o ON o.id=d.operation_id AND o.operator_id=p_issuer
    WHERE i.id=p_issuance;
  IF op IS NULL OR (p_operation IS NOT NULL AND op<>p_operation) THEN
    RAISE EXCEPTION 'credential scope unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN op;
END $$;

CREATE FUNCTION becomuna_auth.read_current_credential_artifact(
 p_session uuid,p_digest text,p_issuer uuid,p_issuance uuid,p_recipient uuid,p_operation uuid
) RETURNS TABLE(asset_id uuid,organization_id uuid,content_type text,byte_size integer,sha256 text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.require_current_credential_artifact(p_session,p_digest,p_issuer,p_issuance,p_recipient,p_operation);
 RETURN QUERY SELECT a.id,a.owner_id,a.mime_type,u.byte_size,a.digest
 FROM public.credential_artifacts ca JOIN public.document_versions dv ON dv.id=ca.document_version_id
 JOIN public.assets a ON a.id=dv.asset_id
 JOIN public.credential_artifact_uploads x ON x.upload_id=a.id AND x.issuance_id=ca.issuance_id
   AND x.document_version_id=dv.id AND x.document_id=dv.document_id
 JOIN public.file_upload_intents u ON u.id=x.upload_id AND u.activated_asset_id=a.id
 WHERE ca.issuance_id=p_issuance AND a.owner_id=p_issuer AND dv.digest=a.digest AND u.sha256=a.digest
 AND u.state='verified' AND u.scan_reference IS NOT NULL AND u.activated_at IS NOT NULL
 AND a.mime_type IN ('application/pdf','image/svg+xml')
 ORDER BY ca.id LIMIT 1;
END $$;

CREATE FUNCTION becomuna_auth.reserve_credential_artifact(
 p_session uuid,p_digest text,p_issuer uuid,p_issuance uuid,p_recipient uuid,p_operation uuid,
 p_upload uuid,p_document uuid,p_version uuid,p_type text,p_size integer,p_sha text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE op uuid; kind text;
BEGIN
 op:=becomuna_auth.require_current_credential_artifact(p_session,p_digest,p_issuer,p_issuance,p_recipient,p_operation);
 PERFORM 1 FROM public.credential_issuances WHERE id=p_issuance FOR UPDATE;
 PERFORM becomuna_auth.require_current_credential_artifact(p_session,p_digest,p_issuer,p_issuance,p_recipient,p_operation);
 IF EXISTS(SELECT 1 FROM public.credential_artifacts ca WHERE ca.issuance_id=p_issuance) THEN RETURN false; END IF;
 SELECT v.award_kind INTO kind FROM public.credential_issuances i JOIN public.credential_versions v ON v.id=i.credential_version_id WHERE i.id=p_issuance;
 IF p_upload IS NULL OR p_document IS NULL OR p_version IS NULL OR p_sha IS NULL OR p_sha !~ '^[a-f0-9]{64}$'
  OR p_size IS NULL OR p_size NOT BETWEEN 1 AND 10485760 OR
  p_type IS DISTINCT FROM (CASE kind WHEN 'digital_badge' THEN 'image/svg+xml' ELSE 'application/pdf' END) THEN
  RAISE EXCEPTION 'artifact declaration invalid' USING ERRCODE='check_violation';
 END IF;
 INSERT INTO public.file_upload_intents(id,organization_id,operation_id,actor_id,content_type,byte_size,sha256,expires_at)
 VALUES(p_upload,p_issuer,op,becomuna_auth.actor(),p_type,p_size,p_sha,clock_timestamp()+interval '15 minutes');
 INSERT INTO public.credential_artifact_uploads(upload_id,issuance_id,document_id,document_version_id)
 VALUES(p_upload,p_issuance,p_document,p_version);
 RETURN true;
END $$;

CREATE FUNCTION becomuna_auth.finish_credential_artifact(
 p_session uuid,p_digest text,p_issuer uuid,p_issuance uuid,p_recipient uuid,p_operation uuid,
 p_upload uuid,p_provider text,p_reference text,p_sha text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE op uuid; u public.file_upload_intents%ROWTYPE; x public.credential_artifact_uploads%ROWTYPE;
 existing uuid; format text; stamp timestamptz:=clock_timestamp();
BEGIN
 op:=becomuna_auth.require_current_credential_artifact(p_session,p_digest,p_issuer,p_issuance,p_recipient,p_operation);
 PERFORM 1 FROM public.credential_issuances WHERE id=p_issuance FOR UPDATE;
 PERFORM becomuna_auth.require_current_credential_artifact(p_session,p_digest,p_issuer,p_issuance,p_recipient,p_operation);
 SELECT ca.id INTO existing FROM public.credential_artifacts ca WHERE ca.issuance_id=p_issuance ORDER BY ca.id LIMIT 1;
 IF existing IS NOT NULL THEN RETURN existing; END IF;
 SELECT * INTO x FROM public.credential_artifact_uploads WHERE upload_id=p_upload AND issuance_id=p_issuance;
 SELECT * INTO u FROM public.file_upload_intents WHERE id=p_upload FOR UPDATE;
 IF x.upload_id IS NULL OR u.id IS NULL OR u.actor_id<>becomuna_auth.actor() OR u.organization_id<>p_issuer
   OR u.operation_id<>op OR u.state<>'pending' OR u.expires_at<=stamp
   OR p_sha IS DISTINCT FROM u.sha256 OR p_provider IS NULL OR length(btrim(p_provider)) NOT BETWEEN 1 AND 128
   OR p_reference IS NULL OR length(btrim(p_reference)) NOT BETWEEN 1 AND 512 THEN
   RAISE EXCEPTION 'credential artifact verification unavailable' USING ERRCODE='check_violation';
 END IF;
 UPDATE public.file_upload_intents SET state='verified',verified_at=stamp WHERE id=p_upload;
 INSERT INTO public.assets(id,owner_id,storage_key,mime_type,digest,rights_state)
 VALUES(p_upload,p_issuer,'assets/'||p_issuer::text||'/'||p_upload::text,u.content_type,u.sha256,'restricted');
 UPDATE public.file_upload_intents SET activated_asset_id=p_upload,scan_provider=p_provider,scan_reference=p_reference,activated_at=stamp
 WHERE id=p_upload;
 INSERT INTO public.documents(id,owner_id,title,classification)
 VALUES(x.document_id,p_issuer,'Private learning credential','restricted');
 INSERT INTO public.document_versions(id,document_id,revision,asset_id,digest)
 VALUES(x.document_version_id,x.document_id,1,p_upload,u.sha256);
 format:=CASE u.content_type WHEN 'application/pdf' THEN 'pdf' ELSE 'svg' END;
 existing:=gen_random_uuid();
 INSERT INTO public.credential_artifacts(id,issuance_id,document_version_id,format)
 VALUES(existing,p_issuance,x.document_version_id,format);
 INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),becomuna_auth.actor(),'credential.artifact_materialized','credential_issuance',p_issuance,stamp,
 jsonb_build_object('artifactId',existing,'digest',u.sha256),p_session);
 RETURN existing;
END $$;

CREATE FUNCTION becomuna_auth.guard_private_credential_artifact()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN
   IF EXISTS(SELECT 1 FROM public.credential_issuances i JOIN public.credential_versions v ON v.id=i.credential_version_id
     WHERE i.id=OLD.issuance_id AND v.award_kind IS NOT NULL) THEN
     RAISE EXCEPTION 'issued credential artifact is immutable' USING ERRCODE='check_violation';
   END IF;
   IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.credential_issuances i JOIN public.credential_versions v ON v.id=i.credential_version_id
   WHERE i.id=NEW.issuance_id AND v.award_kind IS NOT NULL) THEN
   PERFORM 1 FROM public.credential_issuances WHERE id=NEW.issuance_id FOR UPDATE;
   IF TG_OP<>'INSERT' OR EXISTS(SELECT 1 FROM public.credential_artifacts ca WHERE ca.issuance_id=NEW.issuance_id)
   OR NOT EXISTS(SELECT 1 FROM public.document_versions dv JOIN public.credential_artifact_uploads x
      ON x.upload_id=dv.asset_id AND x.document_version_id=dv.id AND x.document_id=dv.document_id
      JOIN public.file_upload_intents u ON u.id=x.upload_id AND u.activated_asset_id=x.upload_id
      JOIN public.credential_issuances i ON i.id=x.issuance_id AND i.issuer_id=u.organization_id
      WHERE dv.id=NEW.document_version_id AND x.issuance_id=NEW.issuance_id AND u.sha256=dv.digest
      AND u.state='verified' AND u.scan_reference IS NOT NULL
      AND NEW.format=CASE u.content_type WHEN 'application/pdf' THEN 'pdf' WHEN 'image/svg+xml' THEN 'svg' END) THEN
      RAISE EXCEPTION 'credential artifact source or identity unavailable' USING ERRCODE='check_violation';
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER private_credential_artifact_guard BEFORE INSERT OR UPDATE OR DELETE ON public.credential_artifacts
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_private_credential_artifact();

REVOKE ALL ON FUNCTION becomuna_auth.require_current_credential_artifact(uuid,text,uuid,uuid,uuid,uuid),
 becomuna_auth.read_current_credential_artifact(uuid,text,uuid,uuid,uuid,uuid),
 becomuna_auth.reserve_credential_artifact(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,integer,text),
 becomuna_auth.finish_credential_artifact(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text,text),
 becomuna_auth.guard_private_credential_artifact() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_current_credential_artifact(uuid,text,uuid,uuid,uuid,uuid),
 becomuna_auth.reserve_credential_artifact(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,integer,text),
 becomuna_auth.finish_credential_artifact(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text,text) TO becomuna_app;
