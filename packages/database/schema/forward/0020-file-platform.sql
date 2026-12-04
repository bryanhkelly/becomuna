-- Private file lifecycle and revision-pinned assignment assets.
-- Tables are declared in the canonical logical model; IF NOT EXISTS also supports the compiled fresh schema.
CREATE TABLE IF NOT EXISTS "file_upload_intents" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "organization_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "actor_id" uuid NOT NULL,
  "recipient_id" uuid,
  "assignment_revision_id" uuid,
  "content_type" text NOT NULL,
  "byte_size" integer NOT NULL,
  "sha256" text NOT NULL,
  "state" text NOT NULL DEFAULT 'pending'::text,
  "expires_at" timestamptz NOT NULL,
  "verified_at" timestamptz,
  "cancelled_at" timestamptz,
  "cleanup_claim_id" uuid,
  "cleanup_claim_expires_at" timestamptz,
  "cleanup_confirmed_at" timestamptz,
  "activated_asset_id" uuid,
  "scan_provider" text,
  "scan_reference" text,
  "activated_at" timestamptz,
  CONSTRAINT "file_upload_intents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "file_upload_intents_activated_asset_id_key" UNIQUE ("activated_asset_id"),
  CONSTRAINT "file_upload_intents_purpose_check" CHECK (num_nonnulls(recipient_id,assignment_revision_id)<=1),
  CONSTRAINT "file_upload_intents_content_type_check" CHECK (length(content_type) <= 127 AND content_type ~ '^[a-z0-9][a-z0-9.+-]*/[a-z0-9][a-z0-9.+-]*$'),
  CONSTRAINT "file_upload_intents_byte_size_check" CHECK (byte_size BETWEEN 1 AND 104857600),
  CONSTRAINT "file_upload_intents_sha256_check" CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "file_upload_intents_state_check" CHECK (state IN ('pending','verified','cancelled')),
  CONSTRAINT "file_upload_intents_claim_pair_check" CHECK ((cleanup_claim_id IS NULL) = (cleanup_claim_expires_at IS NULL)),
  CONSTRAINT "file_upload_intents_claim_terminal_check" CHECK (cleanup_claim_id IS NULL OR state='cancelled'),
  CONSTRAINT "file_upload_intents_cleanup_terminal_check" CHECK (cleanup_confirmed_at IS NULL OR state='cancelled'),
  CONSTRAINT "file_upload_intents_activation_check" CHECK ((activated_asset_id IS NULL AND scan_provider IS NULL AND scan_reference IS NULL AND activated_at IS NULL) OR (activated_asset_id IS NOT NULL AND activated_asset_id=id AND scan_provider IS NOT NULL AND scan_reference IS NOT NULL AND activated_at IS NOT NULL AND state='verified')),
  CONSTRAINT "file_upload_intents_verified_check" CHECK ((state = 'verified') = (verified_at IS NOT NULL)),
  CONSTRAINT "file_upload_intents_cancelled_check" CHECK ((state = 'cancelled') = (cancelled_at IS NOT NULL)),
  CONSTRAINT "file_upload_intents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "file_upload_intents_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "file_upload_intents_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id"),
  CONSTRAINT "file_upload_intents_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "assignment_recipients" ("id"),
  CONSTRAINT "file_upload_intents_assignment_revision_id_fkey" FOREIGN KEY ("assignment_revision_id") REFERENCES "assignment_revisions" ("id"),
  CONSTRAINT "file_upload_intents_activated_asset_id_fkey" FOREIGN KEY ("activated_asset_id") REFERENCES "assets" ("id")
);
COMMENT ON TABLE "file_upload_intents" IS 'Private immutable upload declarations, integrity verification, clearance and cleanup evidence';
CREATE INDEX IF NOT EXISTS "ix_file_upload_intents_organization_id" ON "file_upload_intents" ("organization_id");
CREATE INDEX IF NOT EXISTS "ix_file_upload_intents_operation_id" ON "file_upload_intents" ("operation_id");
CREATE INDEX IF NOT EXISTS "ix_file_upload_intents_actor_id" ON "file_upload_intents" ("actor_id");
CREATE INDEX IF NOT EXISTS "ix_file_upload_intents_recipient_id" ON "file_upload_intents" ("recipient_id");
CREATE INDEX IF NOT EXISTS "ix_file_upload_intents_assignment_revision_id" ON "file_upload_intents" ("assignment_revision_id");
CREATE INDEX IF NOT EXISTS "ix_file_upload_intents_expires_at" ON "file_upload_intents" ("expires_at");

