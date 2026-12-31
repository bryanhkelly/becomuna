-- Guardians read private messages between staff and their child under 18. Fixtures roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('f7000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Message school','active'), (pg_temp.k(2),'Other school','active');
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
  (pg_temp.k(3),'North hall','physical','UTC','active',pg_temp.k(1)), (pg_temp.k(7),'South hall','physical','UTC','active',pg_temp.k(1));
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(4),pg_temp.k(1),'Message operation','school','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
  (gen_random_uuid(),pg_temp.k(4),pg_temp.k(3),now()-interval '1 day'), (gen_random_uuid(),pg_temp.k(4),pg_temp.k(7),now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,site_id,operation_id,kind) VALUES
  (pg_temp.k(101),pg_temp.k(1),NULL,NULL,'organization'), (pg_temp.k(102),pg_temp.k(2),NULL,NULL,'organization'),
  (pg_temp.k(103),NULL,pg_temp.k(3),NULL,'site'), (pg_temp.k(107),NULL,pg_temp.k(7),NULL,'site'), (pg_temp.k(104),NULL,NULL,pg_temp.k(4),'operation');
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(n), name, 'Fixture', 'active' FROM (VALUES
  (10,'Admin'),(11,'Leader'),(12,'Teacher'),(13,'Facilitator'),(14,'Registrar'),(15,'SouthLeader'),(20,'AdultA'),(21,'AdultB'),(22,'Minor'),(23,'Unknown'),
  (24,'South'),(25,'MinorHelper'),(30,'Guardian'),(31,'Former'),(40,'Outsider')) v(n,name);
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date) SELECT gen_random_uuid(), pg_temp.k(n), pg_temp.k(4), name, born::date FROM (VALUES
  (20,'AdultA','1990-01-01'),(21,'AdultB','1991-01-01'),(22,'Minor','2015-01-01'),(23,'Unknown',NULL),(24,'South','1990-01-01'),(25,'MinorHelper','2012-01-01')) v(n,name,born);
INSERT INTO roles(id,code,name) SELECT gen_random_uuid(), code, code FROM unnest(ARRAY['organization_administrator','site_leader','registrar','teacher','room_facilitator']) code ON CONFLICT (code) DO NOTHING;
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='teacher'),'read_learner');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(), pg_temp.k(n), r.id, pg_temp.k(scope), now()-interval '1 day'
  FROM (VALUES (10,'organization_administrator',101),(11,'site_leader',103),(15,'site_leader',107),(12,'teacher',104),(13,'room_facilitator',103),(14,'registrar',104),
    (25,'room_facilitator',103),(40,'organization_administrator',102)) v(n,code,scope) JOIN roles r ON r.code=v.code;
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(50),pg_temp.k(1),'Message program','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(51),pg_temp.k(50),1,'Fixture','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(52),pg_temp.k(50),'Message offering','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(53),pg_temp.k(52),pg_temp.k(51),1,'{}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(54),pg_temp.k(4),pg_temp.k(53),'North','active'), (pg_temp.k(55),pg_temp.k(4),pg_temp.k(53),'South','active');
INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES (gen_random_uuid(),pg_temp.k(54),pg_temp.k(3)), (gen_random_uuid(),pg_temp.k(55),pg_temp.k(7));
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES (pg_temp.k(56),pg_temp.k(54),'North class','active','onsite',20), (pg_temp.k(57),pg_temp.k(55),'South class','active','onsite',20);
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES (gen_random_uuid(),pg_temp.k(56),pg_temp.k(12),'teacher',now()-interval '1 day');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) SELECT pg_temp.k(200+n), pg_temp.k(n), pg_temp.k(CASE n WHEN 24 THEN 55 ELSE 54 END), 'active', now()-interval '1 day' FROM generate_series(20,25) n;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
  SELECT pg_temp.k(300+n), pg_temp.k(CASE n WHEN 24 THEN 57 ELSE 56 END), pg_temp.k(200+n), pg_temp.k(n), 'active','noncredit',now()-interval '1 day', pg_temp.k(CASE n WHEN 24 THEN 55 ELSE 54 END), pg_temp.k(4) FROM generate_series(20,25) n;
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from,revoked_at) VALUES
  (pg_temp.k(60),pg_temp.k(30),pg_temp.k(22),'{"learning":true}',pg_temp.k(10),now()-interval '1 day',NULL),
  (pg_temp.k(61),pg_temp.k(31),pg_temp.k(22),'{"learning":true}',pg_temp.k(10),now()-interval '1 day',now()-interval '1 hour');
