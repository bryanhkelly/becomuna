-- People who ask about a program: which emails they get and when they stop,
-- what a source counts as, and who reads it. Fixtures roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('f9300000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.same(got text, want text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION '%: expected "%", got "%"', why, want, got; END IF; END $$;
CREATE FUNCTION pg_temp.refused(command text, words text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE command; EXCEPTION WHEN OTHERS THEN
    IF SQLERRM ~ words THEN RETURN; END IF; RAISE EXCEPTION '%: refused with "%"', why, SQLERRM; END;
  RAISE EXCEPTION '%: was accepted', why; END $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Harbor College','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(3),pg_temp.k(1),'Harbor learning','school','active');
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(n),name,'Fixture','active' FROM (VALUES (10,'Rosa'),(11,'Ana'),(12,'Tess')) v(n,name);
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(20),pg_temp.k(1),'Community Health','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(21),pg_temp.k(20),1,'Fixture','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(22),pg_temp.k(20),'Community Health','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(23),pg_temp.k(22),pg_temp.k(21),1,'{}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at) VALUES (pg_temp.k(24),pg_temp.k(3),pg_temp.k(23),'Spring','active',now()+interval '60 days');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at) VALUES (pg_temp.k(30),pg_temp.k(24),'Evenings','active','self_paced',now()+interval '60 days');
INSERT INTO program_version_releases(program_version_id,organization_id,offering_id,offering_version_id,published_at,published_by,registration_open,registration_changed_at,registration_changed_by,page_live)
VALUES (pg_temp.k(21),pg_temp.k(1),pg_temp.k(22),pg_temp.k(23),now(),pg_temp.k(10),true,now(),pg_temp.k(10),false);
INSERT INTO roles(id,code,name) VALUES (pg_temp.k(60),'prospect_fixture','Enrollment');
INSERT INTO permissions(id,code) VALUES (gen_random_uuid(),'write_enrollment') ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id) SELECT gen_random_uuid(),pg_temp.k(60),id FROM permissions WHERE code='write_enrollment';
INSERT INTO entity_refs(id,kind,operation_id) VALUES (pg_temp.k(61),'operation',pg_temp.k(3));

CREATE FUNCTION pg_temp.ask(n integer, email text, message text, keep boolean, origin jsonb DEFAULT '{}') RETURNS uuid LANGUAGE sql AS $$
  SELECT inquiry_id FROM becomuna_auth.submit_program_inquiry(pg_temp.k(n),pg_temp.k(20),NULL,'Sam',email,message,keep,origin) $$;
CREATE FUNCTION pg_temp.mail() RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(split_part(p.contact_value,'@',1)||' '||d.kind, ', ' ORDER BY p.contact_value, d.sequence)
  FROM calendar_guest_deliveries d JOIN prospect_inquiries q ON q.id=d.inquiry_id JOIN prospects p ON p.id=q.prospect_id WHERE d.state='queued' $$;
CREATE FUNCTION pg_temp.sent() RETURNS void LANGUAGE sql AS $$ UPDATE calendar_guest_deliveries SET state='sent', created_at=created_at-interval '2 days' WHERE inquiry_id IS NOT NULL AND state='queued' $$;

-- Nothing is found or taken before the page is live and somebody answers.
SELECT pg_temp.refused($q$SELECT pg_temp.ask(100,'one@example.test','Hello',false)$q$,'not public','a page that is not live');
UPDATE program_version_releases SET page_live=true,page_changed_at=now(),page_changed_by=pg_temp.k(10) WHERE program_version_id=pg_temp.k(21);
SELECT pg_temp.same(becomuna_auth.public_program_contact(pg_temp.k(20))->>'acceptsQuestions','false','nobody does enrollment');
SELECT pg_temp.refused($q$SELECT pg_temp.ask(100,'one@example.test','Hello',false)$q$,'not taken here','nobody does enrollment');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES (gen_random_uuid(),pg_temp.k(10),pg_temp.k(60),pg_temp.k(61),now()-interval '1 day');
SELECT pg_temp.same(becomuna_auth.public_program_contact(pg_temp.k(20))->>'acceptsQuestions','true','staff answer');

-- A question, an interest, and one of each kind of refusal.
SELECT pg_temp.refused($q$SELECT pg_temp.ask(101,'one@example.test',NULL,false)$q$,'incomplete','neither a question nor a wish');
SELECT pg_temp.refused($q$SELECT pg_temp.ask(101,'nobody','Hello',false)$q$,'incomplete','not an address');
SELECT pg_temp.ask(101,'one@example.test','Is it in the evening?',false,'{"source":" Flyer ","campaign":"Spring  2027"}');
SELECT pg_temp.ask(101,'one@example.test','Is it in the evening?',false,'{"source":" Flyer "}');
SELECT pg_temp.refused($q$SELECT pg_temp.ask(101,'one@example.test','Another',false)$q$,'payload conflict','the same request with other words');
SELECT pg_temp.ask(102,'two@example.test',NULL,true,'{"referrer":"www.Example.org"}');
SELECT pg_temp.ask(103,'three@example.test',NULL,true);
SELECT pg_temp.ask(104,'four@example.test',NULL,true);
SELECT pg_temp.same((SELECT string_agg(source||'/'||campaign,', ' ORDER BY id) FROM prospect_inquiries WHERE id IN (pg_temp.k(101),pg_temp.k(102),pg_temp.k(103))),'flyer/spring 2027, example.org/, /','where they came from');
SELECT pg_temp.same((SELECT count(*)::text FROM notifications WHERE person_id=pg_temp.k(10) AND payload->>'event'='prospect.inquiry.received'),'1','one notice until it is read');

