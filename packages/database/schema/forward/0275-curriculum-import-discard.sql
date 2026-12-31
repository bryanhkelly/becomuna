-- 0275-curriculum-import-discard: take back an import that is still a draft.
-- A mistake found after importing a plan could not be corrected: the drafts
-- stayed, and the package key could never be used again. Discarding deletes the
-- import's drafts and frees its key, so a corrected plan can be imported.
--
-- 1. Only while every course of the import is a draft. A published course is
--    permanent, and so is the import it came from.
-- 2. The import record stays, with its plan and its content lists, as rejected.
--    Reviews go with their drafts; the event of each review stays.
-- 3. A draft that anything else refers to is kept: the whole discard is refused.
-- 4. Uploaded files and their rights stay with the organization.
-- Existing tables; adds one function.

CREATE FUNCTION becomuna_auth.discard_curriculum_plan_import(
  p_session uuid,p_digest text,p_operation uuid,p_import uuid
) RETURNS TABLE(import_id uuid,replayed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  publisher uuid;
  package_key text;
  plan_row curriculum_imports%ROWTYPE;
  versions uuid[];
  course_ids uuid[];
  lesson_ids uuid[];
  activity_ids uuid[];
BEGIN
  actor_id:=becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
  SELECT o.operator_id INTO publisher FROM operations o
    WHERE o.id=p_operation AND o.status='active';
  IF publisher IS NULL
    OR NOT becomuna_auth.actor_has_organization_permission(publisher,'write_catalog') THEN
    RAISE EXCEPTION 'curriculum import unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_curriculum_record_workspace(publisher);
  SELECT i.report->>'packageKey' INTO package_key FROM curriculum_imports i
    WHERE i.id=p_import AND i.owner_id=publisher AND i.format='curriculum-plan/v1';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'curriculum import unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  -- The lock an import of this package takes, then the order publication and
  -- review use: the course versions, then their import.
  PERFORM pg_advisory_xact_lock(hashtextextended(
    publisher::text||'/curriculum-plan/v1/'||package_key,0));
  PERFORM 1 FROM course_versions v WHERE v.id IN (
      SELECT r.course_version_id FROM curriculum_external_refs r WHERE r.import_id=p_import)
    ORDER BY v.id FOR UPDATE;
  SELECT i.* INTO plan_row FROM curriculum_imports i WHERE i.id=p_import FOR UPDATE;
  IF plan_row.state='rejected' THEN
    RETURN QUERY SELECT p_import,true;
    RETURN;
  END IF;
  IF plan_row.state<>'imported' THEN
    RAISE EXCEPTION 'curriculum import unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT array_agg(v.id),array_agg(v.course_id) INTO versions,course_ids
    FROM course_versions v WHERE v.id IN (
      SELECT r.course_version_id FROM curriculum_external_refs r WHERE r.import_id=p_import);
  IF EXISTS(SELECT 1 FROM course_versions v WHERE v.id=ANY(versions) AND v.state<>'draft') THEN
    RAISE EXCEPTION 'a course of this import was published' USING ERRCODE='check_violation';
  END IF;
  SELECT array_agg(l.id) INTO lesson_ids FROM lessons l
    JOIN course_units u ON u.id=l.unit_id WHERE u.course_version_id=ANY(versions);
  SELECT array_agg(a.id) INTO activity_ids FROM activities a WHERE a.lesson_id=ANY(lesson_ids);
  BEGIN
    DELETE FROM curriculum_external_refs r WHERE r.import_id=p_import;
    DELETE FROM activity_assets x WHERE x.activity_id=ANY(activity_ids);
    DELETE FROM activity_competencies x WHERE x.activity_id=ANY(activity_ids);
    DELETE FROM activities a WHERE a.id=ANY(activity_ids);
    DELETE FROM lesson_teacher_guides g WHERE g.lesson_id=ANY(lesson_ids);
    DELETE FROM lessons l WHERE l.id=ANY(lesson_ids);
    DELETE FROM course_units u WHERE u.course_version_id=ANY(versions);
    DELETE FROM publication_review_decisions d WHERE d.course_version_id=ANY(versions);
    DELETE FROM course_versions v WHERE v.id=ANY(versions);
    DELETE FROM courses c WHERE c.id=ANY(course_ids);
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE EXCEPTION 'a draft of this import is used elsewhere' USING ERRCODE='check_violation';
  END;
  UPDATE curriculum_imports i SET state='rejected'
    WHERE i.owner_id=publisher AND i.format='curriculum-content-batch/v1'
      AND i.state='imported' AND i.report->>'planImportId'=p_import::text;
  -- No package key contains '#', so the kept record cannot block a later import.
  UPDATE curriculum_imports i
    SET state='rejected',source_system=i.source_system||'#discarded/'||i.id::text
    WHERE i.id=p_import;
  INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'curriculum_plan.discarded','curriculum_import',p_import,now(),
      jsonb_build_object('actorId',actor_id,'publisherId',publisher,'packageKey',package_key,
        'courseVersionIds',to_jsonb(versions)));
  RETURN QUERY SELECT p_import,false;
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.discard_curriculum_plan_import(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.discard_curriculum_plan_import(uuid,text,uuid,uuid) TO becomuna_app;