INSERT INTO spaces(id,site_id,name,kind,status) VALUES (pg_temp.k(70),pg_temp.k(3),'Room','classroom','active');
INSERT INTO calendars(id,operation_id,name,timezone) VALUES (pg_temp.k(71),pg_temp.k(4),'Fixture','UTC');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES (pg_temp.k(72),pg_temp.k(71),'Session','instruction',now()+interval '1 day',now()+interval '25 hours','scheduled');
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES (pg_temp.k(73),pg_temp.k(56),'onsite',pg_temp.k(72),'scheduled');
INSERT INTO supervision_blocks(id,operation_id,event_id,space_id) VALUES (pg_temp.k(74),pg_temp.k(4),pg_temp.k(72),pg_temp.k(70));
INSERT INTO staff_assignments(id,operation_id,person_id,role,valid_from) VALUES (pg_temp.k(75),pg_temp.k(4),pg_temp.k(13),'facilitator',now()-interval '1 day');
INSERT INTO supervision_staff(id,block_id,person_id,role,staff_assignment_id,operation_id,assigned_by,assigned_at) VALUES (pg_temp.k(76),pg_temp.k(74),pg_temp.k(13),'primary',pg_temp.k(75),pg_temp.k(4),pg_temp.k(10),now());
INSERT INTO accounts(id,status) SELECT pg_temp.k(400+n),'active' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) SELECT pg_temp.k(500+n),pg_temp.k(400+n),pg_temp.k(n),'self',now()-interval '1 hour' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(600+n),pg_temp.k(400+n),'fixture-message-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(500+n),now()-interval '1 minute',now(),'password' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(600+n),pg_temp.k(400+n),pg_temp.k(n),pg_temp.k(500+n),'self','self',now()-interval '1 minute' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));

CREATE FUNCTION pg_temp.act(n integer) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('becomuna.actor_person_id', pg_temp.k(n)::text, true) $$;
CREATE FUNCTION pg_temp.begin_thread(p_from integer, p_to integer, p_thread integer) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN becomuna_auth.start_private_thread(pg_temp.k(600+p_from),'fixture-message-'||p_from,pg_temp.k(1),pg_temp.k(p_to),
    pg_temp.k(p_thread),pg_temp.k(p_thread+1),pg_temp.k(p_thread+2),pg_temp.k(p_thread+3),pg_temp.k(p_thread+4),'Hello','First message');
END $$;
CREATE FUNCTION pg_temp.refused(p_sql text, p_state text, p_why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> p_state THEN RAISE EXCEPTION '%: expected %, got % %', p_why, p_state, SQLSTATE, SQLERRM; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'allowed: %', p_why;
END $$;
-- 32 has authority only over conferences; 33 is Minor's guardian and also a facilitator who works with them.
INSERT INTO persons(id,given_name,family_name,status) VALUES (pg_temp.k(32),'Conference','Fixture','active'), (pg_temp.k(33),'ParentStaff','Fixture','active');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(),pg_temp.k(33),r.id,pg_temp.k(101),now()-interval '1 day' FROM roles r WHERE r.code='organization_administrator';
INSERT INTO accounts(id,status) SELECT pg_temp.k(400+n),'active' FROM generate_series(32,33) n;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) SELECT pg_temp.k(500+n),pg_temp.k(400+n),pg_temp.k(n),'self',now()-interval '1 hour' FROM generate_series(32,33) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(600+n),pg_temp.k(400+n),'fixture-message-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(500+n),now()-interval '1 minute',now(),'password' FROM generate_series(32,33) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(600+n),pg_temp.k(400+n),pg_temp.k(n),pg_temp.k(500+n),'self','self',now()-interval '1 minute' FROM generate_series(32,33) n;
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES
  (pg_temp.k(62),pg_temp.k(32),pg_temp.k(22),'{"conference":true}',pg_temp.k(10),now()-interval '1 day'),
  (pg_temp.k(63),pg_temp.k(33),pg_temp.k(22),'{"learning":true}',pg_temp.k(10),now()-interval '1 day'),
  (pg_temp.k(64),pg_temp.k(30),pg_temp.k(20),'{"learning":true}',pg_temp.k(10),now()-interval '1 day'),
  (pg_temp.k(65),pg_temp.k(30),pg_temp.k(23),'{"learning":true}',pg_temp.k(10),now()-interval '1 day');
