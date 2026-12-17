-- WS-COMMUNICATIONS notification actions, missing work and campaign
-- unsubscribe (migration 0110-notification-actions). Applied after
-- 0109-calendar-lookups. Sections:
--   1. Feed actions: set one notification read, unread or dismissed, and mark
--      everything read up to the newest notification the person has seen.
--   2. Missing work: a released evaluation with the 'missing' disposition is
--      a grade notification with event 'missing'.
--   3. Campaign unsubscribe: a public link records an organization-scoped
--      email suppression, which campaign eligibility already refuses.

-- ---------------------------------------------------------------------------
-- 1. Feed actions
-- ---------------------------------------------------------------------------

-- Dismissal stores 'archived', the state a corrected grade already uses, and
-- is final: an archived notification cannot be read or unread again. A queued
-- notification email is suppressed at send time once its notification is
-- archived (0106 begin_notification_delivery).
CREATE FUNCTION becomuna_auth.set_my_notification_state(
  p_notification uuid,p_state text
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid:=becomuna_auth.actor();
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE='42501';
  END IF;
  IF p_state IS NULL OR p_state NOT IN ('read','unread','archived') THEN
    RAISE EXCEPTION 'Invalid notification state' USING ERRCODE='22023';
  END IF;
  UPDATE public.notifications AS n SET state=p_state
  WHERE n.id=p_notification AND n.person_id=v_actor
    AND n.state IN ('read','unread');
  IF NOT FOUND THEN
    -- Repeating a dismissal succeeds; anything else on an archived or
    -- foreign notification is concealed.
    IF p_state='archived' AND EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.id=p_notification AND n.person_id=v_actor AND n.state='archived'
    ) THEN
      RETURN p_notification;
    END IF;
    RAISE EXCEPTION 'Notification unavailable' USING ERRCODE='42501';
  END IF;
  RETURN p_notification;
END $$;

