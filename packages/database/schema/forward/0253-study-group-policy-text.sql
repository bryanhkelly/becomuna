-- 0253-study-group-policy-text. Release the API first: it works without this.
-- A guardian reads the policy they agree to. 0242 stored only its name.
--
-- A policy's text is written once, with the policy, and never changes. A
-- decision already names its policy, so it names one exact text. The commands
-- here are additions: the API moves to them, and a later migration then
-- withdraws the two that work from a name alone,
-- publish_study_group_participation_policy and
-- record_study_group_guardian_consent.
CREATE TABLE public.study_group_policy_texts (
  consent_scope_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  policy_text text NOT NULL,
  text_digest text NOT NULL,
  published_by uuid NOT NULL,
  CONSTRAINT study_group_policy_texts_pkey PRIMARY KEY (consent_scope_id),
  CONSTRAINT study_group_policy_texts_consent_scope_id_fkey FOREIGN KEY (consent_scope_id) REFERENCES public.consent_scopes(id),
  CONSTRAINT study_group_policy_texts_published_by_fkey FOREIGN KEY (published_by) REFERENCES public.persons(id),
  CONSTRAINT study_group_policy_texts_length CHECK (length(policy_text) BETWEEN 25 AND 10000),
  CONSTRAINT study_group_policy_texts_digest CHECK (text_digest = encode(sha256(convert_to(policy_text, 'UTF8')), 'hex'))
);
COMMENT ON TABLE public.study_group_policy_texts IS 'Exact text of a study group participation policy';
CREATE INDEX ix_study_group_policy_texts_published_by ON public.study_group_policy_texts (published_by);
REVOKE ALL ON public.study_group_policy_texts FROM PUBLIC, becomuna_app;
CREATE TRIGGER study_group_policy_texts_immutable BEFORE UPDATE OR DELETE ON public.study_group_policy_texts
  FOR EACH ROW EXECUTE FUNCTION public.preserve_issued_evidence();