-- Everyone hears once that their message arrived.
SELECT becomuna_auth.issue_inquiry_emails(500);
SELECT pg_temp.same(pg_temp.mail(),'four inquiry_received, one inquiry_received, three inquiry_received, two inquiry_received','receipts');
SELECT pg_temp.same(becomuna_auth.issue_inquiry_emails(500)::text,'0','a second pass');
SELECT pg_temp.sent();

-- Places open: only those who asked to hear, who did not stop and did not join.
SELECT becomuna_auth.block_calendar_guest_email((SELECT access_token FROM prospect_inquiries WHERE id=pg_temp.k(103)));
INSERT INTO person_contacts(id,person_id,kind,value,verified_at) VALUES (gen_random_uuid(),pg_temp.k(11),'email','Four@example.test',now());
INSERT INTO applications(id,deployment_id,person_id,state,submitted_at) VALUES (pg_temp.k(70),pg_temp.k(24),pg_temp.k(11),'submitted',now());
INSERT INTO registration_windows(id,deployment_id,class_id,opens_at,closes_at,audience,eligibility,state) VALUES (pg_temp.k(71),pg_temp.k(24),pg_temp.k(30),now()-interval '1 minute',now()+interval '5 days','open','{}','open');
SELECT becomuna_auth.issue_inquiry_emails(500);
SELECT pg_temp.same(pg_temp.mail(),'two program_opened','places open');
UPDATE calendar_guest_deliveries SET state='sent' WHERE state='queued' AND inquiry_id IS NOT NULL;
SELECT pg_temp.same(becomuna_auth.issue_inquiry_emails(500)::text,'0','closing is not said the same day');
UPDATE calendar_guest_deliveries SET created_at=created_at-interval '3 days' WHERE inquiry_id IS NOT NULL;
UPDATE prospect_inquiries SET created_at=created_at-interval '3 days';
SELECT becomuna_auth.issue_inquiry_emails(500);
SELECT pg_temp.same(pg_temp.mail(),'two program_closing','places close soon');
-- Stopping before it is sent keeps it from being sent.
SELECT becomuna_auth.block_calendar_guest_email((SELECT access_token FROM prospect_inquiries WHERE id=pg_temp.k(102)));
SELECT pg_temp.same(becomuna_auth.inquiry_email_wanted(pg_temp.k(102),'program_closing')::text,'false','stopped while waiting');
SELECT pg_temp.same((SELECT count(*)::text FROM calendar_guest_email_blocks WHERE email LIKE '%@example.test'),'0','stopping one school does not stop event invitations');

-- Invented sources cannot fill the table.
SELECT count(becomuna_auth.record_program_page_visit(pg_temp.k(20),jsonb_build_object('source','made-up-'||n))) FROM generate_series(1,60) n;
SELECT pg_temp.same((SELECT count(*)||' '||max(visits) FILTER (WHERE source='other') FROM program_page_visits WHERE program_id=pg_temp.k(20)),'51 10','sources of one day');
SELECT pg_temp.same(becomuna_auth.record_program_page_visit(pg_temp.k(1),'{}')::text,'false','not a program');

-- Staff read everyone; someone without the role reads nobody.
SELECT set_config('becomuna.actor_person_id',pg_temp.k(10)::text,true);
SELECT pg_temp.same((SELECT string_agg(split_part(email,'@',1)||' '||applied,', ' ORDER BY email) FROM becomuna_auth.list_prospects(pg_temp.k(3),'all',NULL,50,NULL)),'four true, one false, three false, two false','the list');
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.list_prospects(pg_temp.k(3),'open','health',50,NULL)),'3','not yet joined');
SELECT pg_temp.same((SELECT sum(asked)||' '||sum(applied) FROM becomuna_auth.program_reach(pg_temp.k(3),current_date-10,current_date+1)),'4 1','asked and applied');
SELECT set_config('becomuna.actor_person_id',pg_temp.k(12)::text,true);
SELECT pg_temp.refused($q$SELECT * FROM becomuna_auth.list_prospects(pg_temp.k(3),'all',NULL,50,NULL)$q$,'not authorized','no role');
SELECT pg_temp.refused($q$SELECT becomuna_auth.prospect_record(pg_temp.k(3),pg_temp.k(1))$q$,'not authorized','no role');
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.refused('SELECT * FROM public.prospect_inquiries','permission denied','the table');
SELECT pg_temp.refused($q$SELECT becomuna_auth.prospect_asked('f9300000-0000-4000-8000-000000000001')$q$,'permission denied','an inner read');
RESET ROLE;
ROLLBACK;
