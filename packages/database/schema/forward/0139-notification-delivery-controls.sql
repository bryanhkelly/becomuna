-- WS-COMMUNICATIONS notification delivery controls (migration
-- 0139-notification-delivery-controls).
-- Applied after 0138-notification-digests.
--   1. Missing work: a class teacher records missing work for a learner whose
--      assignment is past due with nothing submitted. The revision is released
--      at once, so the 0110 grade producer sends its "Missing work" notice.
--   2. Campaign email waits during the recipient's quiet hours when the
--      prospect is a known person.
--   3. One-click unsubscribe for optional notification email and summaries:
--      the first attempt of a delivery is its token, as for campaign email.
--   4. Organization managers read a person's recent notification email
--      delivery states and whether their address can receive email.

-- ---------------------------------------------------------------------------
-- 1. Missing work
-- ---------------------------------------------------------------------------

-- Past-due assignment work with nothing submitted, for the class's teachers.
-- Work already recorded as missing is listed too, so it can be read back.
CREATE FUNCTION becomuna_auth.staff_outstanding_work(
  p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL
) RETURNS TABLE (
  evaluation_id uuid, title text, learner_person_id uuid, given_name text,
  family_name text, due_at timestamptz, expected_head integer,
  disposition text, released_at timestamptz
) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT e.id,i.title,ce.person_id,p.given_name,p.family_name,ar.due_at,
         COALESCE(v.revision,0),v.disposition,v.released_at
  FROM public.evaluations e
  JOIN public.gradebook_items i ON i.id=e.item_id AND i.assignment_id IS NOT NULL
  JOIN public.class_enrollments ce ON ce.id=e.class_enrollment_id AND ce.state='active'
  JOIN public.persons p ON p.id=ce.person_id
  JOIN LATERAL (
    SELECT r.id AS recipient_id,rev.due_at
    FROM public.assignment_recipients r
    JOIN public.assignment_revisions rev ON rev.id=r.assignment_revision_id
    WHERE rev.assignment_id=i.assignment_id AND r.class_enrollment_id=ce.id
      AND rev.published_at IS NOT NULL
    ORDER BY rev.revision DESC LIMIT 1
  ) ar ON true
  LEFT JOIN LATERAL (
    SELECT r.revision,r.disposition,r.released_at FROM public.evaluation_revisions r
    WHERE r.evaluation_id=e.id ORDER BY r.revision DESC LIMIT 1
  ) v ON true
  WHERE e.class_id=p_class AND e.administration_key='none'
    AND (p_after IS NULL OR e.id>p_after)
    AND ar.due_at IS NOT NULL AND ar.due_at<now()
    AND (v.disposition IS NULL OR v.disposition='missing')
    AND NOT EXISTS (
      SELECT 1 FROM public.submissions s
      WHERE s.recipient_id=ar.recipient_id
        AND s.state IN ('submitted','reviewed','returned'))
    AND EXISTS (
      SELECT 1 FROM public.class_staff_assignments ca
      WHERE ca.class_id=p_class AND ca.person_id=becomuna_auth.actor()
        AND ca.role IN ('teacher','instructor','grader')
        AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now()))
  ORDER BY e.id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

