-- One program in detail, and the measures of one course.
--
-- The program and curriculum detail pages show a program's Classes, its
-- learners and how it is performing, and how a course is used. Until now a
-- program had no single-record read: the page assembled it from bounded list
-- reads and could show only offering versions. Two reads close that gap:
--
-- * get_organization_program reads one program the organization publishes:
--   its latest version and description, its offerings with their latest
--   versions, and the Classes of its deployments in the organization's own
--   operations, each with schedule, delivery, capacity, site names and its
--   enrolled (pending or active) and completed learners. Measures: seats
--   filled across planned and active Classes that have a capacity, weekly new
--   class enrollments for the last eight weeks, completion of ended Classes
--   (completed over completed, withdrawn and cancelled enrollments) and the
--   attendance rate of recorded sessions (present, late or partial over all
--   current records). A measure with no basis is null, never zero.
--   Learner names are returned only to someone who manages the organization
--   or writes enrollment in it; the attendance rate only to someone who
--   manages the organization or reads or writes attendance. Otherwise both are
--   null. Withdrawn, transferred and cancelled enrollments are not listed.
-- * get_organization_curriculum_measures reads, for one course the
--   organization publishes, the Classes in its own operations that currently
--   adopt any version, the learners enrolled in them, their completion, and
--   the current adoptions by version.
--
-- Read only. The program authority is an active organization, the
-- organization-wide workspace when one is selected, and manage_organization,
-- write_catalog or read_catalog in the organization. The curriculum measures
-- use the curriculum library authority (0071). Another organization's program
-- or course reads as nothing. No table changes.

