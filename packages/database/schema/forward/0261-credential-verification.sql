-- Certificates and badges people can check and share.
--
-- An award says what it shows, how it was earned, who signs it and when it
-- ends. Anyone holding its code can check it without signing in. The learner's
-- name stays off that page until they allow it; for a minor, a guardian the
-- school verified for credentials decides.
--
-- The API goes first and answers without these until this is applied.

-- 1. What an award says ------------------------------------------------------
-- Part of the version, so the approver sees it and publication freezes it
-- (guard_class_award_version compares every column).
ALTER TABLE public.credential_versions
  ADD COLUMN IF NOT EXISTS summary text,
  ADD COLUMN IF NOT EXISTS criteria text,
  ADD COLUMN IF NOT EXISTS skills text[],
  ADD COLUMN IF NOT EXISTS valid_months integer,
  ADD COLUMN IF NOT EXISTS expires_on date,
  ADD COLUMN IF NOT EXISTS signatory_name text,
  ADD COLUMN IF NOT EXISTS signatory_title text,
  ADD COLUMN IF NOT EXISTS issues_automatically boolean NOT NULL DEFAULT false;
-- An award drafted before this was approved for staff to issue one at a time,
-- and stays that way. Later ones issue themselves (section 5).
ALTER TABLE public.credential_versions ALTER COLUMN issues_automatically SET DEFAULT true;
ALTER TABLE public.credential_versions DROP CONSTRAINT IF EXISTS credential_versions_public_text;
ALTER TABLE public.credential_versions ADD CONSTRAINT credential_versions_public_text
  CHECK ((summary IS NULL OR char_length(summary) BETWEEN 1 AND 600) AND (criteria IS NULL OR char_length(criteria) BETWEEN 1 AND 1000));
ALTER TABLE public.credential_versions DROP CONSTRAINT IF EXISTS credential_versions_skills;
ALTER TABLE public.credential_versions ADD CONSTRAINT credential_versions_skills
  CHECK (skills IS NULL OR (cardinality(skills) BETWEEN 1 AND 12 AND array_position(skills, NULL) IS NULL AND char_length(array_to_string(skills, '')) BETWEEN 1 AND 720));
ALTER TABLE public.credential_versions DROP CONSTRAINT IF EXISTS credential_versions_expiry_rule;
ALTER TABLE public.credential_versions ADD CONSTRAINT credential_versions_expiry_rule
  CHECK (num_nonnulls(valid_months, expires_on) <= 1 AND (valid_months IS NULL OR valid_months BETWEEN 1 AND 120));
ALTER TABLE public.credential_versions DROP CONSTRAINT IF EXISTS credential_versions_signatory;
ALTER TABLE public.credential_versions ADD CONSTRAINT credential_versions_signatory
  CHECK ((signatory_name IS NULL OR char_length(signatory_name) BETWEEN 1 AND 120) AND (signatory_title IS NULL OR (signatory_name IS NOT NULL AND char_length(signatory_title) BETWEEN 1 AND 120)));

-- The commands and lists as before, with the new columns. The earlier draft
-- signatures stay for the API already running.
CREATE FUNCTION becomuna_auth.create_class_award_draft(
  p_session uuid,p_digest text,p_class uuid,p_definition uuid,p_version uuid,
  p_revision integer,p_title text,p_kind text,
  p_summary text,p_criteria text,p_skills text[],p_valid_months integer,p_expires_on date,p_signatory_name text,p_signatory_title text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; dep public.deployments%ROWTYPE; cls public.classes%ROWTYPE;
  issuer uuid; def public.credential_definitions%ROWTYPE; ver public.credential_versions%ROWTYPE;
BEGIN
  SELECT * INTO cls FROM public.classes WHERE id=p_class;
  SELECT * INTO dep FROM public.deployments WHERE id=cls.deployment_id;
  IF dep.id IS NULL THEN RAISE EXCEPTION 'award not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  actor_id:=becomuna_auth.require_operation_actor(p_session,p_digest,dep.operation_id,dep.id,cls.id,'author_learning_credential');
  SELECT operator_id INTO issuer FROM public.operations WHERE id=dep.operation_id;
  IF p_definition IS NULL OR p_version IS NULL OR p_revision IS NULL OR p_revision<1
     OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 200
     OR p_kind IS NULL OR p_kind NOT IN ('completion_certificate','digital_badge') THEN
    RAISE EXCEPTION 'invalid award definition' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('class-award:'||p_definition::text,0));
  SELECT * INTO def FROM public.credential_definitions WHERE id=p_definition FOR UPDATE;
  IF def.id IS NULL THEN
    IF p_revision<>1 THEN RAISE EXCEPTION 'first award version must be revision one' USING ERRCODE='check_violation'; END IF;
    INSERT INTO public.credential_definitions(id,issuer_id,title) VALUES(p_definition,issuer,btrim(p_title));
  ELSIF def.issuer_id<>issuer OR def.title<>btrim(p_title)
    OR NOT EXISTS(SELECT 1 FROM public.credential_versions v
                  WHERE v.definition_id=def.id AND v.award_class_id=p_class AND v.award_kind=p_kind)
    OR EXISTS(SELECT 1 FROM public.credential_versions v
              WHERE v.definition_id=def.id AND
                (v.award_class_id IS DISTINCT FROM p_class OR v.award_kind IS DISTINCT FROM p_kind)) THEN
    RAISE EXCEPTION 'award definition not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO ver FROM public.credential_versions WHERE id=p_version;
  IF FOUND THEN
    IF ver.definition_id IS DISTINCT FROM p_definition OR ver.revision IS DISTINCT FROM p_revision
      OR ver.award_kind IS DISTINCT FROM p_kind OR ver.award_class_id IS DISTINCT FROM p_class
      OR ver.award_author_id IS DISTINCT FROM actor_id
      OR (ver.summary,ver.criteria,ver.skills,ver.valid_months,ver.expires_on,ver.signatory_name,ver.signatory_title)
      IS DISTINCT FROM (p_summary,p_criteria,p_skills,p_valid_months,p_expires_on,p_signatory_name,p_signatory_title) THEN
      RAISE EXCEPTION 'award draft replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN p_version;
  END IF;
  IF p_revision<>(SELECT coalesce(max(v.revision),0)+1 FROM public.credential_versions v WHERE v.definition_id=p_definition) THEN
    RAISE EXCEPTION 'award revision must advance' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO public.credential_versions(id,definition_id,revision,requires_completion,requirements,state,
    award_kind,award_class_id,award_author_id,summary,criteria,skills,valid_months,expires_on,signatory_name,signatory_title)
  VALUES(p_version,p_definition,p_revision,true,'{}','draft',p_kind,p_class,actor_id,p_summary,p_criteria,p_skills,p_valid_months,p_expires_on,p_signatory_name,p_signatory_title);
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,'credential.draft','credential_version',p_version,now(),'{}',p_session);
  RETURN p_version;
