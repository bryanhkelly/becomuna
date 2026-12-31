-- How people get into a program: without a chosen rule nothing changes; with
-- one, every way in asks the same judge; staff may place someone past it with
-- a reason; an invitation lets in the person it was sent to. Fixtures roll back.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('f9313000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.same(got text, want text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION '%: expected "%", got "%"', why, want, got; END IF; END $$;
CREATE FUNCTION pg_temp.refused(command text, words text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE command; EXCEPTION WHEN OTHERS THEN
    IF SQLERRM ~ words THEN RETURN; END IF; RAISE EXCEPTION '%: refused with "%"', why, SQLERRM; END;
  RAISE EXCEPTION '%: was accepted', why; END $$;
CREATE FUNCTION pg_temp.act(n integer) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('becomuna.actor_person_id', pg_temp.k(10+n)::text, true) $$;

-- Every function that writes an enrollment is known. A new one has to ask the
-- judge before it is added here.
SELECT pg_temp.same((SELECT string_agg(p.proname, ', ' ORDER BY p.proname COLLATE "C") FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public', 'becomuna_auth') AND p.prosrc ~* 'insert\s+into\s+(public\.)?(class_)?enrollments\M'),
  'claim_class_seat, enroll_class, ensure_program_enrollment, transfer_class', 'functions that enroll');
SELECT pg_temp.same((SELECT string_agg(p.proname, ', ' ORDER BY p.proname COLLATE "C") FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public', 'becomuna_auth') AND p.prosrc ~* '\m(claim_class_seat|ensure_program_enrollment)\s*\(' AND p.proname NOT IN ('claim_class_seat', 'ensure_program_enrollment')),
  'claim_reserved_seat, enroll_class', 'functions that call them');
SELECT pg_temp.same((SELECT string_agg(p.proname, ', ' ORDER BY p.proname COLLATE "C") FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public', 'becomuna_auth') AND p.prosrc ~ 'assert_class_enrollment_eligible\s*\(' AND p.proname <> 'assert_class_enrollment_eligible'),
  'claim_reserved_seat, enroll_class, hold_seat, join_waitlist, transfer_class', 'functions that ask the judge');

INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Harbor College','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(3),pg_temp.k(1),'Harbor learning','school','active');
INSERT INTO entity_refs(id,organization_id,operation_id,kind) VALUES (pg_temp.k(4),NULL,pg_temp.k(3),'operation');
-- 10 staff, 11 and 12 adults, 13 guardian of 14, whose enrollment they handle, 15 waits in line.
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(10+n),name,'Fixture','active'
  FROM (VALUES (0,'Rosa'),(1,'Ana'),(2,'Ben'),(3,'Grace'),(4,'Young'),(5,'Will')) v(n,name);
INSERT INTO declared_birth_dates(person_id,birth_date) SELECT pg_temp.k(10+n), '1980-01-01' FROM generate_series(0,5) n;
INSERT INTO person_contacts(id,person_id,kind,value,verified_at) SELECT gen_random_uuid(),pg_temp.k(10+n),'email',address,checked FROM (VALUES
  (1,'Ana@example.test',now()),(2,'ben@example.test',NULL::timestamptz),(3,'grace@example.test',now())) v(n,address,checked);
INSERT INTO accounts(id,status) SELECT pg_temp.k(50+n),'active' FROM generate_series(0,5) n;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  SELECT pg_temp.k(60+n),pg_temp.k(50+n),pg_temp.k(10+n),'self',now()-interval '1 hour' FROM generate_series(0,5) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(70+n),pg_temp.k(50+n),'policy-'||n,now()+interval '1 hour',pg_temp.k(10+n),pg_temp.k(60+n),now()-interval '1 minute',now(),'password' FROM generate_series(0,5) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT pg_temp.k(80+n),pg_temp.k(70+n),pg_temp.k(50+n),pg_temp.k(10+n),pg_temp.k(60+n),'self','self',now()-interval '1 minute' FROM generate_series(0,5) n;
INSERT INTO roles(id,code,name) VALUES (pg_temp.k(40),'policy_fixture','Enrollment');
INSERT INTO permissions(id,code) VALUES (gen_random_uuid(),'write_enrollment'),(gen_random_uuid(),'guardian_relationship') ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id) SELECT gen_random_uuid(),pg_temp.k(40),id FROM permissions WHERE code='write_enrollment';
INSERT INTO roles(id,code,name) VALUES (pg_temp.k(41),'guardian','Guardian') ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id) SELECT gen_random_uuid(),r.id,p.id FROM roles r, permissions p WHERE r.code='guardian' AND p.code='guardian_relationship' ON CONFLICT DO NOTHING;
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES (pg_temp.k(42),pg_temp.k(10),pg_temp.k(40),pg_temp.k(4),now()-interval '1 hour');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT pg_temp.k(43),pg_temp.k(13),id,pg_temp.k(4),now()-interval '1 hour' FROM roles WHERE code='guardian';
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES (pg_temp.k(44),pg_temp.k(13),pg_temp.k(14),'{"enrollment":true}',pg_temp.k(10),now()-interval '1 day');
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(20),pg_temp.k(1),'Community Health Policy','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(21),pg_temp.k(20),1,'Fixture','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(22),pg_temp.k(20),'Community Health Policy','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(23),pg_temp.k(22),pg_temp.k(21),1,'{}','published');
INSERT INTO program_version_settings(program_version_id,organization_id,audience,adult_bands,min_age,admission,created_by,updated_by)
  VALUES (pg_temp.k(21),pg_temp.k(1),'adults','{adult_core}',18,'invitation',pg_temp.k(10),pg_temp.k(10));
INSERT INTO program_version_releases(program_version_id,organization_id,offering_id,offering_version_id,published_at,published_by,registration_open,registration_changed_at,registration_changed_by,page_live,page_changed_at,page_changed_by)
  VALUES (pg_temp.k(21),pg_temp.k(1),pg_temp.k(22),pg_temp.k(23),now(),pg_temp.k(10),true,now(),pg_temp.k(10),true,now(),pg_temp.k(10));
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(24),pg_temp.k(3),pg_temp.k(23),'Spring','active');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES (pg_temp.k(30),pg_temp.k(24),'Evenings','active','onsite',20),(pg_temp.k(31),pg_temp.k(24),'Mornings','active','onsite',1);
INSERT INTO registration_windows(id,deployment_id,class_id,opens_at,audience,eligibility,state)
  SELECT pg_temp.k(32+n),pg_temp.k(24),pg_temp.k(30+n),now()-interval '1 day','open','{}','open' FROM generate_series(0,1) n;
SELECT set_config('becomuna.workspace_organization_id',pg_temp.k(1)::text,true),
  set_config('becomuna.workspace_operation_ids',pg_temp.k(3)::text,true),
  set_config('becomuna.workspace_organization_wide','false',true) \gset scope_

CREATE FUNCTION pg_temp.rule(n integer, expected integer, wanted text) RETURNS integer LANGUAGE sql AS $$
  SELECT becomuna_auth.set_registration_policy(pg_temp.k(70+n),'policy-'||n,pg_temp.k(24),expected,wanted,NULL) $$;
CREATE FUNCTION pg_temp.enroll(n integer, person integer, c integer, id integer, reason text DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT e.state FROM becomuna_auth.place_in_class(pg_temp.k(70+n),'policy-'||n,pg_temp.k(person),pg_temp.k(c),pg_temp.k(id),pg_temp.k(id+1),'noncredit',NULL,NULL,reason) e $$;
CREATE FUNCTION pg_temp.waits(n integer, person integer, c integer, id integer) RETURNS text LANGUAGE sql AS $$
  SELECT e.state FROM becomuna_auth.join_waitlist(pg_temp.k(70+n),'policy-'||n,pg_temp.k(person),pg_temp.k(c),pg_temp.k(id),'noncredit',NULL,NULL) e $$;
CREATE FUNCTION pg_temp.holds(n integer, person integer, c integer, id integer) RETURNS text LANGUAGE sql AS $$
  SELECT e.state FROM becomuna_auth.hold_seat(pg_temp.k(70+n),'policy-'||n,pg_temp.k(person),pg_temp.k(c),pg_temp.k(id),pg_temp.k(id+1),now()+interval '1 hour','noncredit',NULL,NULL) e $$;
CREATE FUNCTION pg_temp.step(person integer) RETURNS text LANGUAGE sql AS $$
  SELECT step FROM becomuna_auth.program_access(pg_temp.k(24),pg_temp.k(person)) $$;
CREATE FUNCTION pg_temp.invite(n integer, command integer, people jsonb) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(outcome, ', ' ORDER BY line) FROM becomuna_auth.invite_to_program(pg_temp.k(70+n),'policy-'||n,pg_temp.k(24),pg_temp.k(command),people,'We would love to have you.',current_date+14) $$;
CREATE FUNCTION pg_temp.token(address text) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$
  SELECT access_token FROM public.program_invitations WHERE deployment_id=pg_temp.k(24) AND email=address ORDER BY invited_at DESC, id LIMIT 1 $$;
CREATE FUNCTION pg_temp.accept(n integer, address text, person integer) RETURNS boolean LANGUAGE sql AS $$
  SELECT becomuna_auth.accept_program_invitation(pg_temp.k(70+n),'policy-'||n,pg_temp.token(address),pg_temp.k(person)) IS NOT NULL $$;

-- 1. No rule was chosen, even where Program Studio once said "by invitation":
-- anyone registers, as before.
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.act(5);
SELECT pg_temp.same(coalesce((SELECT policy FROM becomuna_auth.program_access(pg_temp.k(24),pg_temp.k(15))),'none')||' '||pg_temp.step(15),'none register','no rule');
SELECT pg_temp.same(pg_temp.waits(5,15,31,900),'waiting','joining a line without a rule');
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.public_programs('Community Health Policy',10,NULL) WHERE open_now),'1','listed and open');

-- 2. Who chooses, and what is kept.
SELECT pg_temp.refused('SELECT pg_temp.rule(5,0,''open'')','authorized|denied','a learner cannot choose');
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.registration_policy_record(pg_temp.k(24))),'0','nor read the history');
SELECT pg_temp.act(0);
SELECT pg_temp.refused('SELECT pg_temp.rule(0,0,''anything'')','not valid','a rule that does not exist');
SELECT pg_temp.same(pg_temp.rule(0,0,'admission')||' '||pg_temp.rule(0,0,'admission'),'1 1','the same choice twice is one');
SELECT pg_temp.refused('SELECT pg_temp.rule(0,0,''open'')','revision conflict','a stale choice');

