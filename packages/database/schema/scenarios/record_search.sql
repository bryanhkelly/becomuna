-- Search finds only records whose page the person may open. Fixtures roll back.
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
-- Other scenarios share this database, so the teacher starts with one permission.
DELETE FROM role_permissions WHERE role_id=(SELECT id FROM roles WHERE code='teacher');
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
  (pg_temp.k(60),pg_temp.k(30),pg_temp.k(22),'{"purchase":true,"enrollment":true,"credentials":true}',pg_temp.k(10),now()-interval '1 day',NULL),
  (pg_temp.k(61),pg_temp.k(31),pg_temp.k(22),'{"purchase":true,"enrollment":true,"credentials":true}',pg_temp.k(10),now()-interval '1 day',now()-interval '1 hour');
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


INSERT INTO entity_refs(id,organization_id,site_id,operation_id,kind) VALUES (pg_temp.k(105),pg_temp.k(2),NULL,NULL,'organization') ON CONFLICT DO NOTHING;
SELECT becomuna_auth.ensure_role_permission(r.id,p) FROM roles r, unnest(ARRAY['manage_organization','read_catalog','read_directory']) p WHERE r.code='organization_administrator';
SELECT becomuna_auth.ensure_role_permission(r.id,'manage_organization') FROM roles r WHERE r.code='site_leader';
CREATE FUNCTION pg_temp.act(n integer) RETURNS text LANGUAGE sql AS
  $$ SELECT set_config('becomuna.actor_person_id', pg_temp.k(n)::text, true); SELECT 'fixture-message-'||n $$;
-- What person n finds, as "kind:title" in order.
CREATE FUNCTION pg_temp.finds(n integer, org integer, q text) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(s.kind||':'||s.title, ', '), '') FROM (SELECT pg_temp.act(n) AS digest) a,
    LATERAL becomuna_auth.search_my_records(pg_temp.k(600+n), a.digest, pg_temp.k(org), q) s $$;
CREATE FUNCTION pg_temp.same(got text, want text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION '%: expected "%", got "%"', why, want, got; END IF; END $$;

-- An administrator finds the organization's people, classes, programs and sites.
SELECT pg_temp.same(pg_temp.finds(10,1,'north'),'class:North class, site:North hall','classes and sites');
SELECT pg_temp.same(pg_temp.finds(10,1,'message'),'program:Message program','programs');
SELECT pg_temp.same(pg_temp.finds(10,1,'minor'),'person:Minor Fixture, person:MinorHelper Fixture','people');
SELECT pg_temp.same(pg_temp.finds(10,1,'fix  MIN'),'person:Minor Fixture, person:MinorHelper Fixture','words in any order and case');
SELECT pg_temp.same(pg_temp.finds(10,1,'inor'),'','a word must begin a word of the name');
SELECT pg_temp.same(pg_temp.finds(10,1,'%%'),'','wildcards are text');
SELECT pg_temp.same(pg_temp.finds(10,1,'--'),'','punctuation alone finds nothing');
-- Work records need the organization the person is working in.
SELECT pg_temp.same(pg_temp.finds(10,2,'north'),'','another organization');
SELECT pg_temp.same(pg_temp.finds(10,NULL,'north'),'','no organization chosen');
SELECT pg_temp.same(pg_temp.finds(40,1,'north'),'','an outsider naming the organization');
SELECT pg_temp.same(pg_temp.finds(40,1,'minor'),'','an outsider and people');
-- A site leader finds their own site, not the other.
SELECT pg_temp.same(pg_temp.finds(11,1,'hall'),'site:North hall','own site only');
SELECT pg_temp.same(pg_temp.finds(15,1,'hall'),'site:South hall','the other leader');
-- A teacher finds the class they teach and its learners, with or without an organization.
SELECT pg_temp.same(pg_temp.finds(12,NULL,'north'),'class:North class','a class they teach');
SELECT pg_temp.same(pg_temp.finds(12,1,'south'),'contact:SouthLeader Fixture','a colleague, but not another class, its learner or a site');
SELECT pg_temp.same(pg_temp.finds(12,NULL,'adulta'),'contact:AdultA Fixture','a learner they teach');
-- A learner finds their class; not other classes, programs or sites.
SELECT pg_temp.same(pg_temp.finds(20,1,'north'),'class:North class','a class they learn in');
SELECT pg_temp.same(pg_temp.finds(20,1,'south'),'','a class they are not in');
SELECT pg_temp.same(pg_temp.finds(20,1,'message'),'','programs are for staff');
-- A guardian finds their child until the authority ends, and not the child's classmates.
SELECT pg_temp.same(pg_temp.finds(30,NULL,'minor'),'child:Minor Fixture','their child');
SELECT pg_temp.same(pg_temp.finds(30,1,'adulta'),'','a classmate of the child');
SELECT pg_temp.same(pg_temp.finds(31,NULL,'minor'),'','after the authority ended');
-- At most five of each kind.
INSERT INTO classes(id,deployment_id,title,state,delivery_mode) SELECT pg_temp.k(900+n),pg_temp.k(54),'Many '||n,'active','onsite' FROM generate_series(1,8) n;
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.search_my_records(pg_temp.k(610),pg_temp.act(10),pg_temp.k(1),'many')),'5','five of a kind');
SELECT pg_temp.same(pg_temp.finds(10,1,'many 7'),'class:Many 7','an exact name');