CREATE FUNCTION becomuna_auth.require_program_record_actor(
  p_session uuid, p_digest text, p_organization uuid
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
  IF NOT EXISTS(SELECT 1 FROM organizations o WHERE o.id=p_organization AND o.status='active')
  OR NOT (becomuna_auth.actor_has_organization_permission(p_organization,'manage_organization')
    OR becomuna_auth.actor_has_organization_permission(p_organization,'write_catalog')
    OR becomuna_auth.actor_has_organization_permission(p_organization,'read_catalog')) THEN
    RAISE EXCEPTION 'program organization not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
END $fn$;

CREATE FUNCTION becomuna_auth.get_organization_program(
  p_session uuid, p_digest text, p_organization uuid, p_program uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  v_program programs%ROWTYPE;
  v_learners boolean;
  v_attendance boolean;
  v_classes uuid[];
  v_week timestamptz := date_trunc('week', now());
BEGIN
  PERFORM becomuna_auth.require_program_record_actor(p_session,p_digest,p_organization);
  SELECT * INTO v_program FROM programs p WHERE p.id=p_program AND p.publisher_id=p_organization;
  IF v_program.id IS NULL THEN
    RETURN NULL;
  END IF;
  v_learners := becomuna_auth.actor_has_organization_permission(p_organization,'manage_organization')
    OR becomuna_auth.actor_has_organization_permission(p_organization,'write_enrollment');
  v_attendance := becomuna_auth.actor_has_organization_permission(p_organization,'manage_organization')
    OR becomuna_auth.actor_has_organization_permission(p_organization,'read_attendance')
    OR becomuna_auth.actor_has_organization_permission(p_organization,'write_attendance');
  SELECT coalesce(array_agg(cls.id),'{}') INTO v_classes
  FROM offerings o
  JOIN offering_versions ov ON ov.offering_id=o.id
  JOIN deployments dep ON dep.offering_version_id=ov.id
  JOIN operations op ON op.id=dep.operation_id
  JOIN classes cls ON cls.deployment_id=dep.id
  WHERE o.program_id=v_program.id AND op.operator_id=p_organization;
  RETURN jsonb_build_object(
    'programId', v_program.id,
    'title', v_program.title,
    'status', v_program.status,
    'latestVersion', (
      SELECT jsonb_build_object('programVersionId', pv.id, 'revision', pv.revision,
        'state', pv.state, 'description', pv.description, 'publishedAt', pv.published_at)
      FROM program_versions pv WHERE pv.program_id=v_program.id
      ORDER BY pv.revision DESC LIMIT 1),
    'offerings', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
          'offeringId', o.id, 'title', o.title, 'status', o.status,
          'offeringVersionId', latest.id, 'revision', latest.revision, 'versionState', latest.state)
        ORDER BY o.title, o.id)
      FROM offerings o
      LEFT JOIN LATERAL (
        SELECT ov.id, ov.revision, ov.state FROM offering_versions ov
        WHERE ov.offering_id=o.id ORDER BY ov.revision DESC LIMIT 1
      ) latest ON true
      WHERE o.program_id=v_program.id), '[]'::jsonb),
    'classes', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
          'classId', c.id, 'title', c.title, 'state', c.state, 'deliveryMode', c.delivery_mode,
          'capacity', c.capacity, 'startsAt', c.starts_at, 'endsAt', c.ends_at,
          'siteNames', c.site_names, 'enrolled', c.enrolled, 'completed', c.completed)
        ORDER BY c.starts_at NULLS LAST, c.title, c.id)
      FROM (
        SELECT cls.id, cls.title, cls.state, cls.delivery_mode, cls.capacity, cls.starts_at, cls.ends_at,
          coalesce((SELECT jsonb_agg(s.name ORDER BY s.name) FROM deployment_sites ds
            JOIN sites s ON s.id=ds.site_id WHERE ds.deployment_id=cls.deployment_id), '[]'::jsonb) AS site_names,
          (SELECT count(*)::integer FROM class_enrollments ce
            WHERE ce.class_id=cls.id AND ce.state IN ('pending','active')) AS enrolled,
          (SELECT count(*)::integer FROM class_enrollments ce
            WHERE ce.class_id=cls.id AND ce.state='completed') AS completed
        FROM classes cls WHERE cls.id=ANY(v_classes)
        ORDER BY cls.starts_at NULLS LAST, cls.title, cls.id
        LIMIT 200
      ) c), '[]'::jsonb),
    'learners', CASE WHEN v_learners THEN coalesce((
      SELECT jsonb_agg(jsonb_build_object(
          'personId', l.person_id, 'name', l.name, 'classId', l.class_id,
          'className', l.class_name, 'state', l.state)
        ORDER BY l.name, l.class_name, l.person_id)
      FROM (
        SELECT p.id AS person_id,
          CASE WHEN p.status='anonymized' THEN 'Anonymized learner'
            ELSE coalesce(nullif(btrim(p.preferred_name),''), p.given_name) || ' ' || p.family_name END AS name,
          cls.id AS class_id, cls.title AS class_name, ce.state
        FROM class_enrollments ce
        JOIN classes cls ON cls.id=ce.class_id
        JOIN persons p ON p.id=ce.person_id
        WHERE ce.class_id=ANY(v_classes) AND ce.state IN ('pending','active','completed')
        ORDER BY 2, cls.title, p.id
        LIMIT 500
      ) l), '[]'::jsonb) END,
    'measures', jsonb_build_object(
      'seats', (
        SELECT jsonb_build_object('enrolled', sum(e.enrolled)::integer, 'capacity', sum(cls.capacity)::integer)
        FROM classes cls
        CROSS JOIN LATERAL (SELECT count(*) AS enrolled FROM class_enrollments ce
          WHERE ce.class_id=cls.id AND ce.state IN ('pending','active')) e
        WHERE cls.id=ANY(v_classes) AND cls.state IN ('planned','active') AND cls.capacity IS NOT NULL
        HAVING count(*)>0),
      'weeklyEnrollments', (
        SELECT jsonb_agg(jsonb_build_object('weekStart', w.week_start,
            'count', (SELECT count(*)::integer FROM class_enrollments ce
              WHERE ce.class_id=ANY(v_classes) AND ce.created_at>=w.week_start
                AND ce.created_at<w.week_start+interval '7 days'))
          ORDER BY w.week_start)
        FROM generate_series(v_week-interval '7 weeks', v_week, interval '1 week') AS w(week_start)),
      'completion', (
        SELECT jsonb_build_object('completed', count(*) FILTER (WHERE ce.state='completed')::integer,
          'ended', count(*)::integer)
        FROM class_enrollments ce JOIN classes cls ON cls.id=ce.class_id
        WHERE ce.class_id=ANY(v_classes) AND cls.state='completed'
          AND ce.state IN ('completed','withdrawn','cancelled')
        HAVING count(*)>0),
      'attendance', CASE WHEN v_attendance THEN (
        SELECT jsonb_build_object(
          'attended', count(*) FILTER (WHERE sa.state IN ('present','late','partial'))::integer,
          'recorded', count(*)::integer)
        FROM session_attendance sa
        JOIN session_participants sp ON sp.id=sa.participant_id
        JOIN class_sessions cs ON cs.id=sp.session_id
        WHERE sa.is_current AND cs.class_id=ANY(v_classes)
        HAVING count(*)>0) END)
  );
