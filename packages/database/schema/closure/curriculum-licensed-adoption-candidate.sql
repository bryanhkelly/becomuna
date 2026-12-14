-- Unallocated candidate; apply only after commerce candidates in disposable verification.
-- Preserve non-marketplace adoption behavior pending separate legacy policy reconciliation.
CREATE OR REPLACE FUNCTION becomuna_auth.curriculum_marketplace_license_required(p_version uuid,p_operator uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $fn$
 SELECT EXISTS (
   SELECT 1 FROM course_versions cv JOIN courses c ON c.id=cv.course_id
   JOIN offering_courses oc ON oc.course_version_id=cv.id
   JOIN distribution_agreements da ON da.offering_version_id=oc.offering_version_id
   WHERE cv.id=p_version AND c.publisher_id<>p_operator
     AND da.curriculum_accepted_at IS NOT NULL
     AND da.terms @> jsonb_build_object('kind','curriculum_distribution_v1','courseVersionId',cv.id)
 )
$fn$;
CREATE OR REPLACE FUNCTION becomuna_auth.curriculum_marketplace_license_valid(p_license uuid,p_version uuid,p_operator uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $fn$
 SELECT EXISTS (
   SELECT 1 FROM content_licenses cl
   JOIN purchase_fulfillments pf ON pf.content_license_id=cl.id AND pf.state='active'
   JOIN purchase_order_lines pl ON pl.id=pf.line_id AND pl.state='fulfilled'
   JOIN purchase_orders po ON po.id=pl.order_id AND po.state='completed'
   WHERE cl.id=p_license AND cl.course_version_id=p_version AND cl.licensee_id=p_operator
     AND cl.status='active' AND cl.valid_from<=now() AND (cl.valid_to IS NULL OR cl.valid_to>now())
     AND pl.curriculum_course_version_id=p_version AND pl.beneficiary_organization_id=p_operator
     AND po.buyer_organization_id=p_operator
     AND cl.terms @> jsonb_build_object('kind','curriculum_distribution_v1','usage','organization_instruction',
       'orderLineId',pl.id,'distributionAgreementId',pl.curriculum_distribution_agreement_id)
 )
$fn$;
CREATE OR REPLACE FUNCTION becomuna_auth.curriculum_adoption_accessible(p_adoption uuid,p_operation uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $fn$
 SELECT EXISTS (
   SELECT 1 FROM course_adoptions ca JOIN operations op ON op.id=ca.operation_id
   JOIN course_versions cv ON cv.id=ca.course_version_id
   WHERE ca.id=p_adoption AND ca.operation_id=p_operation AND op.status='active'
     AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
     AND cv.state='published'
     AND NOT EXISTS(SELECT 1 FROM content_withdrawals w JOIN content_manifests m ON m.id=w.manifest_id
       WHERE m.course_version_id=cv.id AND w.effective_at<=now() AND w.item_id IS NULL)
     AND CASE WHEN becomuna_auth.curriculum_marketplace_license_required(cv.id,op.operator_id)
       THEN becomuna_auth.curriculum_marketplace_license_valid(ca.license_id,cv.id,op.operator_id)
       WHEN ca.license_id IS NULL THEN true
       ELSE EXISTS (SELECT 1 FROM content_licenses cl WHERE cl.id=ca.license_id
         AND cl.course_version_id=cv.id AND cl.licensee_id=op.operator_id AND cl.status='active'
         AND cl.valid_from<=now() AND (cl.valid_to IS NULL OR cl.valid_to>now()))
     END
 )
$fn$;
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_marketplace_license_required(uuid,uuid),
 becomuna_auth.curriculum_marketplace_license_valid(uuid,uuid,uuid),
 becomuna_auth.curriculum_adoption_accessible(uuid,uuid) FROM PUBLIC,becomuna_app,becomuna_api_runtime;

CREATE OR REPLACE FUNCTION becomuna_auth.curriculum_licensed_asset_right(p_license uuid,p_version uuid,p_operator uuid,p_asset uuid,p_usage text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
 SELECT becomuna_auth.curriculum_marketplace_license_valid(p_license,p_version,p_operator)
 AND EXISTS (SELECT 1 FROM content_licenses cl
   WHERE cl.id=p_license AND becomuna_auth.curriculum_delegated_asset_right(
      (cl.terms->>'distributionAgreementId')::uuid,p_version,p_asset,p_usage))
$fn$;
REVOKE ALL ON FUNCTION becomuna_auth.curriculum_licensed_asset_right(uuid,uuid,uuid,uuid,text) FROM PUBLIC,becomuna_app,becomuna_api_runtime;

CREATE OR REPLACE FUNCTION becomuna_auth.adopt_curriculum(p_session uuid, p_digest text, p_class uuid, p_course_version uuid, p_adoption uuid, p_class_adoption uuid)
 RETURNS TABLE(adoption_id uuid, class_adoption_id uuid, course_version_id uuid, class_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  version_row course_versions%ROWTYPE;
  current_version uuid;
  manifest uuid;
  operator uuid;
  actual_adoption uuid;
  selected_license uuid;
  needs_license boolean;
  existing_link class_curriculum_adoptions%ROWTYPE;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL THEN
    RAISE EXCEPTION 'catalog action not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, cls.id, 'write_catalog');
  SELECT * INTO existing_link FROM class_curriculum_adoptions WHERE id=p_class_adoption;
  IF FOUND THEN
    IF existing_link.class_id IS DISTINCT FROM cls.id OR NOT EXISTS (
      SELECT 1 FROM course_adoptions ca WHERE ca.id=existing_link.adoption_id
        AND ca.operation_id=dep.operation_id AND ca.course_version_id=p_course_version
    ) THEN RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation'; END IF;
    IF existing_link.valid_from>now() OR (existing_link.valid_to IS NOT NULL AND existing_link.valid_to<=now())
       OR NOT becomuna_auth.curriculum_adoption_accessible(existing_link.adoption_id,dep.operation_id) THEN
      RAISE EXCEPTION 'curriculum adoption not accessible' USING ERRCODE='check_violation';
    END IF;
    RETURN QUERY SELECT existing_link.adoption_id,existing_link.id,p_course_version,cls.id;
    RETURN;
  END IF;
  SELECT * INTO version_row FROM course_versions WHERE id = p_course_version FOR SHARE;
  SELECT operator_id INTO operator FROM operations WHERE id=dep.operation_id;
  SELECT id INTO manifest FROM content_manifests WHERE course_version_id=p_course_version
    ORDER BY published_at DESC,id DESC LIMIT 1;
  IF version_row.state IS DISTINCT FROM 'published' THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('becomuna/course-adoption/' || dep.operation_id::text || '/' || p_course_version::text,0));
  SELECT id,license_id INTO actual_adoption,selected_license FROM course_adoptions
    WHERE operation_id=dep.operation_id AND course_version_id=p_course_version
      AND valid_from<=now() AND (valid_to IS NULL OR valid_to>now());
  needs_license := becomuna_auth.curriculum_marketplace_license_required(p_course_version,operator);
  IF actual_adoption IS NOT NULL THEN
    IF NOT becomuna_auth.curriculum_adoption_accessible(actual_adoption,dep.operation_id) THEN
      RAISE EXCEPTION 'existing curriculum adoption is not accessible' USING ERRCODE='check_violation';
    END IF;
  ELSE
    IF needs_license THEN
      SELECT cl.id INTO selected_license FROM content_licenses cl
      WHERE cl.course_version_id=p_course_version AND cl.licensee_id=operator
        AND becomuna_auth.curriculum_marketplace_license_valid(cl.id,p_course_version,operator)
      ORDER BY cl.valid_to DESC NULLS FIRST,cl.valid_from,cl.id LIMIT 1 FOR SHARE OF cl;
      IF selected_license IS NULL OR NOT becomuna_auth.curriculum_marketplace_license_valid(selected_license,p_course_version,operator) THEN
        RAISE EXCEPTION 'fulfilled curriculum license required' USING ERRCODE='check_violation';
      END IF;
    END IF;
  END IF;
  IF (SELECT decision FROM publication_review_decisions WHERE course_version_id=version_row.id
       ORDER BY decided_at DESC,id DESC LIMIT 1) IS DISTINCT FROM 'approved'
     OR manifest IS NULL OR EXISTS (
       SELECT 1 FROM content_manifest_items i
       JOIN assets a ON a.id=i.asset_id
       LEFT JOIN asset_rights_grants g ON g.id=i.rights_grant_id
       WHERE i.manifest_id=manifest AND (
         g.id IS NULL OR g.asset_id IS DISTINCT FROM i.asset_id OR g.purpose IS DISTINCT FROM i.usage_kind
         OR g.revoked_at IS NOT NULL OR g.valid_from>now() OR (g.valid_to IS NOT NULL AND g.valid_to<=now())
         OR i.digest IS DISTINCT FROM a.digest OR (NOT becomuna_auth.curriculum_licensed_asset_right(selected_license,p_course_version,operator,i.asset_id,i.usage_kind)
           AND NOT EXISTS (
           SELECT 1 FROM asset_rights_grants applicable
           WHERE applicable.asset_id=i.asset_id AND applicable.grantee_id=operator
             AND applicable.purpose=i.usage_kind AND applicable.revoked_at IS NULL
             AND applicable.valid_from<=now() AND (applicable.valid_to IS NULL OR applicable.valid_to>now())
         ))
       )
     ) OR EXISTS (
       SELECT 1 FROM course_units u JOIN lessons l ON l.unit_id=u.id
       JOIN activities a ON a.lesson_id=l.id JOIN activity_assets aa ON aa.activity_id=a.id
       WHERE u.course_version_id=version_row.id AND NOT EXISTS (
         SELECT 1 FROM content_manifest_items i WHERE i.manifest_id=manifest AND i.asset_id=aa.asset_id
       )
     ) THEN
    RAISE EXCEPTION 'content rights are not approved' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM content_withdrawals w
    JOIN content_manifests m ON m.id = w.manifest_id
    WHERE m.course_version_id = version_row.id AND w.effective_at <= now()
  ) THEN
    RAISE EXCEPTION 'curriculum is withdrawn' USING ERRCODE = 'check_violation';
  END IF;
  SELECT cv.id INTO current_version
  FROM class_curriculum_adoptions cca
  JOIN course_adoptions ca ON ca.id = cca.adoption_id
  JOIN course_versions cv ON cv.id = ca.course_version_id
  WHERE cca.class_id = cls.id AND cca.valid_to IS NULL
  LIMIT 1;
  IF current_version IS NOT NULL AND current_version <> version_row.id THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  IF actual_adoption IS NULL THEN
    INSERT INTO course_adoptions(id,operation_id,course_version_id,license_id,approved_by,valid_from)
    VALUES(p_adoption,dep.operation_id,p_course_version,selected_license,actor_id,now());
    actual_adoption := p_adoption;
  END IF;
  INSERT INTO class_curriculum_adoptions (id, class_id, adoption_id, valid_from)
  VALUES (p_class_adoption, cls.id, actual_adoption, now())
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM class_curriculum_adoptions
    WHERE id = p_class_adoption AND class_id = cls.id AND adoption_id = actual_adoption
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY SELECT actual_adoption, p_class_adoption, version_row.id, cls.id;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.my_class_curriculum(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(activity_id uuid, lesson_id uuid, lesson_title text, unit_id uuid, unit_title text, activity_title text, kind text, configuration jsonb, lesson_position integer, activity_position integer, completed_at timestamp with time zone, asset_ids uuid[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT a.id,l.id,l.title,u.id,u.title,a.title,a.kind,a.configuration,l.position,a.position,
        (SELECT min(ac.completed_at) FROM activity_completions ac JOIN class_enrollments own
          ON own.id=ac.class_enrollment_id
         WHERE own.class_id=p_class AND own.person_id=becomuna_auth.actor() AND ac.activity_id=a.id),
        COALESCE((SELECT array_agg(aa.asset_id ORDER BY aa.position,aa.id)
          FROM activity_assets aa WHERE aa.activity_id=a.id),ARRAY[]::uuid[])
 FROM classes c
 JOIN deployments d ON d.id=c.deployment_id
 JOIN class_curriculum_adoptions cca ON cca.class_id=c.id
  AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
 JOIN course_adoptions ca ON ca.id=cca.adoption_id
 JOIN course_units u ON u.course_version_id=ca.course_version_id
 JOIN lessons l ON l.unit_id=u.id
 JOIN activities a ON a.lesson_id=l.id
 WHERE c.id=p_class AND (p_after IS NULL OR a.id>p_after)
 AND becomuna_auth.curriculum_adoption_accessible(ca.id,d.operation_id)
 AND (
   EXISTS(SELECT 1 FROM class_enrollments ce WHERE ce.class_id=c.id
     AND ce.person_id=becomuna_auth.actor() AND ce.state='active'
     AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now()))
   OR EXISTS(SELECT 1 FROM class_staff_assignments ca2 WHERE ca2.class_id=c.id
     AND ca2.person_id=becomuna_auth.actor()
     AND ca2.valid_from<=now() AND (ca2.valid_to IS NULL OR ca2.valid_to>now()))
 )
 ORDER BY a.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),101)
$function$;

-- Reuse the existing authenticated Learning event command and its replay,
-- session and enrollment semantics. Completion remains derived from recorded
-- evidence; loss of a license must not erase valid historical learning.
CREATE OR REPLACE FUNCTION becomuna_auth.record_learner_activity(
 p_session uuid,p_digest text,p_study uuid,p_event uuid,p_activity uuid,
 p_key text,p_kind text,p_occurred timestamptz,p_payload jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $function$
DECLARE st learner_study_sessions%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO st FROM learner_study_sessions WHERE id=p_study FOR UPDATE;
 IF st.id IS NULL OR st.auth_session_id IS DISTINCT FROM p_session THEN
  RAISE EXCEPTION 'study session not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 PERFORM becomuna_auth.require_active_study_enrollment(p_session,p_digest,st.class_enrollment_id);
 IF EXISTS(SELECT 1 FROM learner_activity_events WHERE id=p_event
   AND study_session_id=p_study AND activity_id=p_activity AND client_event_key=p_key
   AND event_kind=p_kind AND occurred_at=p_occurred AND payload=p_payload)
 THEN RETURN p_event; END IF;
 IF st.state<>'active' OR p_occurred IS NULL OR p_occurred<st.last_activity_at
   OR p_occurred>clock_timestamp() OR p_key IS NULL OR btrim(p_key)=''
   OR p_kind IS NULL OR btrim(p_kind)='' OR p_payload IS NULL
 THEN RAISE EXCEPTION 'invalid study activity' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM learner_activity_events WHERE id=p_event
   OR (study_session_id=p_study AND client_event_key=p_key))
 THEN RAISE EXCEPTION 'activity idempotency conflict' USING ERRCODE='unique_violation'; END IF;
 -- A new event is a current exercise of the adopted instructional rights.
 -- Exact replays above remain historical receipts; client timestamps cannot
 -- authorize new writes after commercial access is lost.
 IF NOT EXISTS (
   SELECT 1 FROM class_enrollments ce
   JOIN deployments d ON d.id=ce.deployment_id
   JOIN class_curriculum_adoptions cca ON cca.class_id=ce.class_id
     AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
   JOIN course_adoptions ca ON ca.id=cca.adoption_id AND ca.operation_id=d.operation_id
   JOIN course_units u ON u.course_version_id=ca.course_version_id
   JOIN lessons l ON l.unit_id=u.id
   JOIN activities a ON a.lesson_id=l.id
   WHERE ce.id=st.class_enrollment_id AND a.id=p_activity
     AND becomuna_auth.curriculum_adoption_accessible(ca.id,d.operation_id)
 ) THEN RAISE EXCEPTION 'curriculum activity not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 INSERT INTO learner_activity_events(
   id,class_enrollment_id,study_session_id,activity_id,client_event_key,event_kind,occurred_at,payload
 ) VALUES(p_event,st.class_enrollment_id,p_study,p_activity,p_key,p_kind,p_occurred,p_payload);
 RETURN p_event;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.read_learner_curriculum_file(p_session uuid, p_digest text, p_class uuid, p_activity uuid, p_asset uuid)
 RETURNS TABLE(asset_id uuid, content_type text, byte_size integer, organization_id uuid, class_organization_id uuid, operation_id uuid, sha256 text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid;
BEGIN
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  RETURN QUERY
  SELECT DISTINCT f.id,f.content_type,f.byte_size,f.organization_id,
    op.operator_id,op.id,f.sha256
  FROM classes c
  JOIN deployments d ON d.id=c.deployment_id
  JOIN operations op ON op.id=d.operation_id AND op.status='active'
  JOIN class_enrollments ce ON ce.class_id=c.id AND ce.operation_id=op.id
  JOIN class_curriculum_adoptions cca ON cca.class_id=c.id
    AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
  JOIN course_adoptions ca ON ca.id=cca.adoption_id AND ca.operation_id=op.id
    AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
  JOIN course_versions cv ON cv.id=ca.course_version_id AND cv.state='published'
  JOIN course_units u ON u.course_version_id=cv.id
  JOIN lessons l ON l.unit_id=u.id
  JOIN activities a ON a.lesson_id=l.id
  JOIN activity_assets aa ON aa.activity_id=a.id
  JOIN assets asset ON asset.id=aa.asset_id
  JOIN file_upload_intents f ON f.activated_asset_id=asset.id
    AND f.organization_id=asset.owner_id AND f.sha256=asset.digest
    AND f.content_type=asset.mime_type AND f.state='verified'
    AND f.recipient_id IS NULL AND f.assignment_revision_id IS NULL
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
  WHERE c.id=p_class AND a.id=p_activity AND asset.id=p_asset
    AND becomuna_auth.curriculum_adoption_accessible(ca.id,op.id)
    AND ce.person_id=v_actor AND ce.state='active' AND ce.starts_at<=now()
    AND (ce.ends_at IS NULL OR ce.ends_at>now())
    AND (SELECT review.decision FROM publication_review_decisions review
      WHERE review.course_version_id=cv.id
      ORDER BY review.decided_at DESC,review.id DESC LIMIT 1)='approved'
    AND (becomuna_auth.curriculum_licensed_asset_right(ca.license_id,cv.id,op.operator_id,asset.id,item.usage_kind)
      OR EXISTS (
      SELECT 1 FROM asset_rights_grants applicable
      WHERE applicable.asset_id=asset.id AND applicable.grantee_id=op.operator_id
        AND applicable.purpose=item.usage_kind AND applicable.revoked_at IS NULL
        AND applicable.valid_from<=now()
        AND (applicable.valid_to IS NULL OR applicable.valid_to>now())
    ))
    AND (ca.license_id IS NULL OR EXISTS (
      SELECT 1 FROM content_licenses license
      WHERE license.id=ca.license_id AND license.course_version_id=cv.id
        AND license.licensee_id=op.operator_id AND license.status='active'
        AND license.valid_from<=now()
        AND (license.valid_to IS NULL OR license.valid_to>now())
    ))
    AND NOT EXISTS (
      SELECT 1 FROM content_withdrawals w
      JOIN content_manifests wm ON wm.id=w.manifest_id
      WHERE wm.course_version_id=cv.id AND w.effective_at<=now()
        AND (w.item_id IS NULL OR EXISTS (
          SELECT 1 FROM content_manifest_items wi
          WHERE wi.id=w.item_id AND wi.asset_id=asset.id
        ))
    );
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_classroom_eligible_media(p_occurrence uuid, p_asset uuid)
 RETURNS TABLE(asset_id uuid, upload_id uuid, activity_id uuid, title text, content_type text, byte_size integer, organization_id uuid, class_organization_id uuid, operation_id uuid, sha256 text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RETURN QUERY
  SELECT DISTINCT ON (asset.id) asset.id,f.id,a.id,a.title,f.content_type,f.byte_size,f.organization_id,
    op.operator_id,op.id,f.sha256
  FROM class_sessions session_row
  JOIN classes c ON c.id=session_row.class_id
  JOIN deployments d ON d.id=c.deployment_id
  JOIN operations op ON op.id=d.operation_id AND op.status='active'
  JOIN class_curriculum_adoptions cca ON cca.class_id=c.id
    AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
  JOIN course_adoptions ca ON ca.id=cca.adoption_id AND ca.operation_id=op.id
    AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
  JOIN course_versions cv ON cv.id=ca.course_version_id AND cv.state='published'
  JOIN course_units u ON u.course_version_id=cv.id
  JOIN lessons l ON l.unit_id=u.id
  JOIN activities a ON a.lesson_id=l.id
  JOIN session_activities sa ON sa.session_id=session_row.id AND sa.activity_id=a.id
  JOIN activity_assets aa ON aa.activity_id=a.id
  JOIN assets asset ON asset.id=aa.asset_id
  JOIN file_upload_intents f ON f.activated_asset_id=asset.id
    AND f.organization_id=asset.owner_id AND f.sha256=asset.digest
    AND f.content_type=asset.mime_type AND f.state='verified'
    AND f.recipient_id IS NULL AND f.assignment_revision_id IS NULL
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
  WHERE session_row.id=p_occurrence
    AND becomuna_auth.curriculum_adoption_accessible(ca.id,op.id)
    AND c.state='active' AND d.state='active'
    AND (p_asset IS NULL OR asset.id=p_asset)
    AND f.content_type IN ('video/mp4','video/webm')
    AND (SELECT review.decision FROM publication_review_decisions review
      WHERE review.course_version_id=cv.id
      ORDER BY review.decided_at DESC,review.id DESC LIMIT 1)='approved'
    AND (becomuna_auth.curriculum_licensed_asset_right(ca.license_id,cv.id,op.operator_id,asset.id,item.usage_kind)
      OR EXISTS (
      SELECT 1 FROM asset_rights_grants applicable
      WHERE applicable.asset_id=asset.id AND applicable.grantee_id=op.operator_id
        AND applicable.purpose=item.usage_kind AND applicable.revoked_at IS NULL
        AND applicable.valid_from<=now()
        AND (applicable.valid_to IS NULL OR applicable.valid_to>now())
    ))
    AND (ca.license_id IS NULL OR EXISTS (
      SELECT 1 FROM content_licenses license
      WHERE license.id=ca.license_id AND license.course_version_id=cv.id
        AND license.licensee_id=op.operator_id AND license.status='active'
        AND license.valid_from<=now()
        AND (license.valid_to IS NULL OR license.valid_to>now())
    ))
    AND NOT EXISTS (
      SELECT 1 FROM content_withdrawals w
      JOIN content_manifests wm ON wm.id=w.manifest_id
      WHERE wm.course_version_id=cv.id AND w.effective_at<=now()
        AND (w.item_id IS NULL OR EXISTS (
          SELECT 1 FROM content_manifest_items wi
          WHERE wi.id=w.item_id AND wi.asset_id=asset.id
        ))
    ) ORDER BY asset.id,sa.position,a.id,f.id;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.class_discussion_lesson(p_class uuid, p_lesson uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT p_lesson IS NULL OR EXISTS(
 SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id
 JOIN class_curriculum_adoptions cca ON cca.class_id=c.id
 JOIN course_adoptions ca ON ca.id=cca.adoption_id AND ca.operation_id=d.operation_id
 JOIN course_versions cv ON cv.id=ca.course_version_id AND cv.state='published'
 JOIN course_units u ON u.course_version_id=cv.id JOIN lessons l ON l.unit_id=u.id
 WHERE c.id=p_class AND l.id=p_lesson
 AND becomuna_auth.curriculum_adoption_accessible(ca.id,d.operation_id)
 AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
 AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
 AND NOT EXISTS(SELECT 1 FROM content_withdrawals w JOIN content_manifests m ON m.id=w.manifest_id
  WHERE m.course_version_id=cv.id AND w.effective_at<=now()))
$function$;