-- Work, applications, events, conversations, certificates and invoices are found
-- by whoever may open them, and stop being found when that ends.
CREATE FUNCTION pg_temp.none(people integer[], org integer, q text, why text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n integer; BEGIN FOREACH n IN ARRAY people LOOP PERFORM pg_temp.same(pg_temp.finds(n,org,q),'',why||' ('||n||')'); END LOOP; END $$;
SELECT becomuna_auth.ensure_role_permission(r.id,p) FROM roles r, unnest(ARRAY['write_enrollment','read_finance']) p WHERE r.code='organization_administrator';
SELECT becomuna_auth.ensure_role_permission(r.id,'write_enrollment') FROM roles r WHERE r.code='registrar';
INSERT INTO roles(id,code,name) VALUES (gen_random_uuid(),'guardian','Guardian') ON CONFLICT (code) DO NOTHING;
SELECT becomuna_auth.ensure_role_permission(r.id,'guardian_relationship') FROM roles r WHERE r.code='guardian';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(),pg_temp.k(n),r.id,pg_temp.k(104),now()-interval '1 day'
  FROM roles r, unnest(ARRAY[13,30,31]) n WHERE r.code='guardian';
-- A guardian whose authority covers neither enrollment nor certificates.
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES (pg_temp.k(62),pg_temp.k(13),pg_temp.k(22),'{"purchase":true}',pg_temp.k(10),now()-interval '1 day');

-- Assignments: one published to the class, one still a draft, one withdrawn.
INSERT INTO assignments(id,class_id,title,state) VALUES (pg_temp.k(1001),pg_temp.k(56),'Volcano report','published'),
  (pg_temp.k(1002),pg_temp.k(56),'Volcano draft','draft'), (pg_temp.k(1003),pg_temp.k(56),'Volcano old','withdrawn');
INSERT INTO assignment_revisions(id,assignment_id,revision,instructions,published_at) SELECT pg_temp.k(1010+n),pg_temp.k(1000+n),1,'Synthetic',CASE WHEN n<>2 THEN now()-interval '1 hour' END FROM generate_series(1,3) n;
INSERT INTO assignment_recipients(id,assignment_revision_id,class_enrollment_id) SELECT gen_random_uuid(),pg_temp.k(1010+n),pg_temp.k(300+p) FROM generate_series(1,3) n, unnest(ARRAY[20,21]) p;
SELECT pg_temp.same(pg_temp.finds(20,NULL,'volcano'),'assignment:Volcano report','a learner finds published work only');
SELECT pg_temp.same(pg_temp.finds(12,1,'volcano'),'class_assignment:Volcano draft, class_assignment:Volcano report','the teacher finds work to edit');
SELECT pg_temp.none(ARRAY[22,24,30,31,10,40],1,'volcano','work not given to them');
SELECT pg_temp.none(ARRAY[40],2,'volcano','work in another organization');
-- Its page is addressed within its class, and only for whoever may open it.
SELECT pg_temp.same((SELECT kind||':'||(class_id=pg_temp.k(56)) FROM becomuna_auth.my_search_match_places(pg_temp.k(620),pg_temp.act(20),NULL,ARRAY[pg_temp.k(1001),pg_temp.k(1002)])),'assignment:true','where the work is');
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.my_search_match_places(pg_temp.k(640),pg_temp.act(40),pg_temp.k(1),ARRAY[pg_temp.k(1001),pg_temp.k(1002)])),'0','no place for an outsider');
SAVEPOINT ended;
UPDATE class_enrollments SET ends_at=now(), state='withdrawn' WHERE id=pg_temp.k(320);
UPDATE class_staff_assignments SET valid_to=now() WHERE class_id=pg_temp.k(56);
SELECT pg_temp.none(ARRAY[20,12],1,'volcano','after the enrollment or teaching ended');
ROLLBACK TO ended;

