-- Email and push name the sender (0250).
-- An email, a summary or a push about a message or a class announcement says
-- who sent it. Someone who chooses it also sees the start of the text.
--
-- Both were a fixed title such as "New message". The name and the text are
-- read when the alert is sent, for a recipient who can still open the item,
-- and are not stored. Every other notice keeps its fixed title: nothing about
-- health, custody or safety, no grade and no name of the child a notice is
-- about leaves the app. The reply to a child's own safety alert is still
-- never emailed or pushed, and would name no one if it were.

-- One line, without control characters, cut to a length.
CREATE FUNCTION becomuna_auth.alert_line(p_text text,p_length integer)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN char_length(line)>p_length THEN rtrim(left(line,p_length))||'…' ELSE nullif(line,'') END
  FROM (SELECT btrim(regexp_replace(p_text,'[[:cntrl:][:space:]]+',' ','g')) AS line) cleaned
$$;

-- What an alert outside the app may say about one notification. The text is
-- returned only for a person who turned previews on for the channel.
CREATE FUNCTION becomuna_auth.notification_alert_text(p_notification uuid,p_channel text)
RETURNS TABLE(title text,preview text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT becomuna_auth.notification_email_title(n.kind,n.payload)
      ||COALESCE(' from '||becomuna_auth.alert_line(NULLIF(source.person_name,'Participant'),80),''),
    CASE WHEN EXISTS (SELECT 1 FROM public.communication_preferences cp
      WHERE cp.person_id=n.person_id AND cp.channel=p_channel
        AND cp.purpose='previews' AND cp.state='opted_in')
    THEN becomuna_auth.alert_line(source.body,140) END
  FROM public.notifications n
  LEFT JOIN LATERAL (
    SELECT becomuna_auth.thread_person_name(t.id,m.sender_id) AS person_name,m.body
    FROM public.communication_messages m
    JOIN public.communication_threads t ON t.id=m.thread_id AND t.thread_kind='private'
    JOIN public.entity_refs scope ON scope.id=t.scope_id
    JOIN public.communication_participants own ON own.thread_id=t.id AND own.person_id=n.person_id
      AND own.valid_from<=now() AND own.revoked_at IS NULL
    WHERE n.kind='message' AND n.payload->>'source' IN ('private_message','private_class_message')
      AND m.id::text=n.payload->>'messageId' AND t.id::text=n.payload->>'threadId'
      AND m.hidden_at IS NULL AND m.sender_id<>n.person_id
      AND NOT becomuna_auth.private_thread_blocked(t.id,n.person_id)
      -- A class conversation opens only while both people are in the class.
      AND (scope.class_id IS NULL OR (t.state='open'
        AND becomuna_auth.class_message_active(scope.class_id)
        AND becomuna_auth.class_message_relationship(
          scope.class_id,n.person_id,m.sender_id,t.guardian_authority_id)))
    UNION ALL
    SELECT concat_ws(' ',author.given_name,author.family_name),a.title
    FROM public.class_announcements a JOIN public.persons author ON author.id=a.author_person_id
    WHERE n.kind='announcement' AND n.payload->>'source'='class_announcement'
      AND a.id::text=n.payload->>'announcementId' AND a.withdrawn_at IS NULL
  ) source ON true
  WHERE n.id=p_notification
$$;
REVOKE ALL ON FUNCTION becomuna_auth.alert_line(text,integer),
  becomuna_auth.notification_alert_text(uuid,text) FROM PUBLIC,becomuna_app;

-- The result types gain the preview, so both functions are dropped and
-- created again with the same grants: the worker, and the role the API takes
-- to send. The rest of each body is unchanged.
DROP FUNCTION becomuna_auth.begin_notification_delivery(uuid,uuid,text);
CREATE FUNCTION becomuna_auth.begin_notification_delivery(p_delivery uuid,p_claim uuid,p_provider text)
RETURNS TABLE(attempt_id uuid,provider text,destination text,subject text,category text,
  idempotency_key text,message_class text,preview text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_delivery public.notification_deliveries%ROWTYPE;
  v_notification public.notifications%ROWTYPE;
  v_purpose text; v_title text; v_destination text; v_class text;
  v_count integer; v_first timestamptz; v_attempt uuid; v_reason text; v_preview text;
BEGIN
  SELECT d.* INTO v_delivery FROM public.notification_deliveries d WHERE d.id=p_delivery FOR UPDATE;
  IF NOT FOUND OR v_delivery.state<>'queued' OR v_delivery.channel<>'email' OR NOT EXISTS (
    SELECT 1 FROM public.domain_events e WHERE e.id=p_claim
    AND e.aggregate_type='notification_delivery' AND e.aggregate_id=p_delivery
    AND e.event_kind='notification.delivery.claimed' AND e.payload->>'provider'=p_provider
    AND (e.payload->>'expiresAt')::timestamptz>=clock_timestamp()+interval '35 seconds'
  ) THEN RETURN; END IF;
  IF EXISTS (
    SELECT 1 FROM public.domain_events e WHERE e.aggregate_type='notification_delivery'
    AND e.aggregate_id=p_delivery AND e.event_kind='notification.delivery.attempt_started'
    AND (e.payload->>'provider'<>p_provider OR e.payload->>'claimId'=p_claim::text)
  ) THEN RETURN; END IF;
  SELECT count(*)::integer,min(e.occurred_at) INTO v_count,v_first
  FROM public.domain_events e WHERE e.aggregate_type='notification_delivery'
    AND e.aggregate_id=p_delivery AND e.event_kind='notification.delivery.attempt_started';
  SELECT n.* INTO v_notification FROM public.notifications n WHERE n.id=v_delivery.notification_id;
  v_purpose:=becomuna_auth.notification_email_purpose(v_notification.kind,v_notification.payload);
  SELECT a.title,a.preview INTO v_title,v_preview
  FROM becomuna_auth.notification_alert_text(v_notification.id,'email') a;
  v_destination:=becomuna_auth.notification_email_destination(v_notification.person_id);
  v_class:=becomuna_auth.notification_class(v_notification.kind,v_notification.payload);
  v_reason:=CASE
    WHEN v_notification.id IS NULL OR v_class IS NULL OR v_title IS NULL THEN 'unregistered'
    WHEN v_notification.state='archived' AND v_class NOT IN ('security','emergency')
      THEN 'notification_archived'
    WHEN v_notification.state='read' AND v_class IN ('action_required','activity')
      THEN 'read_in_app'
    WHEN NOT becomuna_auth.notification_email_wanted(
      v_notification.person_id,v_notification.kind,v_notification.payload) THEN 'opted_out'
    WHEN v_destination IS NULL THEN 'no_destination'
  END;
  IF v_reason IS NOT NULL THEN
    UPDATE public.notification_deliveries SET state='suppressed' WHERE id=p_delivery;
    INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'notification.delivery.invalidated','notification_delivery',p_delivery,now(),
      jsonb_build_object('claimId',p_claim::text,'reason',v_reason));
    RETURN;
  END IF;
  IF v_count>=4 OR v_first<=now()-interval '20 hours' THEN
    UPDATE public.notification_deliveries SET state='failed' WHERE id=p_delivery;
    INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'notification.delivery.invalidated','notification_delivery',p_delivery,now(),
      jsonb_build_object('claimId',p_claim::text,'reason','retry_exhausted'));
    RETURN;
  END IF;
  v_attempt:=gen_random_uuid();
  -- Commit uncertainty BEFORE releasing the content. A crash cannot requeue it.
  UPDATE public.notification_deliveries SET state='unconfirmed',attempted_at=now() WHERE id=p_delivery;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(v_attempt,'notification.delivery.attempt_started','notification_delivery',p_delivery,now(),
    jsonb_build_object('claimId',p_claim::text,'provider',p_provider,'attemptNo',v_count+1,
      'destination',v_destination));
  -- The preference row that governs an optional email; none for a class that
  -- is always emailed.
  RETURN QUERY SELECT v_attempt,p_provider,v_destination,v_title,
    CASE v_class
      WHEN 'action_required' THEN 'Needs your attention'
      WHEN 'activity' THEN CASE v_purpose
        WHEN 'learning' THEN 'Learning updates'
        WHEN 'communications' THEN 'Messages'
        WHEN 'schedule' THEN 'Schedule'
        WHEN 'purchases' THEN 'Purchases' END
    END,
    'notification/'||p_delivery::text,v_class,v_preview;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.begin_notification_delivery(uuid,uuid,text) FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.begin_notification_delivery(uuid,uuid,text)
  TO becomuna_communications_worker,becomuna_api_email;

