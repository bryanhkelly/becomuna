-- Email, summary and push name the sender of a message or announcement to
-- someone who may still open it; the text needs a preview choice per channel.
-- Everything else keeps its fixed title. Fixtures roll back.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('f9000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Alert school','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(4),pg_temp.k(1),'Alert operation','school','active');
INSERT INTO entity_refs(id,organization_id,operation_id,kind) VALUES
  (pg_temp.k(101),pg_temp.k(1),NULL,'organization'),(pg_temp.k(104),NULL,pg_temp.k(4),'operation');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  (pg_temp.k(12),'Theo','Marsh','active'),(pg_temp.k(20),'Ada','Bell','active');
INSERT INTO roles(id,code,name) VALUES (gen_random_uuid(),'teacher','teacher') ON CONFLICT (code) DO NOTHING;
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='teacher'),'read_learner');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(12),id,pg_temp.k(104),now()-interval '1 day' FROM roles WHERE code='teacher';
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(50),pg_temp.k(1),'Alert program','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(51),pg_temp.k(50),1,'Fixture','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(52),pg_temp.k(50),'Alert offering','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(53),pg_temp.k(52),pg_temp.k(51),1,'{}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(54),pg_temp.k(4),pg_temp.k(53),'Alert','active');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES (pg_temp.k(56),pg_temp.k(54),'Pottery','active','onsite',20);
INSERT INTO entity_refs(id,class_id,kind) SELECT pg_temp.k(156),pg_temp.k(56),'class'
  WHERE NOT EXISTS (SELECT 1 FROM entity_refs WHERE class_id=pg_temp.k(56));
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES (gen_random_uuid(),pg_temp.k(56),pg_temp.k(12),'teacher',now()-interval '1 day');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES (pg_temp.k(220),pg_temp.k(20),pg_temp.k(54),'active',now()-interval '1 day');
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
  VALUES (pg_temp.k(320),pg_temp.k(56),pg_temp.k(220),pg_temp.k(20),'active','noncredit',now()-interval '1 day',pg_temp.k(54),pg_temp.k(4));
INSERT INTO person_contacts(id,person_id,kind,value,verified_at) VALUES (pg_temp.k(21),pg_temp.k(20),'email','ada.alerts@example.org',now());
INSERT INTO notification_push_subscriptions(id,person_id,endpoint,p256dh,auth)
  VALUES (pg_temp.k(22),pg_temp.k(20),'https://push.example.test/send/alerts',repeat('B',87),repeat('a',22));
INSERT INTO communication_preferences(id,person_id,channel,purpose,state) VALUES (pg_temp.k(23),pg_temp.k(20),'email','communications','opted_in');

-- One conversation outside a class and one in it.
INSERT INTO communication_threads(id,scope_id,subject,thread_kind,created_by) VALUES
  (pg_temp.k(400),pg_temp.k(101),'Kiln','private',pg_temp.k(12)),
  (pg_temp.k(410),(SELECT id FROM entity_refs WHERE class_id=pg_temp.k(56) AND kind='class'),'Glaze','private',pg_temp.k(12));
INSERT INTO communication_participants(id,thread_id,person_id) VALUES
  (pg_temp.k(401),pg_temp.k(400),pg_temp.k(12)),(pg_temp.k(402),pg_temp.k(400),pg_temp.k(20)),
  (pg_temp.k(411),pg_temp.k(410),pg_temp.k(12)),(pg_temp.k(412),pg_temp.k(410),pg_temp.k(20));
INSERT INTO communication_messages(id,thread_id,sender_id,body,sent_at) VALUES
  (pg_temp.k(403),pg_temp.k(400),pg_temp.k(12),E'Bring the red clay\r\n\r\ntomorrow. '||repeat('x',300),now()),
  (pg_temp.k(413),pg_temp.k(410),pg_temp.k(12),'Glaze is dry',now());
INSERT INTO class_announcements(id,class_id,author_person_id,title,body,published_at)
  VALUES (pg_temp.k(420),pg_temp.k(56),pg_temp.k(12),'Studio closes early','Body text',now());