-- Applications.
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(1020),pg_temp.k(52),pg_temp.k(51),2,'{"creditEligible":true}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(1021),pg_temp.k(4),pg_temp.k(1020),'Marine academy','active');
INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES (gen_random_uuid(),pg_temp.k(1021),pg_temp.k(3));
INSERT INTO applications(id,deployment_id,person_id,state) VALUES (pg_temp.k(1022),pg_temp.k(1021),pg_temp.k(20),'draft'), (pg_temp.k(1023),pg_temp.k(1021),pg_temp.k(22),'draft');
SELECT pg_temp.same(pg_temp.finds(20,NULL,'marine'),'my_application:AdultA Fixture','their own application');
SELECT pg_temp.same(pg_temp.finds(30,NULL,'marine'),'my_application:Minor Fixture','a child''s application');
SELECT pg_temp.same(pg_temp.finds(14,1,'marine'),'application:AdultA Fixture, application:Minor Fixture','staff who review applications');
SELECT pg_temp.none(ARRAY[31,13,21,12,11,40],1,'marine','an application not theirs');
SELECT pg_temp.none(ARRAY[14],NULL,'marine','staff outside the organization they work in');
SELECT pg_temp.none(ARRAY[14,40],2,'marine','another organization''s applications');
SAVEPOINT ended;
UPDATE role_assignments SET revoked_at=now() WHERE person_id=pg_temp.k(14);
UPDATE guardian_authorities SET revoked_at=now() WHERE id=pg_temp.k(60);
SELECT pg_temp.none(ARRAY[14,30],1,'marine','after the role or guardianship ended');
ROLLBACK TO ended;

-- Events: one organization event, still a draft, and one personal appointment.
INSERT INTO calendars(id,owner_person_id,name,timezone) VALUES (pg_temp.k(1030),pg_temp.k(20),'Personal','UTC');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
  (pg_temp.k(1031),pg_temp.k(71),'Harvest fair','community_event',now()+interval '3 days',now()+interval '73 hours','scheduled'),
  (pg_temp.k(1032),pg_temp.k(1030),'Harvest lunch','other',now()+interval '2 days',now()+interval '49 hours','scheduled');
INSERT INTO interest_events(id,event_id,title,purpose,visibility,publication_state,organizer_person_id) VALUES (pg_temp.k(1033),pg_temp.k(1031),'Harvest fair','community','invited','draft',pg_temp.k(10));
INSERT INTO calendar_participants(id,event_id,person_id,role,response_state,responded_at) VALUES (gen_random_uuid(),pg_temp.k(1032),pg_temp.k(20),'organizer','accepted',now()),
  (gen_random_uuid(),pg_temp.k(1032),pg_temp.k(30),'invitee','invited',NULL), (gen_random_uuid(),pg_temp.k(1031),pg_temp.k(21),'invitee','invited',NULL);
