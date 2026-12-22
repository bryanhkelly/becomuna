-- Site launch approval by platform administrators.
--
-- A site's own leaders ask for launch approval; a person holding the platform
-- permission approve_site_launch (granted to platform_operator) approves or
-- declines it. Approval records the qualification decision and grants the
-- operation an institutional operating authorization issued by the approver's
-- platform organization, which is what placing Classes requires.
--
-- An organization can no longer approve its own qualification or grant its own
-- operating authorization: ws06_decide_qualification and
-- ws06_grant_operating_authorization now require approve_site_launch. This
-- changes how existing commands behave, so the API that stops offering
-- self-approval must be released before this is applied to primary.

DO $$
DECLARE platform_role uuid;
BEGIN
  PERFORM becomuna_auth.ensure_permission('approve_site_launch');
  platform_role := becomuna_auth.ensure_role(
    'platform_operator', 'Platform Super Administrator'
  );
  PERFORM becomuna_auth.ensure_role_permission(platform_role, 'approve_site_launch');
END
$$;

ALTER TABLE public.qualification_decisions ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE public.qualification_decisions
  ADD CONSTRAINT qualification_decisions_note_length
  CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 2000);

-- The platform organization in which the actor holds approve_site_launch.
CREATE OR REPLACE FUNCTION becomuna_auth.site_launch_approver_organization()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
  SELECT r.organization_id
  FROM role_assignments ra
  JOIN role_permissions rp ON rp.role_id = ra.role_id
  JOIN permissions perm ON perm.id = rp.permission_id
  JOIN entity_refs r ON r.id = ra.scope_id AND r.kind = 'organization'
  WHERE ra.person_id = becomuna_auth.actor()
    AND perm.code = 'approve_site_launch'
    AND ra.revoked_at IS NULL
    AND ra.valid_from <= now()
    AND (ra.valid_to IS NULL OR ra.valid_to > now())
  ORDER BY ra.valid_from, ra.id
  LIMIT 1
$$;

-- One site's launch approval as JSON, or NULL when the site is unknown.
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
    SELECT a.id, a.state, a.valid_from, a.valid_to, o.name AS issuer_name
    FROM operating_authorizations a
    JOIN decision ON decision.id = a.qualification_decision_id
    JOIN organizations o ON o.id = a.issuer_id
    ORDER BY a.valid_from DESC, a.id DESC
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
      WHEN decision.decision = 'approved'
        AND authorization_row.state = 'approved'
        AND (authorization_row.valid_to IS NULL OR authorization_row.valid_to > now())
        THEN 'approved'
      WHEN decision.decision = 'approved' THEN 'expired'
      ELSE 'declined'
    END,
    'applicationId', application.id,
    'requestedAt', coalesce(requested.occurred_at, application.submitted_at),
    'requestedBy', requested.requester_name,
    'decidedAt', decision.decided_at,
    'decidedBy', decision.reviewer_name,
    'note', decision.note,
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

-- Read: the launch approval of a site, for the site organization's managers and
-- for launch approvers. Anyone else is refused.
CREATE OR REPLACE FUNCTION becomuna_auth.get_site_launch_approval(
  p_organization uuid, p_site uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE result jsonb;
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT becomuna_auth.actor_has_permission('approve_site_launch')
    AND NOT becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM sites s WHERE s.id = p_site AND s.owner_id = p_organization) THEN
    RAISE EXCEPTION 'site not found' USING ERRCODE = 'no_data_found';
  END IF;
  result := becomuna_auth.site_launch_approval_json(p_site);
  RETURN result;
END $$;

-- Read: the launch approval queue, for launch approvers only.
-- p_state: 'pending' (default), 'approved', 'declined' or 'all'.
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
    WHERE wanted = 'all' OR item->>'state' = wanted
      OR (wanted = 'declined' AND item->>'state' = 'expired')
    LIMIT capped
  ), '[]'::jsonb);
END $$;

-- Command: a manager of the site's organization asks for launch approval.
-- Replays by p_command; an open request is returned instead of a second one.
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
  current_state text;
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

  current_state := becomuna_auth.site_launch_approval_json(p_site)->>'state';
  IF current_state IN ('pending', 'approved') THEN
    RETURN becomuna_auth.site_launch_approval_json(p_site);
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