INSERT INTO notifications(id,person_id,kind,payload,state) VALUES
  (pg_temp.k(501),pg_temp.k(20),'message',jsonb_build_object('source','private_message','threadId',pg_temp.k(400),'messageId',pg_temp.k(403)),'unread'),
  (pg_temp.k(502),pg_temp.k(20),'message',jsonb_build_object('source','private_class_message','classId',pg_temp.k(56),'threadId',pg_temp.k(410),'messageId',pg_temp.k(413)),'unread'),
  (pg_temp.k(503),pg_temp.k(20),'announcement',jsonb_build_object('source','class_announcement','classId',pg_temp.k(56),'announcementId',pg_temp.k(420),'family',false),'unread'),
  -- The same conversation, but as the reply to a child's own safety alert.
  (pg_temp.k(504),pg_temp.k(20),'message',jsonb_build_object('source','safety_alert_reply','threadId',pg_temp.k(400),'messageId',pg_temp.k(403)),'unread');

CREATE FUNCTION pg_temp.expect(p_notification integer,p_channel text,p_title text,p_preview text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE a record;
BEGIN
  SELECT * INTO STRICT a FROM becomuna_auth.notification_alert_text(pg_temp.k(p_notification),p_channel);
  IF a.title IS DISTINCT FROM p_title OR a.preview IS DISTINCT FROM p_preview THEN
    RAISE EXCEPTION 'notification % by %: got %, expected % / %',p_notification,p_channel,row_to_json(a),p_title,p_preview;
  END IF;
END $$;

DO $$
DECLARE c record; m record; e record; long text;
BEGIN
  -- The reply to a child's own safety alert is neither emailed nor pushed.
  IF EXISTS (SELECT 1 FROM notification_deliveries WHERE notification_id=pg_temp.k(504)) THEN
    RAISE EXCEPTION 'a safety alert reply was queued outside the app';
  END IF;

  -- Named without any text while previews are off.
  PERFORM pg_temp.expect(501,'push','New message from Theo Marsh',NULL);
  PERFORM pg_temp.expect(501,'email','New message from Theo Marsh',NULL);
  PERFORM pg_temp.expect(502,'push','New message from Theo Marsh',NULL);
  PERFORM pg_temp.expect(503,'push','New class announcement from Theo Marsh',NULL);
  PERFORM pg_temp.expect(504,'push','New message',NULL);

  -- A preview choice is per channel, one line and short; never for the reply.
  INSERT INTO communication_preferences(id,person_id,channel,purpose,state) VALUES (pg_temp.k(24),pg_temp.k(20),'push','previews','opted_in');
  long:='Bring the red clay tomorrow. '||repeat('x',111)||'…';
  PERFORM pg_temp.expect(501,'push','New message from Theo Marsh',long);
  PERFORM pg_temp.expect(501,'email','New message from Theo Marsh',NULL);
  PERFORM pg_temp.expect(502,'push','New message from Theo Marsh','Glaze is dry');
  PERFORM pg_temp.expect(503,'push','New class announcement from Theo Marsh','Studio closes early');
  PERFORM pg_temp.expect(504,'push','New message',NULL);

  -- Every other kind keeps its fixed title, previews on or not.
  INSERT INTO notifications(id,person_id,kind,payload,state) VALUES (pg_temp.k(505),pg_temp.k(20),'academic',
    jsonb_build_object('source','grade','event','missing','evaluationId',pg_temp.k(1),'revisionId',pg_temp.k(1),'classId',pg_temp.k(56),'hasFeedback',false,'family',false),'unread');
  PERFORM pg_temp.expect(505,'push','Missing work',NULL);

  -- The push and the email carry it through the sender's own functions.
  -- The API sends with its own role; the worker role reads the email below.
  UPDATE notification_deliveries SET created_at=now()-interval '20 minutes' WHERE notification_id=pg_temp.k(501);
  SET LOCAL ROLE becomuna_api_email;
  SELECT * INTO c FROM becomuna_auth.claim_notification_push(gen_random_uuid());
  SELECT * INTO m FROM becomuna_auth.notification_push_message(c.delivery_id,c.claim_id);
  IF m.notification_id IS DISTINCT FROM pg_temp.k(501) OR m.title<>'New message from Theo Marsh' OR m.preview IS DISTINCT FROM long THEN
    RAISE EXCEPTION 'unexpected push %',row_to_json(m);
  END IF;
  SET LOCAL ROLE becomuna_communications_worker;
  SELECT * INTO c FROM becomuna_auth.claim_notification_delivery(gen_random_uuid(),'resend');
  IF NOT has_function_privilege('becomuna_api_email','becomuna_auth.begin_notification_delivery(uuid,uuid,text)','EXECUTE')
     OR NOT has_function_privilege('becomuna_communications_worker','becomuna_auth.notification_push_message(uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'a sending role lost a function it sends with';
  END IF;
  SELECT * INTO e FROM becomuna_auth.begin_notification_delivery(c.delivery_id,c.claim_id,'resend');
  IF e.subject IS DISTINCT FROM 'New message from Theo Marsh' OR e.preview IS NOT NULL OR e.message_class<>'activity' THEN
    RAISE EXCEPTION 'unexpected email %',row_to_json(e);
  END IF;
  BEGIN
    PERFORM * FROM becomuna_auth.notification_alert_text(pg_temp.k(501),'push');
    RAISE EXCEPTION 'worker read alert text without a claim';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
  SET LOCAL ROLE becomuna_app;
  BEGIN
    PERFORM * FROM becomuna_auth.notification_alert_text(pg_temp.k(501),'push');
    RAISE EXCEPTION 'application role read alert text';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;

  -- A summary lists the named titles and no text, even with email previews on.
  INSERT INTO communication_preferences(id,person_id,channel,purpose,state) VALUES (pg_temp.k(25),pg_temp.k(20),'email','previews','opted_in');
  INSERT INTO notification_digest_schedules(id,person_id,cadence,send_at,time_zone,updated_at)
  VALUES (pg_temp.k(26),pg_temp.k(20),'daily','00:00','UTC',now()-interval '3 days');
  UPDATE notification_deliveries SET created_at=now()-interval '2 days'
  WHERE notification_id IN (pg_temp.k(502),pg_temp.k(503)) AND channel='email';
  PERFORM becomuna_auth.assemble_notification_digests(100);
  SET LOCAL ROLE becomuna_communications_worker;
  SELECT * INTO c FROM becomuna_auth.claim_notification_digest(gen_random_uuid(),'resend');
  SELECT * INTO m FROM becomuna_auth.begin_notification_digest(c.digest_id,c.claim_id,'resend');
  RESET ROLE;
  IF (SELECT array_agg(t ORDER BY t) FROM unnest(m.titles) t) IS DISTINCT FROM
     ARRAY['New class announcement from Theo Marsh','New message from Theo Marsh'] THEN
    RAISE EXCEPTION 'unexpected summary %',row_to_json(m);
  END IF;

  -- The name goes with the access: a hidden message, a person who left the
  -- conversation, the end of a class place and a withdrawn announcement.
  UPDATE communication_messages SET hidden_at=now(),hidden_by=pg_temp.k(12),hidden_reason='Fixture' WHERE id=pg_temp.k(403);
  PERFORM pg_temp.expect(501,'push','New message',NULL);
  UPDATE communication_messages SET hidden_at=NULL,hidden_by=NULL,hidden_reason=NULL WHERE id=pg_temp.k(403);
  PERFORM pg_temp.expect(501,'push','New message from Theo Marsh',long);
  UPDATE communication_participants SET revoked_at=now() WHERE id=pg_temp.k(402);
  PERFORM pg_temp.expect(501,'push','New message',NULL);
  UPDATE class_staff_assignments SET valid_to=now() WHERE class_id=pg_temp.k(56);
  PERFORM pg_temp.expect(502,'push','New message',NULL);
  UPDATE class_announcements SET withdrawn_at=now() WHERE id=pg_temp.k(420);
  PERFORM pg_temp.expect(503,'push','New class announcement',NULL);
END $$;
ROLLBACK;
