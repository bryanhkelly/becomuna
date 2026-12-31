-- Whoever runs an organization can do in all of it, and whoever leads a site
-- can do at that site, what the staff roles below them do there: the
-- registrar's work, the teacher's class tools, events and conferences. An
-- administrator can also do the finance role's work. The product owner decided
-- this on December 31, 2026. Nothing is taken away from anyone.
--
-- Left out, because they go to named people: safeguarding, health, support and
-- custody records, room supervision, award duties and platform work. So is
-- read_learner, the mark of a learner; it opens no learner without a grant.
-- Teaching still needs a place on the class's staff.
--
-- A site leader's role is for a site. No check passed a site role to a class
-- or a program before, so has_role_permission and actor_covers now ask
-- site_leader_reaches, which refuses everything that is not wholly the site's.

-- The rule has_role_permission had until now: a role for the class, the
-- offering, the program or the organization.
CREATE FUNCTION becomuna_auth.broad_role_permission(
  p_operation uuid, p_deployment uuid, p_class uuid, p_permission text
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM role_assignments ra JOIN role_permissions rp ON rp.role_id=ra.role_id
    JOIN permissions p ON p.id=rp.permission_id WHERE ra.person_id=becomuna_auth.actor() AND p.code=p_permission
    AND ra.revoked_at IS NULL AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
    AND becomuna_auth.scope_matches(ra.scope_id,p_operation,p_deployment,p_class))
$$;

-- Whether a program runs at this one site only, now and in what is planned or
-- was ever offered, and belongs to the organization that owns the site.
CREATE FUNCTION becomuna_auth.site_runs_operation_alone(p_site uuid, p_operation uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM operations o
    JOIN sites s ON s.id=p_site AND s.owner_id=o.operator_id AND s.status IN ('draft','active')
    JOIN operation_sites l ON l.operation_id=o.id AND l.site_id=s.id
      AND l.valid_from<=now() AND (l.valid_to IS NULL OR l.valid_to>now())
    WHERE o.id=p_operation
      AND NOT EXISTS (SELECT 1 FROM operation_sites x WHERE x.operation_id=o.id AND x.site_id<>s.id
        AND (x.valid_to IS NULL OR x.valid_to>now()))
      AND NOT EXISTS (SELECT 1 FROM deployments d JOIN deployment_sites x ON x.deployment_id=d.id
        WHERE d.operation_id=o.id AND x.site_id<>s.id))
$$;