REVOKE ALL ON public.file_upload_intents FROM PUBLIC, becomuna_app;

-- The recipient binding is immutable. Recheck current enrollment and
-- assignment availability at each upload command, not only initiation.
CREATE FUNCTION becomuna_auth.require_file_upload_actor(
  p_session uuid, p_digest text, p_operation uuid, p_recipient uuid,
  p_assignment_revision uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_class uuid;
BEGIN
  IF p_assignment_revision IS NOT NULL THEN
    IF p_recipient IS NOT NULL THEN
      RAISE EXCEPTION 'ambiguous upload purpose' USING ERRCODE='check_violation';
    END IF;
    SELECT a.class_id INTO v_class
      FROM assignment_revisions av JOIN assignments a ON a.id=av.assignment_id
      JOIN classes c ON c.id=a.class_id JOIN deployments d ON d.id=c.deployment_id
      JOIN operations op ON op.id=d.operation_id
      WHERE av.id=p_assignment_revision AND d.operation_id=p_operation
        AND op.status='active' AND a.state='draft' AND av.published_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM assignment_revisions newer
          WHERE newer.assignment_id=a.id AND newer.revision>av.revision);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'assignment upload not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
    RETURN becomuna_auth.require_learning_staff(p_session,p_digest,v_class);
  END IF;
  IF p_recipient IS NULL THEN
    RETURN becomuna_auth.require_operation_actor(
      p_session,p_digest,p_operation,NULL,NULL,'write_catalog'
    );
  END IF;
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  IF NOT EXISTS (
    SELECT 1 FROM assignment_recipients ar
    JOIN class_enrollments ce ON ce.id=ar.class_enrollment_id
    JOIN assignment_revisions av ON av.id=ar.assignment_revision_id
    JOIN assignments a ON a.id=av.assignment_id
    JOIN operations op ON op.id=ce.operation_id
    WHERE ar.id=p_recipient AND ce.person_id=v_actor
      AND ce.operation_id=p_operation AND op.status='active'
      AND ce.state='active' AND ce.starts_at<=now()
      AND (ce.ends_at IS NULL OR ce.ends_at>now())
      AND a.class_id=ce.class_id AND a.state='published'
      AND av.published_at<=now()
      AND (av.due_at IS NULL OR av.due_at>=now())
  ) THEN
    RAISE EXCEPTION 'submission upload not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN v_actor;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.require_file_upload_actor(uuid,text,uuid,uuid,uuid) FROM PUBLIC, becomuna_app;

