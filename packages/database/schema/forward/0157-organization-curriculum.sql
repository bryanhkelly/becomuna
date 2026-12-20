-- An organization's own curriculum: a list and a detail.
--
-- Curriculum is authored by an operation of an organization, reviewed,
-- published and adopted by classes. Until now an organization could not list
-- the courses it publishes, so the curriculum screen had nothing to show
-- before a course was bought or adopted. Two reads close that gap:
--
-- * list_organization_curriculum lists the courses whose publisher is the
--   organization, with their latest version, the latest published version,
--   the number of versions and the units in the latest version. The most
--   recently changed course comes first: the order is the creation time of
--   the latest version, then the course id. The page key is the course id of
--   the last row; a key that is not a course of the organization is refused.
--   An optional search matches the course title or code, ignoring case.
-- * get_organization_curriculum reads one course of the organization: its
--   versions (newest revision first) with the latest review decision of
--   each, the units of the latest version in order with their lesson and
--   activity counts, and the current curriculum adoptions of classes run by
--   the organization's own operations. Classes of other organizations that
--   adopted a licensed copy are not listed. A course of another organization
--   reads as nothing.
--
-- Read only. Authority is the curriculum library authority of the
-- marketplace reads (0071): an active organization, the organization-wide
-- workspace when one is selected, and manage_organization, write_catalog,
-- write_finance or read_finance in the organization. No table changes.

CREATE FUNCTION becomuna_auth.list_organization_curriculum(
  p_session uuid, p_digest text, p_organization uuid, p_search text, p_limit integer, p_after uuid
) RETURNS TABLE(course_id uuid, title text, code text, latest_version_id uuid, latest_revision integer,
  latest_state text, published_version_id uuid, published_revision integer, version_count integer,
  unit_count integer, updated_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE
  v_search text := lower(nullif(btrim(coalesce(p_search,'')),''));
  v_after_at timestamptz;
BEGIN
  PERFORM becomuna_auth.require_curriculum_library_actor(p_session,p_digest,p_organization);
  IF length(coalesce(p_search,''))>200 THEN
    RAISE EXCEPTION 'search exceeds limit' USING ERRCODE='invalid_parameter_value';
  END IF;
  IF p_after IS NOT NULL THEN
    SELECT v.created_at INTO v_after_at
    FROM courses c JOIN course_versions v ON v.course_id=c.id
    WHERE c.id=p_after AND c.publisher_id=p_organization
    ORDER BY v.revision DESC LIMIT 1;
    IF v_after_at IS NULL THEN
      RAISE EXCEPTION 'curriculum page key is invalid' USING ERRCODE='invalid_parameter_value';
    END IF;
  END IF;
  RETURN QUERY
  SELECT c.id, c.title, c.code, latest.id, latest.revision, latest.state,
    published.id, published.revision,
    (SELECT count(*)::integer FROM course_versions v WHERE v.course_id=c.id),
    (SELECT count(*)::integer FROM course_units u WHERE u.course_version_id=latest.id),
    latest.created_at
  FROM courses c
  JOIN LATERAL (
    SELECT v.id, v.revision, v.state, v.created_at FROM course_versions v
    WHERE v.course_id=c.id ORDER BY v.revision DESC LIMIT 1
  ) latest ON true
  LEFT JOIN LATERAL (
    SELECT v.id, v.revision FROM course_versions v
    WHERE v.course_id=c.id AND v.state='published' ORDER BY v.revision DESC LIMIT 1
  ) published ON true
  WHERE c.publisher_id=p_organization
    AND (v_search IS NULL OR strpos(lower(c.title),v_search)>0
      OR strpos(lower(coalesce(c.code,'')),v_search)>0)
    AND (p_after IS NULL OR (latest.created_at, c.id) < (v_after_at, p_after))
  ORDER BY latest.created_at DESC, c.id DESC
  LIMIT LEAST(GREATEST(coalesce(p_limit,50),1),101);
END $fn$;

CREATE FUNCTION becomuna_auth.get_organization_curriculum(
  p_session uuid, p_digest text, p_organization uuid, p_course uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  v_course courses%ROWTYPE;
  v_publisher text;
  v_latest uuid;
BEGIN
  PERFORM becomuna_auth.require_curriculum_library_actor(p_session,p_digest,p_organization);
  SELECT * INTO v_course FROM courses c WHERE c.id=p_course AND c.publisher_id=p_organization;
  IF v_course.id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT o.name INTO v_publisher FROM organizations o WHERE o.id=v_course.publisher_id;
  SELECT v.id INTO v_latest FROM course_versions v
  WHERE v.course_id=v_course.id ORDER BY v.revision DESC LIMIT 1;
  RETURN jsonb_build_object(
    'courseId', v_course.id,
    'title', v_course.title,
    'code', v_course.code,
    'publisherId', v_course.publisher_id,
    'publisherName', v_publisher,
    'versions', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
          'courseVersionId', v.id, 'revision', v.revision, 'title', v.title,
          'state', v.state, 'createdAt', v.created_at, 'publishedAt', v.published_at,
          'reviewDecision', (
            SELECT d.decision FROM publication_review_decisions d
            WHERE d.course_version_id=v.id
            ORDER BY d.decided_at DESC, d.id DESC LIMIT 1))
        ORDER BY v.revision DESC)
      FROM (SELECT * FROM course_versions WHERE course_id=v_course.id
            ORDER BY revision DESC LIMIT 200) v), '[]'::jsonb),
    'units', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
          'unitId', u.id, 'title', u.title, 'position', u.position,
          'lessonCount', (SELECT count(*)::integer FROM lessons l WHERE l.unit_id=u.id),
          'activityCount', (SELECT count(*)::integer FROM lessons l
            JOIN activities a ON a.lesson_id=l.id WHERE l.unit_id=u.id))
        ORDER BY u.position)
      FROM course_units u WHERE u.course_version_id=v_latest), '[]'::jsonb),
    'adoptions', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
          'classId', a.class_id, 'className', a.class_name,
          'courseVersionId', a.course_version_id, 'revision', a.revision)
        ORDER BY a.class_name, a.class_id, a.revision)
      FROM (
        SELECT cls.id AS class_id, cls.title AS class_name, v.id AS course_version_id, v.revision
        FROM class_curriculum_adoptions cca
        JOIN course_adoptions ca ON ca.id=cca.adoption_id
        JOIN course_versions v ON v.id=ca.course_version_id
        JOIN classes cls ON cls.id=cca.class_id
        JOIN deployments dep ON dep.id=cls.deployment_id
        JOIN operations op ON op.id=dep.operation_id
        WHERE v.course_id=v_course.id AND op.operator_id=p_organization
          AND cls.state<>'cancelled'
          AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
          AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
        ORDER BY cls.title, cls.id, v.revision
        LIMIT 200
      ) a), '[]'::jsonb)
  );
END $fn$;

REVOKE ALL ON FUNCTION becomuna_auth.list_organization_curriculum(uuid,text,uuid,text,integer,uuid),
  becomuna_auth.get_organization_curriculum(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_organization_curriculum(uuid,text,uuid,text,integer,uuid),
  becomuna_auth.get_organization_curriculum(uuid,text,uuid,uuid) TO becomuna_app;