-- 3. Admission: nobody walks in, whichever way. A pending offer is answered first.
SELECT pg_temp.act(1);
SELECT pg_temp.same(pg_temp.step(11),'apply','admission starts with applying');
SELECT pg_temp.refused('SELECT pg_temp.enroll(1,11,30,100)','admits people first','registering');
SELECT pg_temp.refused('SELECT pg_temp.waits(1,11,31,902)','admits people first','joining a line');
SELECT pg_temp.refused('SELECT pg_temp.holds(1,11,30,904)','admits people first','holding a seat');
SELECT pg_temp.refused('SELECT pg_temp.enroll(1,11,30,100,''I want to'')','admits people first','a reason of their own');
SELECT pg_temp.act(3);
SELECT pg_temp.refused('SELECT pg_temp.enroll(3,14,30,100)','admits people first','a guardian');
RESET ROLE;
INSERT INTO applications(id,deployment_id,person_id,state,submitted_at) VALUES (pg_temp.k(120),pg_temp.k(24),pg_temp.k(11),'decided',now());
INSERT INTO admission_decisions(id,application_id,actor_id,decision,reason,decided_at) VALUES (pg_temp.k(121),pg_temp.k(120),pg_temp.k(10),'admit','Ready',now());
INSERT INTO admission_offers(id,decision_id,state,expires_at) VALUES (pg_temp.k(122),pg_temp.k(121),'pending',now()+interval '5 days');
SELECT pg_temp.refused(format('INSERT INTO purchase_order_lines(id,offering_version_id,quantity,unit_amount,currency,state,requested_deployment_id,beneficiary_person_id)
  VALUES (%L,%L,1,0,''USD'',''draft'',%L,%L)',pg_temp.k(701),pg_temp.k(23),pg_temp.k(24),pg_temp.k(12)),'admits people first','buying a place');
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.act(1);
SELECT pg_temp.same(pg_temp.step(11),'answer_offer','an offer to answer');
SELECT pg_temp.refused('SELECT pg_temp.enroll(1,11,30,100)','admits people first','an offer not yet accepted');

-- 4. Approval: the same pending offer lets them in at once, and is used.
SELECT pg_temp.act(0);
SELECT pg_temp.rule(0,1,'approval');
SELECT pg_temp.act(2);
SELECT pg_temp.same(pg_temp.step(12),'ask_for_place','approval starts with asking');
SELECT pg_temp.refused('SELECT pg_temp.enroll(2,12,30,200)','approves people first','not approved');
SELECT pg_temp.act(1);
SELECT pg_temp.same(pg_temp.step(11),'register','approved');
SELECT pg_temp.same(pg_temp.enroll(1,11,30,100)||pg_temp.enroll(1,11,30,100),'activeactive','an approved person joins, and the same request again');
RESET ROLE;
SELECT pg_temp.same((SELECT f.state||' '||(e.admission_offer_id=f.id) FROM admission_offers f, enrollments e WHERE f.id=pg_temp.k(122) AND e.id=pg_temp.k(100)),'accepted true','their approval is used');
-- Once they left, the same approval does not let them back in.
UPDATE class_enrollments SET state='withdrawn', ends_at=clock_timestamp() WHERE id=pg_temp.k(101);
UPDATE enrollments SET state='withdrawn', ends_at=clock_timestamp() WHERE id=pg_temp.k(100);
SELECT pg_temp.same(becomuna_auth.program_entry_refusal(pg_temp.k(11),pg_temp.k(24),NULL),'this program approves people first','an approval counts once');

-- 5. Invitation only: hidden from lists, said on its page.
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.act(0);
SELECT pg_temp.refused('SELECT pg_temp.invite(0,300,''[{"name":"Ana","email":"ana@example.test"}]'')','does not use invitations','inviting to a program without them');
SELECT pg_temp.rule(0,2,'invitation');
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.public_programs('Community Health Policy',10,NULL)),'0','not listed');
SELECT pg_temp.same((SELECT policy||' '||step FROM becomuna_auth.public_program_steps(ARRAY[pg_temp.k(24)])),'invitation needs_invitation','its page says so');
SELECT pg_temp.act(2);
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.visible_deployments(100,NULL) WHERE id=pg_temp.k(24)),'0','not in discovery');
SELECT pg_temp.same(pg_temp.step(12),'needs_invitation','a stranger');
SELECT pg_temp.refused('SELECT pg_temp.enroll(2,12,30,200)','by invitation','not invited');
SELECT pg_temp.refused('SELECT pg_temp.waits(2,12,31,906)','by invitation','nor in line');
SELECT pg_temp.refused('SELECT pg_temp.holds(2,12,30,908)','by invitation','nor a seat');
SELECT pg_temp.refused('SELECT pg_temp.invite(2,300,''[{"name":"Ben","email":"ben@example.test"}]'')','authorized|denied','a stranger cannot invite');
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.list_program_invitations(pg_temp.k(24),NULL,NULL,50,NULL)),'0','nor read who is invited');