-- Records and releases a "missing" revision. Refused when work was
-- submitted, before the due time, or when the head moved. Replaying the same
-- revision id returns it. A later grade of submitted work is a correction,
-- which archives the missing-work notice (0110).
CREATE FUNCTION becomuna_auth.record_missing_work(
  p_session uuid, p_digest text, p_evaluation uuid, p_revision uuid,
  p_expected_head integer, p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid; e evaluations%ROWTYPE; item gradebook_items%ROWTYPE;
  prior evaluation_revisions%ROWTYPE; v_recipient uuid; v_due timestamptz;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_grading_context(p_evaluation,actor_id);
  SELECT * INTO e FROM evaluations WHERE id=p_evaluation;
  SELECT * INTO item FROM gradebook_items WHERE id=e.item_id;
  IF EXISTS (SELECT 1 FROM evaluation_revisions v WHERE v.id=p_revision
    AND v.evaluation_id=e.id AND v.disposition='missing' AND v.evaluator_id=actor_id) THEN
    RETURN p_revision;
  END IF;
  SELECT r.id,rev.due_at INTO v_recipient,v_due
  FROM assignment_recipients r
  JOIN assignment_revisions rev ON rev.id=r.assignment_revision_id
  WHERE rev.assignment_id=item.assignment_id AND r.class_enrollment_id=e.class_enrollment_id
    AND rev.published_at IS NOT NULL
  ORDER BY rev.revision DESC LIMIT 1;
  IF v_recipient IS NULL OR v_due IS NULL OR v_due>=now() THEN
    RAISE EXCEPTION 'missing work requires past-due assigned work' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM submissions s WHERE s.recipient_id=v_recipient
    AND s.state IN ('submitted','reviewed','returned')) THEN
    RAISE EXCEPTION 'submitted work cannot be recorded as missing' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO prior FROM evaluation_revisions WHERE evaluation_id=e.id
  ORDER BY revision DESC LIMIT 1;
  IF COALESCE(prior.revision,0) IS DISTINCT FROM p_expected_head THEN
    RAISE EXCEPTION 'grade revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  IF prior.id IS NOT NULL AND prior.disposition='missing' THEN
    RAISE EXCEPTION 'work is already recorded as missing' USING ERRCODE='check_violation';
  END IF;
  IF prior.id IS NOT NULL AND (p_reason IS NULL OR btrim(p_reason)='') THEN
    RAISE EXCEPTION 'grade correction requires reason' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO evaluation_revisions(id,evaluation_id,class_enrollment_id,class_id,
    administration_key,submission_revision_id,revision,points,feedback,state,
    evaluator_id,recorded_at,disposition,override_reason,released_at)
  VALUES(p_revision,e.id,e.class_enrollment_id,e.class_id,'none',NULL,
    COALESCE(prior.revision,0)+1,NULL,NULL,'finalized',actor_id,now(),'missing',
    NULLIF(btrim(p_reason),''),now());
  RETURN p_revision;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Campaign email and quiet hours
-- ---------------------------------------------------------------------------