END $fn$;

CREATE FUNCTION becomuna_auth.get_organization_curriculum_measures(
  p_session uuid, p_digest text, p_organization uuid, p_course uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  v_course uuid;
  v_classes uuid[];
BEGIN
  PERFORM becomuna_auth.require_curriculum_library_actor(p_session,p_digest,p_organization);
  SELECT c.id INTO v_course FROM courses c WHERE c.id=p_course AND c.publisher_id=p_organization;
  IF v_course IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT coalesce(array_agg(DISTINCT cls.id),'{}') INTO v_classes
  FROM class_curriculum_adoptions cca
  JOIN course_adoptions ca ON ca.id=cca.adoption_id
  JOIN course_versions v ON v.id=ca.course_version_id
  JOIN classes cls ON cls.id=cca.class_id
  JOIN deployments dep ON dep.id=cls.deployment_id
  JOIN operations op ON op.id=dep.operation_id
  WHERE v.course_id=v_course AND op.operator_id=p_organization AND cls.state<>'cancelled'
    AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
    AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now());
  RETURN jsonb_build_object(
    'courseId', v_course,
    'classCount', cardinality(v_classes),
    'learners', (SELECT count(DISTINCT ce.person_id)::integer FROM class_enrollments ce
      WHERE ce.class_id=ANY(v_classes) AND ce.state IN ('pending','active','completed')),
    'completion', (
      SELECT jsonb_build_object('completed', count(*) FILTER (WHERE ce.state='completed')::integer,
        'ended', count(*)::integer)
      FROM class_enrollments ce JOIN classes cls ON cls.id=ce.class_id
      WHERE ce.class_id=ANY(v_classes) AND cls.state='completed'
        AND ce.state IN ('completed','withdrawn','cancelled')
      HAVING count(*)>0),
    'adoptionsByVersion', coalesce((
      SELECT jsonb_agg(jsonb_build_object('courseVersionId', a.version_id, 'revision', a.revision,
          'classes', a.classes) ORDER BY a.revision DESC)
      FROM (
        SELECT v.id AS version_id, v.revision, count(DISTINCT cca.class_id)::integer AS classes
        FROM class_curriculum_adoptions cca
        JOIN course_adoptions ca ON ca.id=cca.adoption_id
        JOIN course_versions v ON v.id=ca.course_version_id
        WHERE v.course_id=v_course AND cca.class_id=ANY(v_classes)
          AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
          AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
        GROUP BY v.id, v.revision
      ) a), '[]'::jsonb)
  );
END $fn$;

REVOKE ALL ON FUNCTION becomuna_auth.require_program_record_actor(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.get_organization_program(uuid,text,uuid,uuid),
  becomuna_auth.get_organization_curriculum_measures(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.get_organization_program(uuid,text,uuid,uuid),
  becomuna_auth.get_organization_curriculum_measures(uuid,text,uuid,uuid) TO becomuna_app;