-- An organization manager publishes a policy together with its text.
CREATE FUNCTION becomuna_auth.publish_study_group_policy(
  p_session uuid, p_digest text, p_class uuid, p_policy uuid, p_title text, p_text text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  wanted text := btrim(replace(p_text, E'\r\n', E'\n'), E' \t\n\r');
  known boolean; kept text;
BEGIN
  -- The same lock 0242 takes, so the policy and its text are one step.
  PERFORM pg_advisory_xact_lock(hashtextextended('study-group-policy:' || p_class::text, 0));
  known := EXISTS (SELECT 1 FROM consent_scopes WHERE id = p_policy);
  PERFORM becomuna_auth.publish_study_group_participation_policy(p_session, p_digest, p_class, p_policy, p_title);
  IF wanted IS NULL OR length(wanted) NOT BETWEEN 25 AND 10000 THEN
    RAISE EXCEPTION 'participation policy is not valid' USING ERRCODE='check_violation';
  END IF;
  IF known THEN
    -- A repeat gets its first answer. Text is never added to a policy that
    -- was published without it: guardians may have agreed to its name.
    SELECT policy_text INTO kept FROM study_group_policy_texts WHERE consent_scope_id = p_policy;
    IF kept IS DISTINCT FROM wanted THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN p_policy;
  END IF;
  INSERT INTO study_group_policy_texts(consent_scope_id, policy_text, text_digest, published_by)
  VALUES (p_policy, wanted, encode(sha256(convert_to(wanted, 'UTF8')), 'hex'), actor_id);
  -- A group whose policy has no text could never be agreed to, so it takes
  -- this one, unless a guardian's permission already rests on the old one.
  -- Locked first: a decision being recorded holds the group until it is kept.
  PERFORM 1 FROM study_groups WHERE class_id = p_class AND state = 'active' ORDER BY id FOR UPDATE;
  UPDATE study_groups g SET guardian_consent_scope_id = p_policy
   WHERE g.class_id = p_class AND g.state = 'active' AND g.guardian_consent_scope_id <> p_policy
     AND NOT EXISTS (SELECT 1 FROM study_group_policy_texts t WHERE t.consent_scope_id = g.guardian_consent_scope_id)
     AND NOT EXISTS (SELECT 1 FROM consents c WHERE c.consent_scope_id = g.guardian_consent_scope_id
       AND c.is_current AND c.decision = 'granted');
  RETURN p_policy;
END $$;

-- What an organization manager published for a class, newest first.
CREATE FUNCTION becomuna_auth.list_study_group_policies(p_session uuid, p_digest text, p_class uuid)
RETURNS TABLE(policy_id uuid, title text, policy_text text, text_digest text, published_at timestamptz, active_groups integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE operation uuid; controller uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT o.id, o.operator_id INTO operation, controller
    FROM classes c JOIN deployments d ON d.id = c.deployment_id JOIN operations o ON o.id = d.operation_id
   WHERE c.id = p_class;
  IF controller IS NULL
     OR NOT becomuna_auth.actor_has_organization_permission(controller, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_workspace_operation(operation);
  RETURN QUERY SELECT cs.id, cs.policy_version, t.policy_text, t.text_digest, cs.created_at,
      (SELECT count(*)::integer FROM study_groups g WHERE g.guardian_consent_scope_id = cs.id AND g.state = 'active')
    FROM consent_scopes cs JOIN entity_refs er ON er.id = cs.scope_id AND er.class_id = p_class
    LEFT JOIN study_group_policy_texts t ON t.consent_scope_id = cs.id
   WHERE cs.controller_id = controller AND cs.purpose = 'study_group_participation'
   ORDER BY cs.created_at DESC, cs.id DESC;
END $$;

-- The guardian's existing queue, with the text each decision is about. Who may
-- see a row is decided by that queue alone.
CREATE FUNCTION becomuna_auth.list_study_group_guardian_policies(
  p_session uuid, p_digest text, p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL
) RETURNS TABLE(member_id uuid, group_id uuid, enrollment_id uuid, dependent_id uuid, group_title text,
  policy_version text, consent_id uuid, decision text, participation_allowed boolean,
  policy_text text, text_digest text, published_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT q.member_id, q.group_id, q.enrollment_id, q.dependent_id, q.group_title, q.policy_version,
         q.consent_id, q.decision, q.participation_allowed, t.policy_text, t.text_digest, cs.created_at
    FROM becomuna_auth.list_study_group_guardian_consents(p_session, p_digest, p_class, p_limit, p_after) q
    JOIN public.study_groups g ON g.id = q.group_id
    JOIN public.consent_scopes cs ON cs.id = g.guardian_consent_scope_id
    LEFT JOIN public.study_group_policy_texts t ON t.consent_scope_id = cs.id
   ORDER BY q.member_id
$$;

-- A guardian agrees to the text they were shown, by its digest. Withdrawing
-- never depends on the text.
CREATE FUNCTION becomuna_auth.decide_study_group_participation(
  p_session uuid, p_digest text, p_class uuid, p_group uuid, p_enrollment uuid,
  p_consent uuid, p_expected_head uuid, p_text_digest text, p_decision text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE policy uuid; version text; shown text;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  -- Held until the decision is kept, so the policy cannot change meanwhile.
  SELECT guardian_consent_scope_id INTO policy FROM study_groups
   WHERE id = p_group AND class_id = p_class FOR SHARE;
  SELECT cs.policy_version, t.text_digest INTO version, shown
    FROM consent_scopes cs LEFT JOIN study_group_policy_texts t ON t.consent_scope_id = cs.id
   WHERE cs.id = policy;
  -- Checks who is asking first, so the answer below reaches guardians only.
  PERFORM becomuna_auth.record_study_group_guardian_consent(
    p_session, p_digest, p_class, p_group, p_enrollment, p_consent, p_expected_head, version, p_decision);
  IF p_decision = 'granted' AND shown IS NULL THEN
    RAISE EXCEPTION 'participation policy has no text' USING ERRCODE='check_violation';
  END IF;
  IF p_decision = 'granted' AND p_text_digest IS DISTINCT FROM shown THEN
    RAISE EXCEPTION 'participation policy changed' USING ERRCODE='serialization_failure';
  END IF;
  RETURN p_consent;
END $$;

-- Every decision made for a child in this class, with the text it was about.
CREATE FUNCTION becomuna_auth.list_study_group_consent_history(
  p_session uuid, p_digest text, p_class uuid, p_dependent uuid
) RETURNS TABLE(consent_id uuid, policy_version text, policy_text text, text_digest text,
  decision text, recorded_at timestamptz, is_current boolean, decided_by_me boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); operation uuid;
BEGIN
  SELECT d.operation_id INTO operation FROM classes c JOIN deployments d ON d.id = c.deployment_id WHERE c.id = p_class;
  IF operation IS NULL
     OR NOT EXISTS (SELECT 1 FROM class_enrollments ce WHERE ce.class_id = p_class AND ce.person_id = p_dependent)
     OR NOT EXISTS (SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id = v_actor AND ga.dependent_id = p_dependent
       AND ga.scope @> '{"instruction":true}'::jsonb AND ga.valid_from <= now()
       AND (ga.valid_to IS NULL OR ga.valid_to > now()) AND ga.revoked_at IS NULL) THEN
    RAISE EXCEPTION 'guardian authority unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_workspace_operation(operation);
  RETURN QUERY SELECT c.id, cs.policy_version, t.policy_text, t.text_digest, c.decision, c.recorded_at, c.is_current,
      c.actor_id = v_actor
    FROM consents c JOIN consent_scopes cs ON cs.id = c.consent_scope_id
    JOIN entity_refs er ON er.id = cs.scope_id AND er.class_id = p_class
    LEFT JOIN study_group_policy_texts t ON t.consent_scope_id = cs.id
   WHERE c.subject_id = p_dependent AND cs.purpose = 'study_group_participation'
   ORDER BY c.recorded_at DESC, c.is_current DESC, c.id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.publish_study_group_policy(uuid,text,uuid,uuid,text,text),
  becomuna_auth.list_study_group_policies(uuid,text,uuid),
  becomuna_auth.list_study_group_guardian_policies(uuid,text,uuid,integer,uuid),
  becomuna_auth.decide_study_group_participation(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text),
  becomuna_auth.list_study_group_consent_history(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_study_group_policy(uuid,text,uuid,uuid,text,text),
  becomuna_auth.list_study_group_policies(uuid,text,uuid),
  becomuna_auth.list_study_group_guardian_policies(uuid,text,uuid,integer,uuid),
  becomuna_auth.decide_study_group_participation(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text),
  becomuna_auth.list_study_group_consent_history(uuid,text,uuid,uuid) TO becomuna_app;
