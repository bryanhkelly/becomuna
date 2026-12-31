-- 0277: files people handed in or attached, and a website's question form.
-- 1. A learner reads which files each of their submissions carries and opens
--    them after the due date; the upload rule ends at the due date and still
--    governs uploading.
-- 2. Assigned staff read the files of an assignment, and changing the list of
--    a draft keeps files a colleague attached.
-- 3. Site managers read a website's published forms, and publishing the
--    question form again adds a version to it instead of a second form.
-- 4. The document behind one of its versions, for the person who may add the
--    next version, by the rule create_uploaded_document_version applies.
-- No table changes.

CREATE OR REPLACE FUNCTION becomuna_auth.my_submitted_files(p_assignment uuid)
RETURNS TABLE(submission_id uuid,operation_id uuid,asset_id uuid,content_type text,byte_size integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT s.id,f.operation_id,f.id,f.content_type,f.byte_size
  FROM public.submissions s
  JOIN public.assignment_recipients ar ON ar.id=s.recipient_id
  JOIN public.assignment_revisions rev ON rev.id=ar.assignment_revision_id
  JOIN public.class_enrollments ce ON ce.id=ar.class_enrollment_id
  JOIN LATERAL (
    SELECT x.id FROM public.submission_revisions x WHERE x.submission_id=s.id
    ORDER BY x.revision DESC LIMIT 1
  ) r ON true
  JOIN public.submission_assets sa ON sa.revision_id=r.id
  JOIN public.file_upload_intents f ON f.activated_asset_id=sa.asset_id
    AND f.recipient_id=ar.id AND f.actor_id=ce.person_id AND f.state='verified'
  WHERE rev.assignment_id=p_assignment AND ce.person_id=becomuna_auth.actor()
  ORDER BY s.id,sa.created_at,sa.id
$$;

-- A file the caller themselves handed in. Nothing for anyone else's file, or
-- for an upload that was never submitted.
CREATE OR REPLACE FUNCTION becomuna_auth.read_own_submitted_file(
  p_session uuid,p_digest text,p_operation uuid,p_upload uuid
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_actor uuid;
BEGIN
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  RETURN QUERY
  SELECT f.* FROM public.file_upload_intents f
  JOIN public.operations o ON o.id=f.operation_id AND o.operator_id=f.organization_id
  WHERE f.id=p_upload AND f.operation_id=p_operation AND f.actor_id=v_actor
    AND f.state='verified'
    AND EXISTS (
      SELECT 1 FROM public.submission_assets sa
      JOIN public.submission_revisions sr ON sr.id=sa.revision_id
      JOIN public.submissions s ON s.id=sr.submission_id
      JOIN public.assignment_recipients ar ON ar.id=s.recipient_id
      JOIN public.class_enrollments ce ON ce.id=ar.class_enrollment_id
      WHERE sa.asset_id=f.activated_asset_id AND sr.submitted_at IS NOT NULL
        AND ar.id=f.recipient_id AND ce.person_id=v_actor
        AND ce.operation_id=f.operation_id
    );
END $$;

-- The files of each assignment's current revision, for the same staff
-- staff_class_assignments answers.
CREATE OR REPLACE FUNCTION becomuna_auth.staff_assignment_files(p_class uuid,p_assignments uuid[])
RETURNS TABLE(assignment_id uuid,asset_id uuid,content_type text,byte_size integer,own boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT a.id,f.id,f.content_type,f.byte_size,f.actor_id=becomuna_auth.actor()
  FROM public.assignments a
  JOIN LATERAL (
    SELECT ar.id FROM public.assignment_revisions ar WHERE ar.assignment_id=a.id
    ORDER BY ar.revision DESC LIMIT 1
  ) r ON true
  JOIN public.assignment_revision_assets ra ON ra.revision_id=r.id
  JOIN public.file_upload_intents f ON f.activated_asset_id=ra.asset_id AND f.state='verified'
  WHERE a.class_id=p_class AND a.id=ANY(p_assignments)
    AND EXISTS (
      SELECT 1 FROM public.class_staff_assignments ca
      WHERE ca.class_id=p_class AND ca.person_id=becomuna_auth.actor()
        AND ca.role IN ('teacher','instructor','grader')
        AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
    )
  ORDER BY a.id,ra.position
$$;

-- The only change: a file already on this draft may stay, whoever added it.
CREATE OR REPLACE FUNCTION becomuna_auth.set_assignment_files(p_session uuid, p_digest text, p_class uuid, p_assignment uuid, p_revision uuid, p_expected uuid[], p_uploads uuid[])
 RETURNS TABLE(asset_id uuid, "position" integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    IF v_asset<>ALL(v_prior) AND NOT EXISTS (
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
END $function$;

-- The published version of each open form of a website.
CREATE OR REPLACE FUNCTION becomuna_auth.ws06_website_forms(
  p_organization uuid,p_operation uuid,p_site uuid,p_website uuid
) RETURNS TABLE(id uuid,kind text,version_id uuid,revision integer,consent_text text,published_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE target uuid;
BEGIN
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF NOT EXISTS (
    SELECT 1 FROM websites w JOIN website_bindings b ON b.website_id=w.id
    WHERE w.id=p_website AND w.owner_id=p_organization AND b.entity_id=target
  ) THEN
    RAISE EXCEPTION 'website not found' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT f.id,f.kind,v.id,v.revision,v.consent_text,v.created_at
  FROM website_forms f
  JOIN LATERAL (
    SELECT x.* FROM website_form_versions x
    WHERE x.form_id=f.id AND x.state='published' ORDER BY x.revision DESC LIMIT 1
  ) v ON true
  WHERE f.website_id=p_website AND f.state='active'
  ORDER BY v.created_at DESC,f.id LIMIT 50;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_publish_website_form(p_session uuid, p_digest text, p_organization uuid, p_operation uuid, p_site uuid, p_website uuid, p_form uuid, p_version uuid, p_kind text, p_configuration jsonb, p_consent_text text)
 RETURNS TABLE(id uuid, version_id uuid, revision integer, state text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE target uuid; form website_forms%ROWTYPE; version website_form_versions%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF p_kind NOT IN ('inquiry','interest','registration','application','contact','other')
    OR coalesce(p_configuration,'null'::jsonb)='null'::jsonb THEN
    RAISE EXCEPTION 'invalid website form' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM websites w JOIN website_bindings b ON b.website_id=w.id
    WHERE w.id=p_website AND w.owner_id=p_organization AND b.entity_id=target
  ) THEN
    RAISE EXCEPTION 'website not found' USING ERRCODE='42501';
  END IF;
  -- One publish at a time for a website, so two first publishes cannot make
  -- two forms.
  PERFORM 1 FROM websites w WHERE w.id=p_website FOR UPDATE;
  SELECT * INTO version FROM website_form_versions v WHERE v.id=p_version;
  IF FOUND THEN
    -- A repeated request answers with the form its first attempt changed.
    SELECT * INTO form FROM website_forms f WHERE f.id=version.form_id;
  ELSE
    SELECT * INTO form FROM website_forms f WHERE f.id=p_form;
    IF NOT FOUND AND p_kind='inquiry' THEN
      SELECT * INTO form FROM website_forms f
      WHERE f.website_id=p_website AND f.kind='inquiry' AND f.state='active'
      ORDER BY f.created_at DESC,f.id DESC LIMIT 1;
    END IF;
  END IF;
  IF form.id IS NULL THEN
    INSERT INTO website_forms(id,website_id,kind,configuration,state)
    VALUES(p_form,p_website,p_kind,p_configuration,'active') RETURNING * INTO form;
  ELSIF form.website_id IS DISTINCT FROM p_website OR form.kind IS DISTINCT FROM p_kind THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
  END IF;
  IF version.id IS NULL THEN
    INSERT INTO website_form_versions(id,form_id,revision,configuration,consent_text,state)
    VALUES(
      p_version,form.id,
      (SELECT coalesce(max(v.revision),0)+1 FROM website_form_versions v WHERE v.form_id=form.id),
      p_configuration,p_consent_text,'published'
    ) RETURNING * INTO version;
    -- The hosted page shows its question form only when there is exactly one.
    IF p_kind='inquiry' THEN
      UPDATE website_forms f SET state='closed'
      WHERE f.website_id=p_website AND f.kind='inquiry' AND f.state='active' AND f.id<>form.id;
    END IF;
  ELSIF version.form_id IS DISTINCT FROM form.id
    OR version.configuration IS DISTINCT FROM p_configuration
    OR version.consent_text IS DISTINCT FROM p_consent_text THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
  END IF;
  RETURN QUERY SELECT form.id,version.id,version.revision,version.state;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.read_own_uploaded_document(
  p_session uuid,p_digest text,p_operation uuid,p_version uuid
) RETURNS TABLE(document_id uuid,title text,revision integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_actor uuid;
BEGIN
  v_actor := becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog'
  );
  RETURN QUERY
  SELECT d.id,d.title,(SELECT max(head.revision) FROM public.document_versions head WHERE head.document_id=d.id)
  FROM public.document_versions chosen
  JOIN public.documents d ON d.id=chosen.document_id AND d.classification='restricted'
  JOIN public.operations o ON o.id=p_operation AND o.operator_id=d.owner_id
  WHERE chosen.id=p_version AND EXISTS (
    SELECT 1 FROM public.document_versions first
    JOIN public.file_upload_intents u ON u.activated_asset_id=first.asset_id
    WHERE first.document_id=d.id AND first.revision=1
      AND u.operation_id=p_operation AND u.actor_id=v_actor
  );
END $$;

REVOKE ALL ON FUNCTION
  becomuna_auth.my_submitted_files(uuid),
  becomuna_auth.read_own_submitted_file(uuid,text,uuid,uuid),
  becomuna_auth.staff_assignment_files(uuid,uuid[]),
  becomuna_auth.ws06_website_forms(uuid,uuid,uuid,uuid),
  becomuna_auth.read_own_uploaded_document(uuid,text,uuid,uuid)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.my_submitted_files(uuid),
  becomuna_auth.read_own_submitted_file(uuid,text,uuid,uuid),
  becomuna_auth.staff_assignment_files(uuid,uuid[]),
  becomuna_auth.ws06_website_forms(uuid,uuid,uuid,uuid),
  becomuna_auth.read_own_uploaded_document(uuid,text,uuid,uuid)
TO becomuna_app;
