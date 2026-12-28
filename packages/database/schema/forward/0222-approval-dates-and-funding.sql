-- A launch approval can end on a date and can be withdrawn, and the person who
-- decides it sees the site's documents. The site is told before it ends, when it
-- ends and when it is withdrawn. Its web address closes with it, new programs
-- and classes stop, and classes already running continue. Learners and guardians
-- see the funding a sponsor gave. Nobody can give themselves a subscription.

-- Every authorization a site's launch approvals granted.
CREATE FUNCTION becomuna_auth.site_launch_authorizations(p_site uuid)
RETURNS SETOF public.operating_authorizations
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.* FROM sites s
  JOIN entity_refs r ON r.kind='site' AND r.site_id=s.id
  JOIN qualification_applications app ON app.subject_id=r.id AND app.applicant_id=s.owner_id
  JOIN qualification_versions v ON v.id=app.version_id
  JOIN qualification_definitions def ON def.id=v.definition_id AND def.code='site-launch' AND def.owner_id=s.owner_id
  JOIN qualification_decisions d ON d.application_id=app.id
  JOIN operating_authorizations a ON a.qualification_decision_id=d.id
  WHERE s.id=p_site
$$;
REVOKE ALL ON FUNCTION becomuna_auth.site_launch_authorizations(uuid) FROM PUBLIC;

