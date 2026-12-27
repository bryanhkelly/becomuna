-- Safety alerts: a learner tells the safeguarding team something privately and
-- they can write back. Each organization turns it on after a qualified review;
-- until then nothing changes for learners. A team member who is that child's
-- guardian, or whom the report is about, never receives, finds or opens it.

CREATE TABLE public.safety_alert_reviews (
  id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  organization_id uuid NOT NULL,
  enabled boolean NOT NULL,
  reviewer_name text,
  reviewer_role text,
  reviewed_on date,
  recorded_by uuid NOT NULL,
  recorded_at timestamptz NOT NULL,
  CONSTRAINT safety_alert_reviews_pkey PRIMARY KEY (id),
  CONSTRAINT safety_alert_reviews_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id),
  CONSTRAINT safety_alert_reviews_recorded_by_fkey FOREIGN KEY (recorded_by) REFERENCES public.persons(id),
  CONSTRAINT safety_alert_reviews_review CHECK (NOT enabled OR (reviewer_name IS NOT NULL AND reviewer_role IS NOT NULL AND reviewed_on IS NOT NULL))
);
CREATE INDEX safety_alert_reviews_current ON public.safety_alert_reviews (organization_id, recorded_at);
REVOKE ALL ON public.safety_alert_reviews FROM PUBLIC, becomuna_app;

CREATE TABLE public.safety_alerts (
  id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  report_id uuid NOT NULL,
  about_id uuid,
  CONSTRAINT safety_alerts_pkey PRIMARY KEY (id),
  CONSTRAINT safety_alerts_report_id_key UNIQUE (report_id),
  CONSTRAINT safety_alerts_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.safeguarding_reports(id) DEFERRABLE,
  CONSTRAINT safety_alerts_about_id_fkey FOREIGN KEY (about_id) REFERENCES public.persons(id)
);
REVOKE ALL ON public.safety_alerts FROM PUBLIC, becomuna_app;

CREATE TABLE public.safety_alert_messages (
  id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  report_id uuid NOT NULL,
  sender_id uuid NOT NULL,
  body text NOT NULL,
  sent_at timestamptz NOT NULL,
  CONSTRAINT safety_alert_messages_pkey PRIMARY KEY (id),
  CONSTRAINT safety_alert_messages_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.safeguarding_reports(id),
  CONSTRAINT safety_alert_messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES public.persons(id),
  CONSTRAINT safety_alert_messages_body CHECK (body = btrim(body) AND char_length(body) BETWEEN 1 AND 4000)
);
CREATE INDEX safety_alert_messages_order ON public.safety_alert_messages (report_id, sent_at);
REVOKE ALL ON public.safety_alert_messages FROM PUBLIC, becomuna_app;