-- Command: a launch approver approves or declines a pending request.
-- Approval grants the operation an institutional operating authorization issued
-- by the approver's platform organization. Replays by p_command.
CREATE OR REPLACE FUNCTION becomuna_auth.decide_site_launch_approval(
  p_session uuid, p_digest text, p_application uuid, p_decision text,
  p_note text, p_command uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE
  actor uuid;
  issuer uuid;
  app qualification_applications%ROWTYPE;
  v_site uuid;
  v_operation uuid;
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
  SELECT r.site_id INTO v_site FROM entity_refs r WHERE r.id = app.subject_id AND r.kind = 'site';

  SELECT * INTO existing FROM qualification_decisions d WHERE d.id = p_command;
  IF FOUND THEN
    IF existing.application_id IS DISTINCT FROM p_application
      OR existing.reviewer_id IS DISTINCT FROM actor
      OR existing.decision IS DISTINCT FROM p_decision
      OR existing.note IS DISTINCT FROM v_note THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = '23505';
    END IF;
    RETURN becomuna_auth.site_launch_approval_json(v_site);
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
    p_command, app.id, actor, p_decision, '[]'::jsonb, clock_timestamp(), NULL,
    NULL, true, v_note
  );
  UPDATE qualification_applications a SET state = 'decided' WHERE a.id = app.id;

  IF p_decision = 'approved' THEN
    INSERT INTO operating_authorizations(
      id, operation_id, issuer_id, jurisdiction_id, kind, valid_from, valid_to,
      state, deployment_id, qualification_decision_id
    ) VALUES (
      gen_random_uuid(), v_operation, issuer, NULL, 'institutional', clock_timestamp(), NULL,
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

-- Self-approval is removed: deciding a qualification and granting an operating
-- authorization need the platform permission approve_site_launch.
CREATE OR REPLACE FUNCTION becomuna_auth.ws06_require_launch_approver()
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
BEGIN
  IF NOT becomuna_auth.actor_has_permission('approve_site_launch') THEN
    RAISE EXCEPTION 'launch approval access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_decide_qualification(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_application uuid, p_decision_id uuid, p_decision text,
  p_conditions jsonb, p_condition_requirements uuid[], p_valid_to timestamptz,
  p_evidence_ids uuid[], p_supersedes uuid
) RETURNS TABLE(id uuid, decision text, is_current boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE actor uuid; target uuid; app qualification_applications%ROWTYPE; existing qualification_decisions%ROWTYPE; evidence uuid; requirement uuid;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  PERFORM becomuna_auth.require_manager(p_organization);
  PERFORM becomuna_auth.ws06_require_launch_approver();
  SELECT * INTO app FROM qualification_applications a
  WHERE a.id=p_application AND a.subject_id=target AND a.applicant_id=p_organization FOR UPDATE;
  IF NOT FOUND OR app.state NOT IN ('submitted','in_review','decided')
    OR p_decision NOT IN ('approved','conditional','denied','revoked')
    OR (p_decision='conditional' AND coalesce(p_conditions,'{}'::jsonb)='{}'::jsonb
      AND coalesce(array_length(p_condition_requirements,1),0)=0) THEN
    RAISE EXCEPTION 'invalid qualification decision' USING ERRCODE='23514';
  END IF;
  SELECT * INTO existing FROM qualification_decisions d WHERE d.id=p_decision_id;
  IF FOUND THEN
    IF existing.application_id IS DISTINCT FROM p_application
      OR existing.reviewer_id IS DISTINCT FROM actor
      OR existing.decision IS DISTINCT FROM p_decision
      OR existing.conditions IS DISTINCT FROM coalesce(p_conditions,'[]'::jsonb)
      OR existing.valid_to IS DISTINCT FROM p_valid_to
      OR existing.supersedes_id IS DISTINCT FROM p_supersedes
      OR ARRAY(
        SELECT evidence_id FROM qualification_decision_evidence
        WHERE decision_id=existing.id ORDER BY evidence_id
      ) IS DISTINCT FROM ARRAY(
        SELECT value FROM unnest(coalesce(p_evidence_ids,ARRAY[]::uuid[])) value
        ORDER BY value
      )
      OR ARRAY(
        SELECT requirement_id FROM qualification_decision_conditions
        WHERE decision_id=existing.id ORDER BY requirement_id
      ) IS DISTINCT FROM ARRAY(
        SELECT value
        FROM unnest(coalesce(p_condition_requirements,ARRAY[]::uuid[])) value
        ORDER BY value
      )
    THEN
      RAISE EXCEPTION 'qualification decision payload conflict'
        USING ERRCODE='23505';
    END IF;
  ELSE
    IF p_supersedes IS NULL AND EXISTS (
      SELECT 1 FROM qualification_decisions WHERE application_id=p_application
    ) THEN
      RAISE EXCEPTION 'revision predecessor required' USING ERRCODE='23514';
    END IF;
    IF p_supersedes IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM qualification_decisions d
      WHERE d.id=p_supersedes AND d.application_id=p_application AND d.is_current
    ) THEN
      RAISE EXCEPTION 'invalid qualification predecessor' USING ERRCODE='23514';
    END IF;
    UPDATE qualification_decisions d SET is_current=false
    WHERE d.application_id=p_application AND d.is_current;
    INSERT INTO qualification_decisions(
      id,application_id,reviewer_id,decision,conditions,decided_at,valid_to,supersedes_id,is_current
    ) VALUES(
      p_decision_id,p_application,actor,p_decision,coalesce(p_conditions,'[]'::jsonb),
      clock_timestamp(),p_valid_to,p_supersedes,true
    ) RETURNING * INTO existing;
    FOREACH evidence IN ARRAY coalesce(p_evidence_ids,ARRAY[]::uuid[]) LOOP
      IF NOT EXISTS (
        SELECT 1 FROM qualification_review_evidence e
        JOIN qualification_evidence_requests q ON q.id=e.request_id
        WHERE e.id=evidence AND q.application_id=p_application
      ) THEN
        RAISE EXCEPTION 'qualification evidence does not belong to application' USING ERRCODE='23514';
      END IF;
      INSERT INTO qualification_decision_evidence(id,decision_id,evidence_id)
      VALUES(gen_random_uuid(),existing.id,evidence);
    END LOOP;
    FOREACH requirement IN ARRAY coalesce(p_condition_requirements,ARRAY[]::uuid[]) LOOP
      IF NOT EXISTS (
        SELECT 1 FROM qualification_requirements q
        WHERE q.id=requirement AND q.qualification_version_id=app.version_id
      ) THEN
        RAISE EXCEPTION 'qualification condition is invalid' USING ERRCODE='23514';
      END IF;
      INSERT INTO qualification_decision_conditions(
        id,decision_id,requirement_id,due_at,state
      ) VALUES(gen_random_uuid(),existing.id,requirement,p_valid_to,'open');
    END LOOP;
    UPDATE qualification_applications a
    SET state='decided' WHERE a.id=p_application;
  END IF;
  RETURN QUERY SELECT existing.id,existing.decision,existing.is_current;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_grant_operating_authorization(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_id uuid, p_jurisdiction uuid, p_kind text,
  p_deployment uuid, p_qualification_decision uuid, p_valid_to timestamptz
) RETURNS TABLE(id uuid, state text, qualification_decision_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE existing operating_authorizations%ROWTYPE; decision qualification_decisions%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  PERFORM becomuna_auth.require_manager(p_organization);
  PERFORM becomuna_auth.ws06_require_launch_approver();
  SELECT d.* INTO decision
  FROM qualification_decisions d JOIN qualification_applications a ON a.id=d.application_id
  JOIN entity_refs s ON s.id=a.subject_id
  WHERE d.id=p_qualification_decision AND d.is_current AND d.decision='approved'
    AND (d.valid_to IS NULL OR d.valid_to>clock_timestamp())
    AND s.site_id=p_site AND a.applicant_id=p_organization;
  IF NOT FOUND OR p_kind NOT IN ('institutional','regulatory','facility','program','other')
    OR (p_kind='program' AND p_deployment IS NULL)
    OR (p_deployment IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM deployments deployment
      WHERE deployment.id=p_deployment AND deployment.operation_id=p_operation
    ))
    OR (p_valid_to IS NOT NULL AND p_valid_to<=clock_timestamp()) THEN
    RAISE EXCEPTION 'operating authorization prerequisites are unmet' USING ERRCODE='23514';
  END IF;
  SELECT * INTO existing FROM operating_authorizations a WHERE a.id=p_id;
  IF NOT FOUND THEN
    INSERT INTO operating_authorizations(
      id,operation_id,issuer_id,jurisdiction_id,kind,valid_from,valid_to,state,
      deployment_id,qualification_decision_id
    ) VALUES(
      p_id,p_operation,p_organization,p_jurisdiction,p_kind,clock_timestamp(),
      p_valid_to,'approved',p_deployment,p_qualification_decision
    ) RETURNING * INTO existing;
  ELSIF existing.operation_id IS DISTINCT FROM p_operation
    OR existing.qualification_decision_id IS DISTINCT FROM p_qualification_decision
    OR existing.kind IS DISTINCT FROM p_kind THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
  END IF;
  RETURN QUERY SELECT existing.id,existing.state,existing.qualification_decision_id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.site_launch_approver_organization() FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.site_launch_approval_json(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_require_launch_approver() FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.get_site_launch_approval(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_site_launch_approvals(text,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.request_site_launch_approval(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.decide_site_launch_approval(uuid,text,uuid,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.get_site_launch_approval(uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_site_launch_approvals(text,integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.request_site_launch_approval(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.decide_site_launch_approval(uuid,text,uuid,text,text,uuid) TO becomuna_app;