-- One that began before guardians could read, without the notice.
INSERT INTO communication_threads(id,scope_id,subject,thread_kind,created_by) VALUES (pg_temp.k(1900),pg_temp.k(101),'Earlier','private',pg_temp.k(12));
INSERT INTO communication_participants(id,thread_id,person_id) VALUES (gen_random_uuid(),pg_temp.k(1900),pg_temp.k(12)), (gen_random_uuid(),pg_temp.k(1900),pg_temp.k(22));
INSERT INTO communication_messages(id,thread_id,sender_id,body,sent_at) VALUES (pg_temp.k(1901),pg_temp.k(1900),pg_temp.k(12),'Before',now());

CREATE FUNCTION pg_temp.child_threads(n integer, child integer) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(n);
  RETURN (SELECT string_agg(right(thread_id::text,4)||':'||staff_name,',' ORDER BY thread_id)
    FROM becomuna_auth.list_child_private_threads(pg_temp.k(600+n),'fixture-message-'||n,pg_temp.k(child),50,NULL));
END $$;
CREATE FUNCTION pg_temp.child_messages(n integer, child integer, thread integer) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(n);
  RETURN (SELECT string_agg(author_name||':'||body,',' ORDER BY message_id)
    FROM becomuna_auth.list_child_private_messages(pg_temp.k(600+n),'fixture-message-'||n,pg_temp.k(child),pg_temp.k(thread),50,NULL));
