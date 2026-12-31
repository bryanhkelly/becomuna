-- 0310-course-staff-files: what a course gives the people who teach it.
-- 1. A lesson can have a guide for whoever runs the room beside the one for
--    its teacher.
-- 2. A lesson can have files for staff. They have their own table, are never
--    part of an activity, and may not be used where learners get files.
-- 3. An import loads them, a review covers them, and publishing puts them in
--    the manifest with their rights, so a license to the course covers them.

-- ---------------------------------------------------------------------------
-- 1. Two guides.
-- ---------------------------------------------------------------------------
CREATE TABLE public.lesson_facilitator_guides (
  lesson_id uuid PRIMARY KEY REFERENCES public.lessons(id),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 20000),
  updated_by uuid NOT NULL REFERENCES public.persons(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lesson_facilitator_guides_updated_by_idx ON public.lesson_facilitator_guides(updated_by);
ALTER TABLE public.lesson_facilitator_guides ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lesson_facilitator_guides FROM PUBLIC, becomuna_app;
COMMENT ON TABLE public.lesson_facilitator_guides IS 'What a lesson says to whoever runs the room';

-- ---------------------------------------------------------------------------
-- 2. Files for staff.
-- ---------------------------------------------------------------------------
CREATE TABLE public.lesson_staff_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id uuid NOT NULL REFERENCES public.lessons(id),
  asset_id uuid NOT NULL REFERENCES public.assets(id),
  position integer NOT NULL CHECK (position>=1),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  kind text NOT NULL CHECK (length(kind) BETWEEN 1 AND 64),
  UNIQUE (lesson_id,asset_id),
  UNIQUE (lesson_id,position)
);
CREATE INDEX lesson_staff_files_asset_idx ON public.lesson_staff_files(asset_id);
COMMENT ON TABLE public.lesson_staff_files IS 'Files of a lesson for its staff; learners never receive them';
ALTER TABLE public.lesson_staff_files ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lesson_staff_files FROM PUBLIC,becomuna_app;

CREATE TRIGGER lesson_staff_files_draft BEFORE INSERT OR UPDATE OR DELETE ON public.lesson_staff_files
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_course_records('lesson');

-- Whether learners, families or the public could get a file some other way.
CREATE FUNCTION becomuna_auth.asset_reaches_learners(p_asset uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM activity_assets x WHERE x.asset_id=p_asset)
    OR EXISTS(SELECT 1 FROM assignment_revision_assets x WHERE x.asset_id=p_asset)
    OR EXISTS(SELECT 1 FROM material_listings x WHERE x.asset_id=p_asset)
    OR EXISTS(SELECT 1 FROM document_versions x WHERE x.asset_id=p_asset)
    OR EXISTS(SELECT 1 FROM website_revision_assets x WHERE x.asset_id=p_asset)
    OR EXISTS(SELECT 1 FROM brand_assets x WHERE x.asset_id=p_asset)
    OR EXISTS(SELECT 1 FROM knowledge_package_revision_sources x WHERE x.asset_id=p_asset)
    OR EXISTS(SELECT 1 FROM instructional_presentations x WHERE x.asset_id=p_asset)
    OR EXISTS(SELECT 1 FROM curriculum_supplement_tasks x WHERE x.asset_id=p_asset)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.asset_reaches_learners(uuid) FROM PUBLIC,becomuna_app;

-- One file is for staff or for learners. Both sides take the same lock, so
-- two people cannot use one file both ways at once.
CREATE FUNCTION becomuna_auth.guard_staff_file_use() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.asset_id IS NULL THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('lesson-staff-file/'||NEW.asset_id::text,0));
  IF TG_TABLE_NAME='lesson_staff_files' THEN
    IF becomuna_auth.asset_reaches_learners(NEW.asset_id) THEN
      RAISE EXCEPTION 'a file learners can get cannot be a staff file' USING ERRCODE='check_violation';
    END IF;
    IF NOT EXISTS(SELECT 1 FROM lessons l JOIN course_units u ON u.id=l.unit_id
      JOIN course_versions v ON v.id=u.course_version_id JOIN courses c ON c.id=v.course_id
      JOIN assets a ON a.owner_id=c.publisher_id WHERE l.id=NEW.lesson_id AND a.id=NEW.asset_id) THEN
      RAISE EXCEPTION 'a staff file belongs to the publisher of its course' USING ERRCODE='check_violation';
    END IF;
  ELSIF EXISTS(SELECT 1 FROM lesson_staff_files s WHERE s.asset_id=NEW.asset_id) THEN
    RAISE EXCEPTION 'a staff file cannot be used where learners get files' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.guard_staff_file_use() FROM PUBLIC,becomuna_app;
CREATE TRIGGER lesson_staff_files_use BEFORE INSERT OR UPDATE OF asset_id,lesson_id ON public.lesson_staff_files
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_staff_file_use();
CREATE TRIGGER activity_assets_no_staff_file BEFORE INSERT OR UPDATE OF asset_id ON public.activity_assets
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_staff_file_use();
CREATE TRIGGER assignment_revision_assets_no_staff_file BEFORE INSERT OR UPDATE OF asset_id ON public.assignment_revision_assets
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_staff_file_use();
CREATE TRIGGER material_listings_no_staff_file BEFORE INSERT OR UPDATE OF asset_id ON public.material_listings
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_staff_file_use();
CREATE TRIGGER document_versions_no_staff_file BEFORE INSERT OR UPDATE OF asset_id ON public.document_versions
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_staff_file_use();
CREATE TRIGGER website_revision_assets_no_staff_file BEFORE INSERT OR UPDATE OF asset_id ON public.website_revision_assets
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_staff_file_use();
CREATE TRIGGER brand_assets_no_staff_file BEFORE INSERT OR UPDATE OF asset_id ON public.brand_assets
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_staff_file_use();
CREATE TRIGGER knowledge_package_revision_sources_no_staff_file BEFORE INSERT OR UPDATE OF asset_id ON public.knowledge_package_revision_sources
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_staff_file_use();
CREATE TRIGGER instructional_presentations_no_staff_file BEFORE INSERT OR UPDATE OF asset_id ON public.instructional_presentations
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_staff_file_use();
CREATE TRIGGER curriculum_supplement_tasks_no_staff_file BEFORE INSERT OR UPDATE OF asset_id ON public.curriculum_supplement_tasks
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_staff_file_use();