-- 6. Inviting a list: each line is answered, the same command changes nothing.
SELECT pg_temp.act(0);
SELECT pg_temp.same(pg_temp.invite(0,300,'[{"name":"Ana Fixture","email":" ANA@example.test "},{"name":"Nobody","email":"not an address"},{"name":"ana  fixture","email":"ana@example.test"},{"name":"Ben","email":"ben@example.test"},{"name":"Grace","email":"grace@example.test"}]'),
  'invited, not_valid, already_invited, invited, invited','a list');
SELECT pg_temp.same(pg_temp.invite(0,300,'[{"name":"Ana Fixture","email":" ANA@example.test "},{"name":"Nobody","email":"not an address"},{"name":"ana  fixture","email":"ana@example.test"},{"name":"Ben","email":"ben@example.test"},{"name":"Grace","email":"grace@example.test"}]'),
  'invited, not_valid, already_invited, invited, invited','the same list again');
SELECT pg_temp.same((SELECT string_agg(people||' '||status,', ') FROM becomuna_auth.count_program_invitations(pg_temp.k(24))),'3 sent','three people');
SELECT pg_temp.refused(format('SELECT * FROM becomuna_auth.invite_to_program(%L,''policy-0'',%L,%L,''[{"name":"A","email":"a@example.test"}]'',NULL,current_date-2)',pg_temp.k(70),pg_temp.k(24),pg_temp.k(301)),'last day','a day that passed');
RESET ROLE;
SELECT pg_temp.same((SELECT count(*)::text FROM calendar_guest_deliveries WHERE program_invitation_id IS NOT NULL AND kind='program_invitation' AND state='queued'),'3','one email each');
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.website_open_offerings(pg_temp.k(1),pg_temp.k(3),NULL,10)),'0','nor on a website');