-- The approval that is in force is shown, also while a renewal waits.
CREATE OR REPLACE FUNCTION becomuna_auth.site_launch_approval_json(p_site uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
  WITH site AS (
    SELECT s.id, s.name, s.kind, s.timezone, s.owner_id, o.name AS organization_name,
           r.id AS ref_id,
           (SELECT l.operation_id FROM operation_sites l
            WHERE l.site_id = s.id AND l.valid_from <= now()
              AND (l.valid_to IS NULL OR l.valid_to > now())
            ORDER BY l.valid_from, l.id LIMIT 1) AS operation_id
    FROM sites s
    JOIN organizations o ON o.id = s.owner_id
    JOIN entity_refs r ON r.kind = 'site' AND r.site_id = s.id
    WHERE s.id = p_site
  ), application AS (
    SELECT a.*
    FROM qualification_applications a
    JOIN qualification_versions v ON v.id = a.version_id
    JOIN qualification_definitions d ON d.id = v.definition_id
    JOIN site ON a.subject_id = site.ref_id AND a.applicant_id = site.owner_id
    WHERE d.code = 'site-launch' AND d.owner_id = site.owner_id
      AND a.state IN ('submitted', 'in_review', 'decided')
    ORDER BY a.submitted_at DESC NULLS LAST, a.created_at DESC, a.id DESC
    LIMIT 1
  ), decision AS (
    SELECT d.*, trim(p.given_name || ' ' || p.family_name) AS reviewer_name
    FROM qualification_decisions d
    JOIN application ON application.id = d.application_id
    JOIN persons p ON p.id = d.reviewer_id
    WHERE d.is_current
    ORDER BY d.decided_at DESC, d.id DESC
    LIMIT 1
  ), requested AS (
    SELECT e.occurred_at, trim(p.given_name || ' ' || p.family_name) AS requester_name
    FROM audit_events e
    JOIN application ON application.id = e.object_id
    LEFT JOIN persons p ON p.id = e.actor_id
    WHERE e.action = 'site_launch.requested' AND e.object_type = 'qualification_application'
    ORDER BY e.occurred_at DESC
    LIMIT 1
  ), authorization_row AS (
    SELECT a.id, a.state, a.valid_from, a.valid_to, o.name AS issuer_name,
      a.state = 'approved' AND (a.valid_to IS NULL OR a.valid_to > now()) AS in_force
    FROM becomuna_auth.site_launch_authorizations(p_site) a
    JOIN organizations o ON o.id = a.issuer_id
    ORDER BY in_force DESC, a.valid_to DESC NULLS FIRST, a.valid_from DESC, a.id DESC
    LIMIT 1
  )
  SELECT jsonb_build_object(
    'siteId', site.id,
    'siteName', site.name,
    'siteKind', site.kind,
    'timezone', site.timezone,
    'organizationId', site.owner_id,
    'organizationName', site.organization_name,
    'operationId', site.operation_id,
    'state', CASE
      WHEN application.id IS NULL THEN 'not_requested'
      WHEN decision.id IS NULL THEN 'pending'
      WHEN decision.decision = 'approved' AND authorization_row.in_force THEN 'approved'
      WHEN decision.decision = 'revoked' THEN 'withdrawn'
      WHEN decision.decision = 'approved' THEN 'expired'
      ELSE 'declined'
    END,
    'applicationId', application.id,
    'requestedAt', coalesce(requested.occurred_at, application.submitted_at),
    'requestedBy', requested.requester_name,
    'decidedAt', decision.decided_at,
    'decidedBy', decision.reviewer_name,
    'note', decision.note,
    'inForce', coalesce(authorization_row.in_force, false),
    'endsSoon', coalesce(authorization_row.in_force AND authorization_row.valid_to <= now() + interval '30 days', false),
    'authorization', CASE WHEN authorization_row.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', authorization_row.id,
      'state', authorization_row.state,
      'issuer', authorization_row.issuer_name,
      'validFrom', authorization_row.valid_from,
      'validTo', authorization_row.valid_to
    ) END
  )
  FROM site
  LEFT JOIN application ON true
  LEFT JOIN decision ON true
  LEFT JOIN requested ON true
  LEFT JOIN authorization_row ON true
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_site_launch_approvals(
  p_state text, p_limit integer
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE wanted text := coalesce(p_state, 'pending'); capped integer := least(greatest(coalesce(p_limit, 50), 1), 200);
BEGIN
  IF NOT becomuna_auth.actor_has_permission('approve_site_launch') THEN
    RAISE EXCEPTION 'launch approval access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF wanted NOT IN ('pending', 'approved', 'declined', 'all') THEN
    RAISE EXCEPTION 'invalid launch approval state' USING ERRCODE = '22023';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(item ORDER BY (item->>'requestedAt') ASC NULLS LAST, item->>'siteId')
    FROM (
      SELECT queued.item
      FROM (
        SELECT becomuna_auth.site_launch_approval_json(s.id) AS item
        FROM sites s
        WHERE EXISTS (
          SELECT 1 FROM qualification_applications a
          JOIN qualification_versions v ON v.id = a.version_id
          JOIN qualification_definitions d ON d.id = v.definition_id
          JOIN entity_refs r ON r.id = a.subject_id AND r.kind = 'site'
          WHERE r.site_id = s.id AND d.code = 'site-launch' AND d.owner_id = s.owner_id
            AND a.applicant_id = s.owner_id
            AND a.state IN ('submitted', 'in_review', 'decided')
        )
      ) queued
      WHERE wanted = 'all' OR queued.item->>'state' = wanted
        OR (wanted = 'declined' AND queued.item->>'state' IN ('expired', 'withdrawn'))
      ORDER BY (queued.item->>'requestedAt') ASC NULLS LAST, queued.item->>'siteId'
      LIMIT capped
    ) ordered
  ), '[]'::jsonb);
END $$;

