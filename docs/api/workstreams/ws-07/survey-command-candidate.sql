-- WS-07 authoring and collection functions for WS-00 coordination.
-- NOT an allocated migration. Apply only to isolated disposable verification.
-- Staff operations use existing organization authority; no public token write.

CREATE OR REPLACE FUNCTION becomuna_auth.create_survey_draft(
  p_owner uuid, p_survey uuid, p_version uuid,
  p_code text, p_title text, p_purpose text, p_locale text
) RETURNS TABLE (survey_id uuid, version_id uuid, version_state text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_definition public.survey_definitions%ROWTYPE;
  v_version public.survey_versions%ROWTYPE;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_owner, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Survey unavailable' USING ERRCODE = '42501';
  END IF;
  IF p_code IS NULL OR p_code !~ '^[a-z][a-z0-9_]{1,63}$'
     OR length(btrim(coalesce(p_title, ''))) < 1
     OR length(p_title) > 200
     OR coalesce(p_purpose, '') NOT IN (
       'feedback','qualification','needs','impact','other'
     )
     OR p_locale IS NULL OR length(p_locale) > 24 OR length(p_locale) < 2 THEN
    RAISE EXCEPTION 'Invalid survey definition' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.survey_definitions (id, owner_id, code, title, purpose)
  VALUES (p_survey, p_owner, p_code, btrim(p_title), btrim(p_purpose))
  ON CONFLICT (id) DO NOTHING;
  SELECT d.* INTO v_definition FROM public.survey_definitions d
  WHERE d.id = p_survey FOR UPDATE;
  IF NOT FOUND
     OR v_definition.owner_id IS DISTINCT FROM p_owner
     OR v_definition.code IS DISTINCT FROM p_code
     OR v_definition.title IS DISTINCT FROM btrim(p_title)
     OR v_definition.purpose IS DISTINCT FROM btrim(p_purpose) THEN
    RAISE EXCEPTION 'Survey draft replay conflict' USING ERRCODE = '23505';
  END IF;
  INSERT INTO public.survey_versions (
    id, survey_id, revision, locale, state
  ) VALUES (p_version, p_survey, 1, p_locale, 'draft')
  ON CONFLICT (id) DO NOTHING;
  SELECT v.* INTO v_version FROM public.survey_versions v
  WHERE v.id = p_version;
  IF NOT FOUND OR v_version.survey_id IS DISTINCT FROM p_survey
    OR v_version.revision IS DISTINCT FROM 1
    OR v_version.locale IS DISTINCT FROM p_locale THEN
    RAISE EXCEPTION 'Survey version replay conflict' USING ERRCODE = '23505';
  END IF;
  RETURN QUERY SELECT p_survey, p_version, v_version.state;
END;
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.add_survey_question(
  p_owner uuid, p_version uuid, p_question uuid, p_key text,
  p_position integer, p_prompt text, p_kind text,
  p_required boolean, p_configuration jsonb
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_survey uuid;
  v_state text;
  v_current public.survey_questions%ROWTYPE;
  v_options jsonb;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_owner, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Survey unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT v.survey_id, v.state INTO v_survey, v_state
  FROM public.survey_versions v
  JOIN public.survey_definitions d ON d.id = v.survey_id
  WHERE v.id = p_version AND d.owner_id = p_owner
  FOR UPDATE OF v;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Survey version unavailable' USING ERRCODE = '42501';
  END IF;
  IF v_state <> 'draft' THEN
    RAISE EXCEPTION 'Published survey is immutable' USING ERRCODE = '23514';
  END IF;
  IF p_key IS NULL OR p_key !~ '^[a-z][a-z0-9_]{0,63}$'
     OR p_position IS NULL OR p_position < 1 OR p_position > 100
     OR length(btrim(coalesce(p_prompt, ''))) < 1
     OR length(p_prompt) > 800
     OR p_kind NOT IN (
       'text','number','single_choice','multiple_choice','rating','boolean'
     )
     OR p_required IS NULL OR jsonb_typeof(p_configuration) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid survey question' USING ERRCODE = '22023';
  END IF;
  IF p_kind IN ('single_choice', 'multiple_choice') THEN
    v_options := p_configuration->'options';
    IF jsonb_typeof(v_options) IS DISTINCT FROM 'array'
       OR jsonb_array_length(v_options) < 2
       OR jsonb_array_length(v_options) > 40
       OR EXISTS (
         SELECT 1 FROM jsonb_array_elements(v_options) e(x)
         WHERE jsonb_typeof(e.x) <> 'string'
           OR length(btrim(e.x #>> '{}')) < 1
           OR length(e.x #>> '{}') > 80
       )
       OR (SELECT count(DISTINCT e.x #>> '{}')
           FROM jsonb_array_elements(v_options) e(x))
            <> jsonb_array_length(v_options) THEN
      RAISE EXCEPTION 'Survey option keys invalid' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF p_kind = 'rating' AND (
    jsonb_typeof(p_configuration->'min') IS DISTINCT FROM 'number'
    OR jsonb_typeof(p_configuration->'max') IS DISTINCT FROM 'number'
    OR (p_configuration->>'min')::numeric >=
       (p_configuration->>'max')::numeric
  ) THEN
    RAISE EXCEPTION 'Survey rating scale invalid' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.survey_questions (
    id, version_id, key, position, prompt, kind, required, configuration
  ) VALUES (
    p_question, p_version, p_key, p_position, btrim(p_prompt),
    p_kind, p_required, p_configuration
  ) ON CONFLICT (id) DO NOTHING;
  SELECT q.* INTO v_current FROM public.survey_questions q
  WHERE q.id = p_question;
  IF NOT FOUND OR v_current.version_id IS DISTINCT FROM p_version
    OR v_current.key IS DISTINCT FROM p_key
    OR v_current.position IS DISTINCT FROM p_position
    OR v_current.prompt IS DISTINCT FROM btrim(p_prompt)
    OR v_current.kind IS DISTINCT FROM p_kind
    OR v_current.required IS DISTINCT FROM p_required
    OR v_current.configuration IS DISTINCT FROM p_configuration THEN
    RAISE EXCEPTION 'Survey question replay conflict' USING ERRCODE = '23505';
  END IF;
  RETURN p_question;
END;
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.add_survey_branch(
  p_owner uuid, p_version uuid, p_branch uuid,
  p_source uuid, p_target uuid, p_predicate jsonb
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_state text;
  v_source public.survey_questions%ROWTYPE;
  v_target public.survey_questions%ROWTYPE;
  v_current public.survey_branch_rules%ROWTYPE;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_owner, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Survey unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT v.state INTO v_state FROM public.survey_versions v
  JOIN public.survey_definitions d ON d.id = v.survey_id
  WHERE v.id = p_version AND d.owner_id = p_owner
  FOR UPDATE OF v;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Survey version unavailable' USING ERRCODE = '42501';
  END IF;
  IF v_state <> 'draft' THEN
    RAISE EXCEPTION 'Published survey is immutable' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_source FROM public.survey_questions q
  WHERE q.id = p_source AND q.version_id = p_version;
  SELECT * INTO v_target FROM public.survey_questions q
  WHERE q.id = p_target AND q.version_id = p_version;
  IF v_source.id IS NULL OR v_target.id IS NULL
     OR v_source.position >= v_target.position
     OR jsonb_typeof(p_predicate) IS DISTINCT FROM 'object'
     OR p_predicate->>'op' <> 'equals'
     OR jsonb_typeof(p_predicate->'value') NOT IN (
       'string', 'number', 'boolean'
     ) THEN
    RAISE EXCEPTION 'Survey branch invalid' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.survey_branch_rules (
    id, version_id, source_question_id, target_question_id, predicate
  ) VALUES (p_branch, p_version, p_source, p_target, p_predicate)
  ON CONFLICT (id) DO NOTHING;
  SELECT * INTO v_current FROM public.survey_branch_rules b
  WHERE b.id = p_branch;
  IF NOT FOUND OR v_current.version_id IS DISTINCT FROM p_version
    OR v_current.source_question_id IS DISTINCT FROM p_source
    OR v_current.target_question_id IS DISTINCT FROM p_target
    OR v_current.predicate IS DISTINCT FROM p_predicate THEN
    RAISE EXCEPTION 'Survey branch replay conflict' USING ERRCODE = '23505';
  END IF;
  RETURN p_branch;
END;
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.publish_survey_version(
  p_owner uuid, p_version uuid
) RETURNS TABLE (version_id uuid, version_state text, published_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_state text;
  v_published timestamptz;
  v_survey uuid;
  v_revision integer;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_owner, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Survey unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT v.state, v.published_at, v.survey_id, v.revision
  INTO v_state, v_published, v_survey, v_revision
  FROM public.survey_versions v
  JOIN public.survey_definitions d ON d.id = v.survey_id
  WHERE v.id = p_version AND d.owner_id = p_owner
  FOR UPDATE OF v;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Survey version unavailable' USING ERRCODE = '42501';
  END IF;
  IF v_state = 'published' THEN
    RETURN QUERY SELECT p_version, v_state, v_published;
    RETURN;
  END IF;
  IF v_state <> 'draft'
     OR NOT EXISTS (
       SELECT 1 FROM public.survey_questions q WHERE q.version_id = p_version
     )
     OR EXISTS (
       SELECT 1 FROM public.survey_branch_rules b
       JOIN public.survey_questions s ON s.id = b.source_question_id
       JOIN public.survey_questions t ON t.id = b.target_question_id
       WHERE b.version_id = p_version
         AND (s.version_id <> p_version OR t.version_id <> p_version
              OR s.position >= t.position)
     ) THEN
    RAISE EXCEPTION 'Survey publication precondition failed' USING ERRCODE = '23514';
  END IF;
  UPDATE public.survey_versions v
    SET state = 'published', published_at = now()
  WHERE v.id = p_version
  RETURNING v.published_at INTO v_published;
  INSERT INTO public.domain_events (
    id, event_kind, aggregate_type, aggregate_id, occurred_at, payload
  ) VALUES (
    gen_random_uuid(), 'survey.version.published', 'survey_version',
    p_version, now(), jsonb_build_object(
      'surveyId', v_survey::text, 'revision', v_revision
    )
  );
  RETURN QUERY SELECT p_version, 'published'::text, v_published;
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.create_survey_draft(uuid, uuid, uuid, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.add_survey_question(uuid, uuid, uuid, text, integer, text, text, boolean, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.add_survey_branch(uuid, uuid, uuid, uuid, uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.publish_survey_version(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_survey_draft(uuid, uuid, uuid, text, text, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.add_survey_question(uuid, uuid, uuid, text, integer, text, text, boolean, jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.add_survey_branch(uuid, uuid, uuid, uuid, uuid, jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_survey_version(uuid, uuid) TO becomuna_app;


CREATE OR REPLACE FUNCTION becomuna_auth.create_survey_campaign(
  p_owner uuid, p_campaign uuid, p_version uuid, p_scope uuid,
  p_mode text, p_starts_at timestamptz, p_ends_at timestamptz,
  p_min_cell_size integer
) RETURNS TABLE (campaign_id uuid, campaign_state text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_current public.survey_campaigns%ROWTYPE;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_owner, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Survey campaign unavailable' USING ERRCODE = '42501';
  END IF;
  IF p_mode NOT IN ('identified', 'anonymous', 'confidential')
     OR p_min_cell_size IS NULL OR p_min_cell_size < 5
     OR p_min_cell_size > 1000
     OR p_starts_at IS NULL
     OR (p_ends_at IS NOT NULL AND p_ends_at <= p_starts_at)
     OR (p_ends_at IS NOT NULL AND p_ends_at <= now()) THEN
    RAISE EXCEPTION 'Invalid survey campaign configuration' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.survey_versions v
    JOIN public.survey_definitions d ON d.id = v.survey_id
    WHERE v.id = p_version AND v.state = 'published'
      AND d.owner_id = p_owner
  ) OR NOT EXISTS (
    SELECT 1 FROM public.entity_refs e
    LEFT JOIN public.operations o ON o.id = e.operation_id
    WHERE e.id = p_scope
      AND (e.organization_id = p_owner OR o.operator_id = p_owner)
  ) THEN
    RAISE EXCEPTION 'Survey version or scope unavailable' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.survey_campaigns (
    id, version_id, scope_id, owner_id, mode, state,
    starts_at, ends_at, min_cell_size
  ) VALUES (
    p_campaign, p_version, p_scope, p_owner, p_mode, 'draft',
    p_starts_at, p_ends_at, p_min_cell_size
  ) ON CONFLICT (id) DO NOTHING;
  SELECT s.* INTO v_current FROM public.survey_campaigns s
  WHERE s.id = p_campaign;
  IF NOT FOUND OR v_current.version_id IS DISTINCT FROM p_version
    OR v_current.owner_id IS DISTINCT FROM p_owner
    OR v_current.scope_id IS DISTINCT FROM p_scope
    OR v_current.mode IS DISTINCT FROM p_mode
    OR v_current.starts_at IS DISTINCT FROM p_starts_at
    OR v_current.ends_at IS DISTINCT FROM p_ends_at
    OR v_current.min_cell_size IS DISTINCT FROM p_min_cell_size THEN
    RAISE EXCEPTION 'Survey campaign replay conflict' USING ERRCODE = '23505';
  END IF;
  RETURN QUERY SELECT v_current.id, v_current.state;
END;
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.open_survey_campaign(
  p_owner uuid, p_campaign uuid
) RETURNS TABLE (campaign_id uuid, campaign_state text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_state text;
  v_ends_at timestamptz;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_owner, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Survey campaign unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT s.state, s.ends_at INTO v_state, v_ends_at
  FROM public.survey_campaigns s
  WHERE s.id = p_campaign AND s.owner_id = p_owner
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Survey campaign unavailable' USING ERRCODE = '42501';
  END IF;
  IF v_state = 'open' THEN
    RETURN QUERY SELECT p_campaign, 'open'::text;
    RETURN;
  END IF;
  IF v_state <> 'draft'
     OR (v_ends_at IS NOT NULL AND v_ends_at <= now()) THEN
    RAISE EXCEPTION 'Survey campaign cannot open' USING ERRCODE = '23514';
  END IF;
  UPDATE public.survey_campaigns s SET state = 'open'
  WHERE s.id = p_campaign;
  INSERT INTO public.domain_events (
    id, event_kind, aggregate_type, aggregate_id, occurred_at, payload
  ) VALUES (
    gen_random_uuid(), 'survey.campaign.opened', 'survey_campaign',
    p_campaign, now(), jsonb_build_object('ownerId', p_owner::text)
  );
  RETURN QUERY SELECT p_campaign, 'open'::text;
END;
$$;

-- This records a scoped invitation only, not a sent/accepted message.
-- The login-bound recipient is verified on submission. The token digest is
-- reserved for a separate purpose-token delivery contract, never treated
-- as evidence that an external message was sent.
CREATE OR REPLACE FUNCTION becomuna_auth.invite_survey_recipient(
  p_owner uuid, p_campaign uuid, p_invitation uuid, p_recipient uuid,
  p_token_digest text, p_expires_at timestamptz
) RETURNS TABLE (invitation_id uuid, invitation_state text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_campaign public.survey_campaigns%ROWTYPE;
  v_current public.survey_invitations%ROWTYPE;
BEGIN
  IF becomuna_auth.actor() IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(
       p_owner, 'manage_organization'
     ) THEN
    RAISE EXCEPTION 'Survey campaign unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT s.* INTO v_campaign FROM public.survey_campaigns s
  WHERE s.id = p_campaign AND s.owner_id = p_owner FOR UPDATE;
  IF NOT FOUND OR v_campaign.state <> 'open' THEN
    RAISE EXCEPTION 'Survey campaign not open' USING ERRCODE = '23514';
  END IF;
  IF p_token_digest IS NULL OR p_token_digest !~ '^[a-f0-9]{64}$'
     OR p_expires_at IS NULL OR p_expires_at <= now()
     OR (v_campaign.ends_at IS NOT NULL
         AND p_expires_at > v_campaign.ends_at) THEN
    RAISE EXCEPTION 'Invalid survey invitation' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.prospects p
    WHERE p.owner_id = p_owner AND p.person_id = p_recipient
  ) AND NOT EXISTS (
    SELECT 1 FROM public.role_assignments ra
    JOIN public.entity_refs e ON e.id = ra.scope_id
    WHERE ra.person_id = p_recipient
      AND ra.revoked_at IS NULL
      AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND e.organization_id = p_owner
  ) THEN
    RAISE EXCEPTION 'Recipient relationship unavailable' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.consents c
    JOIN public.consent_scopes cs ON cs.id = c.consent_scope_id
    WHERE c.subject_id = p_recipient
      AND c.purpose = 'survey' AND cs.purpose = 'survey'
      AND cs.controller_id = p_owner
      AND c.decision = 'granted' AND c.is_current
      AND (c.expires_at IS NULL OR c.expires_at > now())
  ) THEN
    RAISE EXCEPTION 'Survey invitation consent unavailable' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.survey_invitations (
    id, campaign_id, recipient_id, token_digest, expires_at
  ) VALUES (
    p_invitation, p_campaign, p_recipient, p_token_digest, p_expires_at
  ) ON CONFLICT (id) DO NOTHING;
  SELECT i.* INTO v_current FROM public.survey_invitations i
  WHERE i.id = p_invitation;
  IF NOT FOUND OR v_current.campaign_id IS DISTINCT FROM p_campaign
     OR v_current.recipient_id IS DISTINCT FROM p_recipient
     OR v_current.token_digest IS DISTINCT FROM p_token_digest
     OR v_current.expires_at IS DISTINCT FROM p_expires_at THEN
    RAISE EXCEPTION 'Survey invitation replay conflict' USING ERRCODE = '23505';
  END IF;
  RETURN QUERY SELECT v_current.id,
    CASE WHEN v_current.redeemed_at IS NULL
         THEN 'issued'::text ELSE 'redeemed'::text END;
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.create_survey_campaign(uuid, uuid, uuid, uuid, text, timestamptz, timestamptz, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.open_survey_campaign(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.invite_survey_recipient(uuid, uuid, uuid, uuid, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_survey_campaign(uuid, uuid, uuid, uuid, text, timestamptz, timestamptz, integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.open_survey_campaign(uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.invite_survey_recipient(uuid, uuid, uuid, uuid, text, timestamptz) TO becomuna_app;


-- Invited response submission. The invitation is one-use and bound to the
-- authenticated actor, but an anonymous response has neither person_id nor
-- invitation_id. Confidential identity lives only in the escrow table.
-- No raw response or identity export is authorized by this function.
CREATE OR REPLACE FUNCTION becomuna_auth.submit_invited_survey_response(
  p_campaign uuid, p_invitation uuid, p_response uuid, p_receipt uuid,
  p_answers jsonb, p_confidential_consent uuid DEFAULT NULL
) RETURNS TABLE (response_id uuid, response_state text, receipt_key uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_campaign public.survey_campaigns%ROWTYPE;
  v_invitation public.survey_invitations%ROWTYPE;
  v_existing public.survey_responses%ROWTYPE;
  v_question public.survey_questions%ROWTYPE;
  v_map jsonb;
  v_old_map jsonb;
  v_value jsonb;
  v_has_branch boolean;
  v_visible boolean;
  v_is_answered boolean;
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'Authenticated recipient required' USING ERRCODE = '42501';
  END IF;
  SELECT s.* INTO v_campaign FROM public.survey_campaigns s
  WHERE s.id = p_campaign FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Survey campaign unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT i.* INTO v_invitation FROM public.survey_invitations i
  WHERE i.id = p_invitation AND i.campaign_id = p_campaign
    AND i.recipient_id = becomuna_auth.actor()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Survey invitation unavailable' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_answers) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Survey answers must be an array' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_answers) < 1
     OR jsonb_array_length(p_answers) > 100 THEN
    RAISE EXCEPTION 'Invalid survey answer count' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_answers) a(x)
    WHERE jsonb_typeof(a.x) IS DISTINCT FROM 'object'
      OR jsonb_typeof(a.x->'questionId') IS DISTINCT FROM 'string'
      OR a.x->'value' IS NULL
  ) OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_answers) a(x)
    GROUP BY a.x->>'questionId' HAVING count(*) > 1
  ) OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_answers) a(x)
    WHERE NOT EXISTS (
      SELECT 1 FROM public.survey_questions q
      WHERE q.version_id = v_campaign.version_id
        AND q.id::text = a.x->>'questionId'
    )
  ) THEN
    RAISE EXCEPTION 'Unknown or repeated survey answers' USING ERRCODE = '23514';
  END IF;
  SELECT jsonb_object_agg(a.x->>'questionId', a.x->'value')
    INTO v_map FROM jsonb_array_elements(p_answers) a(x);
  SELECT r.* INTO v_existing FROM public.survey_responses r
  WHERE r.id = p_response OR (
    r.campaign_id = p_campaign AND r.receipt_key = p_receipt
  ) FOR UPDATE;
  IF FOUND THEN
    SELECT coalesce(jsonb_object_agg(a.question_id::text, a.value), '{}'::jsonb)
      INTO v_old_map FROM public.survey_answers a
      WHERE a.response_id = v_existing.id;
    IF v_existing.id IS DISTINCT FROM p_response
       OR v_existing.campaign_id IS DISTINCT FROM p_campaign
       OR v_existing.receipt_key IS DISTINCT FROM p_receipt
       OR v_old_map IS DISTINCT FROM v_map
       OR (v_campaign.mode = 'identified'
         AND v_existing.person_id IS DISTINCT FROM becomuna_auth.actor())
       OR (v_campaign.mode <> 'identified'
         AND v_existing.person_id IS NOT NULL)
       OR v_invitation.redeemed_at IS NULL
       OR (v_campaign.mode <> 'confidential'
           AND p_confidential_consent IS NOT NULL)
       OR (v_campaign.mode = 'confidential' AND NOT EXISTS (
         SELECT 1 FROM public.survey_confidential_links l
         WHERE l.response_id = v_existing.id
           AND l.consent_id IS NOT DISTINCT FROM p_confidential_consent
       )) THEN
      RAISE EXCEPTION 'Survey response replay conflict' USING ERRCODE = '23505';
    END IF;
    RETURN QUERY SELECT v_existing.id, 'submitted'::text, v_existing.receipt_key;
    RETURN;
  END IF;
  IF v_invitation.redeemed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Survey invitation already redeemed' USING ERRCODE = '23505';
  END IF;
  IF v_campaign.state <> 'open'
     OR v_campaign.starts_at > now()
     OR (v_campaign.ends_at IS NOT NULL AND v_campaign.ends_at <= now())
     OR v_invitation.expires_at <= now() THEN
    RAISE EXCEPTION 'Survey campaign or invitation not active' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.consents c
    JOIN public.consent_scopes cs ON cs.id = c.consent_scope_id
    WHERE c.subject_id = becomuna_auth.actor()
      AND c.purpose = 'survey' AND cs.purpose = 'survey'
      AND cs.controller_id = v_campaign.owner_id
      AND c.decision = 'granted' AND c.is_current
      AND (c.expires_at IS NULL OR c.expires_at > now())
  ) THEN
    RAISE EXCEPTION 'Survey consent withdrawn' USING ERRCODE = '23514';
  END IF;
  IF v_campaign.mode = 'confidential' THEN
    IF p_confidential_consent IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.consents c
      JOIN public.consent_scopes cs ON cs.id = c.consent_scope_id
      WHERE c.id = p_confidential_consent
        AND c.subject_id = becomuna_auth.actor()
        AND c.purpose = 'survey_confidential_identity'
        AND cs.purpose = 'survey_confidential_identity'
        AND cs.controller_id = v_campaign.owner_id
        AND c.decision = 'granted' AND c.is_current
        AND (c.expires_at IS NULL OR c.expires_at > now())
    ) THEN
      RAISE EXCEPTION 'Confidential identity escrow consent required'
        USING ERRCODE = '23514';
    END IF;
  ELSIF p_confidential_consent IS NOT NULL THEN
    RAISE EXCEPTION 'Identity escrow forbidden in this survey mode'
      USING ERRCODE = '23514';
  END IF;

  FOR v_question IN
    SELECT q.* FROM public.survey_questions q
    WHERE q.version_id = v_campaign.version_id
    ORDER BY q.position, q.id
  LOOP
    v_is_answered := v_map ? v_question.id::text;
    v_value := v_map->(v_question.id::text);
    SELECT EXISTS (
      SELECT 1 FROM public.survey_branch_rules b
      WHERE b.version_id = v_campaign.version_id
        AND b.target_question_id = v_question.id
    ) INTO v_has_branch;
    IF v_has_branch THEN
      SELECT EXISTS (
        SELECT 1 FROM public.survey_branch_rules b
        WHERE b.version_id = v_campaign.version_id
          AND b.target_question_id = v_question.id
          AND (
            v_map->(b.source_question_id::text) = b.predicate->'value'
            OR (
              jsonb_typeof(v_map->(b.source_question_id::text)) = 'array'
              AND (v_map->(b.source_question_id::text))
                  @> jsonb_build_array(b.predicate->'value')
            )
          )
      ) INTO v_visible;
    ELSE
      v_visible := true;
    END IF;
    IF NOT v_visible AND v_is_answered THEN
      RAISE EXCEPTION 'Answer supplied for hidden question'
        USING ERRCODE = '23514';
    END IF;
    IF v_visible AND v_question.required AND NOT v_is_answered THEN
      RAISE EXCEPTION 'Required survey answer missing'
        USING ERRCODE = '23514';
    END IF;
    IF NOT v_visible OR NOT v_is_answered THEN
      CONTINUE;
    END IF;
    IF v_question.kind = 'text' THEN
      IF jsonb_typeof(v_value) <> 'string'
         OR length(v_value #>> '{}') > 4000
         OR (v_question.required
             AND length(btrim(v_value #>> '{}')) = 0) THEN
        RAISE EXCEPTION 'Invalid survey text answer' USING ERRCODE = '23514';
      END IF;
    ELSIF v_question.kind IN ('number','rating') THEN
      IF jsonb_typeof(v_value) <> 'number' THEN
        RAISE EXCEPTION 'Invalid survey numeric answer' USING ERRCODE = '23514';
      END IF;
      IF (
        v_question.configuration ? 'min'
        AND (v_value #>> '{}')::numeric <
            (v_question.configuration->>'min')::numeric
      ) OR (
        v_question.configuration ? 'max'
        AND (v_value #>> '{}')::numeric >
            (v_question.configuration->>'max')::numeric
      ) THEN
        RAISE EXCEPTION 'Survey numeric answer outside allowed range'
          USING ERRCODE = '23514';
      END IF;
    ELSIF v_question.kind = 'single_choice' THEN
      IF jsonb_typeof(v_value) <> 'string'
         OR NOT (
           (v_question.configuration->'options')
              @> jsonb_build_array(v_value)
         ) THEN
        RAISE EXCEPTION 'Unknown survey option' USING ERRCODE = '23514';
      END IF;
    ELSIF v_question.kind = 'multiple_choice' THEN
      IF jsonb_typeof(v_value) <> 'array' THEN
        RAISE EXCEPTION 'Survey answer must be a list' USING ERRCODE = '23514';
      END IF;
      IF jsonb_array_length(v_value) < 1
         OR jsonb_array_length(v_value) > 40
         OR NOT (v_question.configuration->'options' @> v_value)
         OR (
           SELECT count(DISTINCT x.item)
           FROM jsonb_array_elements(v_value) x(item)
         ) <> jsonb_array_length(v_value) THEN
        RAISE EXCEPTION 'Invalid survey multiple-choice answer'
          USING ERRCODE = '23514';
      END IF;
    ELSIF v_question.kind = 'boolean' THEN
      IF jsonb_typeof(v_value) <> 'boolean' THEN
        RAISE EXCEPTION 'Survey boolean answer invalid' USING ERRCODE = '23514';
      END IF;
    END IF;
  END LOOP;

  INSERT INTO public.survey_responses (
    id, campaign_id, person_id, receipt_key, submitted_at
  ) VALUES (
    p_response, p_campaign,
    CASE WHEN v_campaign.mode = 'identified'
      THEN becomuna_auth.actor() ELSE NULL END,
    p_receipt, now()
  );
  FOR v_question IN
    SELECT q.* FROM public.survey_questions q
    WHERE q.version_id = v_campaign.version_id
    ORDER BY q.position, q.id
  LOOP
    IF v_map ? v_question.id::text THEN
      INSERT INTO public.survey_answers (id, response_id, question_id, value)
      VALUES (
        gen_random_uuid(), p_response, v_question.id,
        v_map->(v_question.id::text)
      );
    END IF;
  END LOOP;
  IF v_campaign.mode = 'confidential' THEN
    INSERT INTO public.survey_confidential_links (
      id, response_id, person_id, consent_id
    ) VALUES (
      gen_random_uuid(), p_response, becomuna_auth.actor(),
      p_confidential_consent
    );
  END IF;
  UPDATE public.survey_invitations i
  SET redeemed_at = CASE WHEN v_campaign.mode = 'anonymous'
      THEN date_trunc('day', now()) ELSE now() END
  WHERE i.id = p_invitation;
  RETURN QUERY SELECT p_response, 'submitted'::text, p_receipt;
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.submit_invited_survey_response(uuid, uuid, uuid, uuid, jsonb, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_invited_survey_response(uuid, uuid, uuid, uuid, jsonb, uuid) TO becomuna_app;


-- The respondent can inspect only a form they were invited to answer.
-- This projection contains published question definitions and branch predicates,
-- never another person's response, escrow, invite token digest, or raw notes.
CREATE OR REPLACE FUNCTION becomuna_auth.my_survey_invitation_form(
  p_invitation uuid
) RETURNS TABLE (
  invitation_id uuid,
  campaign_id uuid,
  version_id uuid,
  mode text,
  state text,
  questions jsonb,
  branches jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_invitation public.survey_invitations%ROWTYPE;
  v_campaign public.survey_campaigns%ROWTYPE;
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'Authenticated recipient required' USING ERRCODE = '42501';
  END IF;
  SELECT i.* INTO v_invitation FROM public.survey_invitations i
  WHERE i.id = p_invitation
    AND i.recipient_id = becomuna_auth.actor();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Survey invitation unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT c.* INTO v_campaign FROM public.survey_campaigns c
  WHERE c.id = v_invitation.campaign_id;
  IF NOT FOUND OR v_campaign.state <> 'open'
     OR v_campaign.starts_at > now()
     OR (v_campaign.ends_at IS NOT NULL AND v_campaign.ends_at <= now())
     OR v_invitation.expires_at <= now() THEN
    RAISE EXCEPTION 'Survey invitation inactive' USING ERRCODE = '23514';
  END IF;
  RETURN QUERY
    SELECT v_invitation.id, v_campaign.id, v_campaign.version_id,
           v_campaign.mode,
           CASE WHEN v_invitation.redeemed_at IS NULL
                THEN 'issued'::text ELSE 'redeemed'::text END,
           coalesce((
             SELECT jsonb_agg(
               jsonb_build_object(
                 'id',q.id,'key',q.key,'position',q.position,
                 'prompt',q.prompt,'kind',q.kind,'required',q.required,
                 'configuration',q.configuration
               ) ORDER BY q.position, q.id
             )
             FROM public.survey_questions q
             WHERE q.version_id = v_campaign.version_id
           ), '[]'::jsonb),
           coalesce((
             SELECT jsonb_agg(
               jsonb_build_object(
                 'id',b.id,
                 'sourceId',b.source_question_id,
                 'targetId',b.target_question_id,
                 'predicate',b.predicate
               ) ORDER BY s.position, t.position, b.id
             )
             FROM public.survey_branch_rules b
             JOIN public.survey_questions s ON s.id=b.source_question_id
             JOIN public.survey_questions t ON t.id=b.target_question_id
             WHERE b.version_id = v_campaign.version_id
           ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION becomuna_auth.my_survey_invitation_form(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_survey_invitation_form(uuid) TO becomuna_app;