-- 7. Accepting: only with the verified address, for oneself or a child in one's care.
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.act(2);
SELECT pg_temp.same((SELECT organization_name||' '||name||' '||status FROM becomuna_auth.program_invitation_view(pg_temp.token('ben@example.test'))),'Harbor College Ben sent','the link shows what it is');
SELECT pg_temp.refused('SELECT pg_temp.accept(2,''ben@example.test'',12)','another email address','an address not verified');
SELECT pg_temp.refused('SELECT pg_temp.accept(2,''ana@example.test'',12)','another email address','a link passed on');
SELECT pg_temp.act(1);
SELECT pg_temp.same(pg_temp.step(11),'accept_invitation','invited');
SELECT pg_temp.refused('SELECT pg_temp.accept(1,''ana@example.test'',12)','denied','for somebody else');
SELECT pg_temp.same((pg_temp.accept(1,'ana@example.test',11) AND pg_temp.accept(1,'ana@example.test',11))::text,'true','accepted, twice the same');
SELECT pg_temp.same(pg_temp.step(11),'register','they may register');
SELECT pg_temp.act(3);
SELECT pg_temp.same(pg_temp.accept(3,'grace@example.test',14)::text||' '||pg_temp.step(14)||' '||pg_temp.step(13),'true register needs_invitation','a guardian accepts for a child, not for both');
SELECT pg_temp.same(pg_temp.enroll(3,14,30,400),'active','and the child joins');
RESET ROLE;
SELECT pg_temp.same((SELECT becomuna_auth.program_invitation_status(id) FROM program_invitations WHERE email='grace@example.test' AND deployment_id=pg_temp.k(24)),'joined','staff see who joined');

