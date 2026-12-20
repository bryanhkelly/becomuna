-- Site compliance documents: the permits, inspections, insurance and policies
-- a community learning site keeps, with expiry dates and reminders.
--
-- * site_compliance_documents records one document a site holds: its type,
--   a title, who issued it, its number, when it was issued, when it expires,
--   how many days ahead to remind, and notes. Saving uses an expected
--   revision; replaying the same save returns the saved record.
-- * The type catalogue says which documents a site of each delivery is
--   advised to keep. A certificate of occupancy, a fire inspection, a lease
--   or deed and an emergency plan apply to in-person and hybrid sites;
--   liability insurance and a background check policy apply to every site.
--   The advice is general: requirements vary by place, so nothing blocks a
--   launch and every type stays optional.
-- * A document is valid, expiring (inside its reminder window) or expired,
--   by the site's own calendar date. A recommended type with no current
--   document is missing.
-- * Site managers get a reminder when a document enters its reminder window
--   and again when it expires, once each per expiry date. They ask for
--   action, so they are also emailed unless the person turned off
--   needs-attention email. The communications worker issues them with the
--   calendar reminders.
-- * Records are read and written only by people who manage the site.
-- * A document can carry a copy of the file (a scanned certificate). The
--   upload is bound to the site in site_compliance_uploads: it is reserved
--   on the site's operation, the bytes go straight to private storage, and
--   it is finished only after the API has verified the stored bytes and a
--   malware scanner has cleared them. A site copy never becomes a shared
--   asset, so catalog, assignment and distribution paths cannot reach it.

CREATE TABLE public.site_compliance_uploads (
  upload_id uuid PRIMARY KEY REFERENCES public.file_upload_intents(id),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  site_id uuid NOT NULL REFERENCES public.sites(id),
  file_name text NOT NULL,
  scan_provider text,
  scan_reference text,
  scanned_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT site_compliance_uploads_file_name_check CHECK (file_name = btrim(file_name)
    AND length(file_name) BETWEEN 1 AND 255 AND file_name !~ '[/\\[:cntrl:]]'),
  CONSTRAINT site_compliance_uploads_scan_check CHECK (
    (scan_provider IS NULL AND scan_reference IS NULL AND scanned_at IS NULL)
    OR (length(btrim(scan_provider)) BETWEEN 1 AND 128
      AND length(btrim(scan_reference)) BETWEEN 1 AND 512 AND scanned_at IS NOT NULL))
);
CREATE INDEX site_compliance_uploads_site_idx ON public.site_compliance_uploads(site_id);
REVOKE ALL ON public.site_compliance_uploads FROM PUBLIC, becomuna_app;