CREATE FUNCTION becomuna_auth.begin_file_upload(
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

CREATE FUNCTION becomuna_auth.read_file_upload(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_org uuid;
BEGIN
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

-- Only the trusted API runtime invokes this command after verifying provider
-- bytes. This is not a scan clearance or an asset publication command.
CREATE FUNCTION becomuna_auth.verify_file_upload(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_org uuid; v_row public.file_upload_intents%ROWTYPE;
BEGIN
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

-- Cancellation is terminal and idempotent. Outstanding signed PUT URLs
-- may still be used until their expiry; reconciliation must not delete the
-- object until every issued URL has expired. Never reopen this identity.
CREATE FUNCTION becomuna_auth.cancel_file_upload(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_org uuid; v_row public.file_upload_intents%ROWTYPE;
BEGIN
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

REVOKE ALL ON FUNCTION becomuna_auth.cancel_file_upload(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.cancel_file_upload(uuid,text,uuid,uuid) TO becomuna_app;

REVOKE ALL ON FUNCTION becomuna_auth.begin_file_upload(uuid,text,uuid,uuid,text,integer,text,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.read_file_upload(uuid,text,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.verify_file_upload(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.begin_file_upload(uuid,text,uuid,uuid,text,integer,text,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_file_upload(uuid,text,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.verify_file_upload(uuid,text,uuid,uuid) TO becomuna_app;

-- Trusted runtime only: the scanner result must be obtained server-side
-- against the immutable verified object. No client-supplied clearance.
CREATE FUNCTION becomuna_auth.activate_file_upload(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid,
  p_provider text, p_reference text, p_sha text
) RETURNS TABLE(asset_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_org uuid; v_row public.file_upload_intents%ROWTYPE;
  v_key text;
BEGIN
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

REVOKE ALL ON FUNCTION becomuna_auth.activate_file_upload(uuid,text,uuid,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.activate_file_upload(uuid,text,uuid,uuid,text,text,text) TO becomuna_app;

-- Document revisions are append-only and pin an activated asset's digest.
-- The first consumer is restricted to authorized catalog authors and
-- their own uploads; other document classifications need domain authority.
CREATE FUNCTION becomuna_auth.create_uploaded_document_version(
  p_session uuid, p_digest text, p_operation uuid, p_upload uuid,
  p_document uuid, p_version uuid, p_title text, p_expected integer
) RETURNS TABLE(document_id uuid, version_id uuid, revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid; v_org uuid; v_upload file_upload_intents%ROWTYPE;
  v_doc documents%ROWTYPE; v_version document_versions%ROWTYPE;
  v_head integer; v_new boolean := false;
BEGIN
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

REVOKE ALL ON FUNCTION becomuna_auth.create_uploaded_document_version(uuid,text,uuid,uuid,uuid,uuid,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_uploaded_document_version(uuid,text,uuid,uuid,uuid,uuid,text,integer) TO becomuna_app;

-- Preserve the canonical submission command and commit attachments in the
-- same transaction. Never mutate an existing submitted revision on replay.
CREATE FUNCTION becomuna_auth.submit_assignment_with_files(
  p_session uuid, p_digest text, p_recipient uuid, p_submission uuid,
  p_revision uuid, p_response jsonb, p_uploads uuid[]
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; v_operation uuid; v_upload uuid; v_existing boolean;
  v_result uuid; v_assets uuid[]; v_prior uuid[];
BEGIN
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT ce.operation_id INTO v_operation
    FROM assignment_recipients ar
    JOIN class_enrollments ce ON ce.id=ar.class_enrollment_id
    WHERE ar.id=p_recipient AND ce.person_id=v_actor;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'submission not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_uploads IS NULL OR cardinality(p_uploads)>20
    OR EXISTS (SELECT 1 FROM unnest(p_uploads) u WHERE u IS NULL)
    OR cardinality(p_uploads)<>(SELECT count(DISTINCT u) FROM unnest(p_uploads) u) THEN
    RAISE EXCEPTION 'invalid submission files' USING ERRCODE='check_violation';
  END IF;
  IF cardinality(p_uploads)>0 THEN
    PERFORM becomuna_auth.require_file_upload_actor(
      p_session,p_digest,v_operation,p_recipient
    );
  END IF;
  -- Match the existing command's recipient lock before checking replay.
  PERFORM id FROM assignment_recipients WHERE id=p_recipient FOR UPDATE;
  SELECT EXISTS(SELECT 1 FROM submissions WHERE id=p_submission)
    INTO v_existing;
  v_assets := ARRAY[]::uuid[];
  FOR v_upload IN SELECT u FROM unnest(p_uploads) u ORDER BY u LOOP
    IF NOT EXISTS (
      SELECT 1 FROM file_upload_intents f
      WHERE f.id=v_upload AND f.activated_asset_id=v_upload
        AND f.actor_id=v_actor AND f.recipient_id=p_recipient
        AND f.operation_id=v_operation AND f.state='verified'
    ) THEN
      RAISE EXCEPTION 'submission file not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
    v_assets := array_append(v_assets,v_upload);
  END LOOP;
  v_result := becomuna_auth.submit_assignment(
    p_session,p_digest,p_recipient,p_submission,p_revision,p_response
  );
  IF v_existing THEN
    SELECT coalesce(array_agg(sa.asset_id ORDER BY sa.asset_id),ARRAY[]::uuid[])
      INTO v_prior FROM submission_assets sa WHERE sa.revision_id=p_revision;
    IF v_prior IS DISTINCT FROM v_assets THEN
      RAISE EXCEPTION 'submission attachment conflict' USING ERRCODE='unique_violation';
    END IF;
  ELSE
    INSERT INTO submission_assets(id,revision_id,asset_id)
      SELECT gen_random_uuid(),p_revision,asset FROM unnest(v_assets) asset;
  END IF;
  RETURN v_result;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.submit_assignment_with_files(uuid,text,uuid,uuid,uuid,jsonb,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_assignment_with_files(uuid,text,uuid,uuid,uuid,jsonb,uuid[]) TO becomuna_app;

-- Prevent new learner-owned evidence from becoming reusable catalog or
-- website content through older organization-level association commands.
-- Existing non-upload assets remain unchanged.
CREATE FUNCTION becomuna_auth.reject_learner_asset_reuse()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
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
REVOKE ALL ON FUNCTION becomuna_auth.reject_learner_asset_reuse() FROM PUBLIC, becomuna_app;

CREATE TRIGGER file_private_activity_asset
BEFORE INSERT OR UPDATE OF asset_id ON public.activity_assets
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.reject_learner_asset_reuse();
CREATE TRIGGER file_private_rights_grant
BEFORE INSERT OR UPDATE OF asset_id ON public.asset_rights_grants
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.reject_learner_asset_reuse();
CREATE TRIGGER file_private_brand_asset
BEFORE INSERT OR UPDATE OF asset_id ON public.brand_assets
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.reject_learner_asset_reuse();
CREATE TRIGGER file_private_website_asset
BEFORE INSERT OR UPDATE OF asset_id ON public.website_revision_assets
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.reject_learner_asset_reuse();
CREATE TRIGGER file_private_document_asset
BEFORE INSERT OR UPDATE OF asset_id ON public.document_versions
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.reject_learner_asset_reuse();

-- Existing legacy registration is retained for old integrations, but the
-- private upload namespace cannot be claimed by an unverified declaration.
CREATE FUNCTION becomuna_auth.protect_private_upload_key()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NEW.storage_key LIKE 'assets/%' AND NOT EXISTS (
    SELECT 1 FROM file_upload_intents f
    WHERE f.id=NEW.id AND f.organization_id=NEW.owner_id
      AND f.state='verified' AND f.sha256=NEW.digest
      AND f.content_type=NEW.mime_type
      AND NEW.storage_key='assets/'||f.organization_id::text||'/'||f.id::text
  ) THEN
    RAISE EXCEPTION 'private upload key is not verified'
      USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.protect_private_upload_key() FROM PUBLIC, becomuna_app;

-- Activation and legacy registration both insert into assets. The trusted
-- activation command is the only path allowed to create new private keys.
-- Integrator must replace the legacy command's private-key branch before
-- deploying this trigger, as byte verification alone is not scan clearance.
CREATE TRIGGER file_private_key_guard
BEFORE INSERT OR UPDATE OF storage_key,owner_id,digest,mime_type ON public.assets
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.protect_private_upload_key();

CREATE OR REPLACE FUNCTION becomuna_auth.register_content_asset(
  p_session uuid, p_digest text, p_operation uuid, p_asset uuid, p_storage_key text, p_mime text, p_digest_value text
) RETURNS TABLE (asset_id uuid, storage_key text, digest text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; operator uuid; existing assets%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  SELECT operator_id INTO operator FROM operations WHERE id = p_operation AND status = 'active';
  IF operator IS NULL OR btrim(p_storage_key) = '' OR btrim(p_mime) = ''
     OR p_storage_key LIKE 'synthetic/%' OR p_digest_value !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'content asset is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF p_storage_key LIKE 'assets/%' THEN
    RAISE EXCEPTION 'private storage registration requires verified upload activation'
      USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM assets WHERE id = p_asset;
  IF FOUND THEN
    IF existing.owner_id <> operator OR existing.storage_key <> p_storage_key
       OR existing.mime_type <> p_mime OR existing.digest <> p_digest_value THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO assets (id, owner_id, storage_key, mime_type, digest, rights_state)
    VALUES (p_asset, operator, p_storage_key, p_mime, p_digest_value, 'restricted');
  END IF;
  RETURN QUERY SELECT p_asset, p_storage_key, p_digest_value;
END $$;

-- Teachers read only assets pinned to an actual submitted revision.
-- Never expose the learner's upload inventory or unattached draft objects.
CREATE FUNCTION becomuna_auth.read_teacher_submission_file(
  p_session uuid, p_digest text, p_class uuid, p_revision uuid, p_asset uuid
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_class uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT ce.class_id INTO v_class
    FROM submission_revisions sr
    JOIN submissions s ON s.id=sr.submission_id
    JOIN assignment_recipients ar ON ar.id=s.recipient_id
    JOIN class_enrollments ce ON ce.id=ar.class_enrollment_id
    JOIN submission_assets sa ON sa.revision_id=sr.id
    WHERE sr.id=p_revision AND sa.asset_id=p_asset AND ce.class_id=p_class
      AND sr.submitted_at IS NOT NULL
      AND s.state IN ('submitted','reviewed','returned');
  IF NOT FOUND THEN
    RETURN;
  END IF;
  PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,v_class);
  RETURN QUERY
    SELECT f.* FROM file_upload_intents f
    JOIN submission_assets sa ON sa.asset_id=f.activated_asset_id
    JOIN submission_revisions sr ON sr.id=sa.revision_id
    JOIN submissions s ON s.id=sr.submission_id
    JOIN assignment_recipients ar ON ar.id=s.recipient_id
    JOIN class_enrollments ce ON ce.id=ar.class_enrollment_id
    WHERE sr.id=p_revision AND sa.asset_id=p_asset
      AND ce.class_id=v_class AND ce.operation_id=f.operation_id
      AND ar.id=f.recipient_id AND ce.person_id=f.actor_id
      AND f.state='verified';
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.read_teacher_submission_file(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_teacher_submission_file(uuid,text,uuid,uuid,uuid) TO becomuna_app;

-- Teacher resources are pinned to an assignment revision, never to the
-- mutable assignment header. Integrate this relation into the canonical model.
CREATE TABLE IF NOT EXISTS "assignment_revision_assets" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "revision_id" uuid NOT NULL,
  "asset_id" uuid NOT NULL,
  "position" integer NOT NULL,
  CONSTRAINT "assignment_revision_assets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assignment_revision_assets_revision_id_asset_id_key" UNIQUE ("revision_id", "asset_id"),
  CONSTRAINT "assignment_revision_assets_revision_id_position_key" UNIQUE ("revision_id", "position"),
  CONSTRAINT "assignment_revision_assets_position_check" CHECK (position BETWEEN 1 AND 20),
  CONSTRAINT "assignment_revision_assets_revision_id_fkey" FOREIGN KEY ("revision_id") REFERENCES "assignment_revisions" ("id"),
  CONSTRAINT "assignment_revision_assets_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets" ("id")
);
COMMENT ON TABLE "assignment_revision_assets" IS 'Ordered instructional assets pinned to an assignment revision';
CREATE INDEX IF NOT EXISTS "ix_assignment_revision_assets_asset_id" ON "assignment_revision_assets" ("asset_id");
REVOKE ALL ON public.assignment_revision_assets FROM PUBLIC, becomuna_app;

CREATE FUNCTION becomuna_auth.check_assignment_asset_binding()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM file_upload_intents f WHERE f.activated_asset_id=NEW.asset_id
      AND (f.recipient_id IS NOT NULL OR
        (f.assignment_revision_id IS NOT NULL AND f.assignment_revision_id<>NEW.revision_id))
  ) THEN
    RAISE EXCEPTION 'assignment file scope mismatch' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.check_assignment_asset_binding() FROM PUBLIC,becomuna_app;

CREATE TRIGGER file_private_assignment_asset
BEFORE INSERT OR UPDATE OF asset_id,revision_id ON public.assignment_revision_assets
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.check_assignment_asset_binding();

-- Replace the ordered attachment set only while the assignment is draft.
-- The lock order matches publish_assignment and update_assignment.
CREATE FUNCTION becomuna_auth.set_assignment_files(
  p_session uuid, p_digest text, p_class uuid, p_assignment uuid,
  p_revision uuid, p_expected uuid[], p_uploads uuid[]
) RETURNS TABLE(asset_id uuid, "position" integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid; v_operation uuid; v_org uuid;
  v_assignment assignments%ROWTYPE; v_revision assignment_revisions%ROWTYPE;
  v_prior uuid[]; v_asset uuid;
BEGIN
  v_actor := becomuna_auth.require_learning_staff(p_session,p_digest,p_class);
  SELECT d.operation_id,o.operator_id INTO STRICT v_operation,v_org
    FROM classes c JOIN deployments d ON d.id=c.deployment_id
    JOIN operations o ON o.id=d.operation_id
    WHERE c.id=p_class AND o.status='active';
  SELECT * INTO v_assignment FROM assignments
    WHERE id=p_assignment AND class_id=p_class FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'assignment not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO v_revision FROM assignment_revisions
    WHERE assignment_id=p_assignment ORDER BY revision DESC LIMIT 1 FOR UPDATE;
  IF v_revision.id IS DISTINCT FROM p_revision THEN
    RAISE EXCEPTION 'assignment revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  IF p_uploads IS NULL OR p_expected IS NULL OR cardinality(p_uploads)>20
    OR cardinality(p_expected)>20
    OR EXISTS (SELECT 1 FROM unnest(p_uploads) u WHERE u IS NULL)
    OR cardinality(p_uploads)<>(SELECT count(DISTINCT u) FROM unnest(p_uploads) u) THEN
    RAISE EXCEPTION 'invalid assignment files' USING ERRCODE='check_violation';
  END IF;
  SELECT coalesce(array_agg(a.asset_id ORDER BY a.position),ARRAY[]::uuid[])
    INTO v_prior FROM assignment_revision_assets a WHERE a.revision_id=p_revision;
  IF v_prior IS NOT DISTINCT FROM p_uploads THEN
    RETURN QUERY SELECT a.asset_id,a.position FROM assignment_revision_assets a
      WHERE a.revision_id=p_revision ORDER BY a.position;
    RETURN;
  END IF;
  IF v_assignment.state<>'draft' OR v_revision.published_at IS NOT NULL THEN
    RAISE EXCEPTION 'published assignment files are immutable' USING ERRCODE='check_violation';
  END IF;
  IF v_prior IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'assignment attachment conflict' USING ERRCODE='serialization_failure';
  END IF;
  FOREACH v_asset IN ARRAY p_uploads LOOP
    IF NOT EXISTS (
      SELECT 1 FROM file_upload_intents f
      WHERE f.activated_asset_id=v_asset AND f.state='verified'
        AND f.recipient_id IS NULL AND f.actor_id=v_actor
        AND (f.assignment_revision_id IS NULL OR f.assignment_revision_id=p_revision)
        AND f.organization_id=v_org AND f.operation_id=v_operation
    ) THEN
      RAISE EXCEPTION 'assignment file not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
  END LOOP;
  DELETE FROM assignment_revision_assets WHERE revision_id=p_revision;
  INSERT INTO assignment_revision_assets(id,revision_id,asset_id,position)
    SELECT gen_random_uuid(),p_revision,u.asset,u.ordinality::integer
    FROM unnest(p_uploads) WITH ORDINALITY u(asset,ordinality);
  RETURN QUERY SELECT a.asset_id,a.position FROM assignment_revision_assets a
    WHERE a.revision_id=p_revision ORDER BY a.position;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.set_assignment_files(uuid,text,uuid,uuid,uuid,uuid[],uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_assignment_files(uuid,text,uuid,uuid,uuid,uuid[],uuid[]) TO becomuna_app;

-- A learner sees only published resources assigned to their current enrollment.
-- Do not require catalog permissions or use unrestricted organization asset reads.
CREATE FUNCTION becomuna_auth.read_learner_assignment_files(
  p_session uuid, p_digest text, p_class uuid, p_assignment uuid
) RETURNS TABLE(asset_id uuid,"position" integer,content_type text,byte_size integer,
  organization_id uuid,operation_id uuid,sha256 text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid;
BEGIN
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  RETURN QUERY
    SELECT a.asset_id,a.position,f.content_type,f.byte_size,
      f.organization_id,f.operation_id,f.sha256
    FROM assignments assignment
    JOIN assignment_revisions av ON av.assignment_id=assignment.id
    JOIN assignment_recipients ar ON ar.assignment_revision_id=av.id
    JOIN class_enrollments ce ON ce.id=ar.class_enrollment_id
    JOIN assignment_revision_assets a ON a.revision_id=av.id
    JOIN file_upload_intents f ON f.activated_asset_id=a.asset_id
    JOIN operations op ON op.id=ce.operation_id AND op.operator_id=f.organization_id
    WHERE assignment.id=p_assignment AND assignment.class_id=p_class
      AND assignment.state='published' AND av.published_at<=now()
      AND ce.class_id=p_class AND ce.person_id=v_actor AND ce.state='active'
      AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
      AND ce.operation_id=f.operation_id AND op.status='active'
      AND f.recipient_id IS NULL AND f.state='verified'
      AND (f.assignment_revision_id IS NULL OR f.assignment_revision_id=av.id)
    ORDER BY a.position;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.read_learner_assignment_files(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_learner_assignment_files(uuid,text,uuid,uuid) TO becomuna_app;

-- Conservative reconciliation: only unverified, unactivated intents may be
-- retired. Never delete evidence, published assets or verified quarantine
-- objects. The integration owner must approve retention and provide a
-- dedicated maintenance role; ordinary API sessions cannot call these.
CREATE FUNCTION becomuna_auth.claim_abandoned_file_uploads(
  p_claim uuid, p_limit integer
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF p_claim IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'invalid cleanup claim' USING ERRCODE='check_violation';
  END IF;
  RETURN QUERY
  WITH candidates AS (
    SELECT f.id FROM file_upload_intents f
    WHERE f.state IN ('pending','cancelled')
      AND f.activated_asset_id IS NULL AND f.verified_at IS NULL
      AND f.expires_at < clock_timestamp()-interval '24 hours'
      AND f.cleanup_confirmed_at IS NULL
      AND (f.cleanup_claim_id IS NULL OR f.cleanup_claim_expires_at<=clock_timestamp())
    ORDER BY f.expires_at,f.id
    LIMIT p_limit FOR UPDATE SKIP LOCKED
  )
  UPDATE file_upload_intents f
    SET state='cancelled',cancelled_at=coalesce(f.cancelled_at,clock_timestamp()),
      cleanup_claim_id=p_claim,cleanup_claim_expires_at=clock_timestamp()+interval '15 minutes'
  FROM candidates c WHERE f.id=c.id
  RETURNING f.*;
END $$;

CREATE FUNCTION becomuna_auth.confirm_abandoned_file_cleanup(
  p_upload uuid,p_claim uuid
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_updated uuid;
BEGIN
  UPDATE file_upload_intents f
    SET cleanup_confirmed_at=coalesce(f.cleanup_confirmed_at,clock_timestamp()),
      cleanup_claim_id=NULL,cleanup_claim_expires_at=NULL
  WHERE f.id=p_upload AND f.cleanup_claim_id=p_claim
    AND f.cleanup_claim_expires_at>clock_timestamp()
    AND f.state='cancelled' AND f.activated_asset_id IS NULL
  RETURNING f.id INTO v_updated;
  RETURN v_updated IS NOT NULL;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.claim_abandoned_file_uploads(uuid,integer) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.confirm_abandoned_file_cleanup(uuid,uuid) FROM PUBLIC,becomuna_app;
-- Deliberately no runtime grant until dedicated worker authority is approved.