END $$;
CREATE FUNCTION pg_temp.said(p_ok boolean, p_why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p_ok IS NOT TRUE THEN RAISE EXCEPTION '%', p_why; END IF; END $$;
SET LOCAL ROLE becomuna_app;

-- Both people are told before they write, and it is said only of this pair.
DO $$
DECLARE expected record; seen text;
BEGIN
  FOR expected IN SELECT * FROM (VALUES
    (12,'Minor,MinorHelper,Unknown'), (22,'Admin,Facilitator,Leader,Registrar,Teacher'),
    (20,NULL), (30,NULL), (33,'MinorHelper,Unknown')) v(n,people) LOOP
    PERFORM pg_temp.act(expected.n);
    SELECT string_agg(split_part(display_name,' ',1),',' ORDER BY split_part(display_name,' ',1)) INTO seen
    FROM becomuna_auth.private_message_contacts(pg_temp.k(600+expected.n),'fixture-message-'||expected.n,pg_temp.k(1),NULL,NULL,100,NULL)
    WHERE guardians_can_read;
    PERFORM pg_temp.said(seen IS NOT DISTINCT FROM expected.people, format('told about guardians: %s expected %s, saw %s',expected.n,expected.people,seen));
  END LOOP;
  PERFORM pg_temp.act(12);
  SELECT string_agg(display_name,',' ORDER BY display_name) INTO seen FROM becomuna_auth.class_message_contacts(
    pg_temp.k(612),'fixture-message-12',pg_temp.k(56),100,NULL) WHERE guardians_can_read;
  PERFORM pg_temp.said(seen='Minor,MinorHelper,Unknown','class contacts say '||coalesce(seen,'nobody'));
END $$;

SELECT pg_temp.begin_thread(12,22,1000), pg_temp.begin_thread(22,13,1100), pg_temp.begin_thread(12,20,1200),
  pg_temp.begin_thread(12,30,1300), pg_temp.begin_thread(22,30,1400), pg_temp.begin_thread(12,13,1500), pg_temp.begin_thread(22,33,1600),
  pg_temp.begin_thread(12,23,1800);
SELECT pg_temp.act(22);
-- Started from the class instead, which is no way around it.
SELECT becomuna_auth.start_private_class_thread(pg_temp.k(622),'fixture-message-22',pg_temp.k(56),pg_temp.k(12),
  pg_temp.k(1700),pg_temp.k(1701),pg_temp.k(1702),pg_temp.k(1703),pg_temp.k(1704),'Class','From class');

DO $$
DECLARE n integer; q text;
BEGIN
  -- Only staff and child, only new ones: not the earlier one, the child's with a guardian, or anyone else's.
  PERFORM pg_temp.said(pg_temp.child_threads(30,22)='1000:Teacher Fixture,1100:Facilitator Fixture,1700:Teacher Fixture','the guardian sees '||coalesce(pg_temp.child_threads(30,22),'none'));
  PERFORM pg_temp.said(pg_temp.child_threads(33,22)=pg_temp.child_threads(30,22),'a guardian who is also staff sees something else');
  PERFORM pg_temp.said(pg_temp.child_threads(30,20) IS NULL,'an adult learner''s conversation is shown');
  PERFORM pg_temp.said(pg_temp.child_threads(30,23)='1800:Teacher Fixture','a child without a birth date');
  PERFORM pg_temp.said(pg_temp.child_messages(30,22,1000)='Teacher Fixture:First message','the guardian cannot read');
  -- Everyone else, another child's address, and the ones left out.
  FOREACH n IN ARRAY ARRAY[10,12,20,31,32,40] LOOP
    PERFORM pg_temp.refused(format('SELECT pg_temp.child_threads(%s,22)',n),'42501','not a guardian over learning: '||n);
    PERFORM pg_temp.refused(format('SELECT pg_temp.child_messages(%s,22,1000)',n),'42501','not a guardian over learning reads: '||n);
  END LOOP;
  PERFORM pg_temp.refused('SELECT pg_temp.child_messages(30,23,1000)','42501','another child''s address');
  FOREACH n IN ARRAY ARRAY[1200,1400,1500,1600,1900] LOOP
    PERFORM pg_temp.refused(format('SELECT pg_temp.child_messages(30,22,%s)',n),'42501','a conversation not shared: '||n);
  END LOOP;
  -- Reading only. It is not in the guardian's own inbox, and nothing is marked read.
  PERFORM pg_temp.act(30);
  FOREACH q IN ARRAY ARRAY[
    $q$SELECT becomuna_auth.post_internal_thread_message(pg_temp.k(630),'fixture-message-30',pg_temp.k(1000),pg_temp.k(1010),pg_temp.k(1011),'Hi')$q$,
    $q$SELECT becomuna_auth.mark_internal_message_read(pg_temp.k(630),'fixture-message-30',pg_temp.k(1000),pg_temp.k(1001))$q$,
    $q$SELECT becomuna_auth.set_private_message_block(pg_temp.k(630),'fixture-message-30',pg_temp.k(1000),true)$q$,
    $q$SELECT * FROM becomuna_auth.read_private_thread(pg_temp.k(630),'fixture-message-30',pg_temp.k(1000))$q$,
    $q$SELECT * FROM becomuna_auth.list_internal_thread_messages(pg_temp.k(630),'fixture-message-30',pg_temp.k(1000),50,NULL)$q$,
    $q$SELECT * FROM becomuna_auth.list_message_history(pg_temp.k(630),'fixture-message-30',pg_temp.k(1000),50,NULL)$q$,
    $q$SELECT becomuna_auth.mark_internal_thread_read(pg_temp.k(630),'fixture-message-30',pg_temp.k(1000))$q$,
    $q$SELECT becomuna_auth.set_internal_thread_mark(pg_temp.k(630),'fixture-message-30',pg_temp.k(1000),true,NULL)$q$,
    'SELECT * FROM communication_thread_marks',
    'SELECT becomuna_auth.private_thread_shared_child(pg_temp.k(1000))'] LOOP
    PERFORM pg_temp.refused(q,'42501','a guardian does more than read');
  END LOOP;
  PERFORM pg_temp.said((SELECT count(*) FROM becomuna_auth.list_my_internal_threads(pg_temp.k(630),'fixture-message-30',50,NULL,NULL))=2,'the guardian''s own inbox changed');
  -- The Messages inbox names the other person, what was said and by whom, to the two people in it only.
  PERFORM pg_temp.act(22);
  PERFORM pg_temp.said((SELECT peer_name||'|'||last_author_name||'|'||last_body||'|'||last_is_own||'|'||message_count||'|'||unread_count||'|'||(own_body IS NULL)
    FROM becomuna_auth.list_my_message_inbox(pg_temp.k(622),'fixture-message-22',50,NULL,NULL) WHERE thread_id=pg_temp.k(1000))
    ='Teacher Fixture|Teacher Fixture|First message|false|1|1|true','the inbox row for the child');
  PERFORM pg_temp.said((SELECT class_title||'|'||own_body FROM becomuna_auth.list_my_message_inbox(pg_temp.k(622),'fixture-message-22',50,NULL,NULL)
    WHERE thread_id=pg_temp.k(1700))='North class|From class','the class and what I sent');
  PERFORM pg_temp.said((SELECT author_id FROM becomuna_auth.list_message_history(pg_temp.k(622),'fixture-message-22',pg_temp.k(1000),50,NULL))=pg_temp.k(12),'who wrote it');
  -- Follow up and unread are the reader's own; opening the conversation reads all of it.
  PERFORM becomuna_auth.set_internal_thread_mark(pg_temp.k(622),'fixture-message-22',pg_temp.k(1000),true,NULL);
  PERFORM becomuna_auth.mark_internal_thread_read(pg_temp.k(622),'fixture-message-22',pg_temp.k(1000));
  PERFORM becomuna_auth.set_internal_thread_mark(pg_temp.k(622),'fixture-message-22',pg_temp.k(1000),NULL,true);
  PERFORM pg_temp.said((SELECT follow_up AND marked_unread AND unread_count=0
    FROM becomuna_auth.list_my_message_inbox(pg_temp.k(622),'fixture-message-22',50,NULL,NULL) WHERE thread_id=pg_temp.k(1000)),'follow up and unread together');
  PERFORM becomuna_auth.mark_internal_thread_read(pg_temp.k(622),'fixture-message-22',pg_temp.k(1000));
  PERFORM pg_temp.said((SELECT follow_up AND NOT marked_unread
    FROM becomuna_auth.list_my_message_inbox(pg_temp.k(622),'fixture-message-22',50,NULL,NULL) WHERE thread_id=pg_temp.k(1000)),'reading clears unread only');
  PERFORM pg_temp.act(12);
  PERFORM pg_temp.said((SELECT NOT follow_up AND NOT marked_unread
    FROM becomuna_auth.list_my_message_inbox(pg_temp.k(612),'fixture-message-12',50,NULL,NULL) WHERE thread_id=pg_temp.k(1000)),'the other person sees a mark');
  -- Classes: the teacher teaches one, a learner in it learns there, and the south class is neither's.
  PERFORM pg_temp.said((SELECT string_agg(title||'|'||teaches||'|'||next_session_place,',') FROM becomuna_auth.list_my_message_classes(pg_temp.k(612),'fixture-message-12'))='North class|true|Room','the teacher''s classes');
  PERFORM pg_temp.act(22);
  PERFORM pg_temp.said((SELECT string_agg(title||'|'||teaches,',') FROM becomuna_auth.list_my_message_classes(pg_temp.k(622),'fixture-message-22'))='North class|false','the learner''s classes');
  -- Announcements reach who they were sent to, across classes.
  PERFORM pg_temp.act(12);
  PERFORM becomuna_auth.post_class_announcement(pg_temp.k(612),'fixture-message-12',pg_temp.k(56),pg_temp.k(1950),'Trip','Bring a coat');
  PERFORM pg_temp.said((SELECT is_own AND NOT unread AND notification_id IS NULL FROM becomuna_auth.list_my_class_announcements(pg_temp.k(612),'fixture-message-12',50,NULL)),'the author''s own announcement');
  PERFORM pg_temp.act(22);
  PERFORM pg_temp.said((SELECT unread AND NOT is_own AND class_title='North class' FROM becomuna_auth.list_my_class_announcements(pg_temp.k(622),'fixture-message-22',50,NULL)),'the learner''s announcement');
  PERFORM pg_temp.act(24);
  PERFORM pg_temp.said(NOT EXISTS(SELECT 1 FROM becomuna_auth.list_my_class_announcements(pg_temp.k(624),'fixture-message-24',50,NULL)),'another class sees the announcement');
  -- The notice stays on the conversation for both of them, and only there.
  FOREACH n IN ARRAY ARRAY[12,22] LOOP
    PERFORM pg_temp.act(n);
    PERFORM pg_temp.said((SELECT string_agg(right(thread_id::text,4),',' ORDER BY thread_id) FROM becomuna_auth.list_my_internal_threads(pg_temp.k(600+n),'fixture-message-'||n,50,NULL,NULL)
      WHERE guardians_can_read)=CASE n WHEN 12 THEN '1000,1700,1800' ELSE '1000,1100,1700' END,'the notice is missing or wrong for '||n);
  END LOOP;
  -- A guardian can report; the report goes to managers as any other, and a removed message is gone for them too.
  PERFORM pg_temp.act(30);
  PERFORM becomuna_auth.report_thread_message(pg_temp.k(630),'fixture-message-30',pg_temp.k(1000),pg_temp.k(1001),pg_temp.k(1030),'Not right');
  PERFORM pg_temp.refused($q$SELECT becomuna_auth.report_thread_message(pg_temp.k(630),'fixture-message-30',pg_temp.k(1900),pg_temp.k(1901),pg_temp.k(1031),'Not right')$q$,'42501','reporting what they cannot read');
  PERFORM pg_temp.act(10);
  PERFORM becomuna_auth.decide_message_report(pg_temp.k(610),'fixture-message-10',pg_temp.k(1),pg_temp.k(1030),true,'Against our rules');
  PERFORM pg_temp.said(pg_temp.child_messages(30,22,1000) IS NULL,'a removed message is still shown to the guardian');
END $$;

RESET ROLE;
DO $$ BEGIN
  -- A guardian is told nothing extra by reading or by a new message.
  PERFORM pg_temp.said((SELECT count(*) FROM notifications WHERE person_id=pg_temp.k(30) AND kind<>'announcement')=2,'the guardian was notified about the child''s messages');
END $$;
-- The child leaves the school: still readable. The authority ends: closed at once.
UPDATE enrollments SET state='withdrawn', ends_at=now() WHERE person_id=pg_temp.k(22);
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.said(pg_temp.child_threads(30,22) LIKE '1000:%','leaving the school closed the conversation');
RESET ROLE;
UPDATE guardian_authorities SET revoked_at=now() WHERE id=pg_temp.k(60);
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.refused('SELECT pg_temp.child_messages(30,22,1100)','42501','after the authority ended');
RESET ROLE;
-- The child turns 18: closed, and neither person sees the notice any more.
UPDATE person_operation_profiles SET birth_date=current_date-1-interval '18 years' WHERE person_id=pg_temp.k(22);
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.said(pg_temp.child_threads(33,22) IS NULL,'conversations stay open at 18');
SELECT pg_temp.refused('SELECT pg_temp.child_messages(33,22,1100)','42501','reading at 18');
SELECT pg_temp.act(12);
SELECT pg_temp.said(NOT EXISTS (SELECT 1 FROM becomuna_auth.list_my_internal_threads(pg_temp.k(612),'fixture-message-12',50,NULL,NULL) WHERE guardians_can_read AND thread_id=pg_temp.k(1000)),'the notice stays at 18');
ROLLBACK;