END $$;
CREATE OR REPLACE FUNCTION becomuna_auth.create_class_award_draft(
  p_session uuid,p_digest text,p_class uuid,p_definition uuid,p_version uuid,
  p_revision integer,p_title text,p_kind text
) RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT becomuna_auth.create_class_award_draft(p_session,p_digest,p_class,p_definition,p_version,
    p_revision,p_title,p_kind,NULL,NULL,NULL,NULL,NULL,NULL,NULL)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.create_class_award_draft(uuid,text,uuid,uuid,uuid,integer,text,text,text,text,text[],integer,date,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_class_award_draft(uuid,text,uuid,uuid,uuid,integer,text,text,text,text,text[],integer,date,text,text) TO becomuna_app;

CREATE FUNCTION becomuna_auth.create_deployment_award_draft(
 p_session uuid,p_digest text,p_deployment uuid,p_definition uuid,p_version uuid,p_revision integer,
 p_title text,p_kind text,p_classes uuid[],p_minimum_minutes numeric,
 p_summary text,p_criteria text,p_skills text[],p_valid_months integer,p_expires_on date,p_signatory_name text,p_signatory_title text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; issuer uuid; def public.credential_definitions%ROWTYPE;
 ver public.credential_versions%ROWTYPE; actual uuid[]; requested uuid[];
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,'author_learning_credential');
 actor_id:=becomuna_auth.actor();
 SELECT o.operator_id INTO STRICT issuer FROM public.deployments d JOIN public.operations o ON o.id=d.operation_id WHERE d.id=p_deployment;
 IF p_definition IS NULL OR p_version IS NULL OR p_revision IS NULL OR p_revision<1
 OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 200
 OR p_kind IS NULL OR p_kind NOT IN ('completion_certificate','digital_badge')
 OR p_classes IS NULL OR cardinality(p_classes) NOT BETWEEN 1 AND 200
 OR array_position(p_classes,NULL::uuid) IS NOT NULL
 OR (p_minimum_minutes IS NOT NULL AND (p_minimum_minutes<=0 OR p_minimum_minutes>1000000
   OR p_minimum_minutes<>round(p_minimum_minutes,6))) THEN
  RAISE EXCEPTION 'invalid deployment award definition' USING ERRCODE='check_violation';
 END IF;
 SELECT array_agg(DISTINCT x ORDER BY x) INTO requested FROM unnest(p_classes) AS t(x);
 IF cardinality(requested)<>cardinality(p_classes) OR EXISTS (
  SELECT 1 FROM unnest(requested) x WHERE NOT EXISTS(
   SELECT 1 FROM public.classes c WHERE c.id=x AND c.deployment_id=p_deployment AND c.state<>'cancelled')
 ) THEN RAISE EXCEPTION 'award Class requirements invalid' USING ERRCODE='check_violation'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('class-award:'||p_definition::text,0));
 SELECT * INTO def FROM public.credential_definitions WHERE id=p_definition FOR UPDATE;
 IF def.id IS NULL THEN
  IF p_revision<>1 THEN RAISE EXCEPTION 'first award version must be revision one' USING ERRCODE='check_violation'; END IF;
  INSERT INTO public.credential_definitions(id,issuer_id,title) VALUES(p_definition,issuer,btrim(p_title));
 ELSIF def.issuer_id<>issuer OR def.title<>btrim(p_title)
 OR NOT EXISTS(SELECT 1 FROM public.credential_versions v WHERE v.definition_id=def.id AND v.award_deployment_id=p_deployment AND v.award_kind=p_kind)
 OR EXISTS(SELECT 1 FROM public.credential_versions v WHERE v.definition_id=def.id AND
  (v.award_deployment_id IS DISTINCT FROM p_deployment OR v.award_kind IS DISTINCT FROM p_kind)) THEN
  RAISE EXCEPTION 'award definition unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO ver FROM public.credential_versions WHERE id=p_version;
 IF FOUND THEN
  SELECT array_agg(r.class_id ORDER BY r.class_id) INTO actual
  FROM public.credential_version_class_requirements r WHERE r.credential_version_id=p_version;
  IF ver.definition_id IS DISTINCT FROM p_definition OR ver.revision IS DISTINCT FROM p_revision
  OR ver.award_deployment_id IS DISTINCT FROM p_deployment OR ver.award_kind IS DISTINCT FROM p_kind
  OR ver.award_author_id IS DISTINCT FROM actor_id OR ver.minimum_verified_minutes IS DISTINCT FROM p_minimum_minutes
  OR actual IS DISTINCT FROM requested
  OR (ver.summary,ver.criteria,ver.skills,ver.valid_months,ver.expires_on,ver.signatory_name,ver.signatory_title)
      IS DISTINCT FROM (p_summary,p_criteria,p_skills,p_valid_months,p_expires_on,p_signatory_name,p_signatory_title) THEN RAISE EXCEPTION 'award draft replay conflict' USING ERRCODE='unique_violation'; END IF;
  RETURN p_version;
 END IF;
 IF p_revision<>(SELECT coalesce(max(v.revision),0)+1 FROM public.credential_versions v WHERE v.definition_id=p_definition) THEN
  RAISE EXCEPTION 'award revision must advance' USING ERRCODE='check_violation';
 END IF;
 INSERT INTO public.credential_versions(id,definition_id,revision,requires_completion,requirements,state,
 award_kind,award_deployment_id,award_author_id,minimum_verified_minutes,
 summary,criteria,skills,valid_months,expires_on,signatory_name,signatory_title)
 VALUES(p_version,p_definition,p_revision,p_minimum_minutes IS NULL,'{}','draft',
 p_kind,p_deployment,actor_id,p_minimum_minutes,
 p_summary,p_criteria,p_skills,p_valid_months,p_expires_on,p_signatory_name,p_signatory_title);
 INSERT INTO public.credential_version_class_requirements(credential_version_id,class_id)
 SELECT p_version,x FROM unnest(requested) AS t(x);
 INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),actor_id,'credential.draft','credential_version',p_version,now(),'{}',p_session);
 RETURN p_version;