SELECT pg_temp.same(pg_temp.finds(10,1,'harvest'),'event:Harvest fair','the organization''s events');
SELECT pg_temp.same(pg_temp.finds(20,1,'harvest'),'personal_event:Harvest lunch','their appointment');
SELECT pg_temp.same(pg_temp.finds(30,NULL,'harvest'),'personal_event:Harvest lunch','an appointment they are invited to');
SELECT pg_temp.none(ARRAY[21,12,40],1,'harvest','a draft event or someone else''s appointment');
SELECT pg_temp.none(ARRAY[40],2,'harvest','another organization''s event');
UPDATE interest_events SET publication_state='published' WHERE id=pg_temp.k(1033);
SELECT pg_temp.same(pg_temp.finds(21,1,'harvest'),'personal_event:Harvest fair','a published event they are invited to');
SAVEPOINT ended;
DELETE FROM calendar_participants WHERE event_id=pg_temp.k(1031);
UPDATE role_assignments SET revoked_at=now() WHERE person_id=pg_temp.k(10);
SELECT pg_temp.none(ARRAY[21,10],1,'harvest','after the invitation or role ended');
ROLLBACK TO ended;

-- Conversations: by subject or person, never by what was written.
SELECT becomuna_auth.ensure_role_permission(r.id,'manage_delivery') FROM roles r WHERE r.code='teacher';
SELECT becomuna_auth.start_private_thread(pg_temp.k(612),pg_temp.act(12),pg_temp.k(1),pg_temp.k(10),pg_temp.k(1040),pg_temp.k(1041),pg_temp.k(1042),pg_temp.k(1043),pg_temp.k(1044),'Telescope loan','The password is hidden');
SELECT becomuna_auth.create_class_discussion(pg_temp.k(612),pg_temp.act(12),pg_temp.k(56),NULL,pg_temp.k(1045),pg_temp.k(1046),pg_temp.k(1047),'Telescope night','Bring a password');
SELECT pg_temp.same(pg_temp.finds(12,1,'telescope'),'conversation:Telescope loan, conversation:Telescope night','both of the teacher''s conversations');
SELECT pg_temp.same(pg_temp.finds(10,1,'loan'),'conversation:Telescope loan','the other person');
SELECT pg_temp.same(pg_temp.finds(10,1,'teacher loan'),'conversation:Telescope loan','by the person in it');
SELECT pg_temp.same(pg_temp.finds(20,NULL,'telescope'),'conversation:Telescope night','a learner in the class');
SELECT pg_temp.none(ARRAY[12,10,20],1,'password','the text of a message');
SELECT pg_temp.none(ARRAY[10,20,11,30,40],1,'zz telescope','no match');
SELECT pg_temp.none(ARRAY[11,14,24,30,40],1,'telescope','someone not in it');
SAVEPOINT ended;
UPDATE communication_participants SET revoked_at=now() WHERE thread_id=pg_temp.k(1040) AND person_id=pg_temp.k(10);
UPDATE class_enrollments SET ends_at=now(), state='withdrawn' WHERE id=pg_temp.k(320);
SELECT pg_temp.none(ARRAY[10,20],1,'telescope','after they left the conversation or class');
ROLLBACK TO ended;

-- Certificates: their own and, where the guardian may read them, a child's.
INSERT INTO credential_definitions(id,issuer_id,title) VALUES (pg_temp.k(1050),pg_temp.k(1),'Sailing certificate');
INSERT INTO credential_versions(id,definition_id,revision,requires_completion,requirements,state,award_kind,award_class_id,award_author_id,award_approver_id)
  VALUES (pg_temp.k(1051),pg_temp.k(1050),1,true,'{}','published','completion_certificate',pg_temp.k(56),pg_temp.k(12),pg_temp.k(10));
INSERT INTO credential_issuances(id,credential_version_id,person_id,issued_by,issued_at,snapshot,issuer_id,verification_code)
  SELECT pg_temp.k(1030+n),pg_temp.k(1051),pg_temp.k(n),pg_temp.k(10),now(),'{"title":"Sailing certificate","issuerName":"Message school"}',pg_temp.k(1),'search-'||n FROM unnest(ARRAY[20,22]) n;
SELECT pg_temp.same(pg_temp.finds(20,NULL,'sailing'),'credential:Sailing certificate','their own certificate');
SELECT pg_temp.same(pg_temp.finds(30,NULL,'sailing minor'),'child_credential:Sailing certificate','a child''s certificate');
SELECT pg_temp.same((SELECT string_agg(kind||':'||(person_id=pg_temp.k(22)),',') FROM becomuna_auth.my_search_match_places(pg_temp.k(630),pg_temp.act(30),NULL,ARRAY[pg_temp.k(1050),pg_temp.k(1052)])),'child_credential:true','whose certificate it is');
SELECT pg_temp.none(ARRAY[31,13,21,12,10,40],1,'sailing','someone else''s certificate');
SAVEPOINT ended;
UPDATE guardian_authorities SET revoked_at=now() WHERE id=pg_temp.k(60);
SELECT pg_temp.none(ARRAY[30],1,'sailing','after the guardianship ended');
ROLLBACK TO ended;