-- 8. Taking one back, also after it was accepted, but not after they joined.
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.act(0);
CREATE FUNCTION pg_temp.back(address text) RETURNS boolean LANGUAGE sql AS $$
  SELECT becomuna_auth.withdraw_program_invitation(pg_temp.k(70),'policy-0',(SELECT invitation_id FROM becomuna_auth.list_program_invitations(pg_temp.k(24),NULL,address,1,NULL))) IS NOT NULL $$;
SELECT pg_temp.refused('SELECT pg_temp.back(''grace@'')','already joined','someone who joined');
SELECT pg_temp.same(pg_temp.back('ana@')::text,'true','an accepted one');
SELECT pg_temp.act(1);
SELECT pg_temp.refused('SELECT pg_temp.enroll(1,11,30,500)','by invitation','an invitation taken back');
SELECT pg_temp.same(becomuna_auth.decline_program_invitation(pg_temp.token('ben@example.test'))::text,'true','saying no');
SELECT pg_temp.refused('SELECT pg_temp.accept(1,''ana@example.test'',11)','closed','a closed link');

-- 9. Staff place someone past the rule: with a reason, and it is on record.
SELECT pg_temp.act(0);
SELECT pg_temp.refused('SELECT pg_temp.enroll(0,12,30,600)','a reason is needed','no reason');
SELECT pg_temp.same(pg_temp.enroll(0,12,30,600,'Bishop asked for a late place'),'active','with a reason');
SELECT pg_temp.same((SELECT placements->0->>'reason'||' '||(placements->0->>'policy')||' '||jsonb_array_length(placements)||' '||jsonb_array_length(history) FROM becomuna_auth.registration_policy_record(pg_temp.k(24))),
  'Bishop asked for a late place invitation 1 3','the record names it and every rule');

-- 10. Whoever was in line before the rule keeps their turn; nobody else gets one.
SELECT pg_temp.act(5);
SELECT pg_temp.refused('SELECT pg_temp.enroll(5,15,30,650)','by invitation','a place in one line opens no other class');
RESET ROLE;
SELECT pg_temp.same(becomuna_auth.promote_waitlist(pg_temp.k(33),pg_temp.k(910))::text,pg_temp.k(910)::text,'the seat is offered in turn');
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.same((SELECT reservation_state FROM becomuna_auth.claim_reserved_seat(pg_temp.k(75),'policy-5',pg_temp.k(910),pg_temp.k(15),pg_temp.k(660),pg_temp.k(661),'noncredit',NULL,NULL)),'consumed','and taken');

-- 11. Open again: anyone, and no application is taken.
SELECT pg_temp.act(0);
SELECT pg_temp.rule(0,3,'open');
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.public_programs('Community Health Policy',10,NULL) WHERE open_now),'1','listed again');
SELECT pg_temp.act(1);
SELECT pg_temp.same(pg_temp.step(11),'register','open');
SELECT pg_temp.refused(format('SELECT * FROM becomuna_auth.save_application_draft(%L,''policy-1'',%L,%L,%L)',pg_temp.k(71),pg_temp.k(24),pg_temp.k(130),pg_temp.k(11)),'needs no application','an application to an open program');
SELECT pg_temp.refused('SELECT * FROM public.program_invitations','permission denied','the table');
SELECT pg_temp.refused($q$SELECT becomuna_auth.registration_policy('f9313000-0000-4000-8000-000000000024')$q$,'permission denied','an inner read');
RESET ROLE;
ROLLBACK;
\echo 'registration_policies scenario passed'
