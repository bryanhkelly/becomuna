-- Reading a message reads its notice; a snoozed notice leaves and returns; a
-- muted conversation or class arrives already read. Fixtures roll back.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('fb000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
SET LOCAL session_replication_role = replica;
INSERT INTO persons(id,given_name,family_name,status) VALUES
  (pg_temp.k(10),'Grace','Bell','active'),(pg_temp.k(11),'Theo','Marsh','active');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity)
  VALUES (pg_temp.k(56),pg_temp.k(54),'Pottery','active','onsite',20);
INSERT INTO communication_threads(id,scope_id,subject,thread_kind,created_by)
  VALUES (pg_temp.k(70),pg_temp.k(71),'Kiln','private',pg_temp.k(11));
INSERT INTO communication_participants(id,thread_id,person_id) VALUES
  (pg_temp.k(72),pg_temp.k(70),pg_temp.k(10)),(pg_temp.k(73),pg_temp.k(70),pg_temp.k(11));
INSERT INTO communication_messages(id,thread_id,sender_id,body,sent_at)
  SELECT pg_temp.k(n),pg_temp.k(70),pg_temp.k(11),'Hello',now() FROM generate_series(80,83) n;
SET LOCAL session_replication_role = origin;

CREATE FUNCTION pg_temp.notice(n integer,p_person integer,p_kind text,p_payload jsonb) RETURNS void LANGUAGE sql AS $$
  INSERT INTO notifications(id,person_id,kind,payload,state,created_at)
  VALUES (pg_temp.k(n),pg_temp.k(p_person),p_kind,p_payload,'unread',now()-make_interval(mins=>200-n)) $$;