-- What a leader of a site reaches. A class or an offering: only when it runs at
-- this site and no other. The whole program: only when the program does. The
-- catalog and the academic records of a program are the organization's (its
-- courses, its students), so without a class or an offering they need the
-- organization to have no other site.
CREATE FUNCTION becomuna_auth.site_leader_reaches(
  p_site uuid, p_operation uuid, p_deployment uuid, p_class uuid, p_permission text
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT CASE
    WHEN p_deployment IS NULL AND p_class IS NOT NULL THEN false
    WHEN p_deployment IS NULL THEN becomuna_auth.site_runs_operation_alone(p_site,p_operation)
      AND (p_permission NOT IN ('read_catalog','write_catalog','read_academic_record','issue_academic_record')
        OR NOT EXISTS (
          SELECT 1 FROM sites s JOIN sites x ON x.owner_id=s.owner_id AND x.id<>s.id AND x.status<>'closed'
          WHERE s.id=p_site
          UNION ALL
          SELECT 1 FROM sites s JOIN operations o ON o.operator_id=s.owner_id
          JOIN operation_sites x ON x.operation_id=o.id AND x.site_id<>s.id
            AND (x.valid_to IS NULL OR x.valid_to>now())
          WHERE s.id=p_site))
    ELSE EXISTS (
        SELECT 1 FROM deployments d
        JOIN operations o ON o.id=d.operation_id
        JOIN sites s ON s.id=p_site AND s.owner_id=o.operator_id AND s.status IN ('draft','active')
        JOIN operation_sites l ON l.operation_id=o.id AND l.site_id=s.id
          AND l.valid_from<=now() AND (l.valid_to IS NULL OR l.valid_to>now())
        WHERE d.id=p_deployment AND d.operation_id=p_operation
          AND (p_class IS NULL OR EXISTS (SELECT 1 FROM classes c WHERE c.id=p_class AND c.deployment_id=d.id))
          AND NOT EXISTS (SELECT 1 FROM deployment_sites x WHERE x.deployment_id=d.id AND x.site_id<>s.id)
          AND (EXISTS (SELECT 1 FROM deployment_sites x WHERE x.deployment_id=d.id AND x.site_id=s.id)
            -- An offering with no site of its own belongs to its program.
            OR becomuna_auth.site_runs_operation_alone(s.id,o.id)))
  END
$$;

-- The signed-in person leads a site that reaches this. Managing the
-- organization or its devices keeps its own rules and is never widened here.
CREATE FUNCTION becomuna_auth.site_leader_permission(
  p_operation uuid, p_deployment uuid, p_class uuid, p_permission text
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT p_permission NOT IN ('manage_organization','manage_devices') AND EXISTS (
    SELECT 1 FROM role_assignments ra
    JOIN roles r ON r.id=ra.role_id AND r.code='site_leader'
    JOIN role_permissions rp ON rp.role_id=r.id
    JOIN permissions p ON p.id=rp.permission_id AND p.code=p_permission
    JOIN entity_refs scope ON scope.id=ra.scope_id AND scope.kind='site'
    WHERE ra.person_id=becomuna_auth.actor()
      AND ra.revoked_at IS NULL AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
      AND becomuna_auth.site_leader_reaches(scope.site_id,p_operation,p_deployment,p_class,p_permission))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.has_role_permission(
  p_operation uuid, p_deployment uuid, p_class uuid, p_permission text
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT becomuna_auth.broad_role_permission(p_operation,p_deployment,p_class,p_permission)
    OR becomuna_auth.site_leader_permission(p_operation,p_deployment,p_class,p_permission)
$$;

-- The same reach where a check names the program, the offering or the class as
-- a record. Every other rule of this function is as it was.
CREATE OR REPLACE FUNCTION becomuna_auth.actor_covers(p_target uuid, p_permission text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM role_assignments ra
    JOIN role_permissions rp ON rp.role_id = ra.role_id
    JOIN permissions perm ON perm.id = rp.permission_id
    WHERE ra.person_id = becomuna_auth.actor()
      AND perm.code = p_permission
      AND ra.revoked_at IS NULL
      AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.scope_covers(ra.scope_id, p_target)
  ) OR (p_permission NOT IN ('manage_organization', 'manage_devices') AND EXISTS (
    SELECT 1 FROM entity_refs target
    LEFT JOIN classes c ON c.id = target.class_id
    LEFT JOIN deployments d ON d.id = coalesce(target.deployment_id, c.deployment_id)
    WHERE target.id = p_target AND target.kind IN ('operation', 'deployment', 'class')
      AND becomuna_auth.site_leader_permission(
        coalesce(target.operation_id, d.operation_id), d.id, target.class_id, p_permission)
  ))
$function$;

-- The programs at the sites the signed-in person leads, so their workspace can
-- name one, and whether each runs only at that site.
CREATE FUNCTION becomuna_auth.site_leader_operations()
RETURNS TABLE(site_id uuid, operation_id uuid, operation_name text, whole boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT DISTINCT s.id, o.id, o.name, becomuna_auth.site_runs_operation_alone(s.id,o.id)
  FROM role_assignments ra
  JOIN roles r ON r.id=ra.role_id AND r.code='site_leader'
  JOIN entity_refs scope ON scope.id=ra.scope_id AND scope.kind='site'
  JOIN sites s ON s.id=scope.site_id AND s.status IN ('draft','active')
  JOIN operation_sites l ON l.site_id=s.id AND l.valid_from<=now() AND (l.valid_to IS NULL OR l.valid_to>now())
  JOIN operations o ON o.id=l.operation_id AND o.operator_id=s.owner_id AND o.status='active'
  WHERE ra.person_id=becomuna_auth.actor()
    AND ra.revoked_at IS NULL AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
$$;

-- An offering may be moved, and a room booked, only among the leader's own
-- sites when leading a site is what allows the change.
CREATE FUNCTION becomuna_auth.require_led_sites(
  p_operation uuid, p_deployment uuid, p_class uuid, p_permission text, p_sites uuid[]
) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF becomuna_auth.site_leader_permission(p_operation,p_deployment,p_class,p_permission)
    AND NOT becomuna_auth.broad_role_permission(p_operation,p_deployment,p_class,p_permission)
    AND EXISTS (SELECT 1 FROM unnest(p_sites) x WHERE NOT EXISTS (
      SELECT 1 FROM entity_refs ref JOIN sites s ON s.id=ref.site_id
      JOIN operations o ON o.id=p_operation AND o.operator_id=s.owner_id
      WHERE ref.kind='site' AND ref.site_id=x
        AND becomuna_auth.actor_covers(ref.id,'manage_organization')))
  THEN
    RAISE EXCEPTION 'site is outside this role' USING ERRCODE='insufficient_privilege';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.replace_delivery_sites(p_session uuid, p_digest text, p_deployment uuid, p_sites uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_operation uuid; v_state text; v_sites uuid[];
BEGIN
  SELECT d.operation_id, d.state INTO v_operation, v_state FROM deployments d WHERE d.id = p_deployment FOR UPDATE;
  IF v_operation IS NULL THEN
    RAISE EXCEPTION 'offering is not available' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_operation_actor(p_session, p_digest, v_operation, p_deployment, NULL, 'write_catalog');
  PERFORM becomuna_auth.require_led_sites(v_operation, p_deployment, NULL, 'write_catalog', p_sites);
  IF v_state NOT IN ('planned', 'active') THEN
    RAISE EXCEPTION 'this program has ended' USING ERRCODE = 'check_violation';
  END IF;
  SELECT array_agg(DISTINCT x ORDER BY x) INTO v_sites FROM unnest(p_sites) x WHERE x IS NOT NULL;
  IF v_sites IS NULL OR cardinality(v_sites) > 50 OR EXISTS (
    SELECT 1 FROM unnest(v_sites) x
     WHERE NOT EXISTS (SELECT 1 FROM deployment_sites ds WHERE ds.deployment_id = p_deployment AND ds.site_id = x)
       AND NOT EXISTS (
         SELECT 1 FROM operation_sites os JOIN sites s ON s.id = os.site_id AND s.status = 'active'
          WHERE os.operation_id = v_operation AND os.site_id = x
            AND os.valid_from <= now() AND (os.valid_to IS NULL OR os.valid_to > now()))
  ) THEN
    RAISE EXCEPTION 'choose sites this operation runs' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM becomuna_auth.deployment_sites_in_use(p_deployment) used(site_id)
              WHERE used.site_id <> ALL (v_sites)) THEN
    RAISE EXCEPTION 'classes of this program meet at a site you left out' USING ERRCODE = 'check_violation';
  END IF;
  DELETE FROM deployment_sites ds WHERE ds.deployment_id = p_deployment AND ds.site_id <> ALL (v_sites);
  INSERT INTO deployment_sites (id, deployment_id, site_id)
  SELECT gen_random_uuid(), p_deployment, x FROM unnest(v_sites) x
  ON CONFLICT (deployment_id, site_id) DO NOTHING;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_reserve_room(p_session uuid, p_digest text, p_occurrence uuid, p_space uuid, p_reservation uuid, p_organization uuid, p_operation uuid, p_site uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s class_sessions%ROWTYPE; c classes%ROWTYPE; d deployments%ROWTYPE;
 e calendar_events%ROWTYPE; sp spaces%ROWTYPE; prior resource_reservations%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO s FROM class_sessions WHERE id=p_occurrence FOR UPDATE;
 SELECT * INTO c FROM classes WHERE id=s.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF s.id IS NULL OR d.operation_id IS DISTINCT FROM p_operation OR NOT EXISTS(
  SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.operator_id=p_organization
 ) THEN RAISE EXCEPTION 'resource not found' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
  PERFORM becomuna_auth.require_led_sites(d.operation_id,d.id,c.id,'write_catalog',ARRAY[p_site]);
 SELECT * INTO e FROM calendar_events WHERE id=s.event_id FOR UPDATE;
 SELECT * INTO sp FROM spaces WHERE id=p_space FOR UPDATE;
 IF sp.id IS NULL OR sp.site_id IS DISTINCT FROM p_site OR NOT EXISTS(
  SELECT 1 FROM operation_sites os WHERE os.operation_id=d.operation_id AND os.site_id=sp.site_id
   AND os.valid_from<=e.starts_at AND (os.valid_to IS NULL OR os.valid_to>=e.ends_at)
 ) THEN RAISE EXCEPTION 'room not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF s.state<>'scheduled' OR e.state<>'scheduled' OR e.ends_at<=e.starts_at
  OR s.delivery_mode NOT IN ('onsite','blended','facilitated') OR sp.status<>'active' THEN
  RAISE EXCEPTION 'room reservation unavailable' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO prior FROM resource_reservations WHERE id=p_reservation;
 IF prior.id IS NOT NULL THEN
  IF prior.event_id=e.id AND prior.space_id=sp.id AND prior.starts_at=e.starts_at
    AND prior.ends_at=e.ends_at AND prior.state='confirmed' THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'reservation replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(
  SELECT 1 FROM resource_reservations rr WHERE rr.space_id=sp.id
   AND rr.state IN ('held','confirmed') AND rr.starts_at<e.ends_at AND rr.ends_at>e.starts_at
 ) THEN RAISE EXCEPTION 'room already reserved' USING ERRCODE='unique_violation'; END IF;
 IF sp.capacity IS NOT NULL AND (
  SELECT count(*) FROM class_enrollments ce
  WHERE ce.class_id=c.id AND ce.state='active'
   AND ce.starts_at<e.ends_at AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)
 )>sp.capacity THEN
  RAISE EXCEPTION 'room capacity conflict' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state)
 VALUES(p_reservation,e.id,sp.id,e.starts_at,e.ends_at,'confirmed');
 RETURN p_reservation;
END $function$;

-- A leader's workspace menu offers the programs at their site.
CREATE OR REPLACE FUNCTION becomuna_auth.list_operations(p_organization uuid, p_limit integer, p_after uuid)
 RETURNS TABLE(id uuid, organization_id uuid, name text, kind text, status text, entity_ref_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT operation_row.id, operation_row.operator_id, operation_row.name, operation_row.kind,
         operation_row.status, ref.id
  FROM operations operation_row
  JOIN entity_refs ref ON ref.operation_id = operation_row.id AND ref.kind = 'operation'
  WHERE operation_row.operator_id = p_organization
    AND (becomuna_auth.actor_reads_scope(ref.id)
      OR operation_row.id IN (SELECT led.operation_id FROM becomuna_auth.site_leader_operations() led))
    AND (p_after IS NULL OR operation_row.id > p_after)
  ORDER BY operation_row.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $function$;

-- A form that asks for a document takes one from anyone who manages the
-- organization or leads one of the program's sites, not only from a registrar.
-- They already choose among these documents.
CREATE FUNCTION becomuna_auth.require_document_keeper(p_session uuid, p_digest text, p_operation uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM operations o WHERE o.id=p_operation AND o.status='active' AND (
      EXISTS (SELECT 1 FROM entity_refs ref WHERE ref.kind='operation' AND ref.operation_id=o.id
        AND becomuna_auth.actor_covers(ref.id,'manage_organization'))
      OR EXISTS (SELECT 1 FROM operation_sites l JOIN sites s ON s.id=l.site_id AND s.owner_id=o.operator_id
        JOIN entity_refs ref ON ref.kind='site' AND ref.site_id=s.id
        WHERE l.operation_id=o.id AND l.valid_from<=now() AND (l.valid_to IS NULL OR l.valid_to>now())
          AND becomuna_auth.actor_covers(ref.id,'manage_organization'))))
  THEN
    PERFORM becomuna_auth.require_workspace_operation(p_operation);
    RETURN becomuna_auth.require_command_actor(p_session,p_digest);
  END IF;
  RETURN becomuna_auth.require_operation_actor(p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.require_file_upload_actor(p_session uuid, p_digest text, p_operation uuid, p_recipient uuid, p_assignment_revision uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    RETURN becomuna_auth.require_document_keeper(p_session,p_digest,p_operation);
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
      AND (av.due_at IS NULL OR av.due_at>=now()
        OR becomuna_auth.open_reopening(ar.id) IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'submission upload not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN v_actor;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.create_uploaded_document_version(p_session uuid, p_digest text, p_operation uuid, p_upload uuid, p_document uuid, p_version uuid, p_title text, p_expected integer)
 RETURNS TABLE(document_id uuid, version_id uuid, revision integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE v_actor uuid; v_org uuid; v_upload file_upload_intents%ROWTYPE;
  v_doc documents%ROWTYPE; v_version document_versions%ROWTYPE;
  v_head integer; v_new boolean := false;
BEGIN
  IF EXISTS(SELECT 1 FROM public.credential_artifact_uploads x WHERE x.upload_id=p_upload) THEN
    RAISE EXCEPTION 'private credential upload unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  v_actor := becomuna_auth.require_document_keeper(p_session,p_digest,p_operation);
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
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.read_own_uploaded_document(p_session uuid, p_digest text, p_operation uuid, p_version uuid)
 RETURNS TABLE(document_id uuid, title text, revision integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid;
BEGIN
  v_actor := becomuna_auth.require_document_keeper(p_session,p_digest,p_operation);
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
END $function$;

-- Every website of the organization is in this list, so leading one site of
-- several does not open it.
CREATE OR REPLACE FUNCTION becomuna_auth.list_website_inquiries(p_operation uuid)
 RETURNS TABLE(submission_id uuid, submitted_at timestamp with time zone, name text, email text, message text, kind text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT (becomuna_auth.school_ops_staff(p_operation, 'write_enrollment')
      AND (becomuna_auth.broad_role_permission(p_operation, NULL, NULL, 'write_enrollment')
        OR NOT becomuna_auth.site_leader_permission(p_operation, NULL, NULL, 'write_enrollment')))
     AND NOT becomuna_auth.school_ops_staff(p_operation, 'read_academic_record') THEN
    RAISE EXCEPTION 'website inquiries not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT s.id, s.submitted_at,
         coalesce(s.response->>'name', ''),
         coalesce(s.response->>'email', p.contact_value, ''),
         coalesce(s.response->>'message', ''),
         f.kind
  FROM operations op
  JOIN websites w ON w.owner_id = op.operator_id
  JOIN website_forms f ON f.website_id = w.id
  JOIN website_form_submissions s ON s.form_id = f.id
  LEFT JOIN prospects p ON p.id = s.prospect_id
  WHERE op.id = p_operation
  ORDER BY s.submitted_at DESC, s.id;
END $function$;

-- The Work list of someone who leads stays the leader's own, unless they also
-- hold the registrar role.
CREATE OR REPLACE FUNCTION becomuna_auth.staff_work_rows(p_session uuid, p_digest text, p_operation uuid, p_site_only boolean, p_today date, p_day_start timestamp with time zone, p_day_end timestamp with time zone)
 RETURNS TABLE(item_key text, kind text, role text, record_id uuid, title text, context text, person_id uuid, state text, amount integer, total integer, due_at timestamp with time zone, due_on date, since timestamp with time zone, operation_id uuid, class_id uuid, deployment_id uuid, site_id uuid, launch_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  v_actor uuid := becomuna_auth.actor();
  v_organization uuid := nullif(current_setting('becomuna.workspace_organization_id',true),'')::uuid;
  v_operations uuid[]; v_roles text[]; v_permissions text[]; v_sites jsonb;
  v_leads boolean; v_registrar boolean; v_instructs boolean;
BEGIN
  IF v_organization IS NULL THEN
    SELECT o.operator_id INTO v_organization FROM operations o WHERE o.id=p_operation;
  END IF;
  IF v_organization IS NULL THEN RETURN; END IF;
  SELECT coalesce(array_agg(o.id),'{}') INTO v_operations FROM operations o
  WHERE o.operator_id=v_organization AND o.status='active' AND CASE
    WHEN p_operation IS NOT NULL THEN o.id=p_operation
    ELSE coalesce(current_setting('becomuna.workspace_organization_wide',true),'')='true'
      OR o.id::text=ANY(string_to_array(coalesce(current_setting('becomuna.workspace_operation_ids',true),''),',')) END;
  SELECT coalesce(array_agg(DISTINCT w.role_code),'{}'),coalesce(array_agg(DISTINCT w.permission_code),'{}')
    INTO v_roles,v_permissions
  FROM becomuna_auth.actor_workspaces() w
  WHERE w.organization_id=v_organization AND (w.operation_id IS NULL OR w.operation_id=ANY(v_operations));
  -- The pages these items open are offered by the same roles; the permission
  -- of each record is checked below as well.
  v_instructs := EXISTS (SELECT 1 FROM unnest(v_roles) r(code)
    WHERE r.code ~* '(teacher|instructor|educator|facilitator|scorer|assessor|supervisor)');
  v_leads := 'manage_organization'=ANY(v_permissions);
  v_registrar := EXISTS (SELECT 1 FROM unnest(v_roles) r(code) WHERE r.code ~* 'registrar')
    OR (NOT v_leads AND v_permissions && ARRAY['write_academic_record','issue_academic_record','write_enrollment']);

  IF v_instructs THEN
    -- Work to grade and grades to release, by the rule of the class's grader.
    -- A grade belongs to the assignment, so work sent after it was returned,
    -- or after the last released grade, is new.
    RETURN QUERY
    WITH mine AS MATERIALIZED (
      SELECT c.id,c.title,d.operation_id FROM classes c JOIN deployments d ON d.id=c.deployment_id
      WHERE d.operation_id=ANY(v_operations) AND becomuna_auth.is_class_grader(c.id)
        AND EXISTS (SELECT 1 FROM class_staff_assignments ca WHERE ca.class_id=c.id AND ca.person_id=v_actor)
    ), sent AS (
      SELECT s.id,s.state,s.recipient_id,m.id AS class_id,m.title AS class_title,m.operation_id,a.title,
        ce.person_id,sr.id AS revision_id,sr.submitted_at,e.id AS evaluation_id
      FROM mine m JOIN class_enrollments ce ON ce.class_id=m.id
      JOIN assignment_recipients ar ON ar.class_enrollment_id=ce.id
      JOIN assignment_revisions r ON r.id=ar.assignment_revision_id
      JOIN assignments a ON a.id=r.assignment_id AND a.state<>'withdrawn'
      JOIN submissions s ON s.recipient_id=ar.id
      JOIN LATERAL (SELECT x.id,x.submitted_at FROM submission_revisions x
        WHERE x.submission_id=s.id ORDER BY x.revision DESC LIMIT 1) sr ON true
      LEFT JOIN gradebook_items i ON i.assignment_id=a.id AND i.class_id=m.id AND i.administration_key='none'
      LEFT JOIN evaluations e ON e.item_id=i.id AND e.class_enrollment_id=ce.id
    ), judged AS (
      SELECT s.*,CASE
        WHEN head.state='finalized' AND head.released_at IS NULL AND head.submission_revision_id=s.revision_id THEN 'release'
        WHEN s.state<>'submitted' THEN NULL
        WHEN head.id IS NULL THEN 'grade'
        WHEN head.released_at IS NOT NULL THEN CASE WHEN s.submitted_at>head.released_at THEN 'grade' END
        WHEN EXISTS (SELECT 1 FROM sent o WHERE o.evaluation_id=s.evaluation_id AND o.state='returned'
          AND o.submitted_at<s.submitted_at) THEN 'grade' END AS need
      FROM sent s LEFT JOIN LATERAL (SELECT v.id,v.state,v.released_at,v.submission_revision_id
        FROM evaluation_revisions v WHERE v.evaluation_id=s.evaluation_id ORDER BY v.revision DESC LIMIT 1) head ON true
    )
    SELECT j.need||':'||j.id,j.need,'teacher',j.id,j.title,j.class_title,j.person_id,NULL::text,NULL::integer,NULL::integer,
      NULL::timestamptz,NULL::date,j.submitted_at,j.operation_id,j.class_id,NULL::uuid,NULL::uuid,NULL::uuid
    FROM judged j WHERE j.need IS NOT NULL;

    -- Learners who asked for a grade to be looked at again, by class.
    RETURN QUERY
    SELECT 'grade-reviews:'||c.id,'grade-reviews','teacher',c.id,c.title,NULL::text,NULL::uuid,NULL::text,count(*)::integer,NULL::integer,
      NULL::timestamptz,NULL::date,min(q.created_at),d.operation_id,c.id,NULL::uuid,NULL::uuid,NULL::uuid
    FROM learner_requests q JOIN classes c ON c.id=q.class_id JOIN deployments d ON d.id=c.deployment_id
    WHERE q.kind='grade_review' AND q.state='open' AND q.requested_by<>v_actor AND d.operation_id=ANY(v_operations)
      AND becomuna_auth.may_answer_learner_request(q.kind,q.operation_id,q.class_id)
      AND NOT becomuna_auth.may_request_for_learner(q.kind,q.learner_id,q.operation_id)
    GROUP BY c.id,c.title,d.operation_id;

    -- Ended sessions whose attendance this person can still record.
    RETURN QUERY
    WITH ended AS MATERIALIZED (
      SELECT cs.id,cs.class_id,c.title AS class_title,ev.title,ev.ends_at,d.id AS deployment_id,d.operation_id
      FROM class_sessions cs JOIN calendar_events ev ON ev.id=cs.event_id
      JOIN classes c ON c.id=cs.class_id JOIN deployments d ON d.id=c.deployment_id
      WHERE d.operation_id=ANY(v_operations) AND cs.state IN ('in_progress','completed')
        AND ev.ends_at<=now() AND ev.ends_at>now()-interval '14 days'
        AND EXISTS (SELECT 1 FROM session_staff ss WHERE ss.session_id=cs.id AND ss.person_id=v_actor AND ss.role='facilitator')
    )
    SELECT 'session-attendance:'||s.id,'session-attendance','facilitator',s.id,s.title,s.class_title,NULL::uuid,NULL::text,n.missing,n.learners,
      s.ends_at,NULL::date,s.ends_at,s.operation_id,s.class_id,NULL::uuid,NULL::uuid,NULL::uuid
    FROM ended s JOIN LATERAL becomuna_auth.session_attendance_verification_context(s.id) v ON v.verification_open
    CROSS JOIN LATERAL (
      SELECT count(*)::integer AS learners,
        (count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM session_attendance a WHERE a.participant_id=sp.id AND a.is_current)))::integer AS missing
      FROM session_participants sp JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
      WHERE sp.session_id=s.id AND becomuna_auth.effective_grant(ce.person_id,s.operation_id,s.deployment_id,s.class_id,'write_attendance')) n
    WHERE n.missing>0;

    -- Room duties for today that are not over or released.
    RETURN QUERY
    SELECT 'room-duties:'||ss.id,'room-duties','facilitator',ss.id,sp.name,NULL::text,NULL::uuid,NULL::text,NULL::integer,NULL::integer,
      greatest(ev.starts_at,p_day_start),NULL::date,ev.starts_at,b.operation_id,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
    FROM supervision_staff ss JOIN supervision_blocks b ON b.id=ss.block_id
    JOIN calendar_events ev ON ev.id=b.event_id JOIN spaces sp ON sp.id=b.space_id
    WHERE ss.person_id=v_actor AND ss.released_at IS NULL AND ev.state<>'cancelled'
      AND ev.ends_at>now() AND ev.starts_at<p_day_end AND b.operation_id=ANY(v_operations);
  END IF;

  -- Tutoring given and not yet marked as held. Anyone on staff can be a tutor.
  IF EXISTS (SELECT 1 FROM professional_service_engagements g WHERE g.provider_person_id=v_actor) THEN
    RETURN QUERY
    SELECT 'tutoring-sessions:'||s.session_id,'tutoring-sessions','tutor',s.event_id,b.title,NULL::text,b.learner_id,NULL::text,NULL::integer,NULL::integer,
      NULL::timestamptz,NULL::date,s.starts_at,b.operation_id,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
    FROM becomuna_auth.bought_tutoring() b CROSS JOIN LATERAL becomuna_auth.tutoring_sessions_of(b.entitlement_id) s
    WHERE s.tutor_id=v_actor AND s.state='planned' AND s.ends_at<now() AND s.starts_at>now()-interval '60 days'
      AND b.operation_id=ANY(v_operations);
  END IF;

  -- Requests for the registrar of one operation.
  IF v_registrar AND p_operation=ANY(v_operations) THEN
    IF NOT p_site_only AND 'write_enrollment'=ANY(v_permissions) THEN
      RETURN QUERY
      SELECT 'applications:'||a.id,'applications','registrar',a.id,d.name,NULL::text,a.person_id,NULL::text,NULL::integer,NULL::integer,
        NULL::timestamptz,NULL::date,a.submitted_at,d.operation_id,NULL::uuid,d.id,NULL::uuid,NULL::uuid
      FROM applications a JOIN deployments d ON d.id=a.deployment_id
      JOIN entity_refs scope ON scope.kind='operation' AND scope.operation_id=d.operation_id
      WHERE d.operation_id=p_operation AND a.state IN ('submitted','under_review')
        AND NOT EXISTS (SELECT 1 FROM admission_decisions x WHERE x.application_id=a.id)
        AND becomuna_auth.actor_covers(scope.id,'write_enrollment');

      -- A pending guardian decides first.
      IF becomuna_auth.school_ops_staff(p_operation,'write_enrollment') THEN
        RETURN QUERY
        SELECT 'course-changes:'||r.id,'course-changes','registrar',r.id,c.title,NULL::text,r.learner_id,r.kind,NULL::integer,NULL::integer,
          NULL::timestamptz,NULL::date,r.created_at,r.operation_id,r.class_id,NULL::uuid,NULL::uuid,NULL::uuid
        FROM course_change_requests r JOIN classes c ON c.id=r.class_id
        WHERE r.operation_id=p_operation AND r.state='open' AND r.guardian_state<>'pending';
      END IF;

      IF becomuna_auth.has_role_permission(p_operation,NULL,NULL,'write_enrollment') THEN
        -- Bought tutoring that needs a held session confirmed, a tutor or a time.
        RETURN QUERY
        SELECT 'tutoring:'||q.entitlement_id,'tutoring','registrar',q.entitlement_id,q.title,NULL::text,q.learner_id,
          CASE WHEN q.past>0 THEN 'confirm' WHEN q.tutor_id IS NULL THEN 'needs_tutor' ELSE 'needs_times' END,
          CASE WHEN q.past>0 THEN q.past WHEN q.tutor_id IS NULL THEN NULL ELSE q.session_count-q.planned END,NULL::integer,
          NULL::timestamptz,NULL::date,q.bought_at,q.operation_id,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
        FROM (
          SELECT b.*,n.past,n.planned,n.confirmed FROM becomuna_auth.bought_tutoring() b
          CROSS JOIN LATERAL (SELECT (count(*) FILTER (WHERE s.state='confirmed'))::integer AS confirmed,
              (count(*) FILTER (WHERE s.state='held' OR (s.state='planned' AND s.ends_at<now())))::integer AS past,
              count(*)::integer AS planned
            FROM becomuna_auth.tutoring_sessions_of(b.entitlement_id) s WHERE s.state<>'cancelled') n
          WHERE b.operation_id=p_operation
        ) q WHERE q.confirmed<q.session_count AND (q.past>0 OR q.tutor_id IS NULL OR q.planned<q.session_count);

        RETURN QUERY
        SELECT 'record-corrections:'||p_operation,'record-corrections','registrar',p_operation,o.name,NULL::text,NULL::uuid,NULL::text,
          count(*)::integer,NULL::integer,NULL::timestamptz,NULL::date,min(q.created_at),p_operation,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
        FROM learner_requests q JOIN operations o ON o.id=q.operation_id
        WHERE q.operation_id=p_operation AND q.kind='record_correction' AND q.state='open' AND q.requested_by<>v_actor
          AND NOT becomuna_auth.may_request_for_learner(q.kind,q.learner_id,q.operation_id)
        GROUP BY o.name;
      END IF;

      -- Only how many: who asks to be whose guardian stays on its own page.
      RETURN QUERY
      SELECT 'guardians:'||p_operation,'guardians','registrar',p_operation,o.name,NULL::text,NULL::uuid,NULL::text,
        count(*)::integer,NULL::integer,NULL::timestamptz,NULL::date,min(g.created_at),p_operation,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
      FROM guardian_declarations g JOIN guardian_authorities a ON a.id=g.authority_id AND a.revoked_at IS NULL
      JOIN operations o ON o.id=p_operation
      WHERE g.confirmed_at IS NULL AND g.guardian_id<>v_actor
        AND becomuna_auth.actor_confirms_guardian_of(v_organization,g.dependent_id,false)
      GROUP BY o.name;
    END IF;

    IF NOT p_site_only AND 'write_attendance'=ANY(v_permissions) THEN
      -- Absences are the school's own day, whatever the reader's clock says.
      IF becomuna_auth.has_role_permission(p_operation,NULL,NULL,'read_attendance') THEN
        RETURN QUERY
        SELECT 'absence-calls:'||r.enrollment_id,'absence-calls','registrar',r.enrollment_id,r.program_name,NULL::text,r.learner_id,r.status,
          r.contact_attempts,NULL::integer,p_day_start+interval '12 hours',p_today,NULL::timestamptz,p_operation,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
        FROM becomuna_auth.school_office_rows(p_operation,becomuna_auth.school_office_date(p_operation,NULL)) r
        WHERE r.needs_follow_up;
      END IF;

      RETURN QUERY
      SELECT 'absence-notices:'||n.id,'absence-notices','registrar',n.id,d.name,NULL::text,e.person_id,NULL::text,NULL::integer,NULL::integer,
        p_day_start+(n.attendance_date-p_today)*interval '24 hours'+interval '12 hours',n.attendance_date,n.created_at,
        d.operation_id,NULL::uuid,d.id,NULL::uuid,NULL::uuid
      FROM attendance_absence_notices n JOIN enrollments e ON e.id=n.enrollment_id JOIN deployments d ON d.id=e.deployment_id
      WHERE d.operation_id=p_operation AND n.state='submitted'
        AND becomuna_auth.has_role_permission(p_operation,d.id,NULL,'write_attendance');

      RETURN QUERY
      SELECT 'excuses:'||x.id,'excuses','registrar',x.id,d.name,NULL::text,e.person_id,NULL::text,NULL::integer,NULL::integer,
        NULL::timestamptz,a.attendance_date,x.created_at,d.operation_id,NULL::uuid,d.id,NULL::uuid,NULL::uuid
      FROM attendance_excuses x JOIN daily_attendance a ON a.id=x.attendance_id AND a.is_current AND a.state='absent'
      JOIN enrollments e ON e.id=a.enrollment_id JOIN deployments d ON d.id=e.deployment_id
      WHERE d.operation_id=p_operation AND x.decision='pending'
        AND NOT EXISTS (SELECT 1 FROM attendance_excuses z WHERE z.attendance_id=a.id AND z.decision IN ('approved','denied'))
        AND becomuna_auth.has_role_permission(p_operation,d.id,NULL,'write_attendance');
    END IF;

    IF becomuna_auth.school_ops_staff(p_operation,'write_academic_record')
      OR becomuna_auth.school_ops_staff(p_operation,'write_enrollment') THEN
      RETURN QUERY
      SELECT 'transfers:'||r.id,'transfers','registrar',r.id,r.destination_name,NULL::text,r.learner_id,
        CASE WHEN NOT EXISTS (SELECT 1 FROM academic_record_issuances i JOIN academic_student_records s ON s.id=i.student_record_id
          WHERE s.person_id=r.learner_id AND i.operation_id=r.operation_id AND i.kind='transcript'
            AND becomuna_auth.school_ops_issuance_current(i.id)) THEN 'needs_transcript' END,NULL::integer,NULL::integer,
        p_day_start+(r.last_day-p_today)*interval '24 hours'+interval '12 hours',r.last_day,r.created_at,
        r.operation_id,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
      FROM records_transfer_requests r WHERE r.operation_id=p_operation AND r.state IN ('open','handoff');
    END IF;
  END IF;

  IF v_leads THEN
    -- The person's own sites in this organization, as My sites lists them.
    SELECT coalesce(jsonb_agg(x.site),'[]') INTO v_sites
    FROM jsonb_array_elements(becomuna_auth.my_sites(p_session,p_digest)) x(site)
    WHERE x.site->>'organizationId'=v_organization::text;
    RETURN QUERY
    SELECT 'site-setup:'||s."siteId",'site-setup','site-leader',s."siteId",s."siteName",NULL::text,NULL::uuid,
      CASE WHEN s."openLaunchId" IS NULL THEN 'not_started' ELSE 'started' END,NULL::integer,NULL::integer,
      NULL::timestamptz,NULL::date,NULL::timestamptz,s."operationId",NULL::uuid,NULL::uuid,s."siteId",s."openLaunchId"
    FROM jsonb_to_recordset(v_sites) s("siteId" uuid,"siteName" text,"operationId" uuid,"openLaunchId" uuid,"launchCompleted" boolean)
    WHERE s."openLaunchId" IS NOT NULL OR NOT s."launchCompleted";
    RETURN QUERY
    WITH own AS MATERIALIZED (
      SELECT s.* FROM jsonb_to_recordset(v_sites) s("siteId" uuid,"siteName" text,"operationId" uuid)
      WHERE s."operationId"=ANY(v_operations)
    )
    SELECT 'websites:'||w.id||':'||own."siteId",'websites','site-leader',w.id,w.name,own."siteName",NULL::uuid,
      CASE WHEN w.published_revision IS NULL THEN 'not_published' ELSE 'changed' END,NULL::integer,NULL::integer,
      NULL::timestamptz,NULL::date,NULL::timestamptz,own."operationId",NULL::uuid,NULL::uuid,own."siteId",NULL::uuid
    FROM own CROSS JOIN LATERAL becomuna_auth.ws06_list_site_websites(v_organization,own."operationId",own."siteId",100,NULL) w
    WHERE w.latest_revision IS NOT NULL AND w.latest_revision IS DISTINCT FROM w.published_revision;

    IF p_operation=ANY(v_operations) AND becomuna_auth.has_role_permission(p_operation,NULL,NULL,'read_attendance') THEN
      RETURN QUERY
      SELECT 'attendance-gaps:'||g.attendance_date,'attendance-gaps','site-leader',NULL::uuid,NULL::text,NULL::text,NULL::uuid,NULL::text,
        g.unmarked::integer,g.expected::integer,
        p_day_start+(g.attendance_date-p_today)*interval '24 hours'+interval '12 hours',g.attendance_date,NULL::timestamptz,
        p_operation,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
      FROM becomuna_auth.attendance_period_summary(p_operation,least(p_today,current_date)-6,least(p_today,current_date)) g
      WHERE g.unmarked>0;
    END IF;

    RETURN QUERY
    SELECT 'learning-hours:'||s.id,'learning-hours','site-leader',s.id,s.title,NULL::text,NULL::uuid,NULL::text,n.waiting,NULL::integer,
      NULL::timestamptz,NULL::date,s.ends_at,s.operation_id,s.class_id,NULL::uuid,s.site_id,NULL::uuid
    FROM (
      SELECT cs.id,cs.class_id,c.title,ev.ends_at,d.operation_id,becomuna_auth.session_learning_site(cs.id) AS site_id
      FROM class_sessions cs JOIN classes c ON c.id=cs.class_id JOIN deployments d ON d.id=c.deployment_id
      JOIN calendar_events ev ON ev.id=cs.event_id
      WHERE d.operation_id=ANY(v_operations) AND cs.state IN ('in_progress','completed')
        AND (cs.state='completed' OR ev.ends_at<=now())
        AND EXISTS (SELECT 1 FROM session_participants sp JOIN session_attendance a ON a.participant_id=sp.id AND a.is_current
          WHERE sp.session_id=cs.id)
    ) s CROSS JOIN LATERAL (SELECT (count(*) FILTER (WHERE t.waiting))::integer AS waiting
      FROM becomuna_auth.session_learning_time(s.id) t) n
    WHERE n.waiting>0 AND becomuna_auth.may_confirm_learning_hours(s.operation_id,s.site_id);
  END IF;

  IF 'approve_site_launch'=ANY(v_permissions) AND becomuna_auth.actor_has_permission('approve_site_launch') THEN
    RETURN QUERY
    SELECT 'launch-approvals:'||s."siteId",'launch-approvals','platform',s."siteId",s."siteName",s."organizationName",NULL::uuid,NULL::text,
      NULL::integer,NULL::integer,NULL::timestamptz,NULL::date,s."requestedAt",s."operationId",NULL::uuid,NULL::uuid,s."siteId",NULL::uuid
    FROM jsonb_to_recordset(becomuna_auth.list_site_launch_approvals('pending',200))
      s("siteId" uuid,"siteName" text,"organizationName" text,"operationId" uuid,"requestedAt" timestamptz);
  END IF;
END $function$;

-- Admission news goes to whoever does admissions. Administrators hear of it
-- only where nobody else does them, as they were not told of it before.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_enrollment_staff(p_operation uuid)
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  WITH staff AS (
    SELECT ra.person_id, r.code='organization_administrator' AS administrator
    FROM public.entity_refs er
    JOIN public.role_assignments ra ON ra.revoked_at IS NULL
      AND ra.valid_from <= transaction_timestamp()
      AND (ra.valid_to IS NULL OR ra.valid_to > transaction_timestamp())
      AND becomuna_auth.scope_covers(ra.scope_id, er.id)
    JOIN public.roles r ON r.id = ra.role_id
    JOIN public.role_permissions rp ON rp.role_id = ra.role_id
    JOIN public.permissions perm ON perm.id = rp.permission_id AND perm.code = 'write_enrollment'
    WHERE p_operation IS NOT NULL AND er.kind = 'operation' AND er.operation_id = p_operation
  )
  SELECT DISTINCT person_id FROM staff
  WHERE NOT administrator OR NOT EXISTS (SELECT 1 FROM staff other WHERE NOT other.administrator)
$$;

-- New organizations and sites get the same roles.
CREATE OR REPLACE FUNCTION becomuna_auth.staff_role(p_code text, p_scope_kind text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE role_id uuid;
BEGIN
  -- Separate delegated award duties, never implicitly widen existing staff roles.
  IF p_code IN ('credential_author','credential_approver','credential_issuer','credential_revoker') THEN
    IF p_scope_kind IS DISTINCT FROM 'operation' THEN
      RAISE EXCEPTION 'credential responsibility requires operation scope' USING ERRCODE='check_violation';
    END IF;
    role_id:=becomuna_auth.ensure_role(p_code,CASE p_code
      WHEN 'credential_author' THEN 'Credential author'
      WHEN 'credential_approver' THEN 'Credential approver'
      WHEN 'credential_issuer' THEN 'Credential issuer'
      ELSE 'Credential revoker' END);
    PERFORM becomuna_auth.ensure_role_permission(role_id,CASE p_code
      WHEN 'credential_author' THEN 'author_learning_credential'
      WHEN 'credential_approver' THEN 'approve_learning_credential'
      WHEN 'credential_issuer' THEN 'issue_learning_credential'
      ELSE 'revoke_learning_credential' END);
    RETURN role_id;
  END IF;
  IF p_code = 'organization_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('organization_administrator', 'Organization administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_completion');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_supervision');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_devices');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    -- What the registrar, the teacher and the finance role do, anywhere in the
    -- organization. Never safeguarding, health, support, custody or awards.
    PERFORM becomuna_auth.ensure_role_permission(role_id, permission) FROM unnest(ARRAY[
      'read_catalog', 'write_catalog', 'write_enrollment', 'read_attendance', 'write_attendance',
      'read_academic_record', 'issue_academic_record', 'write_conference', 'write_event',
      'read_gradebook', 'write_gradebook', 'read_submission', 'record_completion', 'manage_delivery',
      'read_finance', 'write_finance']) permission;
    RETURN role_id;
  END IF;
  IF p_code = 'partner_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('partner_administrator', 'Partner administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'coordinate_partner');
    RETURN role_id;
  END IF;
  IF p_code = 'registrar' THEN
    IF p_scope_kind NOT IN ('organization', 'operation', 'site', 'network') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('registrar', 'Registrar');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_catalog');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_catalog');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_enrollment');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_conference');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_attendance');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_attendance');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'issue_academic_record');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_academic_record');
    RETURN role_id;
  END IF;
  IF p_code = 'site_leader' THEN
    IF p_scope_kind IS DISTINCT FROM 'site' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('site_leader', 'Site leader');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_devices');
    -- The same at the site, but for money, which is the organization's.
    -- site_leader_reaches keeps every one of these to the site.
    PERFORM becomuna_auth.ensure_role_permission(role_id, permission) FROM unnest(ARRAY[
      'read_directory', 'read_catalog', 'write_catalog', 'write_enrollment', 'read_attendance',
      'write_attendance', 'read_academic_record', 'issue_academic_record', 'write_conference', 'write_event',
      'read_gradebook', 'write_gradebook', 'read_submission', 'record_completion', 'manage_delivery']) permission;
    RETURN role_id;
  END IF;
  IF p_code = 'room_facilitator' THEN
    IF p_scope_kind NOT IN ('operation', 'site') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('room_facilitator', 'Room facilitator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'facilitate_room');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_presence');
    RETURN role_id;
  END IF;
  -- Safeguarding, health and support records open only to people given one of
  -- these, for the whole organization or one program. Each finds learners in
  -- the directory.
  IF p_code IN ('safeguarding_team', 'health_staff', 'support_coordinator') THEN
    IF p_scope_kind IS NULL OR p_scope_kind NOT IN ('organization', 'operation') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role(p_code, CASE p_code
      WHEN 'safeguarding_team' THEN 'Safeguarding team'
      WHEN 'health_staff' THEN 'Health staff'
      ELSE 'Support coordinator' END);
    PERFORM becomuna_auth.ensure_role_permission(role_id, permission) FROM unnest(CASE p_code
      WHEN 'safeguarding_team' THEN ARRAY['read_directory', 'read_custody_status', 'read_safeguarding', 'write_safeguarding']
      WHEN 'health_staff' THEN ARRAY['read_directory', 'read_student_health', 'write_student_health']
      ELSE ARRAY['read_directory', 'read_student_support', 'write_student_support'] END) permission;
    RETURN role_id;
  END IF;
  -- Billing, purchases, sales and payouts, for the organization or one program.
  IF p_code = 'finance' THEN
    IF p_scope_kind IS NULL OR p_scope_kind NOT IN ('organization', 'operation') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('finance', 'Finance');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_finance');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_finance');
    RETURN role_id;
  END IF;
  IF p_code = 'teacher' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('teacher', 'Teacher');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_learner');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_gradebook');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_gradebook');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_submission');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'record_completion');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_conference');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_event');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_delivery');
    RETURN role_id;
  END IF;
  IF p_code = 'learner' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('learner', 'Learner');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_learner');
    RETURN role_id;
  END IF;
  IF p_code = 'guardian' THEN
    IF p_scope_kind NOT IN ('organization', 'operation') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('guardian', 'Guardian');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'guardian_relationship');
    RETURN role_id;
  END IF;
  RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