DROP FUNCTION becomuna_auth.notification_push_message(uuid,uuid);
CREATE FUNCTION becomuna_auth.notification_push_message(p_delivery uuid,p_claim uuid)
RETURNS TABLE(notification_id uuid,kind text,payload jsonb,message_class text,title text,
  urgency text,ttl_seconds integer,subscriptions jsonb,preview text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE d notification_deliveries%ROWTYPE; n notifications%ROWTYPE; v_class text;
  v_ttl integer; v_reason text; v_subs jsonb;
BEGIN
  PERFORM becomuna_auth.require_notification_push_claim(p_delivery,p_claim);
  SELECT * INTO d FROM notification_deliveries WHERE id=p_delivery AND channel='push' FOR UPDATE;
  IF NOT FOUND OR d.state<>'queued' THEN RETURN; END IF;
  SELECT * INTO n FROM notifications WHERE id=d.notification_id;
  v_class:=COALESCE(becomuna_auth.notification_class(n.kind,n.payload),'activity');
  v_ttl:=CASE WHEN v_class IN ('security','emergency') THEN 86400 ELSE 14400 END;
  SELECT jsonb_agg(jsonb_build_object('subscriptionId',s.id,'endpoint',s.endpoint,
      'p256dh',s.p256dh,'auth',s.auth) ORDER BY s.created_at,s.id)
    INTO v_subs FROM notification_push_subscriptions s
    WHERE s.person_id=n.person_id AND s.revoked_at IS NULL;
  v_reason:=CASE
    WHEN n.state<>'unread' AND v_class NOT IN ('security','emergency') THEN 'read_in_app'
    WHEN d.created_at<now()-make_interval(secs=>v_ttl) THEN 'expired'
    WHEN v_class='activity' AND (
      SELECT count(*) FROM notification_deliveries o
      JOIN notifications on2 ON on2.id=o.notification_id
      WHERE o.channel='push' AND o.state='sent' AND on2.person_id=n.person_id
        AND o.attempted_at>now()-interval '10 minutes')>=3 THEN 'rate_limited'
    WHEN v_subs IS NULL THEN 'no_subscription'
  END;
  IF v_reason IS NOT NULL THEN
    UPDATE notification_deliveries SET state=CASE WHEN v_reason='expired' THEN 'failed' ELSE 'suppressed' END,
      attempted_at=now() WHERE id=p_delivery;
    INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'notification.push.closed','notification_delivery',p_delivery,now(),
      jsonb_build_object('reason',v_reason));
    RETURN;
  END IF;
  RETURN QUERY SELECT n.id,n.kind,n.payload,v_class,
    alert.title,
    CASE v_class WHEN 'security' THEN 'high' WHEN 'emergency' THEN 'high'
      WHEN 'action_required' THEN 'normal' ELSE 'low' END,
    v_ttl,v_subs,alert.preview
  FROM becomuna_auth.notification_alert_text(n.id,'push') alert;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.notification_push_message(uuid,uuid) FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.notification_push_message(uuid,uuid)
  TO becomuna_communications_worker,becomuna_api_email;

