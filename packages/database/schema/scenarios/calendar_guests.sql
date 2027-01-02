-- 0197: an organizer invites people by email address. A known address invites
-- the person; any other becomes a guest of that event only. Guests are told by
-- email, answer with their link, and never become people or prospects. Drafts
-- tell nobody. Rolled back.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO organizations(id,name,status) VALUES
  ('f9700000-0000-4000-8000-000000000001','Guest owner','active'),
  ('f9700000-0000-4000-8000-000000000002','Guest outsider','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f9700000-0000-4000-8000-000000000011','Event','Organizer','active'),
  ('f9700000-0000-4000-8000-000000000012','Event','Member','active'),
  ('f9700000-0000-4000-8000-000000000013','Event','Guest','active'),
  ('f9700000-0000-4000-8000-000000000014','Other','Person','active');
INSERT INTO sites(id,owner_id,name,kind,timezone,status) VALUES
  ('f9700000-0000-4000-8000-000000000021','f9700000-0000-4000-8000-000000000001','Guest hall','physical','UTC','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES
  ('f9700000-0000-4000-8000-000000000022','f9700000-0000-4000-8000-000000000001','Guest operation','community_learning','active'),
  ('f9700000-0000-4000-8000-000000000023','f9700000-0000-4000-8000-000000000002','Outsider operation','community_learning','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
  (gen_random_uuid(),'f9700000-0000-4000-8000-000000000022','f9700000-0000-4000-8000-000000000021',now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,kind) VALUES
  ('f9700000-0000-4000-8000-000000000031','f9700000-0000-4000-8000-000000000001','organization'),
  ('f9700000-0000-4000-8000-000000000032','f9700000-0000-4000-8000-000000000002','organization');
INSERT INTO entity_refs(id,operation_id,kind) VALUES
  ('f9700000-0000-4000-8000-000000000033','f9700000-0000-4000-8000-000000000022','operation');
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name)
  VALUES (gen_random_uuid(),'f9700000-0000-4000-8000-000000000012','f9700000-0000-4000-8000-000000000022','Event Member');
SELECT becomuna_auth.ensure_permission('manage_organization');
INSERT INTO roles(id,code,name) VALUES
  ('f9700000-0000-4000-8000-000000000041','fixture_guest_organizer','Event organizer fixture');
INSERT INTO role_permissions(id,role_id,permission_id)
  SELECT gen_random_uuid(),'f9700000-0000-4000-8000-000000000041',id FROM permissions WHERE code='manage_organization';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  ('f9700000-0000-4000-8000-000000000051','f9700000-0000-4000-8000-000000000011','f9700000-0000-4000-8000-000000000041','f9700000-0000-4000-8000-000000000031',now()-interval '1 day');
INSERT INTO calendars(id,operation_id,name,timezone,owner_person_id) VALUES
  ('f9700000-0000-4000-8000-000000000061','f9700000-0000-4000-8000-000000000022','Operation calendar','UTC',NULL);

-- Events: 71 public, 72 members, 73 invited, 74 draft public.
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
SELECT ('f9700000-0000-4000-8000-0000000000'||n)::uuid,
  'f9700000-0000-4000-8000-000000000061',
  'Event '||n,'community_event',now()+interval '2 days',now()+interval '2 days 1 hour','scheduled'
FROM generate_series(71,74) n;
INSERT INTO interest_events(id,event_id,title,purpose,visibility,publication_state,site_id)
SELECT ('f9700000-0000-4000-8000-0000000001'||n)::uuid,
  ('f9700000-0000-4000-8000-0000000000'||n)::uuid,
  'Event '||n,'community',
  CASE n WHEN 72 THEN 'members' WHEN 73 THEN 'invited' ELSE 'public' END,
  CASE n WHEN 74 THEN 'draft' ELSE 'published' END,
  'f9700000-0000-4000-8000-000000000021'
FROM generate_series(71,74) n;
INSERT INTO calendar_participants(id,event_id,person_id,role,response_state)
  VALUES ('f9700000-0000-4000-8000-000000000081','f9700000-0000-4000-8000-000000000073',
    'f9700000-0000-4000-8000-000000000013','invitee','invited');

DO $$
DECLARE n integer; account uuid; self uuid; session uuid;
BEGIN
  FOR n IN 1..4 LOOP
    account:=('f9700000-0000-4000-8000-00000000009'||n)::uuid;
    self:=('f9700000-0000-4000-8000-0000000000a'||n)::uuid;
    session:=('f9700000-0000-4000-8000-0000000000b'||n)::uuid;
    INSERT INTO accounts(id,status) VALUES (account,'active');
    INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
      VALUES (self,account,('f9700000-0000-4000-8000-00000000001'||n)::uuid,'self',now()-interval '1 hour');
    INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
      VALUES (session,account,'fixture-guest-'||n,now()+interval '1 hour',
        ('f9700000-0000-4000-8000-00000000001'||n)::uuid,self,now()-interval '1 minute',now(),'password');
    INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
      VALUES (gen_random_uuid(),session,account,('f9700000-0000-4000-8000-00000000001'||n)::uuid,self,'self','self',now()-interval '1 minute');
  END LOOP;
END $$;

CREATE FUNCTION pg_temp.refuses(p_sql text,p_state text,p_label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE observed text;
BEGIN
  BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN observed:=SQLSTATE; END;
  IF observed IS DISTINCT FROM p_state THEN
    RAISE EXCEPTION '% expected % observed %',p_label,p_state,COALESCE(observed,'success');
  END IF;
END $$;
CREATE FUNCTION pg_temp.expect(p_actual text,p_expected text,p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION '% expected % observed %',p_label,p_expected,p_actual;
  END IF;
END $$;
CREATE FUNCTION pg_temp.act(p_person integer) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('becomuna.actor_person_id','f9700000-0000-4000-8000-00000000001'||p_person,true);
END $$;

-- 1 organizer, 2 member of the operation, 3 unrelated person with an account.
INSERT INTO person_contacts(id,person_id,kind,value,verified_at) VALUES
  (gen_random_uuid(),'f9700000-0000-4000-8000-000000000011','email','organizer@example.org',now()),
  (gen_random_uuid(),'f9700000-0000-4000-8000-000000000012','email','Member@Example.org',now()),
  (gen_random_uuid(),'f9700000-0000-4000-8000-000000000013','email','stranger@example.org',now());

CREATE FUNCTION pg_temp.invite(p_person integer,p_event text,p_email text) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT coalesce(''person:''||invited_person_id,''guest'') FROM becomuna_auth.invite_calendar_guest(%L,%L,%L,%L)',
    'f9700000-0000-4000-8000-0000000000b'||p_person,'fixture-guest-'||p_person,p_event,p_email)
$$;
CREATE FUNCTION pg_temp.run(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text; BEGIN EXECUTE p_sql INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.guests(p_event text) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(email||' '||response_state||' '||email_state,',' ORDER BY email),'none')
  FROM becomuna_auth.calendar_event_guests(p_event::uuid)
$$;

SELECT set_config('scenario.people',(SELECT count(*) FROM persons)::text,true),
  set_config('scenario.prospects',(SELECT count(*) FROM prospects)::text,true);

SET LOCAL ROLE becomuna_app;
SELECT pg_temp.act(1);
-- A members event accepts an outside guest; visibility does not matter.
SELECT pg_temp.expect(pg_temp.run(pg_temp.invite(1,'f9700000-0000-4000-8000-000000000172',' Visitor@Partner.example.com ')),'guest','outside address');
SELECT pg_temp.expect(pg_temp.run(pg_temp.invite(1,'f9700000-0000-4000-8000-000000000172','visitor@partner.example.com')),'guest','repeat');
SELECT pg_temp.expect(pg_temp.guests('f9700000-0000-4000-8000-000000000172'),'visitor@partner.example.com invited queued','one guest, one email');
-- A member's address invites the member; another account's address does not
-- reveal that the account exists.
SELECT pg_temp.expect(pg_temp.run(pg_temp.invite(1,'f9700000-0000-4000-8000-000000000172','member@example.org')),'person:f9700000-0000-4000-8000-000000000012','member address');
SELECT pg_temp.expect(pg_temp.run(pg_temp.invite(1,'f9700000-0000-4000-8000-000000000172','stranger@example.org')),'guest','unrelated account');
SELECT pg_temp.refuses(pg_temp.invite(1,'f9700000-0000-4000-8000-000000000172','organizer@example.org'),'23514','organizer address');
SELECT pg_temp.refuses(pg_temp.invite(1,'f9700000-0000-4000-8000-000000000172','not an address'),'23514','invalid address');
SELECT pg_temp.refuses(pg_temp.invite(1,'f9700000-0000-4000-8000-000000000172',E'a@b.example\nBcc: c@d.example'),'23514','header injection');
-- A draft keeps its guests waiting.
SELECT pg_temp.expect(pg_temp.run(pg_temp.invite(1,'f9700000-0000-4000-8000-000000000174','visitor@partner.example.com')),'guest','draft guest');
SELECT pg_temp.expect(pg_temp.guests('f9700000-0000-4000-8000-000000000174'),'visitor@partner.example.com invited waiting','draft sends nothing');
-- Nobody else reads or changes the list, and the tables stay closed.
SELECT pg_temp.act(3);
DO $$ DECLARE observed text; BEGIN
  BEGIN observed:=pg_temp.guests('f9700000-0000-4000-8000-000000000172');
  EXCEPTION WHEN insufficient_privilege THEN observed:='none'; END;
  PERFORM pg_temp.expect(observed,'none','another person');
END $$;
SELECT pg_temp.refuses(pg_temp.invite(3,'f9700000-0000-4000-8000-000000000172','x@partner.example.com'),
  '02000','another person invites');
SELECT pg_temp.refuses('SELECT access_token FROM public.calendar_guests','42501','guest table');
SELECT pg_temp.refuses('SELECT * FROM becomuna_auth.claim_calendar_guest_delivery(gen_random_uuid(),''resend'')','42501','application dispatch');
RESET ROLE;

SELECT pg_temp.expect((SELECT count(*) FROM persons)::text,current_setting('scenario.people'),'no new person');
SELECT pg_temp.expect((SELECT count(*) FROM prospects)::text,current_setting('scenario.prospects'),'no new prospect');

-- Dispatch: the invitation is sent once with the event as it is now.
CREATE TEMP TABLE sent(kind text,destination text,sequence integer,token uuid,content jsonb,delivery uuid);
CREATE FUNCTION pg_temp.dispatch(p_state text) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE c record; a record; n integer:=0; claim uuid;
BEGIN
  LOOP
    claim:=gen_random_uuid();
    SELECT * INTO c FROM becomuna_auth.claim_calendar_guest_delivery(claim,'fixture');
    EXIT WHEN NOT FOUND;
    SELECT * INTO a FROM becomuna_auth.begin_calendar_guest_delivery(c.delivery_id,claim,'fixture');
    CONTINUE WHEN NOT FOUND;
    INSERT INTO sent VALUES (a.kind,a.destination,a.sequence,a.access_token,a.content,c.delivery_id);
    IF NOT becomuna_auth.record_calendar_guest_delivery_outcome(c.delivery_id,claim,a.attempt_id,'fixture',p_state,
      CASE WHEN p_state='accepted' THEN replace(a.attempt_id::text,'-','') END,false) THEN
      RAISE EXCEPTION 'outcome not recorded';
    END IF;
    n:=n+1;
  END LOOP;
  RETURN n;
END $$;
SELECT pg_temp.expect(pg_temp.dispatch('accepted')::text,'2','two invitations');
SELECT pg_temp.expect(pg_temp.dispatch('accepted')::text,'0','nothing is sent twice');
SELECT pg_temp.expect((SELECT kind||' '||sequence||' '||(content->>'title')||' '||(content->>'organizationName')
  FROM sent WHERE destination='visitor@partner.example.com'),'invitation 0 Event 72 Guest owner','invitation content');
SELECT set_config('scenario.token',(SELECT token::text FROM sent WHERE destination='visitor@partner.example.com'),true);
SELECT set_config('scenario.stranger',(SELECT token::text FROM sent WHERE destination='stranger@example.org'),true);

-- The link alone shows and answers the event, with no signed-in person.
SELECT set_config('becomuna.actor_person_id','',true);
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.expect((SELECT title||' '||response_state||' '||can_respond||' '||location_name
  FROM becomuna_auth.calendar_guest_invitation(current_setting('scenario.token')::uuid)),'Event 72 invited true Guest hall','guest view');
SELECT pg_temp.expect((SELECT count(*)::text FROM becomuna_auth.calendar_guest_invitation(gen_random_uuid())),'0','unknown token');
SELECT pg_temp.expect(becomuna_auth.answer_calendar_guest_invitation(current_setting('scenario.token')::uuid,'accepted')::text,'true','guest accepts');
SELECT pg_temp.expect(becomuna_auth.answer_calendar_guest_invitation(gen_random_uuid(),'accepted')::text,'false','unknown token answers nothing');
SELECT pg_temp.refuses(format('SELECT becomuna_auth.answer_calendar_guest_invitation(%L,%L)',current_setting('scenario.token'),'maybe'),'23514','unknown answer');
SELECT pg_temp.expect(becomuna_auth.block_calendar_guest_email(current_setting('scenario.stranger')::uuid)::text,'true','guest stops email');
SELECT pg_temp.act(1);
SELECT pg_temp.expect(pg_temp.guests('f9700000-0000-4000-8000-000000000172'),
  'stranger@example.org invited sent,visitor@partner.example.com accepted sent','organizer sees the answer');
RESET ROLE;

-- Two moves before the next pass are one update with the final time; new
-- times ask again, and the blocked address gets nothing.
UPDATE calendar_events SET starts_at=starts_at+interval '1 day',ends_at=ends_at+interval '1 day' WHERE id='f9700000-0000-4000-8000-000000000072';
UPDATE calendar_events SET title='Moved 72' WHERE id='f9700000-0000-4000-8000-000000000072';
SELECT pg_temp.expect((SELECT response_state FROM calendar_guests WHERE email='visitor@partner.example.com' AND event_id='f9700000-0000-4000-8000-000000000072'),'invited','new times ask again');
SELECT pg_temp.expect(pg_temp.dispatch('accepted')::text,'1','one update');
SELECT pg_temp.expect((SELECT kind||' '||(content->>'title') FROM sent WHERE sequence=1),'update Moved 72','update content');
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.expect((SELECT email_state FROM becomuna_auth.calendar_event_guests('f9700000-0000-4000-8000-000000000172') WHERE email='stranger@example.org'),'not_delivered','blocked address shows');

-- An account holder invited by email sees the event on their own calendar,
-- without the other guests, and answers it there. Nobody else does.
SELECT pg_temp.act(3);
SELECT pg_temp.expect((SELECT string_agg(source_kind||' '||response_state,',') FROM becomuna_auth.my_calendar_range(now(),now()+interval '9 days')
  WHERE event_id='f9700000-0000-4000-8000-000000000072'),'event invited','guest calendar');
SELECT pg_temp.expect((SELECT count(*)::text FROM becomuna_auth.my_calendar_range(now(),now()+interval '9 days')
  WHERE event_id='f9700000-0000-4000-8000-000000000074'),'0','draft stays off');
SELECT pg_temp.expect((SELECT string_agg(p->>'personId'||' '||(p->>'role'),',') FROM becomuna_auth.my_calendar_event('f9700000-0000-4000-8000-000000000072') e,jsonb_array_elements(e.participants) p),
  'f9700000-0000-4000-8000-000000000013 invitee','guest event');
SELECT pg_temp.expect((SELECT p->>'responseState' FROM becomuna_auth.respond_my_calendar_invitation('f9700000-0000-4000-8000-0000000000b3','fixture-guest-3','f9700000-0000-4000-8000-000000000072','accepted') e,jsonb_array_elements(e.participants) p),'accepted','guest answers');
SELECT pg_temp.expect((SELECT count(*)::text FROM becomuna_auth.my_calendar_event_link('f9700000-0000-4000-8000-000000000072')),'1','guest meeting link');
SELECT pg_temp.expect((SELECT count(*)::text FROM becomuna_auth.my_calendar_online_meetings('f9700000-0000-4000-8000-0000000000b3','fixture-guest-3',ARRAY['f9700000-0000-4000-8000-000000000072']::uuid[])),'0','no hosted video');
-- With Becomuna video on the event, the guest may join it, as a participant;
-- someone not invited may not, nor the guest once they decline.
RESET ROLE;
SELECT pg_temp.expect((SELECT attendee||' '||organizer||' '||presenter FROM becomuna_auth.organization_event_meeting_access('f9700000-0000-4000-8000-000000000013','f9700000-0000-4000-8000-000000000072')),'true false false','guest joins video');
SELECT pg_temp.act(4);
SELECT pg_temp.expect((SELECT attendee||' '||organizer FROM becomuna_auth.organization_event_meeting_access('f9700000-0000-4000-8000-000000000014','f9700000-0000-4000-8000-000000000072')),'false false','not invited to video');
SELECT pg_temp.act(3);
SAVEPOINT declined;
UPDATE calendar_guests SET response_state='declined' WHERE email='stranger@example.org' AND event_id='f9700000-0000-4000-8000-000000000072';
SELECT pg_temp.expect((SELECT attendee::text FROM becomuna_auth.organization_event_meeting_access('f9700000-0000-4000-8000-000000000013','f9700000-0000-4000-8000-000000000072')),'false','declined guest stays out');
ROLLBACK TO declined;
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.refuses('SELECT * FROM becomuna_auth.calendar_guest_invitations_of(''f9700000-0000-4000-8000-000000000013'')','42501','private guest lookup');
SELECT pg_temp.refuses('SELECT * FROM becomuna_auth.my_calendar_guest_invitations()','42501','private helper');
SELECT pg_temp.act(4);
SELECT pg_temp.expect((SELECT count(*)::text FROM becomuna_auth.my_calendar_event('f9700000-0000-4000-8000-000000000072')),'0','not invited');
SELECT pg_temp.refuses('SELECT * FROM becomuna_auth.respond_my_calendar_invitation(''f9700000-0000-4000-8000-0000000000b4'',''fixture-guest-4'',''f9700000-0000-4000-8000-000000000072'',''accepted'')','42501','not invited answers');
SELECT pg_temp.act(1);
SELECT pg_temp.expect((SELECT response_state FROM becomuna_auth.calendar_event_guests('f9700000-0000-4000-8000-000000000172') WHERE email='stranger@example.org'),'accepted','organizer sees the answer');
RESET ROLE;

-- Publication invites waiting guests; cancelling before anything is sent
-- sends nothing.
UPDATE interest_events SET publication_state='published' WHERE id='f9700000-0000-4000-8000-000000000174';
SELECT pg_temp.expect((SELECT string_agg(d.kind||' '||d.state,',') FROM calendar_guest_deliveries d JOIN calendar_guests g ON g.id=d.guest_id
  WHERE g.event_id='f9700000-0000-4000-8000-000000000074'),'invitation queued','publication invites');
UPDATE calendar_events SET state='cancelled' WHERE id='f9700000-0000-4000-8000-000000000074';
SELECT pg_temp.expect(pg_temp.dispatch('accepted')::text,'0','unsent invitation is dropped');

-- Removal tells the guest and ends the link; inviting again issues another.
SELECT set_config('scenario.guest',(SELECT id::text FROM calendar_guests WHERE email='visitor@partner.example.com' AND event_id='f9700000-0000-4000-8000-000000000072'),true);
SET LOCAL ROLE becomuna_app;
SELECT becomuna_auth.remove_calendar_guest('f9700000-0000-4000-8000-0000000000b1','fixture-guest-1','f9700000-0000-4000-8000-000000000172',current_setting('scenario.guest')::uuid);
SELECT becomuna_auth.remove_calendar_guest('f9700000-0000-4000-8000-0000000000b1','fixture-guest-1','f9700000-0000-4000-8000-000000000172',current_setting('scenario.guest')::uuid);
SELECT pg_temp.expect((SELECT count(*)::text FROM becomuna_auth.calendar_guest_invitation(current_setting('scenario.token')::uuid)),'0','removed link');
RESET ROLE;
SELECT pg_temp.expect(pg_temp.dispatch('accepted')::text,'1','one removal');
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.expect(pg_temp.run(pg_temp.invite(1,'f9700000-0000-4000-8000-000000000172','visitor@partner.example.com')),'guest','invited again');
SELECT pg_temp.expect((SELECT count(*)::text FROM becomuna_auth.calendar_guest_invitation(current_setting('scenario.token')::uuid)),'0','old link stays dead');
RESET ROLE;
SELECT pg_temp.expect(pg_temp.dispatch('accepted')::text,'1','second invitation');
-- A bounce marks the address undeliverable.
SELECT pg_temp.expect(becomuna_auth.record_calendar_guest_delivery_receipt(d.id,'fixture','bounce-1',d.provider_ref,clock_timestamp(),'bounced')::text,'true','bounce')
  FROM calendar_guest_deliveries d WHERE d.guest_id=current_setting('scenario.guest')::uuid ORDER BY d.sequence DESC LIMIT 1;
UPDATE calendar_events SET state='cancelled' WHERE id='f9700000-0000-4000-8000-000000000072';
SELECT pg_temp.expect(pg_temp.dispatch('accepted')::text,'0','no email to a bounced or blocked address');

-- A personal appointment: the owner invites, a learner without a verified
-- adult birth date cannot email outsiders.
INSERT INTO calendars(id,name,timezone,owner_person_id) VALUES
  ('f9700000-0000-4000-8000-000000000062','My Calendar','UTC','f9700000-0000-4000-8000-000000000012');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
  ('f9700000-0000-4000-8000-000000000075','f9700000-0000-4000-8000-000000000062','Lunch','meeting',now()+interval '1 day',now()+interval '1 day 1 hour','scheduled');
INSERT INTO calendar_participants(id,event_id,person_id,role) VALUES
  (gen_random_uuid(),'f9700000-0000-4000-8000-000000000075','f9700000-0000-4000-8000-000000000012','organizer');
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.act(2);
SELECT pg_temp.expect(pg_temp.run(pg_temp.invite(2,'f9700000-0000-4000-8000-000000000075','friend@partner.example.com')),'guest','appointment guest');
RESET ROLE;
SELECT pg_temp.expect(pg_temp.dispatch('rejected')::text,'1','appointment invitation');
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.expect(pg_temp.guests('f9700000-0000-4000-8000-000000000075'),'friend@partner.example.com invited not_delivered','a refused email shows');
SELECT pg_temp.act(1);
SELECT pg_temp.refuses(pg_temp.invite(1,'f9700000-0000-4000-8000-000000000075','x@partner.example.com'),'02000','another person''s appointment');
RESET ROLE;
SET LOCAL session_replication_role=replica;
INSERT INTO class_enrollments SELECT (jsonb_populate_record(NULL::class_enrollments,jsonb_build_object(
  'id',gen_random_uuid(),'enrollment_id',gen_random_uuid(),'created_at',now(),'person_id','f9700000-0000-4000-8000-000000000012',
  'operation_id','f9700000-0000-4000-8000-000000000022','class_id',gen_random_uuid(),'deployment_id',gen_random_uuid(),
  'state','active','credit_mode','noncredit','starts_at',now()-interval '1 day'))).*;
SET LOCAL session_replication_role=origin;
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.act(2);
SELECT pg_temp.refuses(pg_temp.invite(2,'f9700000-0000-4000-8000-000000000075','other@partner.example.com'),'23514','learner of unknown age');
RESET ROLE;
UPDATE person_operation_profiles SET birth_date=current_date-interval '30 years' WHERE person_id='f9700000-0000-4000-8000-000000000012';
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.expect(pg_temp.run(pg_temp.invite(2,'f9700000-0000-4000-8000-000000000075','other@partner.example.com')),'guest','adult learner');
RESET ROLE;

ROLLBACK;
\echo 'calendar guests passed (rolled back)'