END $function$;

-- Grading asks for a place on the class's staff, and a place asked for the
-- teacher role. An administrator, and the leader of the program's only site, may
-- take a place too; otherwise their gradebook permissions open nothing.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_place_operation_staff(
 p_session uuid,p_digest text,p_organization uuid,p_operation uuid,p_assignment uuid,
 p_person uuid,p_role text,p_from timestamptz,p_to timestamptz
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; operation_ref uuid; prior staff_assignments%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_staff_placement_manager(p_session,p_digest,p_organization,p_operation);
 operation_ref:=becomuna_auth.resolve_scope_ref(p_organization,'operation',p_operation);
 SELECT * INTO prior FROM staff_assignments WHERE id=p_assignment;
 IF FOUND THEN
  IF prior.operation_id IS DISTINCT FROM p_operation THEN
   RAISE EXCEPTION 'staff placement not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF prior.person_id=p_person AND prior.role=p_role AND prior.valid_from=p_from
    AND prior.valid_to IS NOT DISTINCT FROM p_to THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'staff placement replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF p_assignment IS NULL OR p_person IS NULL OR p_from IS NULL OR NOT isfinite(p_from)
  OR (p_to IS NOT NULL AND (NOT isfinite(p_to) OR p_to<=p_from OR p_to<=now()))
  OR p_role IS NULL OR p_role NOT IN ('teacher','instructor','facilitator','tutor','assistant','grader')
 THEN RAISE EXCEPTION 'staff placement interval or role invalid' USING ERRCODE='check_violation'; END IF;
 -- Require an accepted, independently granted staff role covering this operation.
 IF NOT EXISTS(
  SELECT 1 FROM persons pe JOIN role_assignments ra ON ra.person_id=pe.id
  JOIN roles r ON r.id=ra.role_id
  WHERE pe.id=p_person AND pe.status='active' AND ra.revoked_at IS NULL
   AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
   AND ((becomuna_auth.scope_covers(ra.scope_id,operation_ref)
     AND (r.code IN ('teacher','organization_administrator') OR (r.code='room_facilitator' AND p_role='facilitator')))
    OR (r.code='site_leader' AND EXISTS(SELECT 1 FROM entity_refs led WHERE led.id=ra.scope_id AND led.kind='site'
     AND becomuna_auth.site_runs_operation_alone(led.site_id,p_operation))))
 ) THEN RAISE EXCEPTION 'staff placement not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(
  SELECT 1 FROM staff_assignments a WHERE a.operation_id=p_operation AND a.person_id=p_person
   AND a.role=p_role AND tstzrange(a.valid_from,a.valid_to,'[)') && tstzrange(p_from,p_to,'[)')
 ) THEN RAISE EXCEPTION 'staff placement overlaps' USING ERRCODE='unique_violation'; END IF;
 INSERT INTO staff_assignments(id,operation_id,person_id,role,valid_from,valid_to)
 VALUES(p_assignment,p_operation,p_person,p_role,p_from,p_to);
 INSERT INTO audit_events(id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),actor_id,operation_ref,'staff_placement_created','staff_assignment',p_assignment,
  clock_timestamp(),jsonb_build_object('personId',p_person,'role',p_role,'validFrom',p_from,'validTo',p_to),p_session);
 RETURN p_assignment;
END $$;

-- Roles that already exist. A role nobody was given yet is made, with these
-- permissions, when somebody is first given it.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.roles WHERE code='organization_administrator') THEN
    PERFORM becomuna_auth.staff_role('organization_administrator','organization');
  END IF;
  IF EXISTS (SELECT 1 FROM public.roles WHERE code='site_leader') THEN
    PERFORM becomuna_auth.staff_role('site_leader','site');
  END IF;
END $$;

REVOKE ALL ON FUNCTION
  becomuna_auth.broad_role_permission(uuid,uuid,uuid,text),
  becomuna_auth.site_runs_operation_alone(uuid,uuid),
  becomuna_auth.site_leader_reaches(uuid,uuid,uuid,uuid,text),
  becomuna_auth.site_leader_permission(uuid,uuid,uuid,text),
  becomuna_auth.site_leader_operations(),
  becomuna_auth.require_led_sites(uuid,uuid,uuid,text,uuid[]),
  becomuna_auth.require_document_keeper(uuid,text,uuid)
FROM PUBLIC, becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.site_leader_operations() TO becomuna_app;