-- Marks the actor's unread notifications read. With p_through, only those at
-- or before that notification in feed order, so one that arrives after the
-- person looked stays unread. The cursor must belong to the actor.
CREATE FUNCTION becomuna_auth.mark_all_my_notifications_read(
  p_through uuid DEFAULT NULL
) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid:=becomuna_auth.actor(); v_at timestamptz; v_count integer;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authenticated person required' USING ERRCODE='42501';
  END IF;
  IF p_through IS NOT NULL THEN
    SELECT n.created_at INTO v_at FROM public.notifications n
    WHERE n.id=p_through AND n.person_id=v_actor;
    IF NOT FOUND THEN
      -- Concealed like any notification the actor does not own.
      RAISE EXCEPTION 'Notification unavailable' USING ERRCODE='42501';
    END IF;
  END IF;
  UPDATE public.notifications AS n SET state='read'
  WHERE n.person_id=v_actor AND n.state='unread'
    AND (p_through IS NULL OR (n.created_at,n.id)<=(v_at,p_through));
  GET DIAGNOSTICS v_count=ROW_COUNT;
  RETURN v_count;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.set_my_notification_state(uuid,text),
  becomuna_auth.mark_all_my_notifications_read(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_my_notification_state(uuid,text),
  becomuna_auth.mark_all_my_notifications_read(uuid) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 2. Missing work
-- ---------------------------------------------------------------------------

-- Same producer as 0106 with one more event: 'missing' when the released
-- revision records missing work. A later correction still reads 'corrected'
-- and archives the missing-work notice. The payload carries no grade content.
CREATE OR REPLACE FUNCTION becomuna_auth.notify_grade_release()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  v_learner uuid;
  v_operation uuid;
  v_deployment uuid;
  v_event text;
  v_recipient uuid;
  v_id uuid;
BEGIN
  IF NEW.state<>'finalized' OR NEW.released_at IS NULL
     OR (TG_OP='UPDATE' AND OLD.released_at IS NOT NULL) THEN
    RETURN NEW;
  END IF;
  SELECT ce.person_id,ce.operation_id,ce.deployment_id
    INTO v_learner,v_operation,v_deployment
  FROM public.class_enrollments ce WHERE ce.id=NEW.class_enrollment_id;
  IF v_learner IS NULL OR v_operation IS NULL THEN
    RETURN NEW;
  END IF;
  v_event:=CASE
    WHEN EXISTS (
      SELECT 1 FROM public.evaluation_revisions x
      WHERE x.evaluation_id=NEW.evaluation_id AND x.id<>NEW.id
        AND x.revision<NEW.revision AND x.released_at IS NOT NULL
    ) THEN 'corrected'
    WHEN NEW.disposition='missing' THEN 'missing'
    WHEN NEW.disposition='feedback_only' THEN 'feedback'
    ELSE 'released'
  END;
  FOR v_recipient IN
    SELECT v_learner
    UNION
    SELECT becomuna_auth.notification_guardians(v_learner,v_operation,'gradebook')
    UNION
    SELECT becomuna_auth.notification_gradebook_guardians(
      v_learner,v_operation,v_deployment,NEW.class_id)
  LOOP
    v_id:=md5('grade-notification:'||NEW.id::text||':'||v_recipient::text)::uuid;
    IF v_event='corrected' THEN
      UPDATE public.notifications n SET state='archived'
      WHERE n.person_id=v_recipient AND n.id<>v_id
        AND n.kind='academic' AND n.state IN ('unread','read')
        AND n.payload->>'source'='grade'
        AND n.payload->>'evaluationId'=NEW.evaluation_id::text;
    END IF;
    INSERT INTO public.notifications(id,person_id,kind,payload,state)
    VALUES(v_id,v_recipient,'academic',jsonb_build_object(
      'source','grade',
      'event',v_event,
      'evaluationId',NEW.evaluation_id::text,
      'revisionId',NEW.id::text,
      'classId',NEW.class_id::text,
      'hasFeedback',COALESCE(btrim(NEW.feedback),'')<>'',
      'family',v_recipient<>v_learner),'unread')
    ON CONFLICT(id) DO NOTHING;
  END LOOP;
  RETURN NEW;
END $$;

-- The email subject for missing work, otherwise identical to 0106.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'New message'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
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

-- ---------------------------------------------------------------------------
-- 3. Campaign unsubscribe
-- ---------------------------------------------------------------------------

-- Unsubscribing from one organization's campaigns is not a notification
-- preference, so an 'unsubscribed' suppression no longer withholds
-- notification email. Bounces and complaints still do. Otherwise as 0106.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_destination(p_person uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT lower(btrim(pc.value))
  FROM public.person_contacts pc
  JOIN public.persons p ON p.id=pc.person_id AND p.status='active'
  WHERE pc.person_id=p_person AND pc.kind='email' AND pc.verified_at IS NOT NULL
    AND length(btrim(pc.value))<=254
    AND btrim(pc.value) ~* '^[^[:space:]@]+@[^[:space:]@]+[.][[:alpha:]]{2,63}$'
    AND lower(btrim(pc.value)) NOT LIKE '%.demo'
    AND NOT EXISTS (
      SELECT 1 FROM public.contact_suppressions s
      WHERE s.channel='email' AND s.reason<>'unsubscribed'
        AND lower(btrim(s.address))=lower(btrim(pc.value)))
    AND NOT EXISTS (
      SELECT 1 FROM public.domain_events e
      WHERE e.aggregate_type='notification_delivery'
        AND e.event_kind='notification.delivery.receipt_recorded'
        AND e.payload->>'state' IN ('bounced','complained')
        AND e.payload->>'destination'=lower(btrim(pc.value)))
  ORDER BY pc.verified_at DESC,pc.id
  LIMIT 1
$$;

-- The token in a campaign email is the delivery's first attempt id: a random
-- UUID created when the email is sent and carried only by that email. Retries
-- reuse it, so every attempt sends identical content under the provider's
-- idempotency key.
CREATE FUNCTION becomuna_auth.campaign_unsubscribe_token(p_delivery uuid,p_attempt uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT first_attempt.id FROM public.domain_events first_attempt
  WHERE first_attempt.aggregate_type='campaign_delivery'
    AND first_attempt.aggregate_id=p_delivery
    AND first_attempt.event_kind='campaign.delivery.attempt_started'
    AND EXISTS (
      SELECT 1 FROM public.domain_events a
      WHERE a.id=p_attempt AND a.aggregate_type='campaign_delivery'
        AND a.aggregate_id=p_delivery
        AND a.event_kind='campaign.delivery.attempt_started')
  ORDER BY first_attempt.occurred_at,first_attempt.id
  LIMIT 1
$$;

-- Public and unauthenticated: the token is the only authority. It suppresses
-- the delivery's address for the sending organization, which
-- campaign_recipient_is_eligible already refuses at send time. Repeating it
-- succeeds. An unknown token returns no row. Only the organization's display
-- name is disclosed, to the holder of the email.
CREATE FUNCTION becomuna_auth.unsubscribe_campaign_recipient(p_token uuid)
RETURNS TABLE(organization_name text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_delivery uuid; v_owner uuid; v_name text; v_address text;
BEGIN
  IF p_token IS NULL THEN RETURN; END IF;
  SELECT e.aggregate_id INTO v_delivery FROM public.domain_events e
  WHERE e.id=p_token AND e.aggregate_type='campaign_delivery'
    AND e.event_kind='campaign.delivery.attempt_started';
  IF NOT FOUND THEN RETURN; END IF;
  SELECT c.owner_id,o.name,r.normalized_destination INTO v_owner,v_name,v_address
  FROM public.campaign_deliveries d
  JOIN public.campaign_recipients r ON r.id=d.recipient_id
  JOIN public.campaigns c ON c.id=r.campaign_id
  JOIN public.organizations o ON o.id=c.owner_id
  WHERE d.id=v_delivery;
  IF NOT FOUND THEN RETURN; END IF;
  INSERT INTO public.contact_suppressions(id,organization_id,channel,address,reason,recorded_at)
  VALUES(gen_random_uuid(),v_owner,'email',v_address,'unsubscribed',now())
  ON CONFLICT (organization_id,channel,address) DO NOTHING;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(md5('campaign-unsubscribe:'||v_delivery::text)::uuid,'campaign.recipient.unsubscribed',
    'campaign_delivery',v_delivery,now(),'{}'::jsonb)
  ON CONFLICT (id) DO NOTHING;
  RETURN QUERY SELECT v_name;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.campaign_unsubscribe_token(uuid,uuid),
  becomuna_auth.unsubscribe_campaign_recipient(uuid) FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.campaign_unsubscribe_token(uuid,uuid)
  TO becomuna_communications_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.unsubscribe_campaign_recipient(uuid)
  TO becomuna_app;