-- A summary lists the same titles, never a preview.
CREATE OR REPLACE FUNCTION becomuna_auth.begin_notification_digest(p_digest uuid,p_claim uuid,p_provider text)
RETURNS TABLE(attempt_id uuid,provider text,destination text,cadence text,titles text[],
  remaining integer,idempotency_key text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_digest public.notification_digests%ROWTYPE;
  v_items uuid[]; v_titles text[]; v_destination text;
  v_count integer; v_first timestamptz; v_attempt uuid; v_reason text;
BEGIN
  SELECT g.* INTO v_digest FROM public.notification_digests g WHERE g.id=p_digest FOR UPDATE;
  IF NOT FOUND OR v_digest.state<>'queued' OR NOT EXISTS (
    SELECT 1 FROM public.domain_events e WHERE e.id=p_claim
    AND e.aggregate_type='notification_digest' AND e.aggregate_id=p_digest
    AND e.event_kind='notification.digest.claimed' AND e.payload->>'provider'=p_provider
    AND (e.payload->>'expiresAt')::timestamptz>=clock_timestamp()+interval '35 seconds'
  ) THEN RETURN; END IF;
  IF EXISTS (
    SELECT 1 FROM public.domain_events e WHERE e.aggregate_type='notification_digest'
    AND e.aggregate_id=p_digest AND e.event_kind='notification.digest.attempt_started'
    AND (e.payload->>'provider'<>p_provider OR e.payload->>'claimId'=p_claim::text)
  ) THEN RETURN; END IF;
  SELECT count(*)::integer,min(e.occurred_at) INTO v_count,v_first
  FROM public.domain_events e WHERE e.aggregate_type='notification_digest'
    AND e.aggregate_id=p_digest AND e.event_kind='notification.digest.attempt_started';
  IF v_count>0 THEN
    SELECT ARRAY(SELECT jsonb_array_elements_text(e.payload->'items')::uuid)
      INTO v_items
    FROM public.domain_events e WHERE e.aggregate_type='notification_digest'
      AND e.aggregate_id=p_digest AND e.event_kind='notification.digest.attempt_started'
    ORDER BY e.occurred_at LIMIT 1;
  ELSE
    SELECT COALESCE(array_agg(i.delivery_id ORDER BY n.created_at,n.id),'{}') INTO v_items
    FROM public.notification_digest_items i
    JOIN public.notification_deliveries d ON d.id=i.delivery_id
    JOIN public.notifications n ON n.id=d.notification_id
    WHERE i.digest_id=p_digest AND n.state='unread'
      AND becomuna_auth.notification_email_title(n.kind,n.payload) IS NOT NULL
      AND becomuna_auth.notification_email_wanted(n.person_id,n.kind,n.payload);
  END IF;
  v_destination:=becomuna_auth.notification_email_destination(v_digest.person_id);
  v_reason:=CASE
    WHEN cardinality(v_items)=0 THEN 'nothing_to_send'
    WHEN v_destination IS NULL THEN 'no_destination'
  END;
  IF v_reason IS NOT NULL THEN
    UPDATE public.notification_digests SET state='suppressed' WHERE id=p_digest;
    INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'notification.digest.invalidated','notification_digest',p_digest,now(),
      jsonb_build_object('claimId',p_claim::text,'reason',v_reason));
    RETURN;
  END IF;
  IF v_count>=4 OR v_first<=now()-interval '20 hours' THEN
    UPDATE public.notification_digests SET state='failed' WHERE id=p_digest;
    INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'notification.digest.invalidated','notification_digest',p_digest,now(),
      jsonb_build_object('claimId',p_claim::text,'reason','retry_exhausted'));
    RETURN;
  END IF;
  SELECT ARRAY(
    SELECT (SELECT alert.title FROM becomuna_auth.notification_alert_text(n.id,'email') alert)
    FROM unnest(v_items) WITH ORDINALITY AS item(delivery_id,position)
    JOIN public.notification_deliveries d ON d.id=item.delivery_id
    JOIN public.notifications n ON n.id=d.notification_id
    ORDER BY item.position LIMIT 20) INTO v_titles;
  v_attempt:=gen_random_uuid();
  -- Commit uncertainty BEFORE releasing the content. A crash cannot requeue it.
  UPDATE public.notification_digests SET state='unconfirmed',attempted_at=now() WHERE id=p_digest;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(v_attempt,'notification.digest.attempt_started','notification_digest',p_digest,now(),
    jsonb_build_object('claimId',p_claim::text,'provider',p_provider,'attemptNo',v_count+1,
      'destination',v_destination,'items',to_jsonb(v_items)));
  RETURN QUERY SELECT v_attempt,p_provider,v_destination,v_digest.cadence,v_titles,
    greatest(cardinality(v_items)-20,0),'notification-digest/'||p_digest::text;
END $$;