-- Left out of a report: the person it concerns, whoever it is about, and
-- anyone who is or was a guardian of the person it concerns.
CREATE FUNCTION becomuna_auth.safeguarding_left_out(p_person uuid, p_subject uuid, p_about uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT p_person = p_subject OR p_person IS NOT DISTINCT FROM p_about
    OR EXISTS (SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id = p_person AND ga.dependent_id = p_subject)
$$;

CREATE FUNCTION becomuna_auth.safeguarding_report_left_out(p_person uuid, p_report uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT coalesce(becomuna_auth.safeguarding_left_out(p_person, (r.report->>'subjectId')::uuid, alert.about_id), false)
  FROM safeguarding_reports r LEFT JOIN safety_alerts alert ON alert.report_id = r.id
  WHERE r.id = p_report
$$;

-- People who receive an operation's safeguarding reports and can sign in.
CREATE FUNCTION becomuna_auth.safeguarding_team(p_operation uuid)
RETURNS TABLE(person_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT DISTINCT pe.id
  FROM entity_refs ref
  JOIN operations o ON o.id = ref.operation_id AND o.status = 'active'
  JOIN permissions perm ON perm.code = 'write_safeguarding'
  JOIN role_permissions rp ON rp.permission_id = perm.id
  JOIN role_assignments ra ON ra.role_id = rp.role_id
    AND ra.revoked_at IS NULL AND ra.valid_from <= now() AND (ra.valid_to IS NULL OR ra.valid_to > now())
  JOIN persons pe ON pe.id = ra.person_id AND pe.status = 'active'
  WHERE ref.kind = 'operation' AND ref.operation_id = p_operation
    AND becomuna_auth.scope_covers(ra.scope_id, ref.id)
    AND EXISTS (SELECT 1 FROM account_person_grants g JOIN accounts a ON a.id = g.account_id
      WHERE g.person_id = pe.id AND g.grant_kind = 'self' AND g.revoked_at IS NULL
        AND g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now()) AND a.status = 'active')
$$;

-- As before, two people who may open the report, one of them independent of
-- it. Those left out no longer count.
CREATE FUNCTION becomuna_auth.require_safeguarding_coverage(p_operation uuid, p_reporter uuid, p_subject uuid, p_about uuid)
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_count integer; v_independent integer;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE team.person_id <> p_reporter) INTO v_count, v_independent
  FROM becomuna_auth.safeguarding_team(p_operation) team
  WHERE NOT becomuna_auth.safeguarding_left_out(team.person_id, p_subject, p_about);
  IF v_count < 2 OR v_independent < 1 OR NOT EXISTS (
    SELECT 1 FROM operation_capabilities cap WHERE cap.operation_id = p_operation
      AND cap.capability_code = 'safeguarding_intake' AND cap.enabled) THEN
    RAISE EXCEPTION 'safeguarding intake unavailable' USING ERRCODE='check_violation';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.require_safeguarding_intake_coverage(p_operation uuid, p_reporter uuid, p_subject uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_safeguarding_coverage(p_operation, p_reporter, p_subject, NULL);
END $$;

-- ---------------------------------------------------------------------------
-- Existing readers leave the same people out
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.safeguarding_intake_queue(p_session uuid, p_digest text, p_operation uuid, p_limit integer, p_after uuid)
 RETURNS TABLE(report_id uuid, received_at timestamp with time zone, report jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM becomuna_auth.require_safeguarding_triage(p_session,p_digest,p_operation);
  RETURN QUERY SELECT r.id,r.received_at,r.report
    FROM safeguarding_reports r
    WHERE r.operation_id=p_operation AND r.case_id IS NULL AND r.mode='identified'
      AND NOT becomuna_auth.safeguarding_report_left_out(becomuna_auth.actor(),r.id)
      AND (p_after IS NULL OR r.id>p_after)
    ORDER BY r.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.triage_safeguarding_observation(p_session uuid, p_digest text, p_operation uuid, p_report uuid, p_case uuid, p_access uuid, p_event uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE v_actor uuid; v_report safeguarding_reports%ROWTYPE; v_subject uuid;
BEGIN
  v_actor := becomuna_auth.require_safeguarding_triage(p_session,p_digest,p_operation);
  SELECT * INTO v_report FROM safeguarding_reports
    WHERE id=p_report AND operation_id=p_operation AND mode='identified' FOR UPDATE;
  IF becomuna_auth.safeguarding_report_left_out(v_actor,v_report.id) THEN
    RAISE EXCEPTION 'report unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF v_report.id IS NULL OR length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 4000 THEN
    RAISE EXCEPTION 'report unavailable' USING ERRCODE='check_violation';
  END IF;
  IF v_report.case_id IS NOT NULL THEN
    IF v_report.case_id=p_case AND EXISTS(
      SELECT 1 FROM safeguarding_events e
      JOIN safeguarding_case_access a ON a.case_id=e.case_id
      JOIN safeguarding_cases c ON c.id=e.case_id
      WHERE e.id=p_event AND e.case_id=p_case AND e.actor_id=v_actor
        AND c.case_owner_id=v_actor
        AND e.kind='triage' AND e.details=jsonb_build_object('reportId',p_report,'reason',btrim(p_reason))
        AND a.id=p_access AND a.person_id=v_actor AND a.purpose='case_owner'
        AND a.revoked_at IS NULL AND a.valid_from<=now()
        AND (a.valid_to IS NULL OR a.valid_to>now())
    ) THEN RETURN p_case; END IF;
    RAISE EXCEPTION 'report already triaged' USING ERRCODE='unique_violation';
  END IF;
  v_subject := (v_report.report->>'subjectId')::uuid;
  -- The original accepted intake is the authorization evidence for the
  -- subject relationship at receipt. A later withdrawal must not prevent
  -- investigation of that already-recorded concern.
  INSERT INTO safeguarding_cases(id,operation_id,subject_id,case_owner_id,state,details)
  VALUES(p_case,p_operation,v_subject,v_actor,'triaged',
    jsonb_build_object('intakeReportId',p_report,'category',v_report.report->>'category'));
  INSERT INTO safeguarding_case_access(id,case_id,person_id,granted_by,purpose,valid_from)
  VALUES(p_access,p_case,v_actor,v_actor,'case_owner',now());
  INSERT INTO safeguarding_events(id,case_id,actor_id,kind,occurred_at,details)
  VALUES(p_event,p_case,v_actor,'triage',clock_timestamp(),
    jsonb_build_object('reportId',p_report,'reason',btrim(p_reason)));
  UPDATE safeguarding_reports SET case_id=p_case WHERE id=p_report;
  RETURN p_case;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.safeguarding_case_intake(p_session uuid, p_digest text, p_operation uuid, p_case uuid, p_limit integer, p_after uuid)
 RETURNS TABLE(report_id uuid, received_at timestamp with time zone, report jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE v_actor uuid;
BEGIN
  v_actor:=becomuna_auth.require_safeguarding_triage(p_session,p_digest,p_operation);
  IF NOT EXISTS(
    SELECT 1 FROM safeguarding_cases c JOIN safeguarding_case_access a ON a.case_id=c.id
    WHERE c.id=p_case AND c.operation_id=p_operation AND a.person_id=v_actor
      AND a.purpose IN ('case_owner','investigator','reviewer')
      AND a.revoked_at IS NULL AND a.valid_from<=now()
      AND (a.valid_to IS NULL OR a.valid_to>now())
  ) THEN RAISE EXCEPTION 'case access unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  RETURN QUERY SELECT r.id,r.received_at,r.report FROM safeguarding_reports r
    WHERE r.case_id=p_case AND r.operation_id=p_operation
      AND NOT becomuna_auth.safeguarding_report_left_out(v_actor,r.id)
      AND (p_after IS NULL OR r.id>p_after)
    ORDER BY r.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

-- ---------------------------------------------------------------------------
-- Turning it on
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.safety_alerts_enabled(p_organization uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT coalesce((SELECT r.enabled FROM safety_alert_reviews r WHERE r.organization_id = p_organization
    ORDER BY r.recorded_at DESC, r.id DESC LIMIT 1), false)
$$;

CREATE FUNCTION becomuna_auth.safety_alerts_ready(p_organization uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM operations o
    JOIN operation_capabilities cap ON cap.operation_id = o.id AND cap.capability_code = 'safeguarding_intake' AND cap.enabled
    WHERE o.operator_id = p_organization AND o.status = 'active'
      AND (SELECT count(*) FROM becomuna_auth.safeguarding_team(o.id)) >= 2)
$$;

CREATE FUNCTION becomuna_auth.read_safety_alert_setting(p_session uuid, p_digest text, p_organization uuid)
RETURNS TABLE(enabled boolean, ready boolean, reviewer_name text, reviewer_role text, reviewed_on date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  RETURN QUERY SELECT coalesce(r.enabled, false), becomuna_auth.safety_alerts_ready(p_organization),
    r.reviewer_name, r.reviewer_role, r.reviewed_on
  FROM (SELECT 1) one LEFT JOIN LATERAL (SELECT * FROM safety_alert_reviews review
    WHERE review.organization_id = p_organization ORDER BY review.recorded_at DESC, review.id DESC LIMIT 1) r ON true;
END $$;

CREATE FUNCTION becomuna_auth.set_safety_alerts(
  p_session uuid, p_digest text, p_organization uuid, p_review uuid, p_enabled boolean,
  p_reviewer_name text, p_reviewer_role text, p_reviewed_on date
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_name text := nullif(btrim(p_reviewer_name), ''); v_role text := nullif(btrim(p_reviewer_role), '');
BEGIN
  PERFORM becomuna_auth.require_manager(p_organization);
  IF EXISTS (SELECT 1 FROM safety_alert_reviews WHERE id = p_review) THEN
    IF EXISTS (SELECT 1 FROM safety_alert_reviews WHERE id = p_review AND organization_id = p_organization
      AND recorded_by = v_actor AND enabled = p_enabled AND reviewer_name IS NOT DISTINCT FROM v_name
      AND reviewer_role IS NOT DISTINCT FROM v_role AND reviewed_on IS NOT DISTINCT FROM p_reviewed_on) THEN
      RETURN p_review;
    END IF;
    RAISE EXCEPTION 'review replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  IF p_enabled IS NULL OR char_length(coalesce(v_name, '')) > 200 OR char_length(coalesce(v_role, '')) > 200
    OR (p_enabled AND (v_name IS NULL OR v_role IS NULL OR p_reviewed_on IS NULL OR p_reviewed_on > current_date
      OR NOT becomuna_auth.safety_alerts_ready(p_organization))) THEN
    RAISE EXCEPTION 'safety alerts need a review and a safeguarding team' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO safety_alert_reviews(id, organization_id, enabled, reviewer_name, reviewer_role, reviewed_on, recorded_by, recorded_at)
  VALUES (p_review, p_organization, p_enabled, v_name, v_role, p_reviewed_on, v_actor, clock_timestamp());
  RETURN p_review;
END $$;

-- ---------------------------------------------------------------------------
-- The learner's side
-- ---------------------------------------------------------------------------

-- Where the learner can send an alert now.
CREATE FUNCTION becomuna_auth.safety_alert_places(p_session uuid, p_digest text)
RETURNS TABLE(operation_id uuid, organization_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_selected text := nullif(current_setting('becomuna.workspace_organization_id', true), '');
BEGIN
  RETURN QUERY SELECT DISTINCT o.id, org.name
  FROM enrollments e JOIN deployments d ON d.id = e.deployment_id
  JOIN operations o ON o.id = d.operation_id AND o.status = 'active'
  JOIN organizations org ON org.id = o.operator_id AND org.status = 'active'
  WHERE e.person_id = v_actor AND e.state = 'active' AND e.starts_at <= now() AND (e.ends_at IS NULL OR e.ends_at > now())
    AND (v_selected IS NULL OR v_selected = org.id::text)
    AND becomuna_auth.safety_alerts_enabled(org.id)
    AND EXISTS (SELECT 1 FROM operation_capabilities cap WHERE cap.operation_id = o.id
      AND cap.capability_code = 'safeguarding_intake' AND cap.enabled)
    AND (SELECT count(*) FROM becomuna_auth.safeguarding_team(o.id) team
      WHERE NOT becomuna_auth.safeguarding_left_out(team.person_id, v_actor, NULL)) >= 2
  ORDER BY org.name, o.id;
END $$;

-- Staff the alert can be about: those the learner works with and the team.
-- Someone already left out is listed without being marked as a reader.
CREATE FUNCTION becomuna_auth.safety_alert_people(p_session uuid, p_digest text, p_operation uuid)
RETURNS TABLE(person_id uuid, display_name text, reads_alerts boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); v_organization uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.safety_alert_places(p_session, p_digest) place WHERE place.operation_id = p_operation) THEN
    RAISE EXCEPTION 'safety alerts unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT operator_id INTO v_organization FROM operations WHERE id = p_operation;
  RETURN QUERY SELECT listed.id, becomuna_auth.private_message_name(v_organization, listed.id),
    EXISTS (SELECT 1 FROM becomuna_auth.safeguarding_team(p_operation) team WHERE team.person_id = listed.id)
      AND NOT becomuna_auth.safeguarding_left_out(listed.id, v_actor, NULL)
  FROM (
    SELECT team.person_id AS id FROM becomuna_auth.safeguarding_team(p_operation) team
    UNION
    SELECT reach.staff_id FROM becomuna_auth.private_message_reach(v_organization, NULL, v_actor) reach
  ) listed WHERE listed.id <> v_actor
  ORDER BY 2, 1;
END $$;

CREATE FUNCTION becomuna_auth.send_safety_alert(
  p_session uuid, p_digest text, p_report uuid, p_operation uuid, p_about uuid, p_body text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); v_prior safeguarding_reports%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_report::text, 0));
  SELECT * INTO v_prior FROM safeguarding_reports WHERE id = p_report;
  IF FOUND THEN
    IF v_prior.reporter_id = v_actor AND v_prior.operation_id = p_operation AND v_prior.report->>'observation' = btrim(p_body)
      AND EXISTS (SELECT 1 FROM safety_alerts WHERE report_id = p_report AND about_id IS NOT DISTINCT FROM p_about) THEN
      RETURN p_report;
    END IF;
    RAISE EXCEPTION 'report replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  IF char_length(btrim(coalesce(p_body, ''))) NOT BETWEEN 1 AND 4000 THEN
    RAISE EXCEPTION 'invalid safety alert' USING ERRCODE='check_violation';
  END IF;
  -- Refuses anywhere it is not on, and a person the learner was not offered.
  IF p_about IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM becomuna_auth.safety_alert_people(p_session, p_digest, p_operation) person WHERE person.person_id = p_about)
    OR NOT EXISTS (SELECT 1 FROM becomuna_auth.safety_alert_places(p_session, p_digest) place WHERE place.operation_id = p_operation) THEN
    RAISE EXCEPTION 'safety alerts unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_safeguarding_coverage(p_operation, v_actor, v_actor, p_about);
  -- First, so the report's own notice knows this is an alert.
  SET CONSTRAINTS public.safety_alerts_report_id_fkey DEFERRED;
  INSERT INTO safety_alerts(id, report_id, about_id) VALUES (gen_random_uuid(), p_report, p_about);
  PERFORM becomuna_auth.submit_safeguarding_observation(p_session, p_digest, p_report, p_operation, v_actor,
    'self', NULL, NULL, now(), 'other', 'disclosed', p_body, 'Not asked in a safety alert.');
  SET CONSTRAINTS public.safety_alerts_report_id_fkey IMMEDIATE;
  PERFORM becomuna_auth.notify_safety_alert_team(p_report);
  RETURN p_report;
END $$;

-- ---------------------------------------------------------------------------
-- The conversation on the alert
-- ---------------------------------------------------------------------------

-- Before a case is opened the team may open the alert; afterwards, only the
-- people working on that case. The person left out never may.
CREATE FUNCTION becomuna_auth.safety_alert_opens(p_report uuid, p_person uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM safeguarding_reports r JOIN safety_alerts alert ON alert.report_id = r.id
    JOIN becomuna_auth.safeguarding_team(r.operation_id) team ON team.person_id = p_person
    WHERE r.id = p_report AND NOT becomuna_auth.safeguarding_report_left_out(p_person, r.id)
      AND (r.case_id IS NULL OR EXISTS (SELECT 1 FROM safeguarding_case_access a
        WHERE a.case_id = r.case_id AND a.person_id = p_person AND a.purpose IN ('case_owner', 'investigator', 'reviewer')
          AND a.revoked_at IS NULL AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now()))))
$$;

-- No name and no detail, whoever sees the notification.
CREATE FUNCTION becomuna_auth.notify_safety_alert_team(p_report uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=public, pg_temp AS $$
  INSERT INTO notifications(id, person_id, kind, payload, state)
  SELECT gen_random_uuid(), team.person_id, 'safety',
    jsonb_build_object('source', 'safety_alert', 'operationId', r.operation_id, 'reportId', r.id), 'unread'
  FROM safeguarding_reports r CROSS JOIN LATERAL becomuna_auth.safeguarding_team(r.operation_id) team
  WHERE r.id = p_report AND becomuna_auth.safety_alert_opens(r.id, team.person_id)
$$;

CREATE FUNCTION becomuna_auth.require_safety_alert(p_session uuid, p_digest text, p_report uuid)
RETURNS TABLE(actor_id uuid, as_learner boolean, operation_id uuid, learner_id uuid, can_post boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); v safeguarding_reports%ROWTYPE;
BEGIN
  SELECT r.* INTO v FROM safeguarding_reports r JOIN safety_alerts alert ON alert.report_id = r.id WHERE r.id = p_report;
  IF v.id IS NULL OR v.reporter_id <> v_actor THEN
    IF v.id IS NULL OR NOT becomuna_auth.safety_alert_opens(p_report, v_actor) THEN
      RAISE EXCEPTION 'safety alert unavailable' USING ERRCODE='insufficient_privilege';
    END IF;
    PERFORM becomuna_auth.require_workspace_operation(v.operation_id);
  END IF;
  RETURN QUERY SELECT v_actor, v.reporter_id = v_actor, v.operation_id, v.reporter_id,
    EXISTS (SELECT 1 FROM enrollments e JOIN deployments d ON d.id = e.deployment_id
      WHERE e.person_id = v.reporter_id AND d.operation_id = v.operation_id AND e.state = 'active'
        AND e.starts_at <= now() AND (e.ends_at IS NULL OR e.ends_at > now()))
    AND NOT EXISTS (SELECT 1 FROM safeguarding_cases c WHERE c.id = v.case_id AND c.state = 'closed');
END $$;

CREATE FUNCTION becomuna_auth.list_safety_alert_messages(p_session uuid, p_digest text, p_report uuid)
RETURNS TABLE(message_id uuid, author_name text, is_own boolean, body text, sent_at timestamptz, can_post boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v record; v_organization uuid;
BEGIN
  SELECT * INTO v FROM becomuna_auth.require_safety_alert(p_session, p_digest, p_report);
  SELECT operator_id INTO v_organization FROM operations WHERE id = v.operation_id;
  RETURN QUERY SELECT said.id, becomuna_auth.private_message_name(v_organization, said.sender), said.sender = v.actor_id,
    said.text, said.at, v.can_post
  FROM (
    SELECT r.id, r.reporter_id AS sender, r.report->>'observation' AS text, r.received_at AS at
    FROM safeguarding_reports r WHERE r.id = p_report
    UNION ALL
    SELECT m.id, m.sender_id, m.body, m.sent_at FROM safety_alert_messages m WHERE m.report_id = p_report
  ) said ORDER BY said.at, said.id;
END $$;

CREATE FUNCTION becomuna_auth.reply_safety_alert(p_session uuid, p_digest text, p_report uuid, p_message uuid, p_body text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v record; v_prior safety_alert_messages%ROWTYPE;
BEGIN
  SELECT * INTO v FROM becomuna_auth.require_safety_alert(p_session, p_digest, p_report);
  IF NOT v.can_post THEN RAISE EXCEPTION 'safety alert unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  IF char_length(btrim(coalesce(p_body, ''))) NOT BETWEEN 1 AND 4000 THEN
    RAISE EXCEPTION 'invalid safety alert' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_message::text, 0));
  SELECT * INTO v_prior FROM safety_alert_messages WHERE id = p_message;
  IF FOUND THEN
    IF v_prior.report_id = p_report AND v_prior.sender_id = v.actor_id AND v_prior.body = btrim(p_body) THEN RETURN p_message; END IF;
    RAISE EXCEPTION 'message replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  INSERT INTO safety_alert_messages(id, report_id, sender_id, body, sent_at)
  VALUES (p_message, p_report, v.actor_id, btrim(p_body), clock_timestamp());
  IF v.as_learner THEN
    PERFORM becomuna_auth.notify_safety_alert_team(p_report);
  ELSE
    INSERT INTO notifications(id, person_id, kind, payload, state)
    VALUES (gen_random_uuid(), v.learner_id, 'message',
      jsonb_build_object('source', 'safety_alert_reply', 'reportId', p_report), 'unread');
  END IF;
  RETURN p_message;
END $$;

-- The learner's own alerts, or with an operation the ones its team may open.
CREATE FUNCTION becomuna_auth.list_safety_alerts(p_session uuid, p_digest text, p_operation uuid, p_limit integer, p_after uuid)
RETURNS TABLE(report_id uuid, learner_name text, sent_at timestamptz, last_message_at timestamptz, case_state text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  IF p_operation IS NOT NULL THEN PERFORM becomuna_auth.require_workspace_operation(p_operation); END IF;
  RETURN QUERY SELECT r.id, becomuna_auth.private_message_name(o.operator_id, r.reporter_id), r.received_at,
    coalesce((SELECT max(m.sent_at) FROM safety_alert_messages m WHERE m.report_id = r.id), r.received_at),
    CASE WHEN p_operation IS NULL THEN NULL ELSE (SELECT c.state FROM safeguarding_cases c WHERE c.id = r.case_id) END
  FROM safety_alerts alert JOIN safeguarding_reports r ON r.id = alert.report_id JOIN operations o ON o.id = r.operation_id
  WHERE CASE WHEN p_operation IS NULL THEN r.reporter_id = v_actor
      ELSE r.operation_id = p_operation AND becomuna_auth.safety_alert_opens(r.id, v_actor) END
    AND (p_after IS NULL OR (r.received_at, r.id) <
      (SELECT prior.received_at, prior.id FROM safeguarding_reports prior WHERE prior.id = p_after))
  ORDER BY r.received_at DESC, r.id DESC LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

-- As 0206, with a learner's guardians left out here too: they cannot open the
-- report, so they are not told there is one.
CREATE OR REPLACE FUNCTION becomuna_auth.safeguarding_report_reviewers(
  p_operation uuid,p_reporter uuid,p_subject uuid
) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT DISTINCT pe.id
  FROM public.entity_refs ref
  JOIN public.role_assignments ra ON becomuna_auth.scope_covers(ra.scope_id,ref.id)
  JOIN public.role_permissions rp ON rp.role_id=ra.role_id
  JOIN public.permissions perm ON perm.id=rp.permission_id AND perm.code='write_safeguarding'
  JOIN public.persons pe ON pe.id=ra.person_id AND pe.status='active'
  WHERE ref.kind='operation' AND ref.operation_id=p_operation
    AND ra.revoked_at IS NULL AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
    AND pe.id IS DISTINCT FROM p_reporter AND pe.id IS DISTINCT FROM p_subject
    AND NOT coalesce(becomuna_auth.safeguarding_left_out(pe.id,p_subject,NULL),false)
    AND EXISTS(SELECT 1 FROM public.account_person_grants g JOIN public.accounts a ON a.id=g.account_id
      WHERE g.person_id=pe.id AND g.grant_kind='self' AND g.revoked_at IS NULL
        AND g.valid_from<=now() AND (g.valid_to IS NULL OR g.valid_to>now()) AND a.status='active')
$$;

-- As 0206, except that a safety alert sends its own notice.
CREATE OR REPLACE FUNCTION becomuna_auth.notify_safeguarding_report_received()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_recipient uuid;
BEGIN
  IF EXISTS(SELECT 1 FROM public.safety_alerts alert WHERE alert.report_id=NEW.id) THEN RETURN NEW; END IF;
  FOR v_recipient IN
    SELECT becomuna_auth.safeguarding_report_reviewers(
      NEW.operation_id,NEW.reporter_id,(NEW.report->>'subjectId')::uuid)
  LOOP
    INSERT INTO public.notifications(id,person_id,kind,payload,state)
    VALUES(md5('safeguarding-report:'||NEW.id::text||':'||v_recipient::text)::uuid,v_recipient,'safety',
      jsonb_build_object('source','safeguarding_report','reportId',NEW.id::text,
        'operationId',NEW.operation_id::text),'unread')
    ON CONFLICT (id) DO NOTHING;
  END LOOP;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'safeguarding report % was kept, but its notice failed: %',NEW.id,SQLSTATE;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- Notifications. Replies to the learner stay inside the app: an email or a
-- push message could reach a guardian.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.enqueue_notification_email()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $$
BEGIN
  -- Conference bookings keep their own 0012 email.
  IF NEW.payload->>'source' IN ('conference_booking','safety_alert_reply') OR NEW.state<>'unread'
     -- The one-hour reminder is in-app only (0120).
     OR (NEW.kind='reminder' AND NEW.payload->>'source'='calendar_reminder'
       AND NEW.payload->>'lead'='PT1H')
     OR becomuna_auth.notification_email_title(NEW.kind,NEW.payload) IS NULL
     OR NOT becomuna_auth.notification_email_wanted(NEW.person_id,NEW.kind,NEW.payload) THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.notification_deliveries(id,notification_id,channel,provider_ref,state,attempted_at)
  VALUES(md5('notification-email:'||NEW.id::text)::uuid,NEW.id,'email',NULL,
    CASE WHEN becomuna_auth.notification_email_destination(NEW.person_id) IS NULL
      THEN 'suppressed' ELSE 'queued' END,now())
  ON CONFLICT(id) DO NOTHING;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.enqueue_notification_push()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $$
BEGIN
  IF NEW.state<>'unread' OR NEW.payload->>'source'='safety_alert_reply'
     OR becomuna_auth.notification_email_title(NEW.kind,NEW.payload) IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.notification_push_subscriptions s
       WHERE s.person_id=NEW.person_id AND s.revoked_at IS NULL)
     OR NOT becomuna_auth.notification_push_wanted(NEW.person_id,NEW.kind,NEW.payload) THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.notification_deliveries(id,notification_id,channel,provider_ref,state,attempted_at)
  VALUES(md5('notification-push:'||NEW.id::text)::uuid,NEW.id,'push',NULL,'queued',now())
  ON CONFLICT(id) DO NOTHING;
  RETURN NEW;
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

REVOKE ALL ON FUNCTION becomuna_auth.safeguarding_left_out(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.safeguarding_report_left_out(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.safeguarding_team(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.require_safeguarding_coverage(uuid, uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.safety_alerts_enabled(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.safety_alerts_ready(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.safety_alert_opens(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.notify_safety_alert_team(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.require_safety_alert(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.read_safety_alert_setting(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_safety_alerts(uuid, text, uuid, uuid, boolean, text, text, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.safety_alert_places(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.safety_alert_people(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.send_safety_alert(uuid, text, uuid, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_safety_alert_messages(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.reply_safety_alert(uuid, text, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_safety_alerts(uuid, text, uuid, integer, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_safety_alert_setting(uuid, text, uuid),
  becomuna_auth.set_safety_alerts(uuid, text, uuid, uuid, boolean, text, text, date),
  becomuna_auth.safety_alert_places(uuid, text),
  becomuna_auth.safety_alert_people(uuid, text, uuid),
  becomuna_auth.send_safety_alert(uuid, text, uuid, uuid, uuid, text),
  becomuna_auth.list_safety_alert_messages(uuid, text, uuid),
  becomuna_auth.reply_safety_alert(uuid, text, uuid, uuid, text),
  becomuna_auth.list_safety_alerts(uuid, text, uuid, integer, uuid) TO becomuna_app;