END $$;
CREATE OR REPLACE FUNCTION becomuna_auth.create_deployment_award_draft(
 p_session uuid,p_digest text,p_deployment uuid,p_definition uuid,p_version uuid,p_revision integer,
 p_title text,p_kind text,p_classes uuid[],p_minimum_minutes numeric
) RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT becomuna_auth.create_deployment_award_draft(p_session,p_digest,p_deployment,p_definition,p_version,
    p_revision,p_title,p_kind,p_classes,p_minimum_minutes,NULL,NULL,NULL,NULL,NULL,NULL,NULL)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.create_deployment_award_draft(uuid,text,uuid,uuid,uuid,integer,text,text,uuid[],numeric,text,text,text[],integer,date,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_deployment_award_draft(uuid,text,uuid,uuid,uuid,integer,text,text,uuid[],numeric,text,text,text[],integer,date,text,text) TO becomuna_app;

DROP FUNCTION becomuna_auth.class_award_versions(uuid,text,uuid,text,integer,uuid);
CREATE FUNCTION becomuna_auth.class_award_versions(
  p_session uuid,p_digest text,p_class uuid,p_permission text,p_limit integer,p_after uuid
) RETURNS TABLE(version_id uuid,definition_id uuid,title text,kind text,revision integer,state text,author_id uuid,approver_id uuid,
 summary text,criteria text,skills text[],valid_months integer,expires_on text,signatory_name text,signatory_title text,
 issues_automatically boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.class_award_command_scope(p_session,p_digest,p_class,p_permission);
  RETURN QUERY SELECT v.id,d.id,d.title,v.award_kind,v.revision,v.state,v.award_author_id,v.award_approver_id,
  v.summary,v.criteria,v.skills,v.valid_months,v.expires_on::text,v.signatory_name,v.signatory_title,
  v.issues_automatically AND v.requires_completion
  FROM public.credential_versions v JOIN public.credential_definitions d ON d.id=v.definition_id
  WHERE v.award_class_id=p_class AND v.award_kind IS NOT NULL
    AND (p_after IS NULL OR v.id>p_after)
  ORDER BY v.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.class_award_versions(uuid,text,uuid,text,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_award_versions(uuid,text,uuid,text,integer,uuid) TO becomuna_app;

DROP FUNCTION becomuna_auth.deployment_award_versions(uuid,text,uuid,text,integer,uuid);
CREATE FUNCTION becomuna_auth.deployment_award_versions(
 p_session uuid,p_digest text,p_deployment uuid,p_permission text,p_limit integer,p_after uuid
) RETURNS TABLE(version_id uuid,definition_id uuid,title text,kind text,revision integer,state text,author_id uuid,
 approver_id uuid,required_class_ids uuid[],minimum_minutes text,
 summary text,criteria text,skills text[],valid_months integer,expires_on text,signatory_name text,signatory_title text,
 issues_automatically boolean,named_issuer text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,p_permission);
 RETURN QUERY SELECT v.id,d.id,d.title,v.award_kind,v.revision,v.state,v.award_author_id,v.award_approver_id,
  ARRAY(SELECT r.class_id FROM public.credential_version_class_requirements r WHERE r.credential_version_id=v.id ORDER BY r.class_id),
  v.minimum_verified_minutes::text,
  v.summary,v.criteria,v.skills,v.valid_months,v.expires_on::text,v.signatory_name,v.signatory_title,
  v.issues_automatically AND v.requires_completion,
  (SELECT n.name FROM becomuna_auth.award_named_issuer(v.id) n)
 FROM public.credential_versions v JOIN public.credential_definitions d ON d.id=v.definition_id
 WHERE v.award_deployment_id=p_deployment AND v.award_kind IS NOT NULL AND (p_after IS NULL OR v.id>p_after)
 ORDER BY v.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.deployment_award_versions(uuid,text,uuid,text,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.deployment_award_versions(uuid,text,uuid,text,integer,uuid) TO becomuna_app;

-- 2. When an award ends ------------------------------------------------------
-- Every way of issuing inserts here, so the rule is set once.
CREATE FUNCTION becomuna_auth.set_award_expiry() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE ver public.credential_versions%ROWTYPE;
BEGIN
  SELECT * INTO ver FROM public.credential_versions WHERE id=NEW.credential_version_id;
  IF ver.valid_months IS NOT NULL THEN
    NEW.expires_at:=((NEW.issued_at AT TIME ZONE 'UTC')+make_interval(months=>ver.valid_months)) AT TIME ZONE 'UTC';
  ELSIF ver.expires_on IS NOT NULL THEN
    NEW.expires_at:=(ver.expires_on+time '23:59:59') AT TIME ZONE 'UTC';
    IF NEW.expires_at<=NEW.issued_at THEN
      RAISE EXCEPTION 'award end date has passed' USING ERRCODE='check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.set_award_expiry() FROM PUBLIC,becomuna_app;
CREATE TRIGGER credential_issuance_expiry BEFORE INSERT ON public.credential_issuances
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.set_award_expiry();

-- The issuer's logo ----------------------------------------------------------
-- An upload to private storage, used once the API has verified the stored bytes
-- and a scanner has cleared them. Replaced and removed logos are kept, because
-- awards already issued carry them.
CREATE TABLE public.organization_logos (
  upload_id uuid PRIMARY KEY REFERENCES public.file_upload_intents(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  file_name text NOT NULL,
  scan_provider text,
  scan_reference text,
  scanned_at timestamptz,
  removed_at timestamptz,
  CONSTRAINT organization_logos_file_name CHECK (file_name=btrim(file_name)
    AND length(file_name) BETWEEN 1 AND 255 AND file_name !~ '[/\\[:cntrl:]]'),
  CONSTRAINT organization_logos_scan CHECK (
    (scan_provider IS NULL AND scan_reference IS NULL AND scanned_at IS NULL)
    OR (length(btrim(scan_provider)) BETWEEN 1 AND 128
      AND length(btrim(scan_reference)) BETWEEN 1 AND 512 AND scanned_at IS NOT NULL))
);
CREATE UNIQUE INDEX organization_logos_current ON public.organization_logos(organization_id)
  WHERE scanned_at IS NOT NULL AND removed_at IS NULL;
ALTER TABLE public.organization_logos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.organization_logos FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.guard_organization_logo_upload() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.activated_asset_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.organization_logos l WHERE l.upload_id=NEW.id) THEN
    RAISE EXCEPTION 'organization logo cannot become a shared asset' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.guard_organization_logo_upload() FROM PUBLIC,becomuna_app;
CREATE TRIGGER organization_logo_upload_guard BEFORE UPDATE OF activated_asset_id ON public.file_upload_intents
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_organization_logo_upload();

CREATE FUNCTION becomuna_auth.reserve_organization_logo(
  p_session uuid,p_digest text,p_organization uuid,p_upload uuid,p_file_name text,p_type text,p_size integer,p_sha text
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; operation uuid; name text:=btrim(p_file_name); intent file_upload_intents%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  IF p_upload IS NULL OR name IS NULL OR length(name) NOT BETWEEN 1 AND 255 OR name ~ '[/\\[:cntrl:]]'
     OR p_type IS NULL OR p_type NOT IN ('image/png','image/jpeg')
     OR p_size IS NULL OR p_size NOT BETWEEN 1 AND 1048576
     OR p_sha IS NULL OR p_sha !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid organization logo' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO intent FROM file_upload_intents u WHERE u.id=p_upload FOR UPDATE;
  IF FOUND THEN
    IF NOT EXISTS (SELECT 1 FROM organization_logos l WHERE l.upload_id=p_upload
        AND l.organization_id=p_organization AND l.file_name=name)
       OR intent.actor_id<>actor_id OR intent.content_type<>p_type OR intent.byte_size<>p_size OR intent.sha256<>p_sha THEN
      RAISE EXCEPTION 'upload payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN NEXT intent;
    RETURN;
  END IF;
  SELECT op.id INTO operation FROM operations op WHERE op.operator_id=p_organization AND op.status='active'
  ORDER BY op.created_at,op.id LIMIT 1;
  IF operation IS NULL THEN
    RAISE EXCEPTION 'organization has no active operation for uploads' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO file_upload_intents(id,organization_id,operation_id,actor_id,content_type,byte_size,sha256,expires_at)
  VALUES(p_upload,p_organization,operation,actor_id,p_type,p_size,p_sha,clock_timestamp()+interval '15 minutes')
  RETURNING * INTO intent;
  INSERT INTO organization_logos(upload_id,organization_id,file_name) VALUES(p_upload,p_organization,name);
  RETURN NEXT intent;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reserve_organization_logo(uuid,text,uuid,uuid,text,text,integer,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reserve_organization_logo(uuid,text,uuid,uuid,text,text,integer,text) TO becomuna_app;

-- The logo in use, or one upload of the person asking.
CREATE FUNCTION becomuna_auth.read_organization_logo(p_organization uuid,p_upload uuid DEFAULT NULL)
RETURNS TABLE(upload_id uuid,organization_id uuid,content_type text,byte_size integer,sha256 text,state text,
  expires_at timestamptz,file_name text,scanned_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_manager(p_organization);
  RETURN QUERY SELECT u.id,u.organization_id,u.content_type,u.byte_size,u.sha256,u.state,u.expires_at,l.file_name,l.scanned_at
  FROM organization_logos l JOIN file_upload_intents u ON u.id=l.upload_id
  WHERE l.organization_id=p_organization AND CASE WHEN p_upload IS NULL
    THEN l.scanned_at IS NOT NULL AND l.removed_at IS NULL
    ELSE l.upload_id=p_upload AND u.actor_id=becomuna_auth.actor() END;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.read_organization_logo(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_organization_logo(uuid,uuid) TO becomuna_app;

-- Finishing puts the logo to use in place of the one before it. Finishing it
-- again changes nothing, even after it was replaced or removed.
CREATE FUNCTION becomuna_auth.finish_organization_logo(
  p_session uuid,p_digest text,p_organization uuid,p_upload uuid,p_provider text,p_reference text,p_sha text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; logo organization_logos%ROWTYPE; intent file_upload_intents%ROWTYPE; stamp timestamptz:=clock_timestamp();
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  PERFORM 1 FROM organizations WHERE id=p_organization FOR UPDATE;
  SELECT * INTO logo FROM organization_logos l WHERE l.upload_id=p_upload AND l.organization_id=p_organization;
  SELECT * INTO intent FROM file_upload_intents u WHERE u.id=p_upload FOR UPDATE;
  IF logo.upload_id IS NULL OR intent.actor_id<>actor_id THEN
    RAISE EXCEPTION 'organization logo unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF logo.scanned_at IS NOT NULL THEN RETURN; END IF;
  IF NOT (intent.state='verified' OR (intent.state='pending' AND intent.expires_at>stamp)) OR p_sha IS DISTINCT FROM intent.sha256 THEN
    RAISE EXCEPTION 'scan evidence invalid' USING ERRCODE='check_violation';
  END IF;
  IF intent.state='pending' THEN
    UPDATE file_upload_intents SET state='verified',verified_at=stamp WHERE id=p_upload;
  END IF;
  UPDATE organization_logos SET removed_at=stamp
  WHERE organization_id=p_organization AND scanned_at IS NOT NULL AND removed_at IS NULL;
  UPDATE organization_logos SET scan_provider=p_provider,scan_reference=p_reference,scanned_at=stamp WHERE upload_id=p_upload;
  INSERT INTO audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,'organization.logo_set','organization',p_organization,stamp,
    jsonb_build_object('uploadId',p_upload),p_session);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.finish_organization_logo(uuid,text,uuid,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.finish_organization_logo(uuid,text,uuid,uuid,text,text,text) TO becomuna_app;

CREATE FUNCTION becomuna_auth.remove_organization_logo(p_session uuid,p_digest text,p_organization uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; removed uuid;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  UPDATE organization_logos SET removed_at=clock_timestamp()
  WHERE organization_id=p_organization AND scanned_at IS NOT NULL AND removed_at IS NULL RETURNING upload_id INTO removed;
  IF removed IS NOT NULL THEN
    INSERT INTO audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
    VALUES(gen_random_uuid(),actor_id,'organization.logo_removed','organization',p_organization,clock_timestamp(),
      jsonb_build_object('uploadId',removed),p_session);
  END IF;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.remove_organization_logo(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.remove_organization_logo(uuid,text,uuid) TO becomuna_app;

-- The logo an award was issued with, for whoever may read that award.
CREATE FUNCTION becomuna_auth.award_logo(p_issuer uuid,p_issuance uuid,p_recipient uuid,p_operation uuid)
RETURNS TABLE(asset_id uuid,organization_id uuid,content_type text,byte_size integer,sha256 text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  RETURN QUERY SELECT u.id,u.organization_id,u.content_type,u.byte_size,u.sha256
  FROM becomuna_auth.my_source_backed_credentials(p_issuer,1,NULL,p_issuance,p_recipient,p_operation) c
  JOIN credential_issuances i ON i.id=c.issuance_id
  JOIN organization_logos l ON l.upload_id=(i.snapshot->>'logoUploadId')::uuid AND l.scanned_at IS NOT NULL
  JOIN file_upload_intents u ON u.id=l.upload_id AND u.state='verified';
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.award_logo(uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.award_logo(uuid,uuid,uuid,uuid) TO becomuna_app;

-- Who issues it -------------------------------------------------------------
-- A program can name a related organization as the issuer of its certificate or
-- badge. The award then carries that name and says who delivered the program.
-- The operating organization still holds the record and is the only one that
-- sees it. A name that is not an organization here cannot issue.
CREATE FUNCTION becomuna_auth.award_named_issuer(p_version uuid)
RETURNS TABLE(organization_id uuid,name text,delivered_by text,available boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT named.id,named.name,operator.name,EXISTS (
    SELECT 1 FROM becomuna_auth.program_issuer_organizations(operator.id) i WHERE i.organization_id=named.id)
  FROM credential_versions v
  JOIN deployments d ON d.id=v.award_deployment_id
  JOIN operations op ON op.id=d.operation_id
  JOIN organizations operator ON operator.id=op.operator_id
  JOIN offering_versions ov ON ov.id=d.offering_version_id
  JOIN program_version_credentials c ON c.program_version_id=ov.program_version_id
    AND c.credential_type=CASE WHEN v.award_kind='digital_badge' THEN 'badge'
      WHEN v.requires_completion THEN 'completion_certificate' ELSE 'participation_certificate' END
  JOIN organizations named ON named.id=c.issuer_organization_id
  WHERE v.id=p_version AND named.id<>operator.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.award_named_issuer(uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.set_award_issuer() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE named record; logo uuid;
BEGIN
  SELECT * INTO named FROM becomuna_auth.award_named_issuer(NEW.credential_version_id);
  IF FOUND THEN
    IF NOT named.available THEN
      RAISE EXCEPTION 'award issuer relationship has ended' USING ERRCODE='check_violation';
    END IF;
    NEW.snapshot:=NEW.snapshot||jsonb_build_object('issuerName',named.name,'deliveredBy',named.delivered_by);
  END IF;
  -- The logo in use now. A later change never alters an award already issued.
  SELECT l.upload_id INTO logo FROM public.organization_logos l
  WHERE l.organization_id=coalesce(named.organization_id,NEW.issuer_id) AND l.scanned_at IS NOT NULL AND l.removed_at IS NULL;
  NEW.snapshot:=NEW.snapshot||jsonb_build_object('issuerOrganizationId',coalesce(named.organization_id,NEW.issuer_id));
  IF logo IS NOT NULL THEN NEW.snapshot:=NEW.snapshot||jsonb_build_object('logoUploadId',logo); END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.set_award_issuer() FROM PUBLIC,becomuna_app;
CREATE TRIGGER credential_issuance_issuer BEFORE INSERT ON public.credential_issuances
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.set_award_issuer();

-- 3. Whose name shows --------------------------------------------------------
CREATE TABLE public.credential_name_choices (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  issuance_id uuid NOT NULL REFERENCES public.credential_issuances(id),
  shows_name boolean NOT NULL,
  decided_by uuid NOT NULL REFERENCES public.persons(id),
  decided_at timestamptz NOT NULL,
  UNIQUE (issuance_id)
);
CREATE INDEX credential_name_choices_decided_by ON public.credential_name_choices(decided_by);
ALTER TABLE public.credential_name_choices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.credential_name_choices FROM PUBLIC,becomuna_app;

-- A birth date under 18 anywhere decides it. Without any birth date, someone
-- who has a verified guardian is treated as a minor.
CREATE FUNCTION becomuna_auth.credential_recipient_minor(p_person uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT becomuna_auth.declared_minor(p_person)
    OR EXISTS (SELECT 1 FROM person_operation_profiles pp WHERE pp.person_id=p_person
      AND pp.birth_date>current_date-interval '18 years')
    OR (EXISTS (SELECT 1 FROM guardian_authorities ga WHERE ga.dependent_id=p_person
        AND ga.revoked_at IS NULL AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now()))
      AND NOT EXISTS (SELECT 1 FROM person_operation_profiles pp WHERE pp.person_id=p_person AND pp.birth_date IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM declared_birth_dates b WHERE b.person_id=p_person))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.credential_recipient_minor(uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.may_choose_credential_name(p_issuance uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT coalesce((SELECT CASE WHEN becomuna_auth.credential_recipient_minor(i.person_id)
      THEN becomuna_auth.can_guardian_read_achievement(i.person_id,d.operation_id,'credentials')
      ELSE i.person_id=becomuna_auth.actor() END
    FROM credential_issuances i JOIN credential_versions v ON v.id=i.credential_version_id
    LEFT JOIN classes c ON c.id=v.award_class_id
    JOIN deployments d ON d.id=coalesce(v.award_deployment_id,c.deployment_id)
    WHERE i.id=p_issuance AND v.award_kind IS NOT NULL),false)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.may_choose_credential_name(uuid) FROM PUBLIC;

-- A minor's own choice never counts, even one made before the school knew.
CREATE FUNCTION becomuna_auth.credential_shows_name(p_issuance uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT coalesce((SELECT n.shows_name AND CASE WHEN n.decided_by=i.person_id
      THEN NOT becomuna_auth.credential_recipient_minor(i.person_id)
      ELSE EXISTS (SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=n.decided_by
        AND ga.dependent_id=i.person_id AND ga.revoked_at IS NULL AND ga.valid_from<=now()
        AND (ga.valid_to IS NULL OR ga.valid_to>now()) AND ga.scope @> '{"credentials":true}') END
    FROM credential_name_choices n JOIN credential_issuances i ON i.id=n.issuance_id
    WHERE n.issuance_id=p_issuance),false)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.credential_shows_name(uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.set_credential_name_choice(
  p_session uuid,p_digest text,p_issuance uuid,p_shows_name boolean
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; current_choice boolean;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM 1 FROM credential_issuances WHERE id=p_issuance FOR UPDATE;
  IF p_shows_name IS NULL OR NOT becomuna_auth.may_choose_credential_name(p_issuance) THEN
    RAISE EXCEPTION 'credential name choice unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT n.shows_name INTO current_choice FROM credential_name_choices n
    WHERE n.issuance_id=p_issuance AND n.decided_by=actor_id;
  IF current_choice IS NOT DISTINCT FROM p_shows_name THEN RETURN p_shows_name; END IF;
  INSERT INTO credential_name_choices(id,issuance_id,shows_name,decided_by,decided_at)
  VALUES(gen_random_uuid(),p_issuance,p_shows_name,actor_id,now())
  ON CONFLICT (issuance_id) DO UPDATE SET shows_name=EXCLUDED.shows_name,
    decided_by=EXCLUDED.decided_by,decided_at=EXCLUDED.decided_at;
  INSERT INTO audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,'credential.name_choice','credential_issuance',p_issuance,now(),
    jsonb_build_object('showsName',p_shows_name),p_session);
  RETURN p_shows_name;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.set_credential_name_choice(uuid,text,uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_credential_name_choice(uuid,text,uuid,boolean) TO becomuna_app;

-- 4. One status, for the holder and for anyone checking ------------------------
CREATE FUNCTION becomuna_auth.credential_status(p_issuance uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT
    CASE
      WHEN i.revoked_at IS NOT NULL THEN 'revoked'
      WHEN EXISTS (SELECT 1 FROM public.credential_issuances n
                   WHERE n.supersedes_id=i.id) THEN 'superseded'
      WHEN i.expires_at IS NOT NULL AND i.expires_at<=transaction_timestamp()
        THEN 'expired'
      WHEN v.state NOT IN ('published','retired') OR d.issuer_id<>i.issuer_id
        THEN 'source_invalid'
      WHEN v.requires_completion AND NOT EXISTS (
        SELECT 1 FROM public.credential_outcome_evidence pin
        JOIN public.class_outcomes o ON o.id=pin.outcome_id
        JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
        JOIN public.operations op ON op.id=ce.operation_id
        WHERE pin.issuance_id=i.id AND ce.person_id=i.person_id
          AND op.operator_id=i.issuer_id AND o.kind='completion'
          AND (v.award_class_id IS NULL OR ce.class_id=v.award_class_id)
          AND o.is_current AND o.completion_policy_version_id IS NOT NULL
          AND ce.state='completed' AND o.decided_at<=i.issued_at
      ) THEN 'source_invalid'
      WHEN v.award_deployment_id IS NOT NULL AND (
        NOT EXISTS (SELECT 1 FROM public.enrollments e WHERE e.id=i.award_enrollment_id
          AND e.person_id=i.person_id AND e.deployment_id=v.award_deployment_id
          AND e.state IN ('active','completed'))
        OR NOT EXISTS(SELECT 1 FROM public.credential_version_class_requirements r WHERE r.credential_version_id=v.id)
        OR (v.requires_completion AND EXISTS (
          SELECT 1 FROM public.credential_version_class_requirements r
          WHERE r.credential_version_id=v.id AND NOT EXISTS (
            SELECT 1 FROM public.credential_outcome_evidence pin
            JOIN public.class_outcomes o ON o.id=pin.outcome_id
            JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
            WHERE pin.issuance_id=i.id AND ce.enrollment_id=i.award_enrollment_id
              AND ce.class_id=r.class_id AND ce.state='completed' AND o.kind='completion'
              AND o.is_current AND o.completion_policy_version_id IS NOT NULL
              AND o.decided_at<=i.issued_at
          )
        ))
        OR EXISTS (SELECT 1 FROM public.credential_outcome_evidence pin
          JOIN public.class_outcomes o ON o.id=pin.outcome_id
          JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
          WHERE pin.issuance_id=i.id AND (
            NOT v.requires_completion OR ce.enrollment_id IS DISTINCT FROM i.award_enrollment_id
            OR NOT EXISTS (SELECT 1 FROM public.credential_version_class_requirements r
              WHERE r.credential_version_id=v.id AND r.class_id=ce.class_id)
          ))
        OR EXISTS (SELECT 1 FROM public.credential_time_pins pin
          JOIN public.verified_learning_time vt ON vt.id=pin.verified_time_id
          WHERE pin.issuance_id=i.id AND (
            v.requires_completion OR vt.enrollment_id IS DISTINCT FROM i.award_enrollment_id
            OR vt.verified_by IN (i.issued_by,i.person_id)
            OR NOT EXISTS (SELECT 1 FROM public.class_enrollments ce
              JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
              WHERE ce.id=vt.class_enrollment_id AND r.credential_version_id=v.id
                AND ce.enrollment_id=i.award_enrollment_id)
          ))
      ) THEN 'source_invalid'
      WHEN v.award_kind IS NOT NULL AND (i.snapshot->>'kind' IS DISTINCT FROM v.award_kind
        OR nullif(i.snapshot->>'title','') IS NULL OR nullif(i.snapshot->>'issuerName','') IS NULL
        OR nullif(i.snapshot->>'recipientName','') IS NULL OR nullif(i.snapshot->>'classTitle','') IS NULL)
        THEN 'source_invalid'
      WHEN EXISTS (
        SELECT 1 FROM public.credential_outcome_evidence pin
        JOIN public.class_outcomes o ON o.id=pin.outcome_id
        JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
        JOIN public.operations op ON op.id=ce.operation_id
        WHERE pin.issuance_id=i.id AND (
          NOT o.is_current OR ce.person_id<>i.person_id
          OR op.operator_id<>i.issuer_id OR o.decided_at>i.issued_at
        )
      ) THEN 'source_invalid'
      WHEN EXISTS (
        SELECT 1 FROM public.credential_time_pins pin
        JOIN public.verified_learning_time vt ON vt.id=pin.verified_time_id
        JOIN public.enrollments e ON e.id=vt.enrollment_id
        JOIN public.deployments dep ON dep.id=e.deployment_id
        JOIN public.operations op ON op.id=dep.operation_id
        WHERE pin.issuance_id=i.id AND (
          NOT vt.is_current OR vt.decision<>'verified'
          OR e.person_id<>i.person_id OR op.operator_id<>i.issuer_id
          OR vt.verified_at>i.issued_at
        )
      ) THEN 'source_invalid'
      WHEN NOT v.requires_completion AND NOT EXISTS (
        SELECT 1 FROM public.credential_time_pins pin WHERE pin.issuance_id=i.id
      ) THEN 'source_invalid'
      WHEN v.minimum_verified_minutes IS NOT NULL AND (
        SELECT coalesce(sum(vt.minutes),0)
        FROM public.verified_learning_time vt
        WHERE vt.id IN (SELECT pin.verified_time_id FROM public.credential_time_pins pin
                        WHERE pin.issuance_id=i.id)
      )<v.minimum_verified_minutes THEN 'source_invalid'
      ELSE 'current'
    END
  FROM public.credential_issuances i
  JOIN public.credential_versions v ON v.id=i.credential_version_id
  JOIN public.credential_definitions d ON d.id=v.definition_id
  WHERE i.id=p_issuance
$$;
REVOKE ALL ON FUNCTION becomuna_auth.credential_status(uuid) FROM PUBLIC;

-- Without an issuer, people read everything issued to them, from any school.
DROP FUNCTION becomuna_auth.my_source_backed_credentials(uuid,integer,uuid,uuid,uuid,uuid);
CREATE FUNCTION becomuna_auth.my_source_backed_credentials(
  p_issuer uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL,
  p_issuance uuid DEFAULT NULL,p_recipient uuid DEFAULT NULL,p_operation uuid DEFAULT NULL
) RETURNS TABLE(
  issuance_id uuid, credential_version_id uuid, person_id uuid,
  issuer_id uuid, issued_at timestamptz, expires_at timestamptz,
  revoked_at timestamptz, supersedes_id uuid, status text,
  award_kind text, title text, class_id uuid, issuer_name text, class_title text, recipient_name text,
  deployment_id uuid, award_source text, verified_minutes text,
  verification_code text, shows_name boolean, may_choose_name boolean,
  summary text, criteria text, skills text[], signatory_name text, signatory_title text,
  delivered_by text, has_logo boolean
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $credential_status$
  SELECT i.id,i.credential_version_id,i.person_id,i.issuer_id,
    i.issued_at,i.expires_at,i.revoked_at,i.supersedes_id,
    becomuna_auth.credential_status(i.id),
    v.award_kind, i.snapshot->>'title', v.award_class_id,
    i.snapshot->>'issuerName', i.snapshot->>'classTitle', i.snapshot->>'recipientName',
    v.award_deployment_id,
    CASE WHEN v.award_class_id IS NOT NULL THEN 'class_completion'
         WHEN v.award_deployment_id IS NOT NULL AND v.requires_completion THEN 'program_completion'
         WHEN v.award_deployment_id IS NOT NULL THEN 'verified_activity_time' END,
    i.snapshot->>'verifiedMinutes',
    CASE WHEN v.award_kind IS NOT NULL THEN i.verification_code END,
    becomuna_auth.credential_shows_name(i.id), becomuna_auth.may_choose_credential_name(i.id),
    v.summary, v.criteria, v.skills, v.signatory_name, v.signatory_title,
    i.snapshot->>'deliveredBy', i.snapshot ? 'logoUploadId'
  FROM public.credential_issuances i
  JOIN public.credential_versions v ON v.id=i.credential_version_id
  JOIN public.credential_definitions d ON d.id=v.definition_id
  WHERE becomuna_auth.actor() IS NOT NULL
    AND i.person_id=coalesce(p_recipient,becomuna_auth.actor())
    AND (i.person_id=becomuna_auth.actor() OR (
      v.award_kind IS NOT NULL AND p_operation IS NOT NULL
      AND EXISTS (SELECT 1 FROM public.deployments dp WHERE dp.operation_id=p_operation
          AND (dp.id=v.award_deployment_id OR EXISTS (SELECT 1 FROM public.classes cl WHERE cl.id=v.award_class_id AND cl.deployment_id=dp.id)))
      AND becomuna_auth.can_guardian_read_achievement(i.person_id,p_operation,'credentials')
    ))
    AND (p_operation IS NULL OR EXISTS (
      SELECT 1 FROM public.deployments dp WHERE dp.operation_id=p_operation
        AND (dp.id=v.award_deployment_id OR EXISTS (SELECT 1 FROM public.classes cl WHERE cl.id=v.award_class_id AND cl.deployment_id=dp.id))
    ))
    AND (i.issuer_id=p_issuer OR (p_issuer IS NULL AND i.person_id=becomuna_auth.actor()))
    AND i.issued_at<=transaction_timestamp()
    AND (v.requires_completion OR v.minimum_verified_minutes IS NOT NULL)
    AND (p_after IS NULL OR i.id>p_after)
    AND (p_issuance IS NULL OR i.id=p_issuance)
  ORDER BY i.id
  LIMIT greatest(1,least(coalesce(p_limit,50),101))
$credential_status$;
REVOKE ALL ON FUNCTION becomuna_auth.my_source_backed_credentials(uuid,integer,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_source_backed_credentials(uuid,integer,uuid,uuid,uuid,uuid) TO becomuna_app;

-- The code is the only authority. It says nothing about the class, the site,
-- results or other awards, and never why an award was withdrawn.
CREATE FUNCTION becomuna_auth.verify_credential(p_code text) RETURNS TABLE(
  title text,kind text,award_source text,issuer_name text,recipient_name text,
  issued_at timestamptz,expires_at timestamptz,status text,
  summary text,criteria text,skills text[],signatory_name text,signatory_title text,
  delivered_by text
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT i.snapshot->>'title',v.award_kind,
    CASE WHEN v.award_class_id IS NOT NULL THEN 'class_completion'
      WHEN v.requires_completion THEN 'program_completion' ELSE 'verified_activity_time' END,
    i.snapshot->>'issuerName',
    CASE WHEN s.status IN ('current','expired') AND becomuna_auth.credential_shows_name(i.id)
      THEN i.snapshot->>'recipientName' END,
    i.issued_at,i.expires_at,s.status,v.summary,v.criteria,v.skills,v.signatory_name,v.signatory_title,
    i.snapshot->>'deliveredBy'
  FROM credential_issuances i JOIN credential_versions v ON v.id=i.credential_version_id
  CROSS JOIN LATERAL (SELECT becomuna_auth.credential_status(i.id) AS status) s
  WHERE i.verification_code=p_code AND v.award_kind IS NOT NULL AND i.issued_at<=now()
$$;
REVOKE ALL ON FUNCTION becomuna_auth.verify_credential(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.verify_credential(text) TO becomuna_app;

-- 5. Issued as soon as it is earned ------------------------------------------
-- Recording a completion or verified time issues every published award it earns,
-- in the name of the person who approved that award. A corrected completion or
-- time decision replaces the award made from the earlier one. An award somebody withdrew is never brought back.
-- The conditions are those of issue_class_completion_award and
-- issue_deployment_award; an award that cannot be issued is left to staff and
-- never stops the completion or time from being recorded. As when staff issue,
-- time counts only when someone other than the issuer and the learner verified it.
CREATE FUNCTION becomuna_auth.issue_earned_award(p_version uuid,p_class_enrollment uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE ver public.credential_versions%ROWTYPE; def public.credential_definitions%ROWTYPE;
  ce public.class_enrollments%ROWTYPE; head record; outcomes uuid[]; decided timestamptz; required integer;
  program uuid; times uuid[]; minutes numeric; issued timestamptz; award uuid:=gen_random_uuid();
BEGIN
  SELECT * INTO ver FROM public.credential_versions WHERE id=p_version;
  -- Serializes with staff issuing the same award and with the completion of
  -- another class the same program award needs.
  SELECT * INTO def FROM public.credential_definitions WHERE id=ver.definition_id FOR UPDATE;
  SELECT * INTO ver FROM public.credential_versions WHERE id=p_version FOR SHARE;
  SELECT * INTO ce FROM public.class_enrollments WHERE id=p_class_enrollment;
  IF ver.state<>'published' OR ver.award_approver_id IS NULL OR ver.award_approver_id=ce.person_id
     OR def.issuer_id IS DISTINCT FROM (SELECT operator_id FROM public.operations WHERE id=ce.operation_id) THEN
    RETURN NULL;
  END IF;
  IF ver.award_deployment_id IS NOT NULL THEN
    SELECT e.id INTO program FROM public.enrollments e WHERE e.id=ce.enrollment_id AND e.person_id=ce.person_id
      AND e.deployment_id=ver.award_deployment_id AND e.state IN ('active','completed');
    IF program IS NULL THEN RETURN NULL; END IF;
  END IF;
  IF NOT ver.requires_completion THEN
    SELECT array_agg(vt.id ORDER BY vt.id),sum(vt.minutes),max(vt.verified_at) INTO times,minutes,decided
    FROM public.verified_learning_time vt JOIN public.class_enrollments c ON c.id=vt.class_enrollment_id
    JOIN public.credential_version_class_requirements r ON r.class_id=c.class_id AND r.credential_version_id=ver.id
    WHERE vt.enrollment_id=program AND c.enrollment_id=program AND c.person_id=ce.person_id
      AND vt.is_current AND vt.decision='verified' AND vt.verified_by NOT IN (ver.award_approver_id,ce.person_id);
    IF minutes IS NULL OR ver.minimum_verified_minutes IS NULL OR minutes<ver.minimum_verified_minutes THEN RETURN NULL; END IF;
  ELSE
  SELECT array_agg(x.id ORDER BY x.id),max(x.decided_at) INTO outcomes,decided FROM (
    SELECT DISTINCT ON (c.class_id) o.id,o.decided_at FROM public.class_enrollments c
    JOIN public.class_outcomes o ON o.class_enrollment_id=c.id
    WHERE c.person_id=ce.person_id AND c.state='completed' AND o.kind='completion' AND o.is_current
      AND o.completion_policy_version_id IS NOT NULL
      AND CASE WHEN program IS NULL THEN c.id=ce.id ELSE c.enrollment_id=program AND EXISTS (
        SELECT 1 FROM public.credential_version_class_requirements r WHERE r.credential_version_id=ver.id AND r.class_id=c.class_id) END
    ORDER BY c.class_id,o.decided_at DESC,o.id
  ) x;
  SELECT CASE WHEN program IS NULL THEN 1 ELSE count(*) END INTO required
    FROM public.credential_version_class_requirements r WHERE r.credential_version_id=ver.id;
  IF required=0 OR coalesce(cardinality(outcomes),0)<>required THEN RETURN NULL; END IF;
  END IF;
  SELECT i.id,becomuna_auth.credential_status(i.id) AS status INTO head FROM public.credential_issuances i
    JOIN public.credential_versions v ON v.id=i.credential_version_id
    WHERE v.definition_id=def.id AND i.person_id=ce.person_id
      AND CASE WHEN program IS NULL THEN EXISTS (SELECT 1 FROM public.credential_outcome_evidence e
          JOIN public.class_outcomes o ON o.id=e.outcome_id WHERE e.issuance_id=i.id AND o.class_enrollment_id=ce.id)
        ELSE i.award_enrollment_id=program END
      AND NOT EXISTS (SELECT 1 FROM public.credential_issuances n WHERE n.supersedes_id=i.id);
  IF FOUND AND head.status<>'source_invalid' THEN RETURN NULL; END IF;
  issued:=greatest(transaction_timestamp(),decided);
  INSERT INTO public.credential_issuances(id,credential_version_id,person_id,issued_by,issued_at,snapshot,
    issuer_id,verification_code,supersedes_id,award_enrollment_id)
  VALUES(award,ver.id,ce.person_id,ver.award_approver_id,issued,
    jsonb_build_object('kind',ver.award_kind,'title',def.title,'automatic',true,
      'issuerName',(SELECT name FROM public.organizations WHERE id=def.issuer_id),
      'recipientName',(SELECT concat_ws(' ',given_name,family_name) FROM public.persons WHERE id=ce.person_id))
    ||CASE WHEN program IS NULL THEN jsonb_build_object('classId',ce.class_id,'outcomeId',outcomes[1],
        'classTitle',(SELECT title FROM public.classes WHERE id=ce.class_id))
      ELSE jsonb_build_object('deploymentId',ver.award_deployment_id,'verifiedMinutes',minutes,
        'source',CASE WHEN ver.requires_completion THEN 'program_completion' ELSE 'verified_activity_time' END,
        'classTitle',(SELECT name FROM public.deployments WHERE id=ver.award_deployment_id)) END,
    def.issuer_id,gen_random_uuid()::text,head.id,program);
  INSERT INTO public.credential_outcome_evidence(id,issuance_id,outcome_id)
  SELECT gen_random_uuid(),award,x FROM unnest(outcomes) x;
  INSERT INTO public.credential_time_pins(id,issuance_id,verified_time_id)
  SELECT gen_random_uuid(),award,x FROM unnest(times) x;
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details)
  VALUES(gen_random_uuid(),ver.award_approver_id,'credential.issue','credential_issuance',award,issued,'{"automatic":true}');
  RETURN award;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.issue_earned_award(uuid,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.issue_awards_when_earned() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE version uuid; recorder uuid;
BEGIN
  IF TG_TABLE_NAME='class_outcomes' THEN recorder:=NEW.actor_id; ELSE recorder:=NEW.verified_by; END IF;
  FOR version IN
    SELECT v.id FROM public.credential_versions v
    JOIN public.class_enrollments ce ON ce.id=NEW.class_enrollment_id
    WHERE v.state='published' AND v.award_kind IS NOT NULL AND v.issues_automatically
      AND v.requires_completion=(TG_TABLE_NAME='class_outcomes')
      AND (v.award_class_id=ce.class_id OR EXISTS (SELECT 1 FROM public.credential_version_class_requirements r
        WHERE r.credential_version_id=v.id AND r.class_id=ce.class_id AND v.award_deployment_id=ce.deployment_id))
    ORDER BY v.definition_id
  LOOP
    BEGIN
      PERFORM becomuna_auth.issue_earned_award(version,NEW.class_enrollment_id);
    EXCEPTION WHEN check_violation THEN
      -- The award's end date has passed or its named issuer is gone.
      INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details)
      VALUES(gen_random_uuid(),recorder,'credential.issue_skipped','credential_version',version,now(),
        jsonb_build_object('reason',SQLERRM,CASE TG_TABLE_NAME WHEN 'class_outcomes' THEN 'outcomeId' ELSE 'verifiedTimeId' END,NEW.id));
    END;
  END LOOP;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.issue_awards_when_earned() FROM PUBLIC,becomuna_app;
-- Deferred: the enrollment is marked complete after its decision is written.
CREATE CONSTRAINT TRIGGER class_completion_issues_awards AFTER INSERT ON public.class_outcomes
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.kind='completion')
EXECUTE FUNCTION becomuna_auth.issue_awards_when_earned();
-- A voided decision counts too: what is left may still earn a replacement.
CREATE CONSTRAINT TRIGGER verified_time_issues_awards AFTER INSERT ON public.verified_learning_time
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.class_enrollment_id IS NOT NULL)
EXECUTE FUNCTION becomuna_auth.issue_awards_when_earned();

-- 6. Badges as Open Badges 3.0 -------------------------------------------------
-- What the API needs to sign a badge for whoever may read that award. The email
-- only where the learner or a minor's guardian allowed the name.
CREATE FUNCTION becomuna_auth.badge_recipient(p_issuer uuid,p_issuance uuid,p_recipient uuid,p_operation uuid)
RETURNS TABLE(issuer_organization_id uuid,recipient_email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT coalesce((i.snapshot->>'issuerOrganizationId')::uuid,i.issuer_id),
    CASE WHEN c.shows_name THEN (SELECT lower(btrim(pc.value)) FROM person_contacts pc
      WHERE pc.person_id=i.person_id AND pc.kind='email' AND pc.verified_at IS NOT NULL
      ORDER BY pc.verified_at DESC,pc.id LIMIT 1) END
  FROM becomuna_auth.my_source_backed_credentials(p_issuer,1,NULL,p_issuance,p_recipient,p_operation) c
  JOIN credential_issuances i ON i.id=c.issuance_id
  WHERE c.award_kind='digital_badge' AND c.status='current'
$$;
REVOKE ALL ON FUNCTION becomuna_auth.badge_recipient(uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.badge_recipient(uuid,uuid,uuid,uuid) TO becomuna_app;

-- For anyone holding a badge. An expired badge was not withdrawn: it carries
-- its own end date.
CREATE FUNCTION becomuna_auth.badge_status(p_code text)
RETURNS TABLE(issuer_organization_id uuid,issuer_name text,issued_at timestamptz,revoked boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT coalesce((i.snapshot->>'issuerOrganizationId')::uuid,i.issuer_id),i.snapshot->>'issuerName',i.issued_at,
    becomuna_auth.credential_status(i.id) NOT IN ('current','expired')
  FROM credential_issuances i JOIN credential_versions v ON v.id=i.credential_version_id
  WHERE i.verification_code=p_code AND v.award_kind='digital_badge' AND i.issued_at<=now()
$$;
REVOKE ALL ON FUNCTION becomuna_auth.badge_status(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.badge_status(text) TO becomuna_app;

-- Only an organization that a badge already names.
CREATE FUNCTION becomuna_auth.badge_issuer_name(p_organization uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT o.name FROM organizations o WHERE o.id=p_organization AND EXISTS (
    SELECT 1 FROM credential_issuances i JOIN credential_versions v ON v.id=i.credential_version_id
    WHERE v.award_kind='digital_badge' AND coalesce(i.snapshot->>'issuerOrganizationId',i.issuer_id::text)=p_organization::text)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.badge_issuer_name(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.badge_issuer_name(uuid) TO becomuna_app;
CREATE INDEX credential_issuances_award_issuer ON public.credential_issuances(
  (coalesce(snapshot->>'issuerOrganizationId',issuer_id::text)));

-- 7. Verified hours ------------------------------------------------------------
-- The site delivering a session: the one its rooms belong to. Without a room, an
-- in-person session belongs to its program's only physical site.
CREATE FUNCTION becomuna_auth.session_learning_site(p_occurrence uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH occurrence AS (
    SELECT cs.event_id,cs.delivery_mode,c.deployment_id FROM class_sessions cs JOIN classes c ON c.id=cs.class_id WHERE cs.id=p_occurrence
  ), rooms AS (
    SELECT DISTINCT s.site_id FROM occurrence o JOIN resource_reservations rr ON rr.event_id=o.event_id
    JOIN spaces s ON s.id=rr.space_id WHERE rr.state IN ('confirmed','released') AND s.kind<>'virtual'
  ), planned AS (
    SELECT ds.site_id FROM occurrence o JOIN deployment_sites ds ON ds.deployment_id=o.deployment_id
    JOIN sites s ON s.id=ds.site_id AND s.kind='physical' WHERE o.delivery_mode<>'online_live'
  )
  SELECT CASE (SELECT count(*) FROM rooms)
    WHEN 1 THEN (SELECT site_id FROM rooms)
    WHEN 0 THEN (SELECT min(site_id::text)::uuid FROM planned HAVING count(*)=1) END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.session_learning_site(uuid) FROM PUBLIC;

-- The leader of that site, or whoever manages the organization running the class.
-- A leader's role may cover the site alone, so the selected workspace has to be
-- the organization that runs the class or owns the site, not the operation.
CREATE FUNCTION becomuna_auth.may_confirm_learning_hours(p_operation uuid,p_site uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH workspace AS (SELECT nullif(current_setting('becomuna.workspace_organization_id',true),'')::uuid AS id)
  SELECT EXISTS (SELECT 1 FROM entity_refs r WHERE r.kind='site' AND r.site_id=p_site
      AND becomuna_auth.actor_covers(r.id,'manage_organization')
      AND EXISTS (SELECT 1 FROM workspace w WHERE w.id IS NULL OR w.id IN (
        (SELECT o.operator_id FROM operations o WHERE o.id=p_operation),(SELECT s.owner_id FROM sites s WHERE s.id=p_site))))
    OR EXISTS (SELECT 1 FROM operations o CROSS JOIN workspace w WHERE o.id=p_operation AND (w.id IS NULL OR w.id=o.operator_id)
      AND becomuna_auth.actor_has_organization_permission(o.operator_id,'manage_organization'))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.may_confirm_learning_hours(uuid,uuid) FROM PUBLIC;

-- Each learner's attendance beside the time standing for it. Someone present is
-- proposed the scheduled length; late and partial attendance needs a person to
-- say how long. Attendance a learner recorded for themself proposes nothing.
CREATE FUNCTION becomuna_auth.session_learning_time(p_occurrence uuid) RETURNS TABLE(
  participant_id uuid,class_enrollment_id uuid,enrollment_id uuid,learner_id uuid,learner_name text,
  attendance_id uuid,attendance_state text,attended boolean,proposed_minutes integer,
  time_id uuid,source_key text,decision text,minutes numeric,note text,confirmed_by uuid,confirmed_at timestamptz,waiting boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT sp.id,ce.id,ce.enrollment_id,ce.person_id,concat_ws(' ',p.given_name,p.family_name),
    a.id,a.state,x.attended,
    CASE WHEN NOT x.attended THEN 0
      WHEN a.state='present' THEN greatest(1,round(extract(epoch FROM ev.ends_at-ev.starts_at)/60))::integer END,
    t.id,t.source_key,t.decision,t.minutes,t.methodology,t.verified_by,t.verified_at,
    CASE WHEN x.attended THEN t.attendance_id IS DISTINCT FROM a.id ELSE coalesce(t.decision='verified',false) END
  FROM session_participants sp
  JOIN class_sessions cs ON cs.id=sp.session_id
  JOIN calendar_events ev ON ev.id=cs.event_id
  JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
  JOIN persons p ON p.id=ce.person_id
  JOIN session_attendance a ON a.participant_id=sp.id AND a.is_current
  CROSS JOIN LATERAL (SELECT a.state IN ('present','late','partial') AND a.recorded_by<>ce.person_id AS attended) x
  LEFT JOIN LATERAL (
    SELECT v.* FROM verified_learning_time v JOIN session_attendance prior ON prior.id=v.attendance_id
    WHERE v.enrollment_id=ce.enrollment_id AND v.is_current AND prior.participant_id=sp.id
    ORDER BY v.verified_at DESC,v.id LIMIT 1
  ) t ON true
  WHERE sp.session_id=p_occurrence
$$;
REVOKE ALL ON FUNCTION becomuna_auth.session_learning_time(uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.learning_hours_sessions(
  p_operation uuid,p_site uuid,p_waiting boolean,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(occurrence_id uuid,class_title text,starts_at timestamptz,ends_at timestamptz,site_name text,
  attended integer,waiting integer,confirmed_minutes integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE selected uuid:=nullif(current_setting('becomuna.workspace_organization_id',true),'')::uuid;
BEGIN
  IF p_operation IS NOT NULL THEN PERFORM becomuna_auth.require_workspace_operation(p_operation); END IF;
  RETURN QUERY
  SELECT cs.id,c.title,ev.starts_at,ev.ends_at,s.name,n.attended,n.waiting,n.minutes
  FROM class_sessions cs JOIN classes c ON c.id=cs.class_id JOIN deployments d ON d.id=c.deployment_id
  JOIN calendar_events ev ON ev.id=cs.event_id
  CROSS JOIN LATERAL (SELECT becomuna_auth.session_learning_site(cs.id) AS id) place
  LEFT JOIN sites s ON s.id=place.id
  CROSS JOIN LATERAL (
    SELECT count(*) FILTER (WHERE t.attended)::integer AS attended,count(*) FILTER (WHERE t.waiting)::integer AS waiting,
      coalesce(sum(t.minutes),0)::integer AS minutes,count(t.time_id) AS decided
    FROM becomuna_auth.session_learning_time(cs.id) t) n
  WHERE (p_operation IS NULL OR d.operation_id=p_operation) AND cs.state IN ('in_progress','completed')
    AND (selected IS NULL OR EXISTS (SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.operator_id=selected)
      OR EXISTS (SELECT 1 FROM sites own WHERE own.id=place.id AND own.owner_id=selected))
    AND (cs.state='completed' OR ev.ends_at<=now())
    AND (p_site IS NULL OR place.id=p_site)
    AND becomuna_auth.may_confirm_learning_hours(d.operation_id,place.id)
    AND CASE WHEN p_waiting THEN n.waiting>0 ELSE n.waiting=0 AND n.decided>0 END
    AND (p_after IS NULL OR (ev.starts_at,cs.id)<(SELECT e.starts_at,x.id FROM class_sessions x JOIN calendar_events e ON e.id=x.event_id WHERE x.id=p_after))
  ORDER BY ev.starts_at DESC,cs.id DESC LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

-- One gate for reading and confirming a session.
CREATE FUNCTION becomuna_auth.require_learning_hours_session(p_occurrence uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE operation uuid;
BEGIN
  SELECT d.operation_id INTO operation FROM class_sessions cs JOIN classes c ON c.id=cs.class_id
  JOIN deployments d ON d.id=c.deployment_id WHERE cs.id=p_occurrence;
  IF operation IS NULL OR NOT becomuna_auth.may_confirm_learning_hours(operation,becomuna_auth.session_learning_site(p_occurrence))
  THEN RAISE EXCEPTION 'learning hours unavailable' USING ERRCODE='insufficient_privilege'; END IF;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_learning_hours_session(uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.learning_hours_roster(p_occurrence uuid) RETURNS TABLE(
  participant_id uuid,learner_id uuid,learner_name text,attendance_id uuid,attendance_state text,
  proposed_minutes integer,time_id uuid,minutes integer,note text,confirmed_by text,confirmed_at timestamptz,
  waiting boolean,may_confirm boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM becomuna_auth.require_learning_hours_session(p_occurrence);
  RETURN QUERY SELECT t.participant_id,t.learner_id,t.learner_name,t.attendance_id,t.attendance_state,t.proposed_minutes,
    t.time_id,t.minutes::integer,t.note,(SELECT concat_ws(' ',p.given_name,p.family_name) FROM persons p WHERE p.id=t.confirmed_by),
    t.confirmed_at,t.waiting,t.learner_id<>becomuna_auth.actor()
  FROM becomuna_auth.session_learning_time(p_occurrence) t ORDER BY t.learner_name,t.participant_id;
END $$;

-- Decides a whole session at once. Repeating a decision adds nothing, changing
-- one supersedes it, and zero minutes voids it. The deferred trigger in 5 then
-- issues what the time earns.
CREATE FUNCTION becomuna_auth.confirm_learning_hours(p_session uuid,p_digest text,p_occurrence uuid,p_entries jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest); entry record; t record;
  held_on date; new_id uuid; written integer:=0;
BEGIN
  PERFORM becomuna_auth.require_learning_hours_session(p_occurrence);
  PERFORM 1 FROM class_sessions WHERE id=p_occurrence FOR UPDATE;
  SELECT (ev.starts_at AT TIME ZONE coalesce(s.timezone,cal.timezone))::date INTO held_on
  FROM class_sessions cs JOIN calendar_events ev ON ev.id=cs.event_id JOIN calendars cal ON cal.id=ev.calendar_id
  LEFT JOIN sites s ON s.id=becomuna_auth.session_learning_site(cs.id)
  WHERE cs.id=p_occurrence AND (cs.state='completed' OR (cs.state='in_progress' AND ev.ends_at<=now()));
  IF held_on IS NULL THEN RAISE EXCEPTION 'learning hours need a finished session' USING ERRCODE='check_violation'; END IF;
  IF EXISTS (SELECT 1 FROM becomuna_auth.session_learning_time(p_occurrence) x WHERE x.waiting AND x.learner_id<>actor_id
    AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset(p_entries) AS e("participantId" uuid) WHERE e."participantId"=x.participant_id))
  THEN RAISE EXCEPTION 'learning hours need every learner' USING ERRCODE='check_violation'; END IF;
  FOR entry IN SELECT * FROM jsonb_to_recordset(p_entries)
    AS e("participantId" uuid,"attendanceId" uuid,"previousId" uuid,minutes integer,reason text) ORDER BY e."participantId"
  LOOP
    SELECT * INTO t FROM becomuna_auth.session_learning_time(p_occurrence) x WHERE x.participant_id=entry."participantId";
    IF NOT FOUND THEN RAISE EXCEPTION 'learning hours unavailable' USING ERRCODE='insufficient_privilege'; END IF;
    IF t.learner_id=actor_id THEN RAISE EXCEPTION 'learning hours are your own' USING ERRCODE='check_violation'; END IF;
    IF entry."attendanceId" IS DISTINCT FROM t.attendance_id THEN
      RAISE EXCEPTION 'learning hours revision conflict' USING ERRCODE='serialization_failure'; END IF;
    IF entry.minutes IS NULL OR entry.minutes NOT BETWEEN 0 AND 1440 OR char_length(entry.reason)>500
      OR (entry.minutes>0 AND NOT t.attended)
    THEN RAISE EXCEPTION 'learning hours do not match attendance' USING ERRCODE='check_violation'; END IF;
    entry.reason:=nullif(btrim(entry.reason),'');
    CONTINUE WHEN NOT t.waiting AND coalesce(t.minutes,0)=entry.minutes AND (entry.reason IS NULL OR entry.reason=t.note);
    IF entry."previousId" IS DISTINCT FROM t.time_id THEN
      RAISE EXCEPTION 'learning hours revision conflict' USING ERRCODE='serialization_failure'; END IF;
    IF entry.reason IS NULL AND (NOT t.waiting OR (t.proposed_minutes IS NOT NULL AND entry.minutes<>t.proposed_minutes))
    THEN RAISE EXCEPTION 'learning hours change needs a reason' USING ERRCODE='check_violation'; END IF;
    UPDATE verified_learning_time SET is_current=false WHERE id=t.time_id;
    new_id:=gen_random_uuid();
    INSERT INTO verified_learning_time(id,enrollment_id,class_enrollment_id,source_key,occurred_on,minutes,methodology,
      attendance_id,verified_by,verified_at,decision,supersedes_id)
    VALUES(new_id,t.enrollment_id,t.class_enrollment_id,coalesce(t.source_key,'session-participant:'||t.participant_id),held_on,entry.minutes,
      coalesce(entry.reason,CASE WHEN NOT t.attended THEN 'Attendance corrected' WHEN t.proposed_minutes IS NULL THEN 'Set from attendance'
        ELSE 'Scheduled class time' END),
      t.attendance_id,actor_id,clock_timestamp(),CASE WHEN entry.minutes>0 THEN 'verified' ELSE 'voided' END,t.time_id);
    written:=written+1;
  END LOOP;
  IF written>0 THEN
    INSERT INTO audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
    VALUES(gen_random_uuid(),actor_id,'learning_hours.confirm','class_session',p_occurrence,now(),jsonb_build_object('decisions',written),p_session);
  END IF;
  RETURN written;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.learning_hours_sessions(uuid,uuid,boolean,integer,uuid),
  becomuna_auth.learning_hours_roster(uuid),becomuna_auth.confirm_learning_hours(uuid,text,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.learning_hours_sessions(uuid,uuid,boolean,integer,uuid),
  becomuna_auth.learning_hours_roster(uuid),becomuna_auth.confirm_learning_hours(uuid,text,uuid,jsonb) TO becomuna_app;