-- Invoices: the payer's own, and the organization's for staff who read finance.
INSERT INTO currencies(id,code,minor_units) VALUES (gen_random_uuid(),'USD',2) ON CONFLICT DO NOTHING;
INSERT INTO invoices(id,issuer_id,payer_id,payer_person_id,payer_key,currency,state,issued_at) VALUES
  (pg_temp.k(1060),pg_temp.k(1),NULL,pg_temp.k(20),'person:'||pg_temp.k(20),'USD','issued',now()),
  (pg_temp.k(1061),pg_temp.k(1),pg_temp.k(2),NULL,'org:'||pg_temp.k(2),'USD','issued',now());
INSERT INTO invoice_lines(id,invoice_id,issuer_id,payer_key,invoice_state,description,amount,currency) VALUES
  (gen_random_uuid(),pg_temp.k(1060),pg_temp.k(1),'person:'||pg_temp.k(20),'issued','Kayak lesson',10,'USD'),
  (gen_random_uuid(),pg_temp.k(1061),pg_temp.k(1),'org:'||pg_temp.k(2),'issued','Kayak hire',10,'USD');
SELECT pg_temp.same(pg_temp.finds(20,NULL,'kayak'),'purchase:Kayak lesson','what they bought');
SELECT pg_temp.same(pg_temp.finds(10,1,'kayak'),'invoice:Kayak hire','an organization''s invoice; a person''s needs a grant');
SELECT pg_temp.same(pg_temp.finds(10,1,'kayak other'),'invoice:Kayak hire','by who pays');
SELECT pg_temp.none(ARRAY[21,30,11,12,14,40],1,'kayak','an invoice they may not read');
SELECT pg_temp.none(ARRAY[10],NULL,'kayak','no organization chosen');
SAVEPOINT ended;
UPDATE role_assignments SET revoked_at=now() WHERE person_id=pg_temp.k(10);
SELECT pg_temp.none(ARRAY[10],1,'kayak','after the role ended');
ROLLBACK TO ended;

-- The workspace the person selected narrows staff records, as it narrows their pages.
SELECT set_config('becomuna.workspace_organization_id',pg_temp.k(1)::text,true), set_config('becomuna.workspace_operation_ids',gen_random_uuid()::text,true), set_config('becomuna.workspace_organization_wide','false',true);
SELECT pg_temp.none(ARRAY[14],1,'marine','another program workspace');
SELECT pg_temp.none(ARRAY[12],1,'volcano','another program workspace');
SELECT pg_temp.none(ARRAY[10],1,'harvest','another program workspace');
SELECT set_config('becomuna.workspace_organization_id','',true), set_config('becomuna.workspace_operation_ids','',true);

DO $$ BEGIN
  PERFORM pg_temp.act(10);
  BEGIN PERFORM * FROM becomuna_auth.search_my_records(pg_temp.k(610),'fixture-message-10',pg_temp.k(1),'n'); RAISE EXCEPTION 'allowed: one letter';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN PERFORM * FROM becomuna_auth.search_my_records(pg_temp.k(611),'fixture-message-11',pg_temp.k(1),'north'); RAISE EXCEPTION 'allowed: another session';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF has_function_privilege('becomuna_app','becomuna_auth.search_name_matches(text,text[])','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.openable_assignments()','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.openable_applications(uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.openable_credentials()','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.may_open_conversation(uuid,text,uuid)','EXECUTE')
    OR NOT has_function_privilege('becomuna_app','becomuna_auth.my_search_match_places(uuid,text,uuid,uuid[])','EXECUTE')
    OR NOT has_function_privilege('becomuna_app','becomuna_auth.search_my_records(uuid,text,uuid,text,integer)','EXECUTE')
  THEN RAISE EXCEPTION 'search grants are wrong'; END IF;
END $$;
ROLLBACK;
