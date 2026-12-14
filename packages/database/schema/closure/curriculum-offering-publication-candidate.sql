CREATE OR REPLACE FUNCTION becomuna_auth.publish_offering(
  p_session uuid, p_digest text, p_operation uuid, p_program uuid, p_program_version uuid,
  p_offering uuid, p_offering_version uuid, p_program_title text, p_offering_title text,
  p_description text, p_revision integer, p_credit_eligible boolean
) RETURNS TABLE (
  program_id uuid, program_version_id uuid, offering_id uuid, offering_version_id uuid,
  offering_status text, version_state text, credit_eligible boolean, registration_open boolean
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  operator uuid;
  config jsonb := jsonb_build_object('creditEligible', p_credit_eligible);
  existing_program programs%ROWTYPE;
  existing_version offering_versions%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  SELECT operator_id INTO operator FROM operations WHERE id = p_operation AND status = 'active';
  IF operator IS NULL OR p_revision < 1 OR btrim(p_program_title) = '' OR btrim(p_offering_title) = '' OR btrim(p_description) = '' THEN
    RAISE EXCEPTION 'publication payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('program-offering-publication/'||p_offering_version::text,0));
  SELECT * INTO existing_program FROM programs WHERE id = p_program;
  IF NOT FOUND THEN
    INSERT INTO programs (id, publisher_id, title, status)
    VALUES (p_program, operator, p_program_title, 'active');
  ELSIF existing_program.publisher_id <> operator OR existing_program.title <> p_program_title OR existing_program.status <> 'active' THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO program_versions (id, program_id, revision, description, configuration, state, published_at)
  VALUES (p_program_version, p_program, p_revision, p_description, config, 'published', now())
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM program_versions
    WHERE id = p_program_version AND program_id = p_program AND revision = p_revision
      AND description = p_description AND state = 'published'
      AND configuration = config
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO offerings (id, program_id, title, status)
  VALUES (p_offering, p_program, p_offering_title, 'available')
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM offerings
    WHERE id = p_offering AND program_id = p_program AND title = p_offering_title AND status = 'available'
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  SELECT * INTO existing_version FROM offering_versions WHERE id = p_offering_version;
  IF NOT FOUND THEN
    INSERT INTO offering_versions (id, offering_id, program_version_id, revision, configuration, state, published_at)
    VALUES (p_offering_version, p_offering, p_program_version, p_revision, config, 'published', now());
  ELSIF existing_version.offering_id <> p_offering
     OR existing_version.program_version_id <> p_program_version
     OR existing_version.revision <> p_revision
     OR existing_version.state <> 'published'
     OR existing_version.configuration <> config THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY
  SELECT p_program, p_program_version, p_offering, p_offering_version,
         'available'::text, 'published'::text, p_credit_eligible, false;
END $$;

-- Extend the existing publication command atomically; no separate product model.
CREATE FUNCTION becomuna_auth.publish_offering(
 p_session uuid,p_digest text,p_operation uuid,p_program uuid,p_program_version uuid,
 p_offering uuid,p_offering_version uuid,p_program_title text,p_offering_title text,
 p_description text,p_revision integer,p_credit_eligible boolean,p_course_versions uuid[]
) RETURNS TABLE(program_id uuid,program_version_id uuid,offering_id uuid,offering_version_id uuid,
 offering_status text,version_state text,credit_eligible boolean,registration_open boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE v_owner uuid; prior boolean; pins uuid[]; v_course_version uuid;
BEGIN
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
 SELECT operator_id INTO v_owner FROM operations WHERE id=p_operation AND status='active';
 IF v_owner IS NULL OR p_offering_version IS NULL OR p_course_versions IS NULL
   OR cardinality(p_course_versions) NOT BETWEEN 1 AND 100
   OR array_position(p_course_versions,NULL::uuid) IS NOT NULL
   OR (SELECT count(DISTINCT x) FROM unnest(p_course_versions) x)<>cardinality(p_course_versions) THEN
  RAISE EXCEPTION 'invalid offering curriculum' USING ERRCODE='check_violation';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('program-offering-publication/'||p_offering_version::text,0));
 PERFORM id FROM offering_versions WHERE id=p_offering_version FOR UPDATE;
 prior:=FOUND;
 IF prior THEN
  SELECT array_agg(oc.course_version_id ORDER BY oc.position,oc.id) INTO pins
  FROM offering_courses oc WHERE oc.offering_version_id=p_offering_version;
  IF pins IS DISTINCT FROM p_course_versions THEN
   RAISE EXCEPTION 'offering curriculum payload conflict' USING ERRCODE='unique_violation';
  END IF;
 ELSE
  FOREACH v_course_version IN ARRAY ARRAY(SELECT x FROM unnest(p_course_versions) x ORDER BY x) LOOP
   PERFORM cv.id FROM course_versions cv JOIN courses c ON c.id=cv.course_id
   WHERE cv.id=v_course_version AND c.publisher_id=v_owner AND cv.state='published'
    AND EXISTS(SELECT 1 FROM content_manifests m WHERE m.course_version_id=cv.id AND m.published_at<=now())
    AND (SELECT d.decision FROM publication_review_decisions d WHERE d.course_version_id=cv.id ORDER BY d.decided_at DESC,d.id DESC LIMIT 1)='approved'
    AND NOT EXISTS(SELECT 1 FROM content_withdrawals w JOIN content_manifests m ON m.id=w.manifest_id
      WHERE m.course_version_id=cv.id AND w.effective_at<=now())
   FOR SHARE OF cv;
   IF NOT FOUND THEN RAISE EXCEPTION 'curriculum version unavailable to publisher' USING ERRCODE='check_violation'; END IF;
  END LOOP;
 END IF;
 RETURN QUERY SELECT * FROM becomuna_auth.publish_offering(
  p_session,p_digest,p_operation,p_program,p_program_version,p_offering,p_offering_version,
  p_program_title,p_offering_title,p_description,p_revision,p_credit_eligible);
 IF NOT prior THEN
  INSERT INTO offering_courses(id,offering_version_id,course_version_id,required,position)
   SELECT gen_random_uuid(),p_offering_version,x,true,ordinality::integer
   FROM unnest(p_course_versions) WITH ORDINALITY AS ordered(x,ordinality);
 END IF;
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.publish_offering(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text,text,integer,boolean,uuid[]) FROM PUBLIC,becomuna_app,becomuna_api_runtime;