CREATE TABLE public.site_compliance_documents (
  id uuid PRIMARY KEY,
  site_id uuid NOT NULL REFERENCES public.sites(id),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  document_type text NOT NULL,
  title text NOT NULL,
  issuer text,
  reference_number text,
  issued_on date,
  expires_on date,
  remind_days integer NOT NULL DEFAULT 30,
  notes text,
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by uuid NOT NULL REFERENCES public.persons(id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid NOT NULL REFERENCES public.persons(id),
  archived_at timestamptz,
  file_upload_id uuid UNIQUE REFERENCES public.site_compliance_uploads(upload_id),
  CONSTRAINT site_compliance_documents_type_check CHECK (document_type IN (
    'certificate_of_occupancy','fire_inspection','fire_safety_equipment','elevator_certificate',
    'general_liability_insurance','property_insurance','lease_or_deed','business_license',
    'nonprofit_status','child_care_license','background_check_policy',
    'mandated_reporter_training','emergency_plan','food_service_permit','other')),
  CONSTRAINT site_compliance_documents_title_check CHECK (title = btrim(title) AND length(title) BETWEEN 1 AND 120),
  CONSTRAINT site_compliance_documents_issuer_check CHECK (issuer IS NULL OR (issuer = btrim(issuer) AND length(issuer) BETWEEN 1 AND 200)),
  CONSTRAINT site_compliance_documents_reference_check CHECK (reference_number IS NULL OR (reference_number = btrim(reference_number) AND length(reference_number) BETWEEN 1 AND 120)),
  CONSTRAINT site_compliance_documents_dates_check CHECK (issued_on IS NULL OR expires_on IS NULL OR expires_on >= issued_on),
  CONSTRAINT site_compliance_documents_remind_days_check CHECK (remind_days BETWEEN 0 AND 365),
  CONSTRAINT site_compliance_documents_notes_check CHECK (notes IS NULL OR (notes = btrim(notes) AND length(notes) BETWEEN 1 AND 2000)),
  CONSTRAINT site_compliance_documents_revision_check CHECK (revision >= 1)
);
CREATE INDEX site_compliance_documents_site_idx
  ON public.site_compliance_documents(site_id) WHERE archived_at IS NULL;
CREATE INDEX site_compliance_documents_expiry_idx
  ON public.site_compliance_documents(expires_on) WHERE archived_at IS NULL AND expires_on IS NOT NULL;
REVOKE ALL ON public.site_compliance_documents FROM PUBLIC, becomuna_app;

-- ---------------------------------------------------------------------------
-- 1. The type catalogue and a document's status.
-- ---------------------------------------------------------------------------

-- key, label, group, the deliveries it applies to, whether it is advised for
-- them, and whether it usually expires.
CREATE FUNCTION becomuna_auth.site_compliance_document_types()
RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_agg(jsonb_build_object(
    'key',t.key,'label',t.label,'group',t.grp,'physicalOnly',t.physical_only,
    'recommended',t.recommended,'expires',t.expires) ORDER BY t.ord)
  FROM (VALUES
    (1,'certificate_of_occupancy','Certificate of occupancy','building',true,true,false),
    (2,'fire_inspection','Fire inspection','building',true,true,true),
    (3,'fire_safety_equipment','Fire alarm and extinguisher service','building',true,false,true),
    (4,'elevator_certificate','Elevator certificate','building',true,false,true),
    (5,'emergency_plan','Emergency and evacuation plan','building',true,true,false),
    (6,'general_liability_insurance','General liability insurance','insurance',false,true,true),
    (7,'property_insurance','Property insurance','insurance',true,false,true),
    (8,'lease_or_deed','Lease or deed','insurance',true,true,true),
    (9,'business_license','Business license','insurance',false,false,true),
    (10,'nonprofit_status','Nonprofit status determination','insurance',false,false,false),
    (11,'background_check_policy','Background check policy','minors',false,true,false),
    (12,'child_care_license','Child care license or exemption','minors',true,false,true),
    (13,'mandated_reporter_training','Mandated reporter training','minors',false,false,true),
    (14,'food_service_permit','Food service permit','health',true,false,true),
    (15,'other','Other document','other',false,false,false)
  ) AS t(ord,key,label,grp,physical_only,recommended,expires)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.site_compliance_document_types() FROM PUBLIC;

CREATE FUNCTION becomuna_auth.site_compliance_status(
  p_expires date, p_remind integer, p_today date
) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_expires IS NULL THEN 'valid'
    WHEN p_expires < p_today THEN 'expired'
    WHEN p_expires <= p_today + p_remind THEN 'expiring'
    ELSE 'valid' END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.site_compliance_status(date,integer,date) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.site_compliance_document_json(
  p_row public.site_compliance_documents, p_today date
) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT jsonb_build_object(
    'id',p_row.id,'documentType',p_row.document_type,'title',p_row.title,
    'issuer',p_row.issuer,'referenceNumber',p_row.reference_number,
    'issuedOn',p_row.issued_on,'expiresOn',p_row.expires_on,
    'remindDays',p_row.remind_days,'notes',p_row.notes,'revision',p_row.revision,
    'status',becomuna_auth.site_compliance_status(p_row.expires_on,p_row.remind_days,p_today),
    'daysUntilExpiry',CASE WHEN p_row.expires_on IS NULL THEN NULL ELSE p_row.expires_on - p_today END,
    'updatedAt',p_row.updated_at,
    'file',(SELECT jsonb_build_object('uploadId',x.upload_id,'name',x.file_name,
        'contentType',u.content_type,'size',u.byte_size)
      FROM public.site_compliance_uploads x JOIN public.file_upload_intents u ON u.id=x.upload_id
      WHERE x.upload_id=p_row.file_upload_id))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.site_compliance_document_json(public.site_compliance_documents,date) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 2. Reading a site's documents.
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.list_site_compliance_documents(
  p_organization uuid, p_site uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  site_row sites%ROWTYPE;
  online boolean;
  delivery text;
  today date;
  types jsonb;
  documents jsonb;
  missing jsonb;
BEGIN
  SELECT s.* INTO site_row FROM sites s
  WHERE s.id=p_site AND s.owner_id=p_organization
    AND EXISTS (
      SELECT 1 FROM entity_refs er WHERE er.site_id=s.id AND er.kind='site'
        AND becomuna_auth.actor_covers(er.id,'manage_organization')
    );
  IF NOT FOUND THEN
    RAISE EXCEPTION 'site unavailable' USING ERRCODE='42501';
  END IF;
  SELECT d.online_delivery INTO online FROM site_setup_details d WHERE d.site_id=p_site;
  delivery := becomuna_auth.site_delivery(site_row.kind,online);
  today := (now() AT TIME ZONE site_row.timezone)::date;

  SELECT jsonb_agg(t || jsonb_build_object('recommended',
      (t->>'recommended')::boolean AND (delivery<>'online' OR NOT (t->>'physicalOnly')::boolean)))
    INTO types
  FROM jsonb_array_elements(becomuna_auth.site_compliance_document_types()) t;

  SELECT coalesce(jsonb_agg(becomuna_auth.site_compliance_document_json(c,today)
      ORDER BY c.expires_on NULLS LAST,c.title,c.id),'[]'::jsonb)
    INTO documents
  FROM site_compliance_documents c
  WHERE c.site_id=p_site AND c.archived_at IS NULL;

  -- A recommended type is missing when no record of it is current.
  SELECT coalesce(jsonb_agg(t->>'key' ORDER BY ord),'[]'::jsonb) INTO missing
  FROM jsonb_array_elements(types) WITH ORDINALITY AS x(t,ord)
  WHERE (t->>'recommended')::boolean AND NOT EXISTS (
    SELECT 1 FROM site_compliance_documents c
    WHERE c.site_id=p_site AND c.archived_at IS NULL AND c.document_type=t->>'key'
      AND (c.expires_on IS NULL OR c.expires_on>=today));

  RETURN jsonb_build_object(
    'siteId',site_row.id,'organizationId',site_row.owner_id,'delivery',delivery,
    'today',today,'types',types,'documents',documents,'missing',missing,
    'summary',jsonb_build_object(
      'valid',(SELECT count(*) FROM jsonb_array_elements(documents) e WHERE e->>'status'='valid'),
      'expiring',(SELECT count(*) FROM jsonb_array_elements(documents) e WHERE e->>'status'='expiring'),
      'expired',(SELECT count(*) FROM jsonb_array_elements(documents) e WHERE e->>'status'='expired'),
      'missing',jsonb_array_length(missing)));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.list_site_compliance_documents(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_site_compliance_documents(uuid,uuid) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 3a. A copy of a document's file.
-- ---------------------------------------------------------------------------

-- A site copy never becomes a shared asset: the generic activation path
-- would make it reachable from catalog, assignment and distribution paths.
CREATE FUNCTION becomuna_auth.guard_site_compliance_upload()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.activated_asset_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.site_compliance_uploads x WHERE x.upload_id=NEW.id) THEN
    RAISE EXCEPTION 'site document upload cannot become a shared asset' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.guard_site_compliance_upload() FROM PUBLIC;
CREATE TRIGGER site_compliance_upload_guard
  BEFORE UPDATE OF activated_asset_id ON public.file_upload_intents
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_site_compliance_upload();

-- Reserve an upload of a document copy on the site's current operation.
-- Replaying the same reservation returns it; a different payload conflicts.
CREATE FUNCTION becomuna_auth.reserve_site_compliance_upload(
  p_session uuid, p_digest text, p_organization uuid, p_site uuid,
  p_upload uuid, p_file_name text, p_type text, p_size integer, p_sha text
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  site_row sites%ROWTYPE;
  operation uuid;
  name text := btrim(p_file_name);
  intent file_upload_intents%ROWTYPE;
  binding site_compliance_uploads%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.list_site_compliance_documents(p_organization,p_site);
  IF p_upload IS NULL OR name IS NULL OR length(name) NOT BETWEEN 1 AND 255
     OR name ~ '[/\\[:cntrl:]]'
     OR p_type IS NULL OR p_type NOT IN ('application/pdf','image/png','image/jpeg','image/webp')
     OR p_size IS NULL OR p_size NOT BETWEEN 1 AND 26214400
     OR p_sha IS NULL OR p_sha !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid compliance document file' USING ERRCODE='23514';
  END IF;
  SELECT * INTO site_row FROM sites s WHERE s.id=p_site AND s.owner_id=p_organization;
  IF site_row.status NOT IN ('draft','active') THEN
    RAISE EXCEPTION 'site is not editable in its current lifecycle state' USING ERRCODE='23514';
  END IF;
  SELECT l.operation_id INTO operation FROM operation_sites l
    JOIN operations op ON op.id=l.operation_id
  WHERE l.site_id=p_site AND op.operator_id=p_organization AND op.status='active'
    AND l.valid_from<=now() AND (l.valid_to IS NULL OR l.valid_to>now())
  ORDER BY l.valid_from DESC, l.id DESC LIMIT 1;
  IF operation IS NULL THEN
    RAISE EXCEPTION 'site has no active operation for uploads' USING ERRCODE='23514';
  END IF;

  SELECT * INTO intent FROM file_upload_intents u WHERE u.id=p_upload FOR UPDATE;
  IF FOUND THEN
    SELECT * INTO binding FROM site_compliance_uploads x WHERE x.upload_id=p_upload;
    IF NOT FOUND OR binding.site_id<>p_site OR binding.organization_id<>p_organization
       OR binding.file_name<>name OR intent.actor_id<>actor_id
       OR intent.content_type<>p_type OR intent.byte_size<>p_size OR intent.sha256<>p_sha THEN
      RAISE EXCEPTION 'upload payload conflict' USING ERRCODE='23505';
    END IF;
    RETURN NEXT intent;
    RETURN;
  END IF;
  INSERT INTO file_upload_intents(id,organization_id,operation_id,actor_id,content_type,byte_size,sha256,expires_at)
  VALUES (p_upload,p_organization,operation,actor_id,p_type,p_size,p_sha,clock_timestamp()+interval '15 minutes')
  RETURNING * INTO intent;
  INSERT INTO site_compliance_uploads(upload_id,organization_id,site_id,file_name)
  VALUES (p_upload,p_organization,p_site,name);
  RETURN NEXT intent;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reserve_site_compliance_upload(uuid,text,uuid,uuid,uuid,text,text,integer,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reserve_site_compliance_upload(uuid,text,uuid,uuid,uuid,text,text,integer,text) TO becomuna_app;

-- The person who reserved an upload, still managing the site, reads it.
CREATE FUNCTION becomuna_auth.read_site_compliance_upload(
  p_organization uuid, p_site uuid, p_upload uuid
) RETURNS TABLE(upload_id uuid, organization_id uuid, content_type text, byte_size integer,
  sha256 text, state text, expires_at timestamptz, file_name text, scanned_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.list_site_compliance_documents(p_organization,p_site);
  RETURN QUERY SELECT u.id,u.organization_id,u.content_type,u.byte_size,u.sha256,u.state,
    u.expires_at,x.file_name,x.scanned_at
  FROM site_compliance_uploads x JOIN file_upload_intents u ON u.id=x.upload_id
  WHERE x.upload_id=p_upload AND x.site_id=p_site AND x.organization_id=p_organization
    AND u.actor_id=becomuna_auth.actor();
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.read_site_compliance_upload(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_site_compliance_upload(uuid,uuid,uuid) TO becomuna_app;

-- Finish an upload once its stored bytes are verified and a scanner cleared
-- them. Finishing twice returns the finished upload.
CREATE FUNCTION becomuna_auth.finish_site_compliance_upload(
  p_session uuid, p_digest text, p_organization uuid, p_site uuid,
  p_upload uuid, p_provider text, p_reference text, p_sha text
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  binding site_compliance_uploads%ROWTYPE;
  intent file_upload_intents%ROWTYPE;
  stamp timestamptz := clock_timestamp();
BEGIN
  PERFORM becomuna_auth.list_site_compliance_documents(p_organization,p_site);
  SELECT * INTO binding FROM site_compliance_uploads x
  WHERE x.upload_id=p_upload AND x.site_id=p_site AND x.organization_id=p_organization FOR UPDATE;
  SELECT * INTO intent FROM file_upload_intents u WHERE u.id=p_upload FOR UPDATE;
  IF binding.upload_id IS NULL OR intent.id IS NULL OR intent.actor_id<>actor_id THEN
    RAISE EXCEPTION 'compliance document file unavailable' USING ERRCODE='42501';
  END IF;
  IF binding.scanned_at IS NULL THEN
    IF NOT (intent.state='verified' OR (intent.state='pending' AND intent.expires_at>stamp))
       OR p_sha IS DISTINCT FROM intent.sha256
       OR p_provider IS NULL OR length(btrim(p_provider)) NOT BETWEEN 1 AND 128
       OR p_reference IS NULL OR length(btrim(p_reference)) NOT BETWEEN 1 AND 512 THEN
      RAISE EXCEPTION 'scan evidence invalid' USING ERRCODE='23514';
    END IF;
    IF intent.state='pending' THEN
      UPDATE file_upload_intents SET state='verified',verified_at=stamp WHERE id=p_upload;
    END IF;
    UPDATE site_compliance_uploads
    SET scan_provider=p_provider,scan_reference=p_reference,scanned_at=stamp
    WHERE upload_id=p_upload RETURNING * INTO binding;
  END IF;
  RETURN jsonb_build_object('uploadId',binding.upload_id,'name',binding.file_name,
    'contentType',intent.content_type,'size',intent.byte_size);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.finish_site_compliance_upload(uuid,text,uuid,uuid,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.finish_site_compliance_upload(uuid,text,uuid,uuid,uuid,text,text,text) TO becomuna_app;

-- The stored copy of a current document, for a signed download.
CREATE FUNCTION becomuna_auth.read_site_compliance_document_file(
  p_organization uuid, p_site uuid, p_document uuid
) RETURNS TABLE(upload_id uuid, organization_id uuid, content_type text, byte_size integer,
  sha256 text, file_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.list_site_compliance_documents(p_organization,p_site);
  RETURN QUERY SELECT u.id,u.organization_id,u.content_type,u.byte_size,u.sha256,x.file_name
  FROM site_compliance_documents c
  JOIN site_compliance_uploads x ON x.upload_id=c.file_upload_id
  JOIN file_upload_intents u ON u.id=x.upload_id
  WHERE c.id=p_document AND c.site_id=p_site AND c.organization_id=p_organization
    AND c.archived_at IS NULL AND x.scanned_at IS NOT NULL AND u.state='verified';
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.read_site_compliance_document_file(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_site_compliance_document_file(uuid,uuid,uuid) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 3. Recording and archiving a document.
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.record_site_compliance_document(
  p_session uuid, p_digest text, p_organization uuid, p_site uuid,
  p_document uuid, p_expected integer, p_type text, p_title text,
  p_issuer text, p_reference text, p_issued_on date, p_expires_on date,
  p_remind_days integer, p_notes text, p_file_upload uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  site_row sites%ROWTYPE;
  attached site_compliance_documents%ROWTYPE;
  prior site_compliance_documents%ROWTYPE;
  saved site_compliance_documents%ROWTYPE;
  today date;
  next_title text := btrim(p_title);
  next_issuer text := NULLIF(btrim(p_issuer),'');
  next_reference text := NULLIF(btrim(p_reference),'');
  next_notes text := NULLIF(btrim(p_notes),'');
BEGIN
  -- Authority before the row lock; list rechecks it.
  PERFORM becomuna_auth.list_site_compliance_documents(p_organization,p_site);
  IF p_document IS NULL OR p_expected IS NULL OR p_expected<0
     OR p_type IS NULL OR NOT EXISTS (
       SELECT 1 FROM jsonb_array_elements(becomuna_auth.site_compliance_document_types()) t
       WHERE t->>'key'=p_type)
     OR next_title IS NULL OR length(next_title) NOT BETWEEN 1 AND 120
     OR p_remind_days IS NULL OR p_remind_days NOT BETWEEN 0 AND 365
     OR (p_issued_on IS NOT NULL AND p_expires_on IS NOT NULL AND p_expires_on<p_issued_on)
  THEN
    RAISE EXCEPTION 'invalid compliance document' USING ERRCODE='23514';
  END IF;

  SELECT * INTO site_row FROM sites s
  WHERE s.id=p_site AND s.owner_id=p_organization FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'site unavailable' USING ERRCODE='42501';
  END IF;
  today := (now() AT TIME ZONE site_row.timezone)::date;

  -- A copy must be a finished, scanned upload for this site that no other
  -- document holds. Leaving it out keeps the copy a document already has.
  IF p_file_upload IS NOT NULL THEN
    PERFORM 1 FROM site_compliance_uploads x JOIN file_upload_intents u ON u.id=x.upload_id
    WHERE x.upload_id=p_file_upload AND x.site_id=p_site AND x.organization_id=p_organization
      AND x.scanned_at IS NOT NULL AND u.state='verified'
    FOR UPDATE OF x;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'compliance document file unavailable' USING ERRCODE='23514';
    END IF;
    SELECT * INTO attached FROM site_compliance_documents c
    WHERE c.file_upload_id=p_file_upload AND c.id<>p_document;
    IF FOUND THEN
      RAISE EXCEPTION 'compliance document file is attached to another document' USING ERRCODE='23514';
    END IF;
  END IF;

  SELECT * INTO prior FROM site_compliance_documents c WHERE c.id=p_document FOR UPDATE;
  IF FOUND THEN
    IF prior.site_id<>p_site OR prior.organization_id<>p_organization THEN
      RAISE EXCEPTION 'compliance document unavailable' USING ERRCODE='42501';
    END IF;
    -- Replaying the save that produced this revision returns it.
    IF prior.revision=p_expected+1 AND prior.archived_at IS NULL
       AND prior.document_type=p_type AND prior.title=next_title
       AND prior.issuer IS NOT DISTINCT FROM next_issuer
       AND prior.reference_number IS NOT DISTINCT FROM next_reference
       AND prior.issued_on IS NOT DISTINCT FROM p_issued_on
       AND prior.expires_on IS NOT DISTINCT FROM p_expires_on
       AND prior.remind_days=p_remind_days
       AND prior.notes IS NOT DISTINCT FROM next_notes
       AND coalesce(p_file_upload,prior.file_upload_id) IS NOT DISTINCT FROM prior.file_upload_id THEN
      RETURN becomuna_auth.site_compliance_document_json(prior,today);
    END IF;
    IF prior.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'compliance document is archived' USING ERRCODE='23514';
    END IF;
    IF prior.revision<>p_expected THEN
      RAISE EXCEPTION 'compliance document revision conflict' USING ERRCODE='40001';
    END IF;
    UPDATE site_compliance_documents c SET
      document_type=p_type,title=next_title,issuer=next_issuer,
      reference_number=next_reference,issued_on=p_issued_on,expires_on=p_expires_on,
      remind_days=p_remind_days,notes=next_notes,
      file_upload_id=coalesce(p_file_upload,c.file_upload_id),revision=c.revision+1,
      updated_at=clock_timestamp(),updated_by=actor_id
    WHERE c.id=p_document RETURNING * INTO saved;
  ELSE
    IF p_expected<>0 THEN
      RAISE EXCEPTION 'compliance document revision conflict' USING ERRCODE='40001';
    END IF;
    IF site_row.status NOT IN ('draft','active') THEN
      RAISE EXCEPTION 'site is not editable in its current lifecycle state' USING ERRCODE='23514';
    END IF;
    INSERT INTO site_compliance_documents(id,site_id,organization_id,document_type,title,
      issuer,reference_number,issued_on,expires_on,remind_days,notes,file_upload_id,created_by,updated_by)
    VALUES (p_document,p_site,p_organization,p_type,next_title,next_issuer,next_reference,
      p_issued_on,p_expires_on,p_remind_days,next_notes,p_file_upload,actor_id,actor_id)
    RETURNING * INTO saved;
  END IF;

  INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
    SELECT gen_random_uuid(),actor_id,er.id,
      CASE WHEN prior.id IS NULL THEN 'site.compliance_document.recorded'
        ELSE 'site.compliance_document.updated' END,
      'site_compliance_document',saved.id,clock_timestamp(),
      jsonb_build_object('organizationId',p_organization,'siteId',p_site,
        'revision',saved.revision,'documentType',saved.document_type,'title',saved.title,
        'issuedOn',saved.issued_on,'expiresOn',saved.expires_on,
        'priorTitle',prior.title,'priorDocumentType',prior.document_type,
        'priorIssuedOn',prior.issued_on,'priorExpiresOn',prior.expires_on,
        'fileUploadId',saved.file_upload_id,'priorFileUploadId',prior.file_upload_id),p_session
    FROM entity_refs er WHERE er.site_id=p_site AND er.kind='site';

  RETURN becomuna_auth.site_compliance_document_json(saved,today);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.record_site_compliance_document(uuid,text,uuid,uuid,uuid,integer,text,text,text,text,date,date,integer,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_site_compliance_document(uuid,text,uuid,uuid,uuid,integer,text,text,text,text,date,date,integer,text,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.archive_site_compliance_document(
  p_session uuid, p_digest text, p_organization uuid, p_site uuid,
  p_document uuid, p_expected integer
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  prior site_compliance_documents%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.list_site_compliance_documents(p_organization,p_site);
  SELECT * INTO prior FROM site_compliance_documents c
  WHERE c.id=p_document AND c.site_id=p_site AND c.organization_id=p_organization FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'compliance document unavailable' USING ERRCODE='42501';
  END IF;
  IF prior.archived_at IS NOT NULL THEN
    RETURN;
  END IF;
  IF p_expected IS NULL OR prior.revision<>p_expected THEN
    RAISE EXCEPTION 'compliance document revision conflict' USING ERRCODE='40001';
  END IF;
  UPDATE site_compliance_documents c
  SET archived_at=clock_timestamp(),updated_at=clock_timestamp(),updated_by=actor_id
  WHERE c.id=p_document;
  INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
    SELECT gen_random_uuid(),actor_id,er.id,'site.compliance_document.archived',
      'site_compliance_document',p_document,clock_timestamp(),
      jsonb_build_object('organizationId',p_organization,'siteId',p_site,
        'revision',prior.revision,'documentType',prior.document_type,'title',prior.title,
        'expiresOn',prior.expires_on),p_session
    FROM entity_refs er WHERE er.site_id=p_site AND er.kind='site';
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.archive_site_compliance_document(uuid,text,uuid,uuid,uuid,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.archive_site_compliance_document(uuid,text,uuid,uuid,uuid,integer) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 4. Reminders: one when a document enters its reminder window and one when
--    it expires, per expiry date and per person who manages the site.
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.issue_site_compliance_reminders(p_limit integer)
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_due record; v_count integer:=0;
BEGIN
  IF p_limit IS NULL OR p_limit<1 OR p_limit>1000 THEN
    RAISE EXCEPTION 'Invalid reminder batch' USING ERRCODE='22023';
  END IF;
  FOR v_due IN
    WITH due AS (
      SELECT c.*,s.timezone,
        CASE WHEN c.expires_on<(now() AT TIME ZONE s.timezone)::date THEN 'expired'
          ELSE 'expiring' END AS stage,
        er.id AS site_ref
      FROM public.site_compliance_documents c
      JOIN public.sites s ON s.id=c.site_id AND s.status IN ('draft','active')
      JOIN public.entity_refs er ON er.site_id=s.id AND er.kind='site'
      WHERE c.archived_at IS NULL AND c.expires_on IS NOT NULL
        AND c.expires_on<=(now() AT TIME ZONE s.timezone)::date+c.remind_days
        -- Expired more than 30 days ago is no longer news.
        AND c.expires_on>=(now() AT TIME ZONE s.timezone)::date-30
    )
    SELECT DISTINCT d.id AS document_id,d.site_id,d.organization_id,d.document_type,d.title,
      d.expires_on,d.stage,ra.person_id,
      md5('site-compliance-reminder:'||d.id::text||':'||d.expires_on::text||':'||d.stage||':'||
        ra.person_id::text)::uuid AS reminder_id
    FROM due d
    JOIN public.role_assignments ra ON ra.revoked_at IS NULL AND ra.valid_from<=now()
      AND (ra.valid_to IS NULL OR ra.valid_to>now())
      AND becomuna_auth.scope_covers(ra.scope_id,d.site_ref)
    JOIN public.role_permissions rp ON rp.role_id=ra.role_id
    JOIN public.permissions perm ON perm.id=rp.permission_id AND perm.code='manage_organization'
    WHERE NOT EXISTS(SELECT 1 FROM public.notifications n
      WHERE n.id=md5('site-compliance-reminder:'||d.id::text||':'||d.expires_on::text||':'||
        d.stage||':'||ra.person_id::text)::uuid)
    ORDER BY d.expires_on,d.id,ra.person_id
    LIMIT p_limit
  LOOP
    INSERT INTO public.notifications(id,person_id,kind,payload,state)
    VALUES(v_due.reminder_id,v_due.person_id,'reminder',jsonb_build_object(
      'source','site_compliance',
      'stage',v_due.stage,
      'organizationId',v_due.organization_id::text,
      'siteId',v_due.site_id::text,
      'documentId',v_due.document_id::text,
      'documentType',v_due.document_type,
      'title',v_due.title,
      'expiresOn',to_char(v_due.expires_on,'YYYY-MM-DD')),'unread')
    ON CONFLICT(id) DO NOTHING;
    IF FOUND THEN v_count:=v_count+1; END IF;
  END LOOP;
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.issue_site_compliance_reminders(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_site_compliance_reminders(integer) TO becomuna_communications_worker;

-- ---------------------------------------------------------------------------
-- 5. Notification vocabulary (the SDK vocabulary must agree).
-- ---------------------------------------------------------------------------

-- As 0140 with site compliance reminders added.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_class(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event' IN (
      'account.sign_in.new_device','account.sessions.revoked_by_administrator')
      THEN 'security'
    WHEN p_kind='academic' AND p_payload->>'source'='grade' THEN
      CASE WHEN p_payload->>'event'='missing' THEN 'action_required' ELSE 'activity' END
    WHEN p_kind='academic' AND p_payload->>'source' IN ('report_card','learning_credential')
      THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'action_required'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'activity'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'activity'
    WHEN p_kind='safety' AND p_payload->>'source'='organization_alert' THEN 'emergency'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN 'action_required'
      WHEN 'attendance.absence.recorded' THEN 'action_required'
      WHEN 'attendance.excuse.reviewed' THEN 'transactional'
      WHEN 'attendance.notice.acknowledged' THEN 'transactional'
      WHEN 'enrollment.changed' THEN 'transactional'
      WHEN 'purchase.fulfilled' THEN 'transactional'
      WHEN 'purchase.refunded' THEN 'transactional'
      END
  END
$$;

-- As 0140 with site compliance reminders added: a document deadline is a
-- schedule matter.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_purpose(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'learning'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'schedule'
    WHEN p_kind='workflow' AND p_payload->>'event'='calendar.event.changed' THEN 'schedule'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'communications'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('purchase.fulfilled','purchase.refunded') THEN 'purchases'
    WHEN p_kind='workflow' AND p_payload->>'event' IN (
      'attendance.excuse.reviewed','attendance.notice.acknowledged',
      'attendance.absence.recorded','enrollment.changed') THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source' IN (
      'report_card','learning_credential','grade') THEN 'learning'
  END
$$;

-- As 0140 with site compliance reminders added.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event'='account.sign_in.new_device' THEN 'New sign-in to your account'
    WHEN p_kind='other' AND p_payload->>'event'='account.sessions.revoked_by_administrator' THEN 'Signed out by an administrator'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN CASE p_payload->>'context'
      WHEN 'appointment' THEN 'Upcoming appointment'
      WHEN 'class_session' THEN 'Upcoming class session'
      WHEN 'organization_event' THEN 'Upcoming event' END
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'Assignment due tomorrow'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN CASE p_payload->>'stage'
      WHEN 'expiring' THEN 'Site document expiring soon'
      WHEN 'expired' THEN 'Site document expired' END
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'New message'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'New class announcement'
    WHEN p_kind='safety' AND p_payload->>'source'='organization_alert' THEN 'Urgent notice'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.fulfilled' THEN 'Purchase complete'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.refunded' THEN 'Refund issued'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN CASE p_payload->>'context'||'.'||(p_payload->>'change')
        WHEN 'appointment.rescheduled' THEN 'Appointment rescheduled'
        WHEN 'appointment.cancelled' THEN 'Appointment cancelled'
        WHEN 'class_session.rescheduled' THEN 'Class session rescheduled'
        WHEN 'class_session.cancelled' THEN 'Class session cancelled'
        WHEN 'organization_event.rescheduled' THEN 'Event rescheduled'
        WHEN 'organization_event.cancelled' THEN 'Event cancelled'
        WHEN 'organization_event.invited' THEN 'Event invitation' END
      WHEN 'attendance.excuse.reviewed' THEN CASE p_payload->>'decision'
        WHEN 'approved' THEN 'Absence excuse approved'
        WHEN 'denied' THEN 'Absence excuse declined' END
      WHEN 'attendance.notice.acknowledged' THEN 'Absence notice acknowledged'
      WHEN 'attendance.absence.recorded' THEN 'Absence recorded'
      WHEN 'enrollment.changed' THEN CASE p_payload->>'state'
        WHEN 'active' THEN 'Enrollment confirmed'
        WHEN 'withdrawn' THEN 'Enrollment withdrawn'
        WHEN 'transferred' THEN 'Enrollment transferred'
        WHEN 'completed' THEN 'Enrollment completed'
        WHEN 'cancelled' THEN 'Enrollment cancelled' END
      END
    WHEN p_kind='academic' THEN CASE p_payload->>'source'
      WHEN 'report_card' THEN CASE p_payload->>'event'
        WHEN 'published' THEN 'Report card published'
        WHEN 'corrected' THEN 'Report card corrected' END
      WHEN 'learning_credential' THEN CASE p_payload->>'event'
        WHEN 'issued' THEN 'Credential issued'
        WHEN 'reissued' THEN 'Credential replaced'
        WHEN 'revoked' THEN 'Credential revoked' END
      WHEN 'grade' THEN CASE p_payload->>'event'
        WHEN 'feedback' THEN 'New feedback'
        WHEN 'missing' THEN 'Missing work'
        WHEN 'corrected' THEN 'Grade updated'
        WHEN 'released' THEN CASE WHEN p_payload->>'hasFeedback'='true'
          THEN 'Grade and feedback released' ELSE 'Grade released' END
        END
      END
  END
$$;