CREATE FUNCTION pg_temp.message(n integer) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('source','private_message','threadId',pg_temp.k(70),'messageId',pg_temp.k(n)) $$;
CREATE FUNCTION pg_temp.expect(p_got anyelement,p_wanted anyelement,p_what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p_got IS DISTINCT FROM p_wanted THEN RAISE EXCEPTION '%: got %, wanted %',p_what,p_got,p_wanted; END IF; END $$;
CREATE FUNCTION pg_temp.unread() RETURNS integer LANGUAGE sql AS $$ SELECT becomuna_auth.my_unread_notification_count() $$;
CREATE FUNCTION pg_temp.listed(p_snoozed boolean) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(ltrim(right(id::text,4),'0'),',' ORDER BY position) FROM (
    SELECT f.id, row_number() OVER () AS position
    FROM becomuna_auth.my_notification_feed(50,NULL,false,p_snoozed) f) x $$;
CREATE FUNCTION pg_temp.refused(p_sql text,p_state text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql; RAISE EXCEPTION 'was allowed: %',p_sql USING ERRCODE='P0099';
EXCEPTION WHEN OTHERS THEN IF SQLSTATE <> p_state THEN RAISE; END IF; END $$;

SELECT pg_temp.notice(80,10,'message',pg_temp.message(80));
SELECT pg_temp.notice(81,10,'message',pg_temp.message(81));
SELECT pg_temp.notice(90,10,'announcement',jsonb_build_object('source','class_announcement','classId',pg_temp.k(56),'announcementId',pg_temp.k(91)));
SELECT pg_temp.notice(92,10,'academic',jsonb_build_object('source','grade','event','missing','classId',pg_temp.k(56)));
SELECT pg_temp.notice(95,11,'message',pg_temp.message(82));
SELECT set_config('becomuna.actor_person_id',pg_temp.k(10)::text,true);
SELECT pg_temp.expect(pg_temp.unread(),4,'before anything is read');

-- Opening the conversation reads its notices, and nobody else's.
INSERT INTO communication_read_states(message_id,person_id) SELECT pg_temp.k(n),pg_temp.k(10) FROM generate_series(80,82) n;
SELECT pg_temp.expect(pg_temp.unread(),2,'after the messages are read');
SELECT pg_temp.expect((SELECT state FROM notifications WHERE id=pg_temp.k(95)),'unread','the other reader');

-- A snoozed notice leaves the list and the count, and skips its waiting email.
INSERT INTO notification_deliveries(id,notification_id,channel,state,attempted_at)
  VALUES (pg_temp.k(96),pg_temp.k(90),'email','queued',now())
  ON CONFLICT (id) DO NOTHING;
SET LOCAL ROLE becomuna_app;
SELECT becomuna_auth.snooze_my_notification(pg_temp.k(90),now()+interval '1 hour');
SELECT pg_temp.expect(pg_temp.unread(),1,'while snoozed');
SELECT pg_temp.expect(pg_temp.listed(false),'92,81,80','the list without the snoozed notice');
SELECT pg_temp.expect(pg_temp.listed(true),'90','the snoozed list');
SELECT becomuna_auth.mark_all_my_notifications_read();
SELECT pg_temp.refused(format('SELECT becomuna_auth.snooze_my_notification(%L,now()-interval ''1 minute'')',pg_temp.k(90)),'22023');
SELECT pg_temp.refused(format('SELECT becomuna_auth.snooze_my_notification(%L,now()+interval ''1 hour'')',pg_temp.k(95)),'42501');
RESET ROLE;
SELECT pg_temp.expect((SELECT state FROM notification_deliveries WHERE id=pg_temp.k(96)),'suppressed','the waiting email');
-- It returns at the top, still unread.
UPDATE notifications SET snoozed_until=now()-interval '1 second' WHERE id=pg_temp.k(90);
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.expect(pg_temp.listed(false),'90,92,81,80','the list once it is back');
SELECT pg_temp.expect(pg_temp.unread(),1,'once it is back');

-- Muting reads what is waiting; later updates arrive read, missing work does not.
SELECT becomuna_auth.set_my_notification_mute('class',pg_temp.k(56),true);
SELECT becomuna_auth.set_my_notification_mute('conversation',pg_temp.k(70),true);
SELECT becomuna_auth.set_my_notification_mute('conversation',pg_temp.k(70),true);
SELECT pg_temp.refused(format('SELECT becomuna_auth.set_my_notification_mute(''class'',%L,true)',pg_temp.k(57)),'42501');
SELECT pg_temp.expect((SELECT count(*)::integer FROM becomuna_auth.my_notification_mutes() WHERE title IS NOT NULL),2,'the named mutes');
SELECT pg_temp.expect((SELECT string_agg(ltrim(right(id::text,4),'0'),',' ORDER BY id) FROM becomuna_auth.my_notification_feed(50) WHERE muted),'80,81,90','what is marked muted');
RESET ROLE;
SELECT pg_temp.notice(83,10,'message',pg_temp.message(83));
SELECT pg_temp.notice(97,10,'announcement',jsonb_build_object('source','class_announcement','classId',pg_temp.k(56),'announcementId',pg_temp.k(98)));
SELECT pg_temp.notice(99,10,'academic',jsonb_build_object('source','grade','event','missing','classId',pg_temp.k(56)));
SELECT pg_temp.expect((SELECT string_agg(state,',' ORDER BY id) FROM notifications WHERE id IN (pg_temp.k(83),pg_temp.k(97),pg_temp.k(99))),'read,read,unread','what arrives once muted');
SET LOCAL ROLE becomuna_app;
SELECT becomuna_auth.set_my_notification_mute('class',pg_temp.k(56),false);
SELECT pg_temp.expect((SELECT count(*)::integer FROM becomuna_auth.my_notification_mutes()),1,'after unmuting');
SELECT pg_temp.expect((SELECT count(*)::integer FROM becomuna_auth.my_notification_feed(1,NULL,false,false,pg_temp.k(80))),1,'one notice by id');
SELECT pg_temp.expect((SELECT count(*)::integer FROM becomuna_auth.my_notification_feed(1,NULL,false,false,pg_temp.k(95))),0,'someone else''s notice');
SELECT pg_temp.refused('SELECT 1 FROM notification_mutes','42501');
RESET ROLE;
ROLLBACK;