-- As 0030, and a delivery whose prospect is a person now in quiet hours is
-- not claimed. It stays queued and is claimed once the window ends.
CREATE OR REPLACE FUNCTION becomuna_auth.claim_campaign_delivery(p_claim uuid,p_provider text)
RETURNS TABLE(delivery_id uuid,claim_id uuid,expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_delivery uuid; v_expires timestamptz;
BEGIN
  IF p_claim IS NULL OR p_provider IS NULL OR p_provider !~ '^[a-z][a-z0-9_-]{0,63}$' THEN
    RAISE EXCEPTION 'Invalid dispatch claim' USING ERRCODE='22023';
  END IF;
  SELECT d.id INTO v_delivery FROM public.campaign_deliveries d
  JOIN public.campaign_recipients r ON r.id=d.recipient_id
  JOIN public.campaigns c ON c.id=r.campaign_id
  JOIN public.prospects pr ON pr.id=r.prospect_id
  WHERE d.state='queued' AND c.scheduled_at<=now()
    AND EXISTS (SELECT 1 FROM public.campaign_message_versions m WHERE m.campaign_id=c.id AND m.published_at IS NOT NULL)
    AND (pr.person_id IS NULL OR NOT becomuna_auth.in_quiet_hours(pr.person_id,now()))
    AND NOT EXISTS (
      SELECT 1 FROM public.domain_events e WHERE e.aggregate_type='campaign_delivery'
      AND e.aggregate_id=d.id AND (
        (e.event_kind='campaign.delivery.claimed' AND (e.payload->>'expiresAt')::timestamptz>now())
        OR (e.event_kind='campaign.delivery.outcome_recorded' AND (e.payload->>'retryAfter')::timestamptz>now())
        OR (e.event_kind='campaign.delivery.attempt_started' AND e.payload->>'provider'<>p_provider)
      )
    )
  ORDER BY d.created_at,d.id LIMIT 1 FOR UPDATE OF d SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  v_expires:=now()+interval '2 minutes';
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(p_claim,'campaign.delivery.claimed','campaign_delivery',v_delivery,now(),
    jsonb_build_object('provider',p_provider,'expiresAt',v_expires));
  RETURN QUERY SELECT v_delivery,p_claim,v_expires;
END $$;

-- ---------------------------------------------------------------------------
-- 3. One-click unsubscribe for optional notification email
-- ---------------------------------------------------------------------------

-- The worker's token for an attempt: the delivery's first attempt event, so
-- every retry carries the same link. Only optional email has one: activity
-- and action-required notification email, and summaries.
CREATE FUNCTION becomuna_auth.notification_unsubscribe_token(
  p_aggregate_type text, p_aggregate uuid, p_attempt uuid
) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT first_attempt.id FROM public.domain_events first_attempt
  WHERE p_aggregate_type IN ('notification_delivery','notification_digest')
    AND first_attempt.aggregate_type=p_aggregate_type
    AND first_attempt.aggregate_id=p_aggregate
    AND first_attempt.event_kind=CASE p_aggregate_type
      WHEN 'notification_delivery' THEN 'notification.delivery.attempt_started'
      ELSE 'notification.digest.attempt_started' END
    AND EXISTS (
      SELECT 1 FROM public.domain_events a
      WHERE a.id=p_attempt AND a.aggregate_type=p_aggregate_type
        AND a.aggregate_id=p_aggregate AND a.event_kind=first_attempt.event_kind)
    AND (p_aggregate_type='notification_digest' OR EXISTS (
      SELECT 1 FROM public.notification_deliveries d
      JOIN public.notifications n ON n.id=d.notification_id
      WHERE d.id=p_aggregate
        AND becomuna_auth.notification_class(n.kind,n.payload) IN ('activity','action_required')))
  ORDER BY first_attempt.occurred_at,first_attempt.id
  LIMIT 1
$$;

-- Public and unauthenticated: the token is the only authority. It turns off
-- the one email choice that sent the message: the "alerts" choice for
-- action-required email, the category's choice for activity email, and for
-- a summary the summary and every activity category. Security, emergency and
-- transactional email cannot be turned off. Repeating it succeeds; an
-- unknown token returns no row. Nothing about the person is disclosed.
CREATE FUNCTION becomuna_auth.unsubscribe_notification_email(p_token uuid)
RETURNS TABLE(choice text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_event domain_events%ROWTYPE; v_person uuid; v_kind text; v_payload jsonb;
  v_class text; v_choice text;
BEGIN
  IF p_token IS NULL THEN RETURN; END IF;
  SELECT * INTO v_event FROM domain_events e
  WHERE e.id=p_token AND (
    (e.aggregate_type='notification_delivery' AND e.event_kind='notification.delivery.attempt_started')
    OR (e.aggregate_type='notification_digest' AND e.event_kind='notification.digest.attempt_started'));
  IF NOT FOUND THEN RETURN; END IF;
  IF v_event.aggregate_type='notification_digest' THEN
    SELECT g.person_id INTO v_person FROM notification_digests g WHERE g.id=v_event.aggregate_id;
    IF v_person IS NULL THEN RETURN; END IF;
    DELETE FROM notification_digest_schedules s WHERE s.person_id=v_person;
    UPDATE communication_preferences cp SET state='opted_out'
    WHERE cp.person_id=v_person AND cp.channel='email'
      AND cp.purpose IN ('learning','communications','purchases') AND cp.state='opted_in';
    v_choice:='summary';
  ELSE
    SELECT n.person_id,n.kind,n.payload INTO v_person,v_kind,v_payload
    FROM notification_deliveries d JOIN notifications n ON n.id=d.notification_id
    WHERE d.id=v_event.aggregate_id;
    IF v_person IS NULL THEN RETURN; END IF;
    v_class:=becomuna_auth.notification_class(v_kind,v_payload);
    v_choice:=CASE v_class
      WHEN 'action_required' THEN 'alerts'
      WHEN 'activity' THEN becomuna_auth.notification_email_purpose(v_kind,v_payload)
    END;
    IF v_choice IS NULL THEN RETURN; END IF;
    INSERT INTO communication_preferences(id,person_id,channel,purpose,state)
    VALUES(gen_random_uuid(),v_person,'email',v_choice,'opted_out')
    ON CONFLICT (person_id,channel,purpose) DO UPDATE SET state='opted_out';
  END IF;
  INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(md5('notification-unsubscribe:'||p_token::text)::uuid,'notification.email.unsubscribed',
    v_event.aggregate_type,v_event.aggregate_id,now(),jsonb_build_object('choice',v_choice))
  ON CONFLICT (id) DO NOTHING;
  RETURN QUERY SELECT v_choice;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Delivery readback for organization managers
-- ---------------------------------------------------------------------------

-- Whether a person's notification email can be sent: 'usable', 'none' (no
-- verified address) or 'blocked' (bounce, complaint or suppression). The
-- address itself is not returned.
CREATE FUNCTION becomuna_auth.notification_email_status(p_person uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT CASE
    WHEN becomuna_auth.notification_email_destination(p_person) IS NOT NULL THEN 'usable'
    WHEN EXISTS (SELECT 1 FROM public.person_contacts pc
      WHERE pc.person_id=p_person AND pc.kind='email' AND pc.verified_at IS NOT NULL) THEN 'blocked'
    ELSE 'none'
  END
$$;

-- A person's 50 most recent notification email deliveries, for an actor who
-- manages a scope the person holds a role in within the organization (the
-- organization_person rule for contact details). Only the stored email title,
-- the message class and the delivery facts are returned, never the payload.
CREATE FUNCTION becomuna_auth.organization_person_notification_deliveries(
  p_organization uuid, p_person uuid
) RETURNS TABLE (
  delivery_id uuid, created_at timestamptz, title text, message_class text,
  state text, attempts integer, last_reason text, email_status text
) LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id=p_person
      AND becomuna_auth.organization_of_ref(ra.scope_id)=p_organization
      AND becomuna_auth.actor_covers(ra.scope_id,'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT d.id,d.created_at,becomuna_auth.notification_email_title(n.kind,n.payload),
    becomuna_auth.notification_class(n.kind,n.payload),d.state,
    (SELECT count(*)::integer FROM domain_events e WHERE e.aggregate_type='notification_delivery'
      AND e.aggregate_id=d.id AND e.event_kind='notification.delivery.attempt_started'),
    (SELECT e.payload->>'reason' FROM domain_events e WHERE e.aggregate_type='notification_delivery'
      AND e.aggregate_id=d.id AND e.payload ? 'reason'
      ORDER BY e.occurred_at DESC,e.id LIMIT 1),
    becomuna_auth.notification_email_status(p_person)
  FROM notification_deliveries d JOIN notifications n ON n.id=d.notification_id
  WHERE n.person_id=p_person AND d.channel='email'
  ORDER BY d.created_at DESC,d.id LIMIT 50;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.staff_outstanding_work(uuid,integer,uuid),
  becomuna_auth.record_missing_work(uuid,text,uuid,uuid,integer,text),
  becomuna_auth.notification_unsubscribe_token(text,uuid,uuid),
  becomuna_auth.unsubscribe_notification_email(uuid),
  becomuna_auth.notification_email_status(uuid),
  becomuna_auth.organization_person_notification_deliveries(uuid,uuid)
  FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.staff_outstanding_work(uuid,integer,uuid),
  becomuna_auth.record_missing_work(uuid,text,uuid,uuid,integer,text),
  becomuna_auth.unsubscribe_notification_email(uuid),
  becomuna_auth.organization_person_notification_deliveries(uuid,uuid)
  TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.notification_unsubscribe_token(text,uuid,uuid)
  TO becomuna_communications_worker;