-- An approval that ends within 30 days can be asked for again, so it need not lapse.
CREATE OR REPLACE FUNCTION becomuna_auth.request_site_launch_approval(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_command uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE
  target uuid;
  definition qualification_definitions%ROWTYPE;
  version qualification_versions%ROWTYPE;
  latest qualification_applications%ROWTYPE;
  current_approval jsonb;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization, p_operation, p_site);
  PERFORM becomuna_auth.require_manager(p_organization);

  IF EXISTS (SELECT 1 FROM qualification_applications a WHERE a.id = p_command) THEN
    IF NOT EXISTS (
      SELECT 1 FROM qualification_applications a
      WHERE a.id = p_command AND a.subject_id = target AND a.applicant_id = p_organization
    ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = '23505';
    END IF;
    RETURN becomuna_auth.site_launch_approval_json(p_site);
  END IF;

  current_approval := becomuna_auth.site_launch_approval_json(p_site);
  IF current_approval->>'state' = 'pending'
    OR (current_approval->>'state' = 'approved' AND NOT (current_approval->>'endsSoon')::boolean) THEN
    RETURN current_approval;
  END IF;

  SELECT * INTO definition FROM qualification_definitions d
  WHERE d.owner_id = p_organization AND d.code = 'site-launch';
  IF NOT FOUND THEN
    INSERT INTO qualification_definitions(id, owner_id, code, title)
    VALUES (gen_random_uuid(), p_organization, 'site-launch', 'Site launch')
    RETURNING * INTO definition;
  END IF;
  SELECT * INTO version FROM qualification_versions v
  WHERE v.definition_id = definition.id AND v.state = 'published' AND v.purpose = 'base'
  ORDER BY v.revision DESC LIMIT 1;
  IF NOT FOUND THEN
    INSERT INTO qualification_versions(id, definition_id, revision, survey_version_id, state, purpose)
    VALUES (
      gen_random_uuid(), definition.id,
      (SELECT coalesce(max(v.revision), 0) + 1 FROM qualification_versions v WHERE v.definition_id = definition.id),
      NULL, 'published', 'base'
    ) RETURNING * INTO version;
  END IF;

  SELECT a.* INTO latest FROM qualification_applications a
  WHERE a.subject_id = target AND a.applicant_id = p_organization AND a.version_id IN (
    SELECT v.id FROM qualification_versions v WHERE v.definition_id = definition.id
  )
  ORDER BY a.submitted_at DESC NULLS LAST, a.created_at DESC, a.id DESC LIMIT 1;

  INSERT INTO qualification_applications(
    id, version_id, subject_id, applicant_id, state, submitted_at, previous_application_id
  ) VALUES (
    p_command, version.id, target, p_organization, 'submitted', clock_timestamp(), latest.id
  );
  PERFORM becomuna_auth.ws06_record_event(
    p_session, target, 'site_launch.requested', 'qualification_application', p_command,
    jsonb_build_object('siteId', p_site, 'operationId', p_operation)
  );
  RETURN becomuna_auth.site_launch_approval_json(p_site);
END $$;

DROP FUNCTION becomuna_auth.decide_site_launch_approval(uuid,text,uuid,text,text,uuid);
CREATE FUNCTION becomuna_auth.decide_site_launch_approval(
  p_session uuid, p_digest text, p_application uuid, p_decision text,
  p_note text, p_command uuid, p_valid_until date
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE
  actor uuid;
  issuer uuid;
  app qualification_applications%ROWTYPE;
  v_site uuid;
  v_operation uuid;
  v_timezone text;
  v_ends timestamptz;
  existing qualification_decisions%ROWTYPE;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
  actor := becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT becomuna_auth.actor_has_permission('approve_site_launch') THEN
    RAISE EXCEPTION 'launch approval access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_decision NOT IN ('approved', 'denied') THEN
    RAISE EXCEPTION 'invalid launch approval decision' USING ERRCODE = '23514';
  END IF;
  IF p_decision = 'denied' AND v_note IS NULL THEN
    RAISE EXCEPTION 'a declined launch needs a note' USING ERRCODE = '23514';
  END IF;

  SELECT a.* INTO app FROM qualification_applications a
  JOIN qualification_versions v ON v.id = a.version_id
  JOIN qualification_definitions d ON d.id = v.definition_id
  WHERE a.id = p_application AND d.code = 'site-launch' AND d.owner_id = a.applicant_id
  FOR UPDATE OF a;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'launch approval request not found' USING ERRCODE = 'no_data_found';
  END IF;
  SELECT s.id, s.timezone INTO v_site, v_timezone FROM entity_refs r JOIN sites s ON s.id = r.site_id
  WHERE r.id = app.subject_id AND r.kind = 'site';
  -- The last day counts in full, in the site's time zone.
  v_ends := (p_valid_until + 1)::timestamp AT TIME ZONE v_timezone - interval '1 second';

  SELECT * INTO existing FROM qualification_decisions d WHERE d.id = p_command;
  IF FOUND THEN
    IF existing.application_id IS DISTINCT FROM p_application
      OR existing.reviewer_id IS DISTINCT FROM actor
      OR existing.decision IS DISTINCT FROM p_decision
      OR existing.note IS DISTINCT FROM v_note
      OR existing.valid_to IS DISTINCT FROM v_ends THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = '23505';
    END IF;
    RETURN becomuna_auth.site_launch_approval_json(v_site);
  END IF;
  IF p_valid_until IS NOT NULL AND (p_decision <> 'approved'
    OR p_valid_until <= (now() AT TIME ZONE v_timezone)::date) THEN
    RAISE EXCEPTION 'approval end date is invalid' USING ERRCODE = '23514';
  END IF;
  IF app.state NOT IN ('submitted', 'in_review') THEN
    RAISE EXCEPTION 'launch approval request is already decided' USING ERRCODE = '23514';
  END IF;

  SELECT l.operation_id INTO v_operation FROM operation_sites l
  JOIN operations o ON o.id = l.operation_id
  WHERE l.site_id = v_site AND o.operator_id = app.applicant_id
    AND l.valid_from <= now() AND (l.valid_to IS NULL OR l.valid_to > now())
  ORDER BY l.valid_from, l.id LIMIT 1;
  IF v_operation IS NULL THEN
    RAISE EXCEPTION 'site has no current operation' USING ERRCODE = '23514';
  END IF;

  IF p_decision = 'approved' THEN
    issuer := becomuna_auth.site_launch_approver_organization();
    IF issuer IS NULL THEN
      RAISE EXCEPTION 'approver has no platform organization' USING ERRCODE = '23514';
    END IF;
  END IF;

  INSERT INTO qualification_decisions(
    id, application_id, reviewer_id, decision, conditions, decided_at, valid_to,
    supersedes_id, is_current, note
  ) VALUES (
    p_command, app.id, actor, p_decision, '[]'::jsonb, clock_timestamp(), v_ends,
    NULL, true, v_note
  );
  UPDATE qualification_applications a SET state = 'decided' WHERE a.id = app.id;

  IF p_decision = 'approved' THEN
    INSERT INTO operating_authorizations(
      id, operation_id, issuer_id, jurisdiction_id, kind, valid_from, valid_to,
      state, deployment_id, qualification_decision_id
    ) VALUES (
      gen_random_uuid(), v_operation, issuer, NULL, 'institutional', clock_timestamp(), v_ends,
      'approved', NULL, p_command
    );
  END IF;

  PERFORM becomuna_auth.ws06_record_event(
    p_session, app.subject_id,
    CASE p_decision WHEN 'approved' THEN 'site_launch.approved' ELSE 'site_launch.declined' END,
    'qualification_decision', p_command,
    jsonb_build_object('applicationId', app.id, 'siteId', v_site, 'operationId', v_operation)
  );
  RETURN becomuna_auth.site_launch_approval_json(v_site);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.decide_site_launch_approval(uuid,text,uuid,text,text,uuid,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.decide_site_launch_approval(uuid,text,uuid,text,text,uuid,date) TO becomuna_app;

-- One notice per person who manages the site, and never the same one twice.
CREATE FUNCTION becomuna_auth.notify_launch_approval(p_site uuid, p_stage text, p_key text, p_ends date)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_count integer;
BEGIN
  INSERT INTO notifications(id, person_id, kind, payload, state)
  SELECT DISTINCT md5('launch-approval:' || p_key || ':' || p_stage || ':' || ra.person_id::text)::uuid, ra.person_id, 'reminder',
    jsonb_build_object('source', 'launch_approval', 'stage', p_stage, 'organizationId', s.owner_id::text, 'siteId', s.id::text,
      'siteName', s.name, 'endsOn', to_char(p_ends, 'YYYY-MM-DD')), 'unread'
  FROM sites s JOIN entity_refs r ON r.kind = 'site' AND r.site_id = s.id
  JOIN role_assignments ra ON ra.revoked_at IS NULL AND ra.valid_from <= now() AND (ra.valid_to IS NULL OR ra.valid_to > now())
    AND becomuna_auth.scope_covers(ra.scope_id, r.id)
  JOIN role_permissions rp ON rp.role_id = ra.role_id
  JOIN permissions perm ON perm.id = rp.permission_id AND perm.code = 'manage_organization'
  WHERE s.id = p_site
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.notify_launch_approval(uuid,text,text,date) FROM PUBLIC;

-- Ends an approval in force now. The reason is shown to the people who manage the site.
CREATE FUNCTION becomuna_auth.withdraw_site_launch_approval(
  p_session uuid, p_digest text, p_application uuid, p_reason text, p_command uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor uuid;
  v_site uuid;
  v_subject uuid;
  v_approval jsonb;
  prior qualification_decisions%ROWTYPE;
  existing qualification_decisions%ROWTYPE;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
BEGIN
  actor := becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT becomuna_auth.actor_has_permission('approve_site_launch') THEN
    RAISE EXCEPTION 'launch approval access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'withdrawing an approval needs a reason' USING ERRCODE = '23514';
  END IF;
  SELECT r.site_id, r.id INTO v_site, v_subject FROM qualification_applications a
  JOIN qualification_versions v ON v.id = a.version_id
  JOIN qualification_definitions d ON d.id = v.definition_id
  JOIN entity_refs r ON r.id = a.subject_id AND r.kind = 'site'
  WHERE a.id = p_application AND d.code = 'site-launch' AND d.owner_id = a.applicant_id
  FOR UPDATE OF a;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'launch approval request not found' USING ERRCODE = 'no_data_found';
  END IF;
  SELECT * INTO existing FROM qualification_decisions d WHERE d.id = p_command;
  IF FOUND THEN
    IF existing.application_id IS DISTINCT FROM p_application OR existing.reviewer_id IS DISTINCT FROM actor
      OR existing.decision IS DISTINCT FROM 'revoked' OR existing.note IS DISTINCT FROM v_reason THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = '23505';
    END IF;
    RETURN becomuna_auth.site_launch_approval_json(v_site);
  END IF;
  v_approval := becomuna_auth.site_launch_approval_json(v_site);
  SELECT * INTO prior FROM qualification_decisions d WHERE d.application_id = p_application AND d.is_current;
  -- A renewal that waits is declined first.
  IF prior.id IS NULL OR v_approval->>'applicationId' IS DISTINCT FROM p_application::text
    OR NOT (v_approval->>'inForce')::boolean THEN
    RAISE EXCEPTION 'launch approval is not in force' USING ERRCODE = '23514';
  END IF;
  UPDATE qualification_decisions d SET is_current = false WHERE d.id = prior.id;
  INSERT INTO qualification_decisions(id, application_id, reviewer_id, decision, conditions, decided_at, valid_to, supersedes_id, is_current, note)
  VALUES (p_command, p_application, actor, 'revoked', '[]'::jsonb, clock_timestamp(), NULL, prior.id, true, v_reason);
  -- The site's web address closes with this.
  UPDATE operating_authorizations a SET state = 'revoked'
  WHERE a.state = 'approved' AND a.id IN (SELECT l.id FROM becomuna_auth.site_launch_authorizations(v_site) l);
  PERFORM becomuna_auth.ws06_record_event(p_session, v_subject, 'site_launch.withdrawn', 'qualification_decision', p_command,
    jsonb_build_object('applicationId', p_application, 'siteId', v_site));
  PERFORM becomuna_auth.notify_launch_approval(v_site, 'withdrawn', p_command::text, (SELECT (now() AT TIME ZONE s.timezone)::date FROM sites s WHERE s.id = v_site));
  RETURN becomuna_auth.site_launch_approval_json(v_site);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.withdraw_site_launch_approval(uuid,text,uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.withdraw_site_launch_approval(uuid,text,uuid,text,uuid) TO becomuna_app;

-- A site's web address needs that site's own approval, not another site's in the
-- same operation. It opens in the transaction that approves the site, where the
-- approval starts after now().
CREATE OR REPLACE FUNCTION becomuna_auth.website_launch_approved_site(p_website uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT s.id FROM website_bindings b
  JOIN websites w ON w.id=b.website_id
  JOIN entity_refs r ON r.id=b.entity_id AND r.kind='site'
  JOIN sites s ON s.id=r.site_id AND s.owner_id=w.owner_id
  JOIN operation_sites l ON l.site_id=s.id AND l.valid_from<=now()
    AND (l.valid_to IS NULL OR l.valid_to>now())
  JOIN operations o ON o.id=l.operation_id AND o.operator_id=w.owner_id
  WHERE b.website_id=p_website
    AND EXISTS (
      SELECT 1 FROM operating_authorizations a
      LEFT JOIN qualification_decisions d ON d.id=a.qualification_decision_id
      LEFT JOIN qualification_applications app ON app.id=d.application_id
      WHERE a.operation_id=o.id AND a.kind='institutional' AND a.state='approved'
        AND a.valid_from<=clock_timestamp() AND (a.valid_to IS NULL OR a.valid_to>now())
        AND (d.id IS NULL OR (d.is_current AND d.decision='approved' AND app.subject_id=r.id
          AND (d.valid_to IS NULL OR d.valid_to>now())))
    )
  ORDER BY s.id LIMIT 1
$$;

-- The register itself. Its callers decide who may read it.
CREATE FUNCTION becomuna_auth.site_compliance_register(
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
  SELECT s.* INTO site_row FROM sites s WHERE s.id=p_site AND s.owner_id=p_organization;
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
REVOKE ALL ON FUNCTION becomuna_auth.site_compliance_register(uuid,uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.list_site_compliance_documents(
  p_organization uuid, p_site uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM sites s JOIN entity_refs er ON er.site_id=s.id AND er.kind='site'
    WHERE s.id=p_site AND s.owner_id=p_organization
      AND becomuna_auth.actor_covers(er.id,'manage_organization')
  ) THEN
    RAISE EXCEPTION 'site unavailable' USING ERRCODE='42501';
  END IF;
  RETURN becomuna_auth.site_compliance_register(p_organization,p_site);
END $$;

-- The people who decide launches read the documents of a site that asked.
CREATE FUNCTION becomuna_auth.list_launch_approval_documents(p_application uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_site uuid; v_organization uuid;
BEGIN
  IF NOT becomuna_auth.actor_has_permission('approve_site_launch') THEN
    RAISE EXCEPTION 'launch approval access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT s.id, s.owner_id INTO v_site, v_organization FROM qualification_applications a
  JOIN qualification_versions v ON v.id=a.version_id
  JOIN qualification_definitions d ON d.id=v.definition_id AND d.code='site-launch' AND d.owner_id=a.applicant_id
  JOIN entity_refs r ON r.id=a.subject_id AND r.kind='site'
  JOIN sites s ON s.id=r.site_id AND s.owner_id=a.applicant_id
  WHERE a.id=p_application AND a.state IN ('submitted','in_review','decided');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'launch approval request not found' USING ERRCODE='no_data_found';
  END IF;
  RETURN becomuna_auth.site_compliance_register(v_organization,v_site);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.list_launch_approval_documents(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_launch_approval_documents(uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.read_launch_approval_document_file(p_application uuid, p_document uuid)
RETURNS TABLE(upload_id uuid, organization_id uuid, content_type text, byte_size integer,
  sha256 text, file_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_register jsonb := becomuna_auth.list_launch_approval_documents(p_application);
BEGIN
  RETURN QUERY SELECT u.id,u.organization_id,u.content_type,u.byte_size,u.sha256,x.file_name
  FROM site_compliance_documents c
  JOIN site_compliance_uploads x ON x.upload_id=c.file_upload_id
  JOIN file_upload_intents u ON u.id=x.upload_id
  WHERE c.id=p_document AND c.site_id=(v_register->>'siteId')::uuid
    AND c.archived_at IS NULL AND x.scanned_at IS NOT NULL AND u.state='verified';
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.read_launch_approval_document_file(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_launch_approval_document_file(uuid,uuid) TO becomuna_app;

-- Tells a site 30 days before its approval ends and once it ended, and closes its web address then.
CREATE FUNCTION becomuna_auth.follow_launch_approval_dates()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v record; v_count integer := 0; v_website uuid;
BEGIN
  FOR v IN
    SELECT s.id AS site_id, last.id, (last.valid_to AT TIME ZONE s.timezone)::date AS ends_on, last.valid_to <= now() AS ended
    FROM sites s CROSS JOIN LATERAL (
      SELECT a.id, a.valid_to FROM becomuna_auth.site_launch_authorizations(s.id) a
      WHERE a.state = 'approved' ORDER BY a.valid_to DESC NULLS FIRST, a.id LIMIT 1
    ) last
    WHERE s.status IN ('draft', 'active') AND last.valid_to BETWEEN now() - interval '30 days' AND now() + interval '30 days'
    ORDER BY last.valid_to, s.id
  LOOP
    v_count := v_count + becomuna_auth.notify_launch_approval(v.site_id, CASE WHEN v.ended THEN 'ended' ELSE 'ending' END, v.id::text, v.ends_on);
    IF v.ended THEN
      FOR v_website IN
        SELECT DISTINCT d.website_id FROM entity_refs r JOIN website_bindings b ON b.entity_id = r.id
        JOIN website_domains d ON d.website_id = b.website_id AND d.state = 'active'
        WHERE r.kind = 'site' AND r.site_id = v.site_id ORDER BY d.website_id
      LOOP
        PERFORM becomuna_auth.refresh_included_website_address(v_website);
      END LOOP;
    END IF;
  END LOOP;
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.follow_launch_approval_dates() FROM PUBLIC;

-- The same regular pass follows launch approvals.
CREATE OR REPLACE FUNCTION becomuna_auth.issue_site_compliance_reminders(p_limit integer)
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
  RETURN v_count+becomuna_auth.follow_launch_approval_dates();
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_class(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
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
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'action_required'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'activity'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'action_required'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'activity'
    WHEN p_kind='safety' AND p_payload->>'source' IN ('organization_alert','safety_alert','safeguarding_report') THEN 'emergency'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN 'action_required'
      WHEN 'attendance.absence.recorded' THEN 'action_required'
      WHEN 'attendance.excuse.reviewed' THEN 'transactional'
      WHEN 'attendance.notice.acknowledged' THEN 'transactional'
      WHEN 'enrollment.changed' THEN 'transactional'
      WHEN 'purchase.fulfilled' THEN 'transactional'
      WHEN 'purchase.refunded' THEN 'transactional'
      WHEN 'admission.application.submitted' THEN 'action_required'
      WHEN 'admission.decided' THEN 'transactional'
      WHEN 'admission.offer.responded' THEN 'action_required'
      WHEN 'admission.offer.changed' THEN 'transactional'
      WHEN 'admission.information.requested' THEN 'action_required'
      WHEN 'requirement.changed' THEN 'transactional'
      WHEN 'assessment.scorer.appointed' THEN 'action_required'
      WHEN 'assessment.access.granted' THEN 'action_required'
      END
  END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_purpose(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'learning'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'schedule'
    WHEN p_kind='workflow' AND p_payload->>'event'='calendar.event.changed' THEN 'schedule'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'communications'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('purchase.fulfilled','purchase.refunded') THEN 'purchases'
    WHEN p_kind='workflow' AND p_payload->>'event' IN (
      'attendance.excuse.reviewed','attendance.notice.acknowledged',
      'attendance.absence.recorded','enrollment.changed',
      'admission.application.submitted','admission.decided','admission.offer.responded',
      'admission.offer.changed','admission.information.requested','requirement.changed',
      'assessment.scorer.appointed','assessment.access.granted') THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source' IN (
      'report_card','learning_credential','grade') THEN 'learning'
  END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event'='account.sign_in.new_device' THEN 'New sign-in to your account'
    WHEN p_kind='other' AND p_payload->>'event'='account.sessions.revoked_by_administrator' THEN 'Signed out by an administrator'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN CASE p_payload->>'context'
      WHEN 'appointment' THEN 'Upcoming appointment'
      WHEN 'class_session' THEN 'Upcoming class session'
      WHEN 'organization_event' THEN 'Upcoming event' END
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'Assignment due tomorrow'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN CASE p_payload->>'stage'
      WHEN 'ending' THEN 'Launch approval ending soon'
      WHEN 'ended' THEN 'Launch approval ended'
      WHEN 'withdrawn' THEN 'Launch approval withdrawn' END
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN CASE p_payload->>'stage'
      WHEN 'expiring' THEN 'Site document expiring soon'
      WHEN 'expired' THEN 'Site document expired' END
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'New message'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'Message reported'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'New class announcement'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' THEN 'Safety alert needs attention'
    WHEN p_kind='safety' AND p_payload->>'source'='organization_alert' THEN 'Urgent notice'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' THEN 'New safety report to review'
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
      WHEN 'admission.application.submitted' THEN 'New application to review'
      WHEN 'admission.decided' THEN 'Admission decision'
      WHEN 'admission.offer.responded' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Admission offer accepted'
        WHEN 'declined' THEN 'Admission offer declined' END
      WHEN 'admission.offer.changed' THEN CASE p_payload->>'state'
        WHEN 'expired' THEN 'Admission offer expired'
        WHEN 'withdrawn' THEN 'Admission offer withdrawn' END
      WHEN 'admission.information.requested' THEN 'More information needed for an application'
      WHEN 'requirement.changed' THEN CASE p_payload->>'state'
        WHEN 'satisfied' THEN 'Program requirement met'
        WHEN 'waived' THEN 'Program requirement waived'
        WHEN 'cancelled' THEN 'Program requirement removed'
        WHEN 'expired' THEN 'Program requirement expired' END
      WHEN 'assessment.scorer.appointed' THEN 'You were asked to score an assessment'
      WHEN 'assessment.access.granted' THEN 'An assessment is open to you'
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

-- Funding a sponsor gave the reader, or a child the reader still has authority over.
CREATE FUNCTION becomuna_auth.list_my_funding(p_session uuid, p_digest text, p_limit integer, p_after uuid)
RETURNS TABLE(benefit_id uuid, learner_id uuid, for_name text, sponsor_name text, program_name text, unit text, currency text,
  quantity numeric, remaining numeric, valid_to timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY
  SELECT b.id, b.person_id, CASE WHEN b.person_id <> v_actor THEN concat_ws(' ', p.given_name, p.family_name) END,
    sponsor.name, (SELECT d.name FROM funding_allocations al JOIN deployments d ON d.id = al.deployment_id
      WHERE al.award_id = a.id ORDER BY al.created_at, al.id LIMIT 1),
    b.unit, b.currency, b.authorized_quantity, learner_benefit_remaining(b.id, now()), b.valid_to
  FROM learner_benefits b JOIN persons p ON p.id = b.person_id
  JOIN funding_awards a ON a.id = b.award_id AND a.state = 'active'
  JOIN funding_programs fp ON fp.id = a.program_id JOIN organizations sponsor ON sponsor.id = fp.sponsor_id
  WHERE (p_after IS NULL OR b.id > p_after) AND b.valid_from <= now() AND (b.valid_to IS NULL OR b.valid_to > now())
    AND (b.person_id = v_actor OR EXISTS (
      SELECT 1 FROM guardian_authorities g WHERE g.guardian_id = v_actor AND g.dependent_id = b.person_id
        AND g.revoked_at IS NULL AND g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now())))
  ORDER BY b.id LIMIT greatest(1, least(coalesce(p_limit, 50), 101));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.list_my_funding(uuid,text,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_my_funding(uuid,text,integer,uuid) TO becomuna_app;

-- Nothing is billed for a subscription, so nobody can start one.
REVOKE EXECUTE ON FUNCTION becomuna_auth.issue_subscription(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz) FROM becomuna_app;