-- ---------------------------------------------------------------------------
-- 3. Who reads them: the course's authors and current staff of its classes.
-- ---------------------------------------------------------------------------
-- The rule of course_lesson_content, in one place.
CREATE FUNCTION becomuna_auth.may_read_course_staff_content(p_course_version uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT becomuna_auth.may_write_course(p_course_version) OR EXISTS (
     SELECT 1 FROM course_adoptions ca
       JOIN class_curriculum_adoptions cca ON cca.adoption_id = ca.id
        AND cca.valid_from <= now() AND (cca.valid_to IS NULL OR cca.valid_to > now())
       JOIN class_staff_assignments s ON s.class_id = cca.class_id AND s.person_id = becomuna_auth.actor()
        AND s.valid_from <= now() AND (s.valid_to IS NULL OR s.valid_to > now())
      WHERE ca.course_version_id = p_course_version
        AND ca.valid_from <= now() AND (ca.valid_to IS NULL OR ca.valid_to > now()))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.may_read_course_staff_content(uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.course_lesson_staff_content(p_course_version uuid)
RETURNS TABLE(lesson_id uuid,facilitator_guide text,staff_files jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT l.id,g.body,(SELECT coalesce(jsonb_agg(jsonb_build_object('assetId',f.asset_id,'title',f.title,
      'kind',f.kind,'contentType',a.mime_type) ORDER BY f.position),'[]'::jsonb)
      FROM lesson_staff_files f JOIN assets a ON a.id=f.asset_id WHERE f.lesson_id=l.id)
    FROM course_units u JOIN lessons l ON l.unit_id=u.id
    LEFT JOIN lesson_facilitator_guides g ON g.lesson_id=l.id
   WHERE u.course_version_id=p_course_version
     AND (SELECT becomuna_auth.may_read_course_staff_content(p_course_version))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.course_lesson_staff_content(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.course_lesson_staff_content(uuid) TO becomuna_app;

-- Called after the lesson's other content is written in the same transaction,
-- which checks the version the author read.
CREATE FUNCTION becomuna_auth.write_lesson_facilitator_guide(
  p_session uuid,p_digest text,p_lesson uuid,p_guide text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
  v_version uuid;
  v_guide text:=NULLIF(btrim(p_guide),'');
BEGIN
  SELECT u.course_version_id INTO v_version FROM lessons l JOIN course_units u ON u.id=l.unit_id WHERE l.id=p_lesson;
  IF v_version IS NULL OR NOT becomuna_auth.may_write_course(v_version) THEN
    RAISE EXCEPTION 'course access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM 1 FROM course_versions v WHERE v.id=v_version FOR UPDATE;
  IF NOT becomuna_auth.course_version_editable(v_version) THEN
    RAISE EXCEPTION 'an approved or published course cannot change' USING ERRCODE='check_violation';
  END IF;
  IF length(v_guide)>20000 THEN
    RAISE EXCEPTION 'lesson content is not valid' USING ERRCODE='check_violation';
  END IF;
  IF v_guide IS NULL THEN
    DELETE FROM lesson_facilitator_guides g WHERE g.lesson_id=p_lesson;
  ELSE
    INSERT INTO lesson_facilitator_guides(lesson_id,body,updated_by) VALUES(p_lesson,v_guide,v_actor)
      ON CONFLICT(lesson_id) DO UPDATE SET body=EXCLUDED.body,updated_by=EXCLUDED.updated_by,updated_at=now();
  END IF;
  RETURN p_lesson;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.write_lesson_facilitator_guide(uuid,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.write_lesson_facilitator_guide(uuid,text,uuid,text) TO becomuna_app;

-- Authors open a staff file while its publisher holds the rights. Class staff
-- open it under every condition a learner's file has, with their assignment
-- to the class in place of an enrollment.
CREATE FUNCTION becomuna_auth.read_lesson_staff_file(
  p_session uuid,p_digest text,p_lesson uuid,p_asset uuid
) RETURNS SETOF public.file_upload_intents
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_actor uuid; v_version uuid; v_publisher uuid;
BEGIN
  v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT v.id,c.publisher_id INTO v_version,v_publisher FROM lesson_staff_files s
    JOIN lessons l ON l.id=s.lesson_id JOIN course_units u ON u.id=l.unit_id
    JOIN course_versions v ON v.id=u.course_version_id JOIN courses c ON c.id=v.course_id
    WHERE s.lesson_id=p_lesson AND s.asset_id=p_asset;
  IF v_version IS NULL THEN RETURN; END IF;
  RETURN QUERY
    SELECT f.* FROM assets asset JOIN file_upload_intents f ON f.activated_asset_id=asset.id
      AND f.organization_id=asset.owner_id AND f.sha256=asset.digest
      AND f.content_type=asset.mime_type AND f.state='verified'
      AND f.recipient_id IS NULL AND f.assignment_revision_id IS NULL
    WHERE asset.id=p_asset AND asset.owner_id=v_publisher AND (
      (becomuna_auth.may_write_course(v_version) AND EXISTS(
        SELECT 1 FROM asset_rights_grants own WHERE own.asset_id=asset.id AND own.grantee_id=v_publisher
          AND own.purpose='instruction' AND own.revoked_at IS NULL AND own.valid_from<=now()
          AND (own.valid_to IS NULL OR own.valid_to>now())))
      OR EXISTS(
        SELECT 1 FROM class_staff_assignments staff
        JOIN classes c ON c.id=staff.class_id
        JOIN deployments d ON d.id=c.deployment_id
        JOIN operations op ON op.id=d.operation_id AND op.status='active'
        JOIN class_curriculum_adoptions cca ON cca.class_id=c.id
          AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
        JOIN course_adoptions ca ON ca.id=cca.adoption_id AND ca.operation_id=op.id
          AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
        JOIN course_versions cv ON cv.id=ca.course_version_id AND cv.state='published'
        JOIN LATERAL (
          SELECT m.id FROM content_manifests m WHERE m.course_version_id=cv.id
            AND m.published_at<=now() ORDER BY m.published_at DESC,m.id DESC LIMIT 1
        ) manifest ON true
        JOIN content_manifest_items item ON item.manifest_id=manifest.id
          AND item.asset_id=asset.id AND item.digest=asset.digest AND item.usage_kind='instruction'
        JOIN asset_rights_grants pinned ON pinned.id=item.rights_grant_id
          AND pinned.asset_id=asset.id AND pinned.purpose=item.usage_kind
          AND pinned.revoked_at IS NULL AND pinned.valid_from<=now()
          AND (pinned.valid_to IS NULL OR pinned.valid_to>now())
        WHERE staff.person_id=v_actor AND staff.valid_from<=now()
          AND (staff.valid_to IS NULL OR staff.valid_to>now())
          AND cv.id=v_version
          AND becomuna_auth.curriculum_adoption_accessible(ca.id,op.id)
          AND (SELECT review.decision FROM publication_review_decisions review
            WHERE review.course_version_id=cv.id
            ORDER BY review.decided_at DESC,review.id DESC LIMIT 1)='approved'
          AND (becomuna_auth.curriculum_licensed_asset_right(ca.license_id,cv.id,op.operator_id,asset.id,item.usage_kind)
            OR EXISTS(SELECT 1 FROM asset_rights_grants applicable
              WHERE applicable.asset_id=asset.id AND applicable.grantee_id=op.operator_id
                AND applicable.purpose=item.usage_kind AND applicable.revoked_at IS NULL
                AND applicable.valid_from<=now()
                AND (applicable.valid_to IS NULL OR applicable.valid_to>now())))
          AND (ca.license_id IS NULL OR EXISTS(SELECT 1 FROM content_licenses license
            WHERE license.id=ca.license_id AND license.course_version_id=cv.id
              AND license.licensee_id=op.operator_id AND license.status='active'
              AND license.valid_from<=now()
              AND (license.valid_to IS NULL OR license.valid_to>now())))
          AND NOT EXISTS(SELECT 1 FROM content_withdrawals w
            JOIN content_manifests wm ON wm.id=w.manifest_id
            WHERE wm.course_version_id=cv.id AND w.effective_at<=now()
              AND (w.item_id IS NULL OR EXISTS(SELECT 1 FROM content_manifest_items wi
                WHERE wi.id=w.item_id AND wi.asset_id=asset.id)))));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.read_lesson_staff_file(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_lesson_staff_file(uuid,text,uuid,uuid) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 4. Where a plan puts staff files, and every file of a course version.
-- ---------------------------------------------------------------------------
-- As curriculum_plan_placements, for lessons instead of activities.
CREATE FUNCTION becomuna_auth.curriculum_plan_staff_placements(p_import uuid,p_publisher uuid)
RETURNS TABLE(asset_key text,lesson_id uuid,course_version_id uuid,title text,placement_valid boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT k.asset_key,(l->>'id')::uuid,(c->>'courseVersionId')::uuid,a.value->>'title',
    (lr.lesson_id IS NOT NULL AND cr.course_version_id IS NOT NULL AND nc.id IS NOT NULL)
  FROM curriculum_imports i
  CROSS JOIN LATERAL jsonb_array_elements(i.report->'compiled'->'candidates') c
  CROSS JOIN LATERAL jsonb_array_elements(c->'units') u
  CROSS JOIN LATERAL jsonb_array_elements(u->'lessons') l
  CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(l->'staffAssetKeys','[]'::jsonb)) k(asset_key)
  JOIN LATERAL jsonb_array_elements(i.report->'plan'->'assets') a ON a.value->>'key'=k.asset_key
  LEFT JOIN curriculum_external_refs cr ON cr.import_id=i.id
    AND cr.external_key='course/'||(c->>'externalKey') AND cr.course_version_id=(c->>'courseVersionId')::uuid
  LEFT JOIN curriculum_external_refs lr ON lr.import_id=i.id
    AND lr.external_key='course/'||(c->>'externalKey')||'/module/'||(u->>'externalKey')
      ||'/lesson/'||(l->>'externalKey') AND lr.lesson_id=(l->>'id')::uuid
  LEFT JOIN lessons nl ON nl.id=lr.lesson_id AND nl.unit_id=(u->>'id')::uuid
  LEFT JOIN course_units nu ON nu.id=nl.unit_id AND nu.course_version_id=(c->>'courseVersionId')::uuid
  LEFT JOIN course_versions nv ON nv.id=nu.course_version_id AND nv.course_id=(c->>'courseId')::uuid
  LEFT JOIN courses nc ON nc.id=nv.course_id AND nc.publisher_id=p_publisher
  WHERE i.id=p_import AND i.owner_id=p_publisher
    AND i.format='curriculum-plan/v1' AND i.state='imported'
    AND (nv.state IS NULL OR nv.state='draft' OR EXISTS(
      SELECT 1 FROM curriculum_imports b
      CROSS JOIN LATERAL jsonb_array_elements(b.report->'batch'->'assets') x
      JOIN lesson_staff_files s ON s.asset_id=(x->>'assetId')::uuid AND s.lesson_id=nl.id
      WHERE b.owner_id=p_publisher AND b.format='curriculum-content-batch/v1'
        AND b.state='imported' AND b.report->>'planImportId'=p_import::text
        AND x->>'assetKey'=k.asset_key))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_plan_staff_placements(uuid,uuid) FROM PUBLIC,becomuna_app;

-- One row for each use of a file, so a manifest's digest stays as it was for
-- a course without staff files.
CREATE FUNCTION becomuna_auth.course_version_files(p_course_version uuid) RETURNS TABLE(asset_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT x.asset_id FROM course_units u JOIN lessons l ON l.unit_id=u.id
    JOIN activities a ON a.lesson_id=l.id JOIN activity_assets x ON x.activity_id=a.id
   WHERE u.course_version_id=p_course_version
  UNION ALL
  SELECT s.asset_id FROM course_units u JOIN lessons l ON l.unit_id=u.id
    JOIN lesson_staff_files s ON s.lesson_id=l.id WHERE u.course_version_id=p_course_version
$$;
REVOKE ALL ON FUNCTION becomuna_auth.course_version_files(uuid) FROM PUBLIC,becomuna_app;

-- Add the files an import loaded to the lessons that plan them for staff.
CREATE FUNCTION becomuna_auth.link_plan_staff_file(
  p_import uuid,p_publisher uuid,p_asset_key text,p_asset uuid,p_kind text
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE target record; linked integer:=0;
BEGIN
  FOR target IN SELECT DISTINCT p.lesson_id,p.title,p.placement_valid
    FROM becomuna_auth.curriculum_plan_staff_placements(p_import,p_publisher) p
    WHERE p.asset_key=p_asset_key ORDER BY p.lesson_id
  LOOP
    IF NOT target.placement_valid THEN
      RAISE EXCEPTION 'incomplete native placement requires reconciliation' USING ERRCODE='check_violation';
    END IF;
    PERFORM 1 FROM lessons l WHERE l.id=target.lesson_id FOR UPDATE;
    IF EXISTS(SELECT 1 FROM lesson_staff_files s WHERE s.lesson_id=target.lesson_id AND s.asset_id=p_asset) THEN
      RAISE EXCEPTION 'existing native content requires reconciliation' USING ERRCODE='unique_violation';
    END IF;
    INSERT INTO lesson_staff_files(lesson_id,asset_id,position,title,kind)
      SELECT target.lesson_id,p_asset,coalesce(max(s.position),0)+1,target.title,p_kind
        FROM lesson_staff_files s WHERE s.lesson_id=target.lesson_id;
    linked:=linked+1;
  END LOOP;
  RETURN linked;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.link_plan_staff_file(uuid,uuid,text,uuid,text) FROM PUBLIC,becomuna_app;

-- ---------------------------------------------------------------------------
-- 5. The functions that read guides, or load, review, carry, publish and
--    discard the files of a course. Same signatures.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION becomuna_auth.course_lesson_content(p_course_version uuid)
RETURNS TABLE (
  unit_title text, lesson_id uuid, lesson_title text, teacher_guide text,
  activity_id uuid, activity_title text, activity_kind text, instructions text, editable boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT u.title, l.id, l.title, g.body, a.id, a.title, a.kind,
         CASE WHEN jsonb_typeof(a.configuration) = 'object' THEN a.configuration->>'instructions' END,
         access.writes AND becomuna_auth.course_version_editable(p_course_version)
    FROM (SELECT becomuna_auth.may_write_course(p_course_version) AS writes) access
    JOIN course_units u ON u.course_version_id = p_course_version
    JOIN lessons l ON l.unit_id = u.id
    LEFT JOIN lesson_teacher_guides g ON g.lesson_id = l.id
    LEFT JOIN activities a ON a.lesson_id = l.id
   WHERE (SELECT becomuna_auth.may_read_course_staff_content(p_course_version))
   ORDER BY u.position, l.position, a.position
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.lesson_content_revision(p_lesson uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT md5((jsonb_build_array(g.body,COALESCE((
    SELECT jsonb_agg(jsonb_build_array(a.id,a.configuration->>'instructions',a.configuration->>'link') ORDER BY a.id)
    FROM activities a WHERE a.lesson_id=l.id
  ),'[]'::jsonb))||COALESCE((SELECT jsonb_build_array(f.body) FROM lesson_facilitator_guides f
    WHERE f.lesson_id=l.id),'[]'::jsonb))::text)
  FROM lessons l LEFT JOIN lesson_teacher_guides g ON g.lesson_id=l.id WHERE l.id=p_lesson
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.write_lesson_content(
  p_session uuid, p_digest text, p_lesson uuid, p_guide text, p_activities uuid[], p_instructions text[]
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_version uuid;
  v_guide text := NULLIF(btrim(p_guide), '');
BEGIN
  SELECT u.course_version_id INTO v_version FROM lessons l JOIN course_units u ON u.id = l.unit_id WHERE l.id = p_lesson;
  IF v_version IS NULL OR NOT becomuna_auth.may_write_course(v_version) THEN
    RAISE EXCEPTION 'course access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM course_versions cv WHERE cv.id = v_version FOR UPDATE;
  IF NOT becomuna_auth.course_version_editable(v_version) THEN
    RAISE EXCEPTION 'an approved or published course cannot change' USING ERRCODE = 'check_violation';
  END IF;
  IF p_activities IS NULL OR p_instructions IS NULL OR cardinality(p_activities) <> cardinality(p_instructions)
     OR EXISTS (SELECT 1 FROM unnest(p_instructions) x WHERE length(x) > 20000)
     OR EXISTS (SELECT 1 FROM unnest(p_activities) x
                 WHERE NOT EXISTS (SELECT 1 FROM activities a WHERE a.id = x AND a.lesson_id = p_lesson)) THEN
    RAISE EXCEPTION 'lesson content is not valid' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE activities a
     SET configuration = CASE WHEN NULLIF(btrim(x.body), '') IS NULL THEN a.configuration - 'instructions'
                              ELSE a.configuration || jsonb_build_object('instructions', btrim(x.body)) END
    FROM unnest(p_activities, p_instructions) x(id, body)
   WHERE a.id = x.id AND a.lesson_id = p_lesson AND jsonb_typeof(a.configuration) = 'object';
  IF v_guide IS NULL THEN
    DELETE FROM lesson_teacher_guides g WHERE g.lesson_id = p_lesson;
  ELSE
    INSERT INTO lesson_teacher_guides (lesson_id, body, updated_by) VALUES (p_lesson, v_guide, v_actor)
    ON CONFLICT (lesson_id) DO UPDATE SET body = EXCLUDED.body, updated_by = EXCLUDED.updated_by, updated_at = now();
  END IF;
  RETURN p_lesson;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.curriculum_plan_release_state(
  p_import uuid,p_publisher uuid,p_course_version uuid DEFAULT NULL
) RETURNS TABLE(course_version_id uuid,course_state text,content_digest text,
  ready boolean,blockers jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
  WITH plan_import AS (
    SELECT i.id,i.report,becomuna_auth.knowledge_source_rights_valid(
        p_publisher,i.source_asset_id,i.digest,
        (i.report->>'sourceRightsGrantId')::uuid) IS TRUE AS rights_current
    FROM curriculum_imports i
    WHERE i.id=p_import AND i.owner_id=p_publisher
      AND i.format='curriculum-plan/v1' AND i.state='imported'
  ), course AS (
    SELECT v.id,v.state,v.title,c.item AS planned
    FROM plan_import p
    CROSS JOIN LATERAL jsonb_array_elements(p.report->'plan'->'courses') c(item)
    JOIN curriculum_external_refs r ON r.import_id=p.id
      AND r.external_key='course/'||(c.item->>'key')
    JOIN course_versions v ON v.id=r.course_version_id
    WHERE p_course_version IS NULL OR v.id=p_course_version
  ), loaded AS (
    SELECT x->>'assetKey' AS asset_key,(x->>'assetId')::uuid AS asset_id,
      (becomuna_auth.knowledge_source_rights_valid(p_publisher,b.source_asset_id,
          b.digest,(b.report->>'sourceRightsGrantId')::uuid)
        AND becomuna_auth.knowledge_source_rights_valid(p_publisher,
          (x->>'assetId')::uuid,x->>'digest',(x->>'rightsGrantId')::uuid)
        AND EXISTS(SELECT 1 FROM file_upload_intents f
          WHERE f.activated_asset_id=(x->>'assetId')::uuid
            AND f.organization_id=p_publisher AND f.state='verified'
            AND f.sha256=x->>'digest' AND f.recipient_id IS NULL
            AND f.assignment_revision_id IS NULL)) IS TRUE AS rights_current
    FROM plan_import p
    JOIN curriculum_imports b ON b.owner_id=p_publisher
      AND b.format='curriculum-content-batch/v1' AND b.state='imported'
      AND b.report->>'planImportId'=p.id::text
      AND b.report->'batch'->>'planDigest'=p.report->>'planDigest'
    CROSS JOIN LATERAL jsonb_array_elements(b.report->'batch'->'assets') x
  ), placed AS (
   SELECT s.course_version_id,s.asset_key,bool_and(s.linked) AS linked,bool_and(s.kind_matches) AS kind_matches FROM (
    SELECT u.course_version_id,e.asset_key,
      (e.placement_valid AND EXISTS(SELECT 1 FROM activity_assets aa
        WHERE aa.activity_id=e.activity_id AND aa.asset_id=l.asset_id)) AS linked,
      becomuna_auth.curriculum_plan_placement_accepts(e.activity_kind, a.item->>'kind') AS kind_matches
    FROM becomuna_auth.curriculum_plan_placements(p_import,p_publisher) e
    JOIN activities n ON n.id=e.activity_id
    JOIN lessons nl ON nl.id=n.lesson_id
    JOIN course_units u ON u.id=nl.unit_id
    JOIN course c ON c.id=u.course_version_id
    CROSS JOIN plan_import p
    CROSS JOIN LATERAL jsonb_array_elements(p.report->'plan'->'assets') a(item)
    LEFT JOIN loaded l ON l.asset_key=e.asset_key
    WHERE a.item->>'key'=e.asset_key
    UNION ALL
    SELECT e.course_version_id,e.asset_key,(e.placement_valid AND EXISTS(SELECT 1 FROM lesson_staff_files f
        WHERE f.lesson_id=e.lesson_id AND f.asset_id=l.asset_id)),true
    FROM becomuna_auth.curriculum_plan_staff_placements(p_import,p_publisher) e
    JOIN course c ON c.id=e.course_version_id
    LEFT JOIN loaded l ON l.asset_key=e.asset_key
   ) s GROUP BY s.course_version_id,s.asset_key
  ), required AS (
    SELECT DISTINCT c.id,k.asset_key
    FROM course c
    CROSS JOIN LATERAL jsonb_array_elements(
      COALESCE(c.planned->'deliveryPlans','[]'::jsonb)) d
    CROSS JOIN LATERAL jsonb_array_elements_text(
      COALESCE(d->'requiredAssetKeys','[]'::jsonb)) k(asset_key)
  ), blocked AS (
    SELECT c.id,NULL::text AS asset_key,'plan_rights_lapsed' AS reason
      FROM course c CROSS JOIN plan_import p WHERE NOT p.rights_current
    UNION ALL
    SELECT c.id,NULL,'no_delivery_plan' FROM course c
      WHERE COALESCE(jsonb_array_length(c.planned->'deliveryPlans'),0)=0
    UNION ALL
    SELECT q.id,q.asset_key,CASE
        WHEN l.asset_key IS NULL AND becomuna_auth.curriculum_plan_kind_loadable(a.item->>'kind')
          AND pc.kind_matches THEN 'not_loaded'
        WHEN l.asset_key IS NULL THEN 'cannot_be_loaded'
        WHEN NOT l.rights_current THEN 'rights_lapsed'
        ELSE 'not_placed' END
      FROM required q
      CROSS JOIN plan_import p
      CROSS JOIN LATERAL jsonb_array_elements(p.report->'plan'->'assets') a(item)
      LEFT JOIN loaded l ON l.asset_key=q.asset_key
      LEFT JOIN placed pc ON pc.course_version_id=q.id AND pc.asset_key=q.asset_key
      WHERE a.item->>'key'=q.asset_key
        AND (l.rights_current AND pc.linked) IS NOT TRUE
    UNION ALL
    -- Optional content need not be loaded, but once in the course its rights count.
    SELECT pc.course_version_id,pc.asset_key,'rights_lapsed'
      FROM placed pc JOIN loaded l ON l.asset_key=pc.asset_key
      WHERE pc.linked AND NOT l.rights_current
        AND NOT EXISTS(SELECT 1 FROM required q
          WHERE q.id=pc.course_version_id AND q.asset_key=pc.asset_key)
  )
  SELECT c.id,c.state,
    encode(sha256(convert_to((jsonb_build_object(
      'planDigest',(SELECT p.report->>'planDigest' FROM plan_import p),
      'courseVersionId',c.id,'title',c.title,
      'activities',(SELECT COALESCE(jsonb_agg(jsonb_build_array(
          u.position,u.title,nl.position,nl.title,n.position,n.id,n.title,n.kind,
          n.configuration,(SELECT COALESCE(jsonb_agg(jsonb_build_array(
              aa.position,aa.asset_id,s.digest) ORDER BY aa.position,aa.asset_id),'[]'::jsonb)
            FROM activity_assets aa JOIN assets s ON s.id=aa.asset_id
            WHERE aa.activity_id=n.id))
          ORDER BY u.position,u.id,nl.position,nl.id,n.position,n.id),'[]'::jsonb)
        FROM course_units u JOIN lessons nl ON nl.unit_id=u.id
        JOIN activities n ON n.lesson_id=nl.id
        WHERE u.course_version_id=c.id)
    )
    -- Only for a course that has them, so earlier approvals stay current.
    ||COALESCE((SELECT jsonb_build_object('staffFiles',jsonb_agg(jsonb_build_array(
          f.lesson_id,f.position,f.title,f.kind,f.asset_id,s.digest) ORDER BY f.lesson_id,f.position))
        FROM course_units u JOIN lessons nl ON nl.unit_id=u.id
        JOIN lesson_staff_files f ON f.lesson_id=nl.id JOIN assets s ON s.id=f.asset_id
        WHERE u.course_version_id=c.id HAVING count(*)>0),'{}'::jsonb)
    ||COALESCE((SELECT jsonb_build_object('facilitatorGuides',jsonb_agg(jsonb_build_array(
          g.lesson_id,g.body) ORDER BY g.lesson_id))
        FROM course_units u JOIN lessons nl ON nl.unit_id=u.id
        JOIN lesson_facilitator_guides g ON g.lesson_id=nl.id
        WHERE u.course_version_id=c.id HAVING count(*)>0),'{}'::jsonb)
    )::text,'UTF8')),'hex'),
    NOT EXISTS(SELECT 1 FROM blocked b WHERE b.id=c.id),
    (SELECT COALESCE(jsonb_agg(jsonb_build_object('assetKey',b.asset_key,'reason',b.reason)
        ORDER BY b.asset_key NULLS FIRST,b.reason),'[]'::jsonb)
      FROM blocked b WHERE b.id=c.id)
  FROM course c;
$fn$;

CREATE OR REPLACE FUNCTION becomuna_auth.read_curriculum_plan(
  p_session uuid,p_digest text,p_operation uuid,p_import uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  publisher uuid;
  plan_row curriculum_imports%ROWTYPE;
  inventory jsonb;
  courses_read jsonb;
  source_current boolean;
BEGIN
  PERFORM becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
  SELECT o.operator_id INTO publisher FROM operations o
    WHERE o.id=p_operation AND o.status='active';
  IF publisher IS NULL OR NOT becomuna_auth.actor_has_organization_permission(publisher,'write_catalog') THEN
    RAISE EXCEPTION 'curriculum import unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_curriculum_record_workspace(publisher);
  SELECT * INTO plan_row FROM curriculum_imports i
    WHERE i.id=p_import AND i.owner_id=publisher
      AND i.format='curriculum-plan/v1' AND i.state='imported';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'curriculum import unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  source_current:=becomuna_auth.knowledge_source_rights_valid(
    publisher,plan_row.source_asset_id,plan_row.digest,
    (plan_row.report->>'sourceRightsGrantId')::uuid);

  WITH requirements AS (
    SELECT value AS requirement, ordinality AS position
    FROM jsonb_array_elements(plan_row.report->'plan'->'assets') WITH ORDINALITY
  ), batch_items AS (
    SELECT i.id AS batch_id,i.source_asset_id,i.digest AS source_digest,
      (i.report->>'sourceRightsGrantId')::uuid AS source_grant,e AS item
    FROM curriculum_imports i
    CROSS JOIN LATERAL jsonb_array_elements(i.report->'batch'->'assets') e
    WHERE i.owner_id=publisher AND i.format='curriculum-content-batch/v1'
      AND i.state='imported' AND i.report->>'planImportId'=p_import::text
      AND i.report->'batch'->>'planDigest'=plan_row.report->>'planDigest'
      AND i.report->'batch'->>'planRevision'=plan_row.report->>'revision'
      AND i.report->'batch'->>'packageKey'=plan_row.report->>'packageKey'
  ), placement_counts AS (
   SELECT s.asset_key,sum(s.expected_count)::bigint AS expected_count,sum(s.linked_count)::bigint AS linked_count,
     bool_and(s.kind_matches) AS kind_matches FROM (
    SELECT e.asset_key,count(*) AS expected_count,
      count(*) FILTER (WHERE e.placement_valid
        AND EXISTS(SELECT 1 FROM activity_assets aa
          WHERE aa.activity_id=e.activity_id AND aa.asset_id=(b.item->>'assetId')::uuid))
        AS linked_count,
      bool_and(e.placement_valid AND becomuna_auth.curriculum_plan_placement_accepts(e.activity_kind, r.requirement->>'kind')) AS kind_matches
    FROM becomuna_auth.curriculum_plan_placements(p_import,publisher) e
    JOIN requirements r ON r.requirement->>'key'=e.asset_key
    LEFT JOIN batch_items b ON b.item->>'assetKey'=e.asset_key
    GROUP BY e.asset_key
    UNION ALL
    SELECT e.asset_key,count(*),count(*) FILTER (WHERE e.placement_valid AND EXISTS(SELECT 1 FROM lesson_staff_files f
        WHERE f.lesson_id=e.lesson_id AND f.asset_id=(b.item->>'assetId')::uuid)),bool_and(e.placement_valid)
    FROM becomuna_auth.curriculum_plan_staff_placements(p_import,publisher) e
    LEFT JOIN batch_items b ON b.item->>'assetKey'=e.asset_key
    GROUP BY e.asset_key
   ) s GROUP BY s.asset_key
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'assetKey',r.requirement->>'key','kind',r.requirement->>'kind',
    'assetId',b.item->>'assetId','digest',b.item->>'digest','batchImportId',b.batch_id,
    'receiptPresent',b.batch_id IS NOT NULL,
    'managedActivationVerified',EXISTS(SELECT 1 FROM file_upload_intents f
      WHERE f.activated_asset_id=(b.item->>'assetId')::uuid
        AND f.organization_id=publisher AND f.state='verified'
        AND f.sha256=b.item->>'digest' AND f.recipient_id IS NULL
        AND f.assignment_revision_id IS NULL),
    'rightsCurrent',COALESCE(source_current
      AND becomuna_auth.knowledge_source_rights_valid(
        publisher,b.source_asset_id,b.source_digest,b.source_grant)
      AND becomuna_auth.knowledge_source_rights_valid(
        publisher,(b.item->>'assetId')::uuid,b.item->>'digest',
        (b.item->>'rightsGrantId')::uuid),false),
    'expectedPlacements',COALESCE(pc.expected_count,0),
    'linkedPlacements',COALESCE(pc.linked_count,0),
    'nativePlacementComplete',COALESCE(pc.expected_count>0
      AND pc.expected_count=pc.linked_count,false),
    'loadable',COALESCE(becomuna_auth.curriculum_plan_kind_loadable(r.requirement->>'kind')
      AND pc.kind_matches AND COALESCE(pc.expected_count,0)>0 AND b.batch_id IS NULL,false),
    'bytesReverified',false,'editorialApproved',false
  ) ORDER BY r.position),'[]'::jsonb) INTO inventory
  FROM requirements r
  LEFT JOIN batch_items b ON b.item->>'assetKey'=r.requirement->>'key'
    AND b.item->>'kind'=r.requirement->>'kind'
  LEFT JOIN placement_counts pc ON pc.asset_key=r.requirement->>'key';
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'key',c.value->>'externalKey','courseId',v.course_id,'courseVersionId',v.id,
    'title',v.title,'state',v.state,
    'unitCount',(SELECT count(*) FROM course_units u WHERE u.course_version_id=v.id),
    'lessonCount',(SELECT count(*) FROM course_units u
      JOIN lessons l ON l.unit_id=u.id WHERE u.course_version_id=v.id),
    'activityCount',(SELECT count(*) FROM course_units u JOIN lessons l ON l.unit_id=u.id
      JOIN activities a ON a.lesson_id=l.id WHERE u.course_version_id=v.id)
  ) ORDER BY c.ordinality),'[]'::jsonb) INTO courses_read
  FROM jsonb_array_elements(plan_row.report->'compiled'->'candidates') WITH ORDINALITY c
  JOIN curriculum_external_refs ref ON ref.import_id=plan_row.id
    AND ref.external_key='course/'||(c.value->>'externalKey')
  JOIN course_versions v ON v.id=ref.course_version_id;
  RETURN jsonb_build_object(
    'importId',plan_row.id,'publisherId',publisher,'packageKey',plan_row.report->>'packageKey',
    'planDigest',plan_row.report->>'planDigest','revision',plan_row.report->'revision',
    'plan',plan_row.report->'plan','sourceRightsCurrent',source_current,
    'createdAt',plan_row.created_at,'courses',courses_read,'inventory',inventory,'publicationAuthorized',false,'releaseBlocked',true);
END $fn$;

CREATE OR REPLACE FUNCTION becomuna_auth.fulfill_curriculum_content(
  p_session uuid,p_digest text,p_operation uuid,p_plan_import uuid,
  p_batch_import uuid,p_batch_asset uuid,p_batch_source_digest text,
  p_batch_grant uuid,p_batch jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid;
  publisher uuid;
  plan_row curriculum_imports%ROWTYPE;
  prior curriculum_imports%ROWTYPE;
  batch_key text;
  source_system_key text;
  item jsonb;
  requirement jsonb;
  v_asset_key text;
  asset_id_new uuid;
  asset_mime text;
  target record;
  receipt jsonb;
  linked_count integer:=0;
  staff_linked integer;
BEGIN
  actor_id:=becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
  SELECT o.operator_id INTO publisher FROM operations o
    WHERE o.id=p_operation AND o.status='active';
  IF publisher IS NULL
    OR NOT becomuna_auth.actor_has_organization_permission(publisher,'write_catalog')
    OR NOT becomuna_auth.knowledge_source_rights_valid(
      publisher,p_batch_asset,p_batch_source_digest,p_batch_grant)
    OR NOT EXISTS(SELECT 1 FROM assets a WHERE a.id=p_batch_asset
      AND a.mime_type='application/json') THEN
    RAISE EXCEPTION 'curriculum fulfillment unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_curriculum_record_workspace(publisher);
  -- Serialize all batches for one plan. Do not mutate the original scaffold receipt.
  SELECT * INTO plan_row FROM curriculum_imports i
    WHERE i.id=p_plan_import AND i.owner_id=publisher
      AND i.format='curriculum-plan/v1' AND i.state='imported' FOR UPDATE;
  IF NOT FOUND OR NOT becomuna_auth.knowledge_source_rights_valid(
      publisher,plan_row.source_asset_id,plan_row.digest,
      (plan_row.report->>'sourceRightsGrantId')::uuid) THEN
    RAISE EXCEPTION 'curriculum fulfillment unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_batch_import IS NULL OR p_batch IS NULL
    OR octet_length(p_batch::text)>8000000
    OR p_batch->>'schemaVersion' IS DISTINCT FROM 'curriculum-content-batch/v1'
    OR p_batch->>'packageKey' IS DISTINCT FROM plan_row.report->>'packageKey'
    OR p_batch->>'planRevision' IS DISTINCT FROM plan_row.report->>'revision'
    OR p_batch->>'planDigest' IS DISTINCT FROM plan_row.report->>'planDigest'
    OR jsonb_typeof(p_batch->'assets') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'batch does not match imported plan' USING ERRCODE='check_violation';
  END IF;
  IF jsonb_array_length(p_batch->'assets') NOT BETWEEN 1 AND 20
    OR (SELECT count(DISTINCT e->>'assetKey') FROM jsonb_array_elements(p_batch->'assets') e)
       <>jsonb_array_length(p_batch->'assets') THEN
    RAISE EXCEPTION 'invalid or duplicate batch entries' USING ERRCODE='check_violation';
  END IF;
  batch_key:=p_batch->>'batchKey';
  IF COALESCE(batch_key,'') !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$' THEN
    RAISE EXCEPTION 'invalid batch key' USING ERRCODE='check_violation';
  END IF;
  source_system_key:='curriculum-content-batch/v1/'||p_plan_import::text||'/'||batch_key;
  receipt:=jsonb_build_object('planImportId',p_plan_import,'batch',p_batch,
    'sourceRightsGrantId',p_batch_grant,'releaseBlocked',true);
  SELECT * INTO prior FROM curriculum_imports i
    WHERE i.owner_id=publisher AND i.source_system=source_system_key;
  IF FOUND AND (prior.format IS DISTINCT FROM 'curriculum-content-batch/v1'
    OR prior.state IS DISTINCT FROM 'imported'
    OR prior.source_asset_id IS DISTINCT FROM p_batch_asset
    OR prior.digest IS DISTINCT FROM p_batch_source_digest
    OR prior.report IS DISTINCT FROM receipt) THEN
    RAISE EXCEPTION 'content batch conflict' USING ERRCODE='unique_violation';
  END IF;
  PERFORM becomuna_auth.require_curriculum_managed_assets(publisher,
    jsonb_build_array(
      jsonb_build_object('assetId',plan_row.source_asset_id,'digest',plan_row.digest,
        'rightsGrantId',plan_row.report->>'sourceRightsGrantId'),
      jsonb_build_object('assetId',p_batch_asset,'digest',p_batch_source_digest,
        'rightsGrantId',p_batch_grant,'operationId',p_operation)
    ) || (SELECT jsonb_agg(e||jsonb_build_object('operationId',p_operation))
      FROM jsonb_array_elements(p_batch->'assets') e));
  IF (SELECT sum(f.byte_size::bigint)
    FROM jsonb_array_elements(p_batch->'assets') e
    JOIN file_upload_intents f ON f.id=(e->>'assetId')::uuid)>209715200 THEN
    RAISE EXCEPTION 'content verification byte budget exceeded' USING ERRCODE='check_violation';
  END IF;
  -- Preflight every item before any native links are created, including replays.
  FOR item IN SELECT value FROM jsonb_array_elements(p_batch->'assets') LOOP
    v_asset_key:=item->>'assetKey';
    SELECT value INTO requirement FROM jsonb_array_elements(plan_row.report->'plan'->'assets')
      WHERE value->>'key'=v_asset_key;
    IF NOT FOUND OR requirement->>'kind' IS DISTINCT FROM item->>'kind'
      OR COALESCE(item->>'digest','') !~ '^[a-f0-9]{64}$' THEN
      RAISE EXCEPTION 'unplanned or mismatched content' USING ERRCODE='check_violation';
    END IF;
    asset_id_new:=(item->>'assetId')::uuid;
    IF NOT becomuna_auth.knowledge_source_rights_valid(
      publisher,asset_id_new,item->>'digest',(item->>'rightsGrantId')::uuid) THEN
      RAISE EXCEPTION 'content rights unavailable' USING ERRCODE='insufficient_privilege';
    END IF;
    SELECT a.mime_type INTO asset_mime FROM assets a WHERE a.id=asset_id_new;
    -- A planned file loads when its kind and stored type can be delivered.
    IF becomuna_auth.curriculum_plan_content_type_allowed(item->>'kind', asset_mime) IS NOT TRUE THEN
      RAISE EXCEPTION 'content kind or MIME not supported' USING ERRCODE='check_violation';
    END IF;
    -- Every planned placement must resolve to its exact native hierarchy.
    -- A receipt alone is insufficient for a successful replay.
    IF NOT EXISTS(
      SELECT 1 FROM becomuna_auth.curriculum_plan_placements(p_plan_import,publisher) p
      WHERE p.asset_key=v_asset_key
    ) AND NOT EXISTS(
      SELECT 1 FROM becomuna_auth.curriculum_plan_staff_placements(p_plan_import,publisher) p
      WHERE p.asset_key=v_asset_key
    ) OR EXISTS(
      SELECT 1 FROM becomuna_auth.curriculum_plan_staff_placements(p_plan_import,publisher) p
      WHERE p.asset_key=v_asset_key AND (NOT p.placement_valid
        OR (prior.id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM lesson_staff_files f
          WHERE f.lesson_id=p.lesson_id AND f.asset_id=asset_id_new)))
    ) OR EXISTS(
      SELECT 1 FROM becomuna_auth.curriculum_plan_placements(p_plan_import,publisher) p
      WHERE p.asset_key=v_asset_key AND (
        NOT p.placement_valid OR becomuna_auth.curriculum_plan_placement_accepts(p.activity_kind, item->>'kind') IS NOT TRUE
        OR (prior.id IS NOT NULL AND NOT EXISTS(
          SELECT 1 FROM activity_assets aa WHERE aa.activity_id=p.activity_id
            AND aa.asset_id=asset_id_new))
      )
    ) THEN
      RAISE EXCEPTION 'incomplete native placement requires reconciliation' USING ERRCODE='check_violation';
    END IF;
    IF prior.id IS NULL AND EXISTS(
      SELECT 1 FROM curriculum_imports i
      CROSS JOIN LATERAL jsonb_array_elements(i.report->'batch'->'assets') e
      WHERE i.owner_id=publisher AND i.format='curriculum-content-batch/v1'
        AND i.state='imported' AND i.report->>'planImportId'=p_plan_import::text
        AND e->>'assetKey'=v_asset_key
    ) THEN
      RAISE EXCEPTION 'planned asset already fulfilled; revision required' USING ERRCODE='unique_violation';
    END IF;
  END LOOP;
  IF prior.id IS NOT NULL THEN
    RETURN jsonb_build_object('importId',prior.id,'replayed',true,'releaseBlocked',true);
  END IF;
  INSERT INTO curriculum_imports(id,owner_id,source_asset_id,format,source_system,digest,state,report)
    VALUES(p_batch_import,publisher,p_batch_asset,'curriculum-content-batch/v1',source_system_key,
      p_batch_source_digest,'validated',receipt);
  FOR item IN SELECT value FROM jsonb_array_elements(p_batch->'assets') LOOP
    v_asset_key:=item->>'assetKey';
    asset_id_new:=(item->>'assetId')::uuid;
    -- Resolve placements from the persisted compiler report and native mapping,
    -- never from caller-provided target UUIDs. Preserve unrelated native assets.
    FOR target IN
      SELECT DISTINCT p.activity_id,p.placement_valid,p.activity_kind
      FROM becomuna_auth.curriculum_plan_placements(p_plan_import,publisher) p
      WHERE p.asset_key=v_asset_key
      ORDER BY p.activity_id
    LOOP
      IF NOT target.placement_valid OR becomuna_auth.curriculum_plan_placement_accepts(target.activity_kind, item->>'kind') IS NOT TRUE THEN
        RAISE EXCEPTION 'incomplete native placement requires reconciliation' USING ERRCODE='check_violation';
      END IF;
      -- Lock native activity before selecting the append position.
      PERFORM 1 FROM activities a WHERE a.id=target.activity_id FOR UPDATE;
      IF NOT EXISTS(SELECT 1 FROM activity_assets aa WHERE aa.activity_id=target.activity_id
          AND aa.asset_id=asset_id_new) THEN
        INSERT INTO activity_assets(id,activity_id,asset_id,position)
        SELECT gen_random_uuid(),target.activity_id,asset_id_new,COALESCE(max(aa.position),0)+1
          FROM activity_assets aa WHERE aa.activity_id=target.activity_id;
        linked_count:=linked_count+1;
      ELSE
        RAISE EXCEPTION 'existing native content requires reconciliation' USING ERRCODE='unique_violation';
      END IF;
    END LOOP;
    IF FOUND THEN
      CONTINUE;
    END IF;
    staff_linked:=becomuna_auth.link_plan_staff_file(p_plan_import,publisher,v_asset_key,asset_id_new,item->>'kind');
    linked_count:=linked_count+staff_linked;
    IF staff_linked=0 THEN
      RAISE EXCEPTION 'no eligible native activity for planned asset' USING ERRCODE='check_violation';
    END IF;
  END LOOP;
  UPDATE curriculum_imports SET state='imported' WHERE id=p_batch_import;
  INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'curriculum_plan.content_fulfilled','curriculum_import',p_batch_import,now(),
      jsonb_build_object('actorId',actor_id,'planImportId',p_plan_import,'linkedCount',linked_count));
  RETURN jsonb_build_object('importId',p_batch_import,'replayed',false,
    'linkedCount',linked_count,'releaseBlocked',true);
END $fn$;

CREATE OR REPLACE FUNCTION becomuna_auth.carry_curriculum_plan_content(
  p_session uuid,p_digest text,p_operation uuid,p_import uuid,p_replaced text[]
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid;
  publisher uuid;
  plan_row curriculum_imports%ROWTYPE;
  previous uuid;
  targets jsonb;
  staff_keys text[];
  batch_row curriculum_imports%ROWTYPE;
  kept jsonb;
  item jsonb;
  target uuid;
  carried integer:=0;
BEGIN
  actor_id:=becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
  publisher:=becomuna_auth.require_curriculum_plan_publisher(
    p_session,p_digest,p_operation,p_import);
  SELECT * INTO plan_row FROM curriculum_imports i WHERE i.id=p_import FOR UPDATE;
  IF EXISTS(SELECT 1 FROM curriculum_imports b
    WHERE b.owner_id=publisher AND b.format='curriculum-content-batch/v1'
      AND b.state='imported' AND b.report->>'planImportId'=p_import::text) THEN
    RAISE EXCEPTION 'content batch conflict' USING ERRCODE='unique_violation';
  END IF;
  SELECT i.id INTO previous FROM curriculum_imports i
    WHERE i.owner_id=publisher AND i.source_system=plan_row.source_system AND i.state='imported'
      AND (i.report->>'revision')::integer=(plan_row.report->>'revision')::integer-1;
  IF previous IS NULL THEN RETURN 0; END IF;
  -- Where the new revision places each file it can hold, resolved once.
  SELECT COALESCE(jsonb_object_agg(p.asset_key,p.activities),'{}'::jsonb) INTO targets FROM (
    SELECT e.asset_key,jsonb_agg(DISTINCT e.activity_id) AS activities
      FROM becomuna_auth.curriculum_plan_placements(p_import,publisher) e
      JOIN jsonb_array_elements(plan_row.report->'plan'->'assets') a ON a.value->>'key'=e.asset_key
     GROUP BY e.asset_key
    HAVING bool_and(e.placement_valid AND becomuna_auth.curriculum_plan_placement_accepts(
      e.activity_kind,a.value->>'kind'))) p;
  SELECT COALESCE(array_agg(p.asset_key),'{}'::text[]) INTO staff_keys FROM (
    SELECT e.asset_key FROM becomuna_auth.curriculum_plan_staff_placements(p_import,publisher) e
     GROUP BY e.asset_key HAVING bool_and(e.placement_valid)) p;
  FOR batch_row IN SELECT * FROM curriculum_imports b
    WHERE b.owner_id=publisher AND b.format='curriculum-content-batch/v1'
      AND b.state='imported' AND b.report->>'planImportId'=previous::text
    ORDER BY b.created_at,b.id
  LOOP
    IF becomuna_auth.knowledge_source_rights_valid(publisher,batch_row.source_asset_id,
      batch_row.digest,(batch_row.report->>'sourceRightsGrantId')::uuid) IS NOT TRUE THEN
      CONTINUE;
    END IF;
    -- A file whose rights lapsed is left out, and shows as not loaded.
    SELECT jsonb_agg(x.value ORDER BY x.ordinality) INTO kept
      FROM jsonb_array_elements(batch_row.report->'batch'->'assets') WITH ORDINALITY x
     -- A file that was for learners and is now for staff, or the other way
     -- around, is not carried. It shows as not loaded and is uploaded again.
     WHERE ((targets ? (x.value->>'assetKey') AND NOT EXISTS(SELECT 1 FROM lesson_staff_files f
           WHERE f.asset_id=(x.value->>'assetId')::uuid))
         OR (x.value->>'assetKey'=ANY(staff_keys)
           AND NOT becomuna_auth.asset_reaches_learners((x.value->>'assetId')::uuid)))
       AND (x.value->>'assetKey')<>ALL(COALESCE(p_replaced,'{}'::text[]))
       AND EXISTS(SELECT 1 FROM jsonb_array_elements(plan_row.report->'plan'->'assets') a
         WHERE a.value->>'key'=x.value->>'assetKey' AND a.value->>'kind'=x.value->>'kind')
       AND becomuna_auth.knowledge_source_rights_valid(publisher,(x.value->>'assetId')::uuid,
         x.value->>'digest',(x.value->>'rightsGrantId')::uuid);
    CONTINUE WHEN kept IS NULL;
    INSERT INTO curriculum_imports(id,owner_id,source_asset_id,format,source_system,digest,state,report)
      VALUES(gen_random_uuid(),publisher,batch_row.source_asset_id,'curriculum-content-batch/v1',
        'curriculum-content-batch/v1/'||p_import::text||'/'||(batch_row.report->'batch'->>'batchKey'),
        batch_row.digest,'imported',
        batch_row.report||jsonb_build_object('planImportId',p_import,'carriedFrom',batch_row.id,
          'batch',(batch_row.report->'batch')||jsonb_build_object(
            'planRevision',plan_row.report->'revision','planDigest',plan_row.report->>'planDigest',
            'assets',kept)));
    FOR item IN SELECT value FROM jsonb_array_elements(kept) LOOP
      FOR target IN SELECT value::uuid FROM jsonb_array_elements_text(targets->(item->>'assetKey')) LOOP
        INSERT INTO activity_assets(id,activity_id,asset_id,position)
          SELECT gen_random_uuid(),target,(item->>'assetId')::uuid,COALESCE(max(aa.position),0)+1
            FROM activity_assets aa WHERE aa.activity_id=target;
      END LOOP;
      PERFORM becomuna_auth.link_plan_staff_file(p_import,publisher,item->>'assetKey',(item->>'assetId')::uuid,item->>'kind');
      carried:=carried+1;
    END LOOP;
  END LOOP;
  INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'curriculum_plan.content_carried','curriculum_import',p_import,now(),
      jsonb_build_object('actorId',actor_id,'previousImportId',previous,'carriedCount',carried));
  RETURN carried;
END $fn$;

CREATE OR REPLACE FUNCTION becomuna_auth.publish_curriculum(
  p_session uuid, p_digest text, p_operation uuid, p_course_version uuid, p_manifest uuid
) RETURNS TABLE (course_version_id uuid, state text, manifest_id uuid, review_decision text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  operator uuid;
  version_row course_versions%ROWTYPE;
  review_decision text;
  reviewer uuid;
  asset_count integer;
  manifest_digest text;
  existing_manifest content_manifests%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  SELECT operator_id INTO operator FROM operations WHERE id = p_operation AND status = 'active';
  SELECT * INTO version_row FROM course_versions WHERE id = p_course_version FOR UPDATE;
  IF version_row.id IS NULL OR operator IS NULL OR NOT EXISTS (
    SELECT 1 FROM courses WHERE id = version_row.course_id AND publisher_id = operator
  ) THEN
    RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM activities activity
    JOIN lessons lesson ON lesson.id = activity.lesson_id
    JOIN course_units unit ON unit.id = lesson.unit_id
    WHERE unit.course_version_id = version_row.id
  ) THEN
    RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT decision.decision, decision.reviewer_id INTO review_decision, reviewer
  FROM publication_review_decisions decision
  WHERE decision.course_version_id = version_row.id
  ORDER BY decision.decided_at DESC, decision.id DESC
  LIMIT 1;
  IF review_decision IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'content rights are not approved' USING ERRCODE = 'check_violation';
  END IF;
  SELECT count(*) INTO asset_count
  FROM becomuna_auth.course_version_files(version_row.id) link;
  IF asset_count > 0 AND EXISTS (
    SELECT 1
    FROM becomuna_auth.course_version_files(version_row.id) link
    JOIN assets asset ON asset.id = link.asset_id
    WHERE NOT EXISTS (
        SELECT 1 FROM asset_rights_grants grant_row
        WHERE grant_row.asset_id = asset.id AND grant_row.grantee_id = operator
          AND grant_row.purpose = 'instruction' AND grant_row.revoked_at IS NULL
          AND grant_row.valid_from <= now() AND (grant_row.valid_to IS NULL OR grant_row.valid_to > now())
      )
  ) THEN
    RAISE EXCEPTION 'content rights are not approved' USING ERRCODE = 'check_violation';
  END IF;
  IF version_row.state = 'draft' THEN
    UPDATE course_versions SET state = 'published', published_at = now() WHERE id = version_row.id;
  ELSIF version_row.state <> 'published' THEN
    RAISE EXCEPTION 'curriculum is withdrawn' USING ERRCODE = 'check_violation';
  END IF;
  IF asset_count = 0 THEN
    -- Native activities need the same publication and withdrawal anchor.
    -- This digest describes the empty asset list, not the activity content.
    manifest_digest := 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
    SELECT * INTO existing_manifest FROM content_manifests
    WHERE course_version_id=version_row.id ORDER BY published_at DESC,id DESC LIMIT 1;
    IF FOUND THEN
      IF existing_manifest.digest IS DISTINCT FROM manifest_digest OR EXISTS (
        SELECT 1 FROM content_manifest_items WHERE manifest_id=existing_manifest.id
      ) THEN
        RAISE EXCEPTION 'content manifest conflict' USING ERRCODE='check_violation';
      END IF;
      RETURN QUERY SELECT version_row.id, 'published'::text, existing_manifest.id, 'approved'::text;
      RETURN;
    END IF;
    INSERT INTO content_manifests (id, course_version_id, digest, approved_by, published_at)
    VALUES (p_manifest, version_row.id, manifest_digest, reviewer, now());
  ELSE
    SELECT string_agg(asset.digest, ',' ORDER BY asset.digest) INTO manifest_digest
    FROM becomuna_auth.course_version_files(version_row.id) link
    JOIN assets asset ON asset.id = link.asset_id;
    INSERT INTO content_manifests (id, course_version_id, digest, approved_by, published_at)
    VALUES (p_manifest, version_row.id, manifest_digest, reviewer, now())
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO content_manifest_items (id, manifest_id, asset_id, rights_grant_id, digest, usage_kind)
    SELECT gen_random_uuid(), p_manifest, asset.id, grant_row.id, asset.digest, 'instruction'
    FROM (
      SELECT DISTINCT placed.asset_id
      FROM becomuna_auth.course_version_files(version_row.id) placed
    ) link
    JOIN assets asset ON asset.id = link.asset_id
    JOIN LATERAL (
      SELECT grant_row.id
      FROM asset_rights_grants grant_row
      WHERE grant_row.asset_id = asset.id AND grant_row.grantee_id = operator
        AND grant_row.purpose = 'instruction' AND grant_row.revoked_at IS NULL
        AND grant_row.valid_from <= now() AND (grant_row.valid_to IS NULL OR grant_row.valid_to > now())
      ORDER BY grant_row.valid_from, grant_row.id
      LIMIT 1
    ) grant_row ON true
    WHERE NOT EXISTS (
        SELECT 1 FROM content_manifest_items item
        WHERE item.manifest_id = p_manifest AND item.asset_id = asset.id AND item.usage_kind = 'instruction'
      );
  END IF;
  RETURN QUERY SELECT version_row.id, 'published'::text, p_manifest, 'approved'::text;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.discard_curriculum_plan_import(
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
  forms uuid[];
  assessment_ids uuid[];
  items uuid[];
  item_ids uuid[];
  banks uuid[];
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
  -- Its draft quizzes, unless another lesson plans the same one.
  SELECT array_agg(v.id),array_agg(v.assessment_id) INTO forms,assessment_ids FROM assessment_versions v
    WHERE v.state='draft'
      AND v.id IN (SELECT q.assessment_version_id FROM lesson_planned_assessments q WHERE q.lesson_id=ANY(lesson_ids))
      AND NOT EXISTS(SELECT 1 FROM lesson_planned_assessments q
        WHERE q.assessment_version_id=v.id AND q.lesson_id<>ALL(lesson_ids));
  SELECT array_agg(v.id),array_agg(v.item_id),array_agg(DISTINCT i.bank_id) INTO items,item_ids,banks
    FROM item_versions v JOIN assessment_items i ON i.id=v.item_id
    WHERE v.state='draft'
      AND v.id IN (SELECT x.item_version_id FROM assessment_version_items x WHERE x.assessment_version_id=ANY(forms))
      AND NOT EXISTS(SELECT 1 FROM assessment_version_items x
        WHERE x.item_version_id=v.id AND x.assessment_version_id<>ALL(forms));
  BEGIN
    DELETE FROM curriculum_external_refs r WHERE r.import_id=p_import;
    DELETE FROM activity_assets x WHERE x.activity_id=ANY(activity_ids);
    DELETE FROM activity_competencies x WHERE x.activity_id=ANY(activity_ids);
    DELETE FROM activities a WHERE a.id=ANY(activity_ids);
    DELETE FROM course_plan_session_lessons x WHERE x.lesson_id=ANY(lesson_ids);
    DELETE FROM course_plan_sessions s USING course_delivery_plans d
      WHERE d.id=s.delivery_plan_id AND d.course_version_id=ANY(versions);
    DELETE FROM course_delivery_plans d WHERE d.course_version_id=ANY(versions);
    DELETE FROM course_grading_plans g WHERE g.course_version_id=ANY(versions);
    DELETE FROM lesson_staff_files s WHERE s.lesson_id=ANY(lesson_ids);
    DELETE FROM lesson_objectives o WHERE o.lesson_id=ANY(lesson_ids);
    DELETE FROM lesson_planned_assignments a WHERE a.lesson_id=ANY(lesson_ids);
    DELETE FROM lesson_planned_assessments q WHERE q.lesson_id=ANY(lesson_ids);
    DELETE FROM assessment_version_items x WHERE x.assessment_version_id=ANY(forms);
    DELETE FROM assessment_versions v WHERE v.id=ANY(forms);
    DELETE FROM assessments a WHERE a.id=ANY(assessment_ids);
    DELETE FROM item_secure_keys k WHERE k.item_version_id=ANY(items);
    DELETE FROM item_versions v WHERE v.id=ANY(items);
    DELETE FROM assessment_items i WHERE i.id=ANY(item_ids);
    DELETE FROM item_banks b WHERE b.id=ANY(banks)
      AND NOT EXISTS(SELECT 1 FROM assessment_items i WHERE i.bank_id=b.id);
    DELETE FROM lesson_teacher_guides g WHERE g.lesson_id=ANY(lesson_ids);
    DELETE FROM lesson_facilitator_guides g WHERE g.lesson_id=ANY(lesson_ids);
    DELETE FROM lessons l WHERE l.id=ANY(lesson_ids);
    DELETE FROM course_units u WHERE u.course_version_id=ANY(versions);
    DELETE FROM publication_review_decisions d WHERE d.course_version_id=ANY(versions);
    DELETE FROM course_versions v WHERE v.id=ANY(versions);
    -- Versions an earlier revision published keep their course.
    DELETE FROM courses c WHERE c.id=ANY(course_ids)
      AND NOT EXISTS(SELECT 1 FROM course_versions v WHERE v.course_id=c.id);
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

CREATE OR REPLACE FUNCTION becomuna_auth.list_record_choices(
  p_organization uuid,
  p_kind text,
  p_related uuid DEFAULT NULL,
  p_search text DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE (
  id uuid,
  label text,
  detail text,
  state text,
  related_id uuid,
  reference text,
  occurs_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  selected text := nullif(current_setting('becomuna.workspace_organization_id', true), '');
  allowed boolean;
  manages boolean := becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization');
  authors boolean := becomuna_auth.actor_has_organization_permission(p_organization, 'write_catalog');
BEGIN
  IF becomuna_auth.actor() IS NULL
    OR (selected IS NOT NULL AND selected IS DISTINCT FROM p_organization::text)
    OR NOT EXISTS (SELECT 1 FROM organizations o WHERE o.id = p_organization) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Kinds a whole-organization role uses are refused; the others return only
  -- the rows of operations and classes where the actor works.
  allowed := CASE
    WHEN p_kind = 'network' THEN becomuna_auth.actor_has_any_directory(p_organization)
    WHEN p_kind IN ('tag_assignment', 'survey_version', 'survey_question', 'survey_campaign',
      'sender', 'recruitment_list', 'participation_policy') THEN manages
    WHEN p_kind IN ('curriculum_file', 'distribution_grant') THEN
      becomuna_auth.actor_sells_curriculum(p_organization)
    WHEN p_kind IN ('funding_opportunity', 'funding_application', 'funding_allocation',
      'funding_claim', 'direct_license') THEN becomuna_auth.actor_handles_finance(p_organization)
    WHEN p_kind IN ('item_bank', 'item_version') THEN authors
    WHEN p_kind = 'coverage_proposal' THEN
      becomuna_auth.actor_has_organization_permission(p_organization, 'reporting_coverage_review')
    WHEN p_kind = 'coverage_attestation' THEN
      becomuna_auth.actor_has_organization_permission(p_organization, 'reporting_coverage_prepare')
    WHEN p_kind = 'metric_observation' THEN
      becomuna_auth.actor_has_organization_permission(p_organization, 'reporting_capture')
      OR becomuna_auth.actor_has_organization_permission(p_organization, 'reporting_prepare')
      OR becomuna_auth.actor_has_organization_permission(p_organization, 'reporting_review')
    WHEN p_kind IN ('admission_offer', 'class_calendar', 'class_placement', 'class_room', 'class_session',
      'registered_file') THEN true
    WHEN p_kind IN ('cohort', 'seat_hold', 'repeat_authorization', 'prior_class_enrollment',
      'program_enrollment', 'class_grade', 'official_grade', 'graduation_requirement',
      'graduation_decision', 'assessment_version', 'assessment_administration',
      'assessment_result', 'document_version', 'brand_version', 'course_version',
      'competency_version') THEN true
  END;
  IF allowed IS NULL THEN
    RAISE EXCEPTION 'record kind is not listed' USING ERRCODE = 'check_violation';
  ELSIF NOT allowed THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  WITH choice(id, label, detail, state, related_id, reference, occurs_at) AS (
    SELECT network.id, network.name, NULL::text, network.status, NULL::uuid, NULL::text, network.created_at
    FROM networks network
    JOIN entity_refs ref ON ref.network_id = network.id AND ref.kind = 'network'
    WHERE p_kind = 'network' AND network.owner_id = p_organization
      AND becomuna_auth.actor_reads_scope(ref.id)

    UNION ALL
    SELECT assigned.id, tag.label,
      coalesce(org.name, site.name, operation.name, network.name, program.title,
        offering.title, deployment.name, class.title, initiative.title),
      NULL, tag.id, ref.kind, assigned.created_at
    FROM entity_tags assigned
    JOIN tags tag ON tag.id = assigned.tag_id
    JOIN entity_refs ref ON ref.id = assigned.entity_id
    LEFT JOIN organizations org ON ref.kind = 'organization' AND org.id = ref.organization_id
    LEFT JOIN sites site ON ref.kind = 'site' AND site.id = ref.site_id
    LEFT JOIN operations operation ON ref.kind = 'operation' AND operation.id = ref.operation_id
    LEFT JOIN networks network ON ref.kind = 'network' AND network.id = ref.network_id
    LEFT JOIN programs program ON ref.kind = 'program' AND program.id = ref.program_id
    LEFT JOIN offerings offering ON ref.kind = 'offering' AND offering.id = ref.offering_id
    LEFT JOIN deployments deployment ON ref.kind = 'deployment' AND deployment.id = ref.deployment_id
    LEFT JOIN classes class ON ref.kind = 'class' AND class.id = ref.class_id
    LEFT JOIN initiatives initiative ON ref.kind = 'initiative' AND initiative.id = ref.initiative_id
    WHERE p_kind = 'tag_assignment' AND tag.owner_id = p_organization
      AND becomuna_auth.organization_of_ref(ref.id) = p_organization

    UNION ALL
    SELECT version.id, survey.title, 'Version ' || version.revision, version.state,
      survey.id, version.locale, version.created_at
    FROM survey_versions version JOIN survey_definitions survey ON survey.id = version.survey_id
    WHERE p_kind = 'survey_version' AND survey.owner_id = p_organization

    UNION ALL
    SELECT question.id, question.prompt, question.kind, NULL, version.id,
      question.position::text, question.created_at
    FROM survey_questions question
    JOIN survey_versions version ON version.id = question.version_id
    JOIN survey_definitions survey ON survey.id = version.survey_id
    WHERE p_kind = 'survey_question' AND survey.owner_id = p_organization

    UNION ALL
    SELECT campaign.id, survey.title, campaign.mode, campaign.state, version.id, NULL, campaign.starts_at
    FROM survey_campaigns campaign
    JOIN survey_versions version ON version.id = campaign.version_id
    JOIN survey_definitions survey ON survey.id = version.survey_id
    WHERE p_kind = 'survey_campaign' AND campaign.owner_id = p_organization

    UNION ALL
    SELECT sender.id, sender.address, sender.channel, NULL, NULL, NULL, sender.verified_at
    FROM sender_identities sender
    WHERE p_kind = 'sender' AND sender.organization_id = p_organization
      AND sender.verified_at IS NOT NULL

    UNION ALL
    SELECT list.id, list.name, NULL, NULL, NULL, NULL, list.created_at
    FROM campaign_lists list
    WHERE p_kind = 'recruitment_list' AND list.owner_id = p_organization

    UNION ALL
    SELECT opportunity.id, opportunity.title, opportunity.reference, opportunity.state,
      opportunity.program_id, NULL, opportunity.created_at
    FROM funding_opportunities opportunity
    JOIN funding_programs program ON program.id = opportunity.program_id
    WHERE p_kind = 'funding_opportunity' AND program.sponsor_id = p_organization

    UNION ALL
    SELECT application.id, applicant.name,
      opportunity.title || ' · ' || application.amount || ' ' || application.currency,
      application.state, opportunity.id, NULL, application.submitted_at
    FROM funding_applications application
    JOIN funding_opportunities opportunity ON opportunity.id = application.opportunity_id
    JOIN funding_programs program ON program.id = opportunity.program_id
    JOIN organizations applicant ON applicant.id = application.applicant_id
    WHERE p_kind = 'funding_application' AND program.sponsor_id = p_organization

    UNION ALL
    SELECT allocation.id, recipient.name,
      deployment.name || ' · ' || allocation.amount || ' ' || award.currency,
      award.state, award.id, NULL, allocation.created_at
    FROM funding_allocations allocation
    JOIN funding_awards award ON award.id = allocation.award_id
    JOIN funding_programs program ON program.id = award.program_id
    JOIN organizations recipient ON recipient.id = award.recipient_id
    JOIN deployments deployment ON deployment.id = allocation.deployment_id
    WHERE p_kind = 'funding_allocation' AND program.sponsor_id = p_organization

    UNION ALL
    SELECT claim.id, recipient.name,
      deployment.name || ' · ' || claim.amount || ' ' || award.currency,
      claim.state, claim.allocation_id, NULL, claim.submitted_at
    FROM funding_claims claim
    JOIN funding_awards award ON award.id = claim.award_id
    JOIN funding_programs program ON program.id = award.program_id
    JOIN organizations recipient ON recipient.id = award.recipient_id
    JOIN deployments deployment ON deployment.id = claim.deployment_id
    WHERE p_kind = 'funding_claim' AND program.sponsor_id = p_organization

    UNION ALL
    SELECT license.id, course.title, 'Version ' || version.revision, license.status,
      version.id, NULL, license.valid_to
    FROM content_licenses license
    JOIN course_versions version ON version.id = license.course_version_id
    JOIN courses course ON course.id = version.course_id
    WHERE p_kind = 'direct_license' AND license.licensee_id = p_organization
      AND NOT license.terms ? 'orderLineId'

    UNION ALL
    SELECT cohort.id, cohort.title, cohort.code || ' · ' || deployment.name, cohort.state,
      deployment.id, NULL, cohort.starts_on::timestamptz
    FROM cohorts cohort
    JOIN deployments deployment ON deployment.id = cohort.deployment_id
    JOIN operations operation ON operation.id = deployment.operation_id
    WHERE p_kind = 'cohort' AND operation.operator_id = p_organization
      AND becomuna_auth.actor_works_in_operation(operation.id, deployment.id, NULL, 'write_enrollment')

    UNION ALL
    SELECT hold.id, becomuna_auth.record_choice_person(entry.person_id), class.title,
      CASE WHEN hold.expires_at <= now() THEN 'expired' ELSE hold.state END,
      entry.person_id, NULL, hold.expires_at
    FROM seat_reservations hold
    JOIN waitlist_entries entry ON entry.id = hold.waitlist_id
    JOIN registration_windows registration ON registration.id = entry.window_id
    JOIN classes class ON class.id = registration.class_id
    JOIN deployments deployment ON deployment.id = registration.deployment_id
    JOIN operations operation ON operation.id = deployment.operation_id
    WHERE p_kind = 'seat_hold' AND hold.state = 'held' AND operation.operator_id = p_organization
      AND becomuna_auth.actor_works_in_operation(operation.id, deployment.id, class.id, 'write_enrollment')

    UNION ALL
    SELECT repeat.id, becomuna_auth.record_choice_person(repeat.person_id), class.title, NULL,
      repeat.person_id, NULL, repeat.expires_at
    FROM class_repeat_authorizations repeat
    JOIN class_enrollments prior ON prior.id = repeat.prior_enrollment_id
    JOIN classes class ON class.id = prior.class_id
    JOIN operations operation ON operation.id = prior.operation_id
    WHERE p_kind = 'repeat_authorization' AND operation.operator_id = p_organization
      AND repeat.consumed_by_enrollment_id IS NULL AND repeat.revoked_at IS NULL
      AND (repeat.expires_at IS NULL OR repeat.expires_at > now())
      AND becomuna_auth.actor_works_in_operation(
        prior.operation_id, prior.deployment_id, prior.class_id, 'write_enrollment')

    UNION ALL
    SELECT prior.id, becomuna_auth.record_choice_person(prior.person_id), class.title, prior.state,
      prior.person_id, NULL, prior.ends_at
    FROM class_enrollments prior
    JOIN classes class ON class.id = prior.class_id
    JOIN operations operation ON operation.id = prior.operation_id
    WHERE p_kind = 'prior_class_enrollment' AND operation.operator_id = p_organization
      AND prior.state NOT IN ('pending', 'active')
      AND becomuna_auth.actor_works_in_operation(
        prior.operation_id, prior.deployment_id, prior.class_id, 'write_enrollment')

    UNION ALL
    SELECT enrollment.id, becomuna_auth.record_choice_person(enrollment.person_id), deployment.name,
      enrollment.state, enrollment.person_id, deployment.id::text, enrollment.starts_at
    FROM enrollments enrollment
    JOIN deployments deployment ON deployment.id = enrollment.deployment_id
    JOIN operations operation ON operation.id = deployment.operation_id
    WHERE p_kind = 'program_enrollment' AND operation.operator_id = p_organization
      AND enrollment.state = 'active'
      AND becomuna_auth.actor_works_in_operation(operation.id, deployment.id, NULL, 'write_enrollment')

    UNION ALL
    -- Placements whose credentials or gradebook a manager may share with staff.
    SELECT placement.id, becomuna_auth.record_choice_person(placement.person_id), class.title,
      placement.state, operation.id, class.id::text, placement.starts_at
    FROM class_enrollments placement
    JOIN classes class ON class.id = placement.class_id
    JOIN operations operation ON operation.id = placement.operation_id
    WHERE p_kind = 'class_placement' AND operation.operator_id = p_organization
      AND placement.state IN ('active', 'completed')
      AND becomuna_auth.actor_works_in_operation(operation.id, NULL, NULL, 'manage_organization')

    UNION ALL
    SELECT calendar.id, calendar.name, calendar.timezone, NULL, class.id, NULL, NULL
    FROM calendars calendar
    JOIN operations operation ON operation.id = calendar.operation_id
    JOIN deployments deployment ON deployment.operation_id = operation.id
    JOIN classes class ON class.deployment_id = deployment.id
    WHERE p_kind = 'class_calendar' AND operation.operator_id = p_organization
      AND class.id = p_related
      AND becomuna_auth.actor_works_in_operation(operation.id, deployment.id, class.id, 'write_catalog')

    UNION ALL
    -- Sessions that may still be moved, cancelled or given a room. The
    -- reference is the end, so a command can name the times it was shown.
    SELECT session.id, event.title, NULL, NULL, class.id,
      to_char(event.ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), event.starts_at
    FROM class_sessions session
    JOIN calendar_events event ON event.id = session.event_id
    JOIN classes class ON class.id = session.class_id
    JOIN deployments deployment ON deployment.id = class.deployment_id
    JOIN operations operation ON operation.id = deployment.operation_id
    WHERE p_kind = 'class_session' AND operation.operator_id = p_organization
      AND session.state = 'scheduled' AND event.state = 'scheduled' AND event.ends_at > now()
      AND becomuna_auth.actor_works_in_operation(operation.id, deployment.id, class.id, 'write_catalog')

    UNION ALL
    -- Rooms a session of the class may be held in.
    SELECT space.id, space.name, site.name || coalesce(' · ' || space.capacity || ' places', ''),
      NULL, class.id, NULL, NULL
    FROM spaces space
    JOIN sites site ON site.id = space.site_id
    JOIN operation_sites placed ON placed.site_id = site.id AND placed.valid_from <= now()
      AND (placed.valid_to IS NULL OR placed.valid_to > now())
    JOIN operations operation ON operation.id = placed.operation_id
    JOIN deployments deployment ON deployment.operation_id = operation.id
    JOIN classes class ON class.deployment_id = deployment.id
    WHERE p_kind = 'class_room' AND operation.operator_id = p_organization
      AND class.id = p_related AND space.status = 'active'
      AND becomuna_auth.actor_works_in_operation(operation.id, deployment.id, class.id, 'write_catalog')

    UNION ALL
    SELECT offer.id, becomuna_auth.record_choice_person(application.person_id), deployment.name,
      offer.state, application.person_id, NULL, offer.expires_at
    FROM admission_offers offer
    JOIN admission_decisions decision ON decision.id = offer.decision_id
    JOIN applications application ON application.id = decision.application_id
    JOIN deployments deployment ON deployment.id = application.deployment_id
    JOIN operations operation ON operation.id = deployment.operation_id
    WHERE p_kind = 'admission_offer' AND operation.operator_id = p_organization
      AND offer.state IN ('pending', 'accepted') AND (offer.expires_at IS NULL OR offer.expires_at > now())
      AND becomuna_auth.actor_works_in_operation(operation.id, deployment.id, NULL, 'write_enrollment')

    UNION ALL
    SELECT policy.id, policy.policy_version, class.title, NULL, class.id, NULL, policy.created_at
    FROM consent_scopes policy
    JOIN entity_refs ref ON ref.id = policy.scope_id AND ref.kind = 'class'
    JOIN classes class ON class.id = ref.class_id
    WHERE p_kind = 'participation_policy' AND policy.controller_id = p_organization
      AND policy.purpose = 'study_group_participation'
      AND (policy.recipient_id IS NULL OR policy.recipient_id = p_organization)

    UNION ALL
    -- Released grades a registrar has not made official yet.
    SELECT outcome.id, becomuna_auth.record_choice_person(enrollment.person_id), class.title, NULL,
      student.id, NULL, outcome.decided_at
    FROM class_outcomes outcome
    JOIN class_enrollments enrollment ON enrollment.id = outcome.class_enrollment_id
    JOIN classes class ON class.id = enrollment.class_id
    JOIN operations operation ON operation.id = enrollment.operation_id
    JOIN academic_student_records student ON student.person_id = enrollment.person_id
      AND student.institution_id = operation.operator_id
    WHERE p_kind = 'class_grade' AND operation.operator_id = p_organization
      AND outcome.kind = 'grade' AND outcome.is_current AND enrollment.credit_mode = 'credit'
      AND EXISTS (SELECT 1 FROM operation_capabilities capability
        WHERE capability.operation_id = operation.id AND capability.enabled
          AND capability.capability_code = 'institutional_academic_record')
      AND NOT EXISTS (SELECT 1 FROM official_academic_grades grade WHERE grade.outcome_id = outcome.id)
      AND becomuna_auth.actor_works_in_operation(
        enrollment.operation_id, enrollment.deployment_id, enrollment.class_id, 'issue_academic_record')

    UNION ALL
    SELECT grade.id, becomuna_auth.record_choice_person(student.person_id), class.title, NULL,
      student.id, NULL, grade.finalized_at
    FROM official_academic_grades grade
    JOIN academic_student_records student ON student.id = grade.student_record_id
    JOIN class_enrollments enrollment ON enrollment.id = grade.class_enrollment_id
    JOIN classes class ON class.id = enrollment.class_id
    JOIN operations operation ON operation.id = grade.operation_id
    WHERE p_kind = 'official_grade' AND operation.operator_id = p_organization AND grade.is_current
      AND becomuna_auth.actor_works_in_operation(grade.operation_id, NULL, NULL, 'issue_academic_record')

    UNION ALL
    SELECT requirement.id, operation.name, 'Version ' || requirement.revision, requirement.state,
      operation.id, NULL, requirement.created_at
    FROM graduation_requirements requirement
    JOIN operations operation ON operation.id = requirement.operation_id
    WHERE p_kind = 'graduation_requirement' AND operation.operator_id = p_organization
      AND requirement.state = 'published'
      AND (becomuna_auth.actor_works_in_operation(operation.id, NULL, NULL, 'read_academic_record')
        OR becomuna_auth.actor_works_in_operation(operation.id, NULL, NULL, 'issue_academic_record'))

    UNION ALL
    SELECT decision.id, becomuna_auth.record_choice_person(student.person_id), operation.name,
      decision.decision, student.id, NULL, decision.decided_at
    FROM graduation_decisions decision
    JOIN academic_student_records student ON student.id = decision.student_record_id
    JOIN graduation_requirements requirement ON requirement.id = decision.requirement_id
    JOIN operations operation ON operation.id = requirement.operation_id
    WHERE p_kind = 'graduation_decision' AND operation.operator_id = p_organization
      AND decision.is_current
      AND becomuna_auth.actor_works_in_operation(operation.id, NULL, NULL, 'issue_academic_record')

    UNION ALL
    -- Files registered in Create curriculum that have no rights yet.
    SELECT asset.id, 'File registered', asset.mime_type, NULL, NULL, NULL, asset.created_at
    FROM assets asset
    WHERE p_kind = 'registered_file' AND asset.owner_id = p_organization
      AND asset.rights_state = 'restricted'
      AND NOT EXISTS (SELECT 1 FROM asset_rights_grants own WHERE own.asset_id = asset.id)
      AND NOT EXISTS (SELECT 1 FROM credential_artifact_uploads x WHERE x.upload_id = asset.id)
      AND NOT EXISTS (SELECT 1 FROM file_upload_intents upload WHERE upload.activated_asset_id = asset.id
        AND (upload.recipient_id IS NOT NULL OR upload.assignment_revision_id IS NOT NULL))
      AND (authors OR EXISTS (SELECT 1 FROM operations operation
        WHERE operation.operator_id = p_organization
          AND becomuna_auth.actor_works_in_operation(operation.id, NULL, NULL, 'write_catalog')))

    UNION ALL
    -- Files from Create curriculum that the organization may let others use.
    SELECT asset.id, coalesce(
        (SELECT document.title FROM document_versions version
          JOIN documents document ON document.id = version.document_id
          WHERE version.asset_id = asset.id ORDER BY version.created_at LIMIT 1),
        (SELECT activity.title FROM activity_assets used
          JOIN activities activity ON activity.id = used.activity_id
          WHERE used.asset_id = asset.id ORDER BY used.created_at LIMIT 1),
        (SELECT staff.title FROM lesson_staff_files staff WHERE staff.asset_id = asset.id
          ORDER BY staff.lesson_id LIMIT 1),
        'Untitled file'),
      asset.mime_type, NULL, NULL, NULL, asset.created_at
    FROM assets asset
    WHERE p_kind = 'curriculum_file' AND asset.owner_id = p_organization
      AND EXISTS (SELECT 1 FROM asset_rights_grants own
        WHERE own.asset_id = asset.id AND own.grantee_id = p_organization
          AND own.purpose = 'instruction' AND own.revoked_at IS NULL AND own.valid_from <= now()
          AND (own.valid_to IS NULL OR own.valid_to > now()))
      AND NOT EXISTS (SELECT 1 FROM credential_artifact_uploads x WHERE x.upload_id = asset.id)
      AND NOT EXISTS (SELECT 1 FROM file_upload_intents upload WHERE upload.activated_asset_id = asset.id
        AND (upload.recipient_id IS NOT NULL OR upload.assignment_revision_id IS NOT NULL))

    UNION ALL
    SELECT granted.id, coalesce(
        (SELECT document.title FROM document_versions version
          JOIN documents document ON document.id = version.document_id
          WHERE version.asset_id = asset.id ORDER BY version.created_at LIMIT 1),
        (SELECT activity.title FROM activity_assets used
          JOIN activities activity ON activity.id = used.activity_id
          WHERE used.asset_id = asset.id ORDER BY used.created_at LIMIT 1),
        (SELECT staff.title FROM lesson_staff_files staff WHERE staff.asset_id = asset.id
          ORDER BY staff.lesson_id LIMIT 1),
        'Untitled file'),
      distributor.name, NULL, distributor.id, NULL, granted.valid_to
    FROM asset_rights_grants granted
    JOIN assets asset ON asset.id = granted.asset_id
    JOIN organizations distributor ON distributor.id = granted.grantee_id
    WHERE p_kind = 'distribution_grant' AND asset.owner_id = p_organization
      AND granted.purpose = 'distribution' AND granted.revoked_at IS NULL
      AND (granted.valid_to IS NULL OR granted.valid_to > now())

    UNION ALL
    SELECT version.id, assessment.title, 'Version ' || version.revision, version.state,
      assessment.id, NULL, version.published_at
    FROM assessment_versions version JOIN assessments assessment ON assessment.id = version.assessment_id
    WHERE p_kind = 'assessment_version' AND assessment.owner_id = p_organization
      AND version.state = 'published' AND (authors OR EXISTS (
        SELECT 1 FROM class_staff_assignments staff
        JOIN classes class ON class.id = staff.class_id
        JOIN deployments deployment ON deployment.id = class.deployment_id
        JOIN operations operation ON operation.id = deployment.operation_id
        WHERE staff.person_id = becomuna_auth.actor() AND operation.operator_id = p_organization
          AND becomuna_auth.actor_teaches_class(class.id)))

    UNION ALL
    SELECT bank.id, bank.name, NULL, NULL, NULL, NULL, bank.created_at
    FROM item_banks bank WHERE p_kind = 'item_bank' AND bank.owner_id = p_organization

    UNION ALL
    SELECT version.id,
      coalesce(version.prompt->>'text', version.prompt->>'prompt', version.prompt->>'stem', bank.name),
      bank.name || ' · version ' || version.revision, version.state, bank.id, NULL, version.created_at
    FROM item_versions version
    JOIN assessment_items item ON item.id = version.item_id
    JOIN item_banks bank ON bank.id = item.bank_id
    WHERE p_kind = 'item_version' AND bank.owner_id = p_organization AND version.state = 'published'

    UNION ALL
    -- The reference carries the settings later steps follow: purpose, then the
    -- rules that apply.
    SELECT administration.id, assessment.title, class.title, administration.state, class.id,
      concat_ws(' ', administration.purpose,
        CASE WHEN administration.requires_access_grant THEN 'access_grant' END,
        CASE WHEN administration.requires_result_review THEN 'result_review' END),
      administration.opens_at
    FROM assessment_administrations administration
    JOIN assessment_versions version ON version.id = administration.assessment_version_id
    JOIN assessments assessment ON assessment.id = version.assessment_id
    JOIN classes class ON class.id = administration.class_id
    JOIN deployments deployment ON deployment.id = class.deployment_id
    JOIN operations operation ON operation.id = deployment.operation_id
    WHERE p_kind = 'assessment_administration' AND operation.operator_id = p_organization
      AND administration.state IN ('draft', 'open')
      AND becomuna_auth.actor_teaches_class(class.id)

    UNION ALL
    -- Finalized results with no accepted or rejected review.
    SELECT result.id, becomuna_auth.record_choice_person(enrollment.person_id),
      assessment.title || ' · attempt ' || attempt.attempt_no, NULL, class.id, NULL, result.finalized_at
    FROM assessment_results result
    JOIN assessment_attempts attempt ON attempt.id = result.attempt_id
    JOIN assessment_administrations administration ON administration.id = attempt.administration_id
    JOIN assessment_versions version ON version.id = administration.assessment_version_id
    JOIN assessments assessment ON assessment.id = version.assessment_id
    JOIN class_enrollments enrollment ON enrollment.id = attempt.class_enrollment_id
    JOIN classes class ON class.id = attempt.class_id
    JOIN deployments deployment ON deployment.id = class.deployment_id
    JOIN operations operation ON operation.id = deployment.operation_id
    WHERE p_kind = 'assessment_result' AND operation.operator_id = p_organization
      AND becomuna_auth.actor_teaches_class(class.id)
      AND NOT EXISTS (SELECT 1 FROM assessment_result_reviews review
        WHERE review.result_id = result.id AND review.decision IN ('accepted', 'rejected'))

    UNION ALL
    -- Captured values nothing has replaced yet. The value itself is not here.
    SELECT observation.id, metric.name,
      observation.period_start || ' to ' || observation.period_end, NULL, version.id, NULL,
      observation.computed_at
    FROM metric_observations observation
    JOIN metric_versions version ON version.id = observation.metric_version_id
    JOIN metric_definitions metric ON metric.id = version.metric_id
    WHERE p_kind = 'metric_observation' AND observation.capture_owner_id = p_organization
      AND NOT EXISTS (SELECT 1 FROM metric_observations later WHERE later.supersedes_id = observation.id)

    UNION ALL
    -- Proposals someone else prepared and nobody has decided.
    SELECT proposal.id, metric.name,
      observation.period_start || ' to ' || observation.period_end, proposal.state,
      observation.id, NULL, proposal.covered_through
    FROM becomuna_reporting.coverage_proposals proposal
    JOIN metric_observations observation ON observation.id = proposal.observation_id
    JOIN metric_versions version ON version.id = observation.metric_version_id
    JOIN metric_definitions metric ON metric.id = version.metric_id
    WHERE p_kind = 'coverage_proposal' AND proposal.owner_id = p_organization
      AND proposal.preparer_id IS DISTINCT FROM becomuna_auth.actor()
      AND NOT EXISTS (SELECT 1 FROM becomuna_reporting.coverage_proposal_decisions decided
        WHERE decided.proposal_id = proposal.id)

    UNION ALL
    SELECT attestation.id, metric.name,
      observation.period_start || ' to ' || observation.period_end, attestation.state,
      observation.id, NULL, attestation.covered_through
    FROM becomuna_reporting.coverage_attestations attestation
    JOIN metric_observations observation ON observation.id = attestation.observation_id
    JOIN metric_versions version ON version.id = observation.metric_version_id
    JOIN metric_definitions metric ON metric.id = version.metric_id
    WHERE p_kind = 'coverage_attestation' AND attestation.owner_id = p_organization
      AND NOT EXISTS (SELECT 1 FROM becomuna_reporting.coverage_attestations later
        WHERE later.supersedes_id = attestation.id)

    UNION ALL
    -- Only documents staff uploaded to an operation the actor works in. Files
    -- sent to a person, handed in for a class or issued as a credential are not here.
    SELECT version.id, document.title, 'Version ' || version.revision, NULL,
      upload.operation_id, version.digest, version.created_at
    FROM document_versions version
    JOIN documents document ON document.id = version.document_id
    JOIN file_upload_intents upload ON upload.activated_asset_id = version.asset_id
    WHERE p_kind = 'document_version' AND document.owner_id = p_organization
      AND upload.organization_id = p_organization AND upload.state = 'verified'
      AND upload.recipient_id IS NULL AND upload.assignment_revision_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM credential_artifact_uploads x WHERE x.upload_id = upload.id)
      AND (becomuna_auth.actor_works_in_operation(upload.operation_id, NULL, NULL, 'write_catalog')
        OR becomuna_auth.actor_leads_operation_site(upload.operation_id)
        OR becomuna_auth.actor_has_organization_permission(p_organization, 'reporting_coverage_prepare'))

    UNION ALL
    SELECT version.id, brand.name, 'Version ' || version.revision, version.state, brand.id, NULL,
      version.created_at
    FROM brand_versions version JOIN brands brand ON brand.id = version.brand_id
    WHERE p_kind = 'brand_version' AND brand.owner_id = p_organization AND version.state = 'published'
      AND (manages OR EXISTS (SELECT 1 FROM operations operation
        WHERE operation.operator_id = p_organization
          AND becomuna_auth.actor_leads_operation_site(operation.id)))

    UNION ALL
    SELECT version.id, course.title, 'Version ' || version.revision, version.state, course.id, NULL,
      version.published_at
    FROM course_versions version JOIN courses course ON course.id = version.course_id
    WHERE p_kind = 'course_version' AND version.state = 'published'
      AND (course.publisher_id = p_organization OR EXISTS (SELECT 1 FROM content_licenses license
        WHERE license.course_version_id = version.id AND license.licensee_id = p_organization
          AND license.status = 'active' AND license.valid_from <= now()
          AND (license.valid_to IS NULL OR license.valid_to > now())))
      AND (manages OR authors OR EXISTS (SELECT 1 FROM operations operation
        WHERE operation.operator_id = p_organization
          AND becomuna_auth.actor_works_in_operation(operation.id, NULL, NULL, 'write_catalog')))

    UNION ALL
    SELECT version.id, competency.title, competency.code || ' · version ' || version.revision,
      version.state, competency.id, NULL, version.created_at
    FROM competency_versions version JOIN competencies competency ON competency.id = version.competency_id
    WHERE p_kind = 'competency_version' AND version.state = 'published'
      AND competency.owner_id = p_organization
      AND (authors OR EXISTS (SELECT 1 FROM operations operation
        WHERE operation.operator_id = p_organization
          AND becomuna_auth.actor_works_in_operation(operation.id, NULL, NULL, 'write_catalog')))
  )
  SELECT choice.id, choice.label, choice.detail, choice.state, choice.related_id,
    choice.reference, choice.occurs_at
  FROM choice
  WHERE (p_related IS NULL OR choice.related_id = p_related)
    AND (p_after IS NULL OR choice.id > p_after)
    AND (nullif(btrim(p_search), '') IS NULL
      OR strpos(lower(concat_ws(' ', choice.label, choice.detail)), lower(btrim(p_search))) > 0)
  ORDER BY choice.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;
