-- The document list holds only files the person may already open. Fixtures roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('d0c00000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Harbor school','active'), (pg_temp.k(2),'Other school','active');
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
  (pg_temp.k(3),'North hall','physical','UTC','active',pg_temp.k(1)), (pg_temp.k(7),'South hall','physical','UTC','active',pg_temp.k(1));
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(4),pg_temp.k(1),'Harbor operation','school','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES (gen_random_uuid(),pg_temp.k(4),pg_temp.k(3),now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,site_id,operation_id,kind) VALUES
  (pg_temp.k(101),pg_temp.k(1),NULL,NULL,'organization'), (pg_temp.k(102),pg_temp.k(2),NULL,NULL,'organization'),
  (pg_temp.k(103),NULL,pg_temp.k(3),NULL,'site'), (pg_temp.k(107),NULL,pg_temp.k(7),NULL,'site'), (pg_temp.k(104),NULL,NULL,pg_temp.k(4),'operation');
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(n), name, 'Fixture', 'active' FROM (VALUES
  (10,'Admin'),(11,'Leader'),(12,'Teacher'),(13,'Payer'),(14,'Registrar'),(20,'Ada'),(21,'Ben'),(22,'Minor'),(30,'Guardian'),(31,'Former'),(40,'Outsider')) v(n,name);
INSERT INTO roles(id,code,name) SELECT gen_random_uuid(), code, code
  FROM unnest(ARRAY['docs_administrator','docs_leader','docs_registrar','docs_teacher','guardian']) code ON CONFLICT (code) DO NOTHING;
SELECT becomuna_auth.ensure_role_permission(r.id,p.code) FROM roles r JOIN (VALUES ('docs_administrator','manage_organization'),
  ('docs_leader','manage_organization'),('docs_registrar','write_enrollment'),('docs_registrar','read_academic_record'),
  ('docs_teacher','write_gradebook'),('guardian','guardian_relationship')) p(role,code) ON p.role=r.code;
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(), pg_temp.k(n), r.id, pg_temp.k(scope), now()-interval '1 day'
  FROM (VALUES (10,'docs_administrator',101),(11,'docs_leader',103),(12,'docs_teacher',104),(14,'docs_registrar',104),
    (13,'guardian',104),(30,'guardian',104),(31,'guardian',104),
    (40,'docs_administrator',102),(40,'docs_registrar',102),(40,'docs_teacher',102)) v(n,code,scope) JOIN roles r ON r.code=v.code;
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(50),pg_temp.k(1),'Harbor program','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(51),pg_temp.k(50),1,'Fixture','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(52),pg_temp.k(50),'Tide tables','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(53),pg_temp.k(52),pg_temp.k(51),1,'{"creditEligible":true}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(54),pg_temp.k(4),pg_temp.k(53),'Marine academy','active');
INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES (gen_random_uuid(),pg_temp.k(54),pg_temp.k(3));
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES
  (pg_temp.k(56),pg_temp.k(54),'Biology','active','onsite',20), (pg_temp.k(57),pg_temp.k(54),'Sailing','active','onsite',20);
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES (gen_random_uuid(),pg_temp.k(56),pg_temp.k(12),'teacher',now()-interval '1 day');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) SELECT pg_temp.k(200+n), pg_temp.k(n), pg_temp.k(54), 'active', now()-interval '2 days' FROM generate_series(20,22) n;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,ends_at,deployment_id,operation_id)
  SELECT pg_temp.k(base+n), pg_temp.k(class), pg_temp.k(200+n), pg_temp.k(n), state,'noncredit',now()-interval '2 days',
    CASE state WHEN 'completed' THEN now()-interval '1 day' END, pg_temp.k(54), pg_temp.k(4)
  FROM generate_series(20,22) n, (VALUES (300,56,'active'),(330,57,'completed')) v(base,class,state);
-- 30 may see everything of the child, 13 only pays, and 31's authority was revoked.
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from,revoked_at) VALUES
  (pg_temp.k(60),pg_temp.k(30),pg_temp.k(22),'{"purchase":true,"enrollment":true,"credentials":true,"academic_records":true}',pg_temp.k(10),now()-interval '1 day',NULL),
  (pg_temp.k(61),pg_temp.k(31),pg_temp.k(22),'{"purchase":true,"enrollment":true,"credentials":true,"academic_records":true}',pg_temp.k(10),now()-interval '1 day',now()-interval '1 hour'),
  (pg_temp.k(62),pg_temp.k(13),pg_temp.k(22),'{"purchase":true}',pg_temp.k(10),now()-interval '1 day',NULL);
INSERT INTO accounts(id,status) SELECT pg_temp.k(400+n),'active' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) SELECT pg_temp.k(500+n),pg_temp.k(400+n),pg_temp.k(n),'self',now()-interval '1 hour' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(600+n),pg_temp.k(400+n),'fixture-docs-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(500+n),now()-interval '1 minute',now(),'password' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(600+n),pg_temp.k(400+n),pg_temp.k(n),pg_temp.k(500+n),'self','self',now()-interval '1 minute' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));

-- One stored and checked file.
CREATE FUNCTION pg_temp.file(n integer, by_person integer, recipient uuid DEFAULT NULL, revision uuid DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES (pg_temp.k(n),pg_temp.k(1),'fixture/docs-'||n,'application/pdf',repeat('a',64),'restricted');
  INSERT INTO file_upload_intents(id,organization_id,operation_id,actor_id,recipient_id,assignment_revision_id,content_type,byte_size,sha256,state,expires_at,verified_at,activated_asset_id,scan_provider,scan_reference,activated_at)
  VALUES (pg_temp.k(n),pg_temp.k(1),pg_temp.k(4),pg_temp.k(by_person),recipient,revision,'application/pdf',1000+n,repeat('a',64),'verified',now()+interval '1 hour',now(),pg_temp.k(n),'fixture','fixture',now());
END $$;

-- Assignments: one published, one still a draft, both with a file. Ada and the
-- child each sent a file; Ada sent hers twice, so only the later one is listed.
INSERT INTO assignments(id,class_id,title,state) VALUES (pg_temp.k(1001),pg_temp.k(56),'Volcano report','published'), (pg_temp.k(1002),pg_temp.k(56),'Secret draft','draft');
INSERT INTO assignment_revisions(id,assignment_id,revision,instructions,published_at,due_at) VALUES
  (pg_temp.k(1011),pg_temp.k(1001),1,'Synthetic',now()-interval '1 hour',now()+interval '1 day'), (pg_temp.k(1012),pg_temp.k(1002),1,'Synthetic',NULL,NULL);
INSERT INTO assignment_recipients(id,assignment_revision_id,class_enrollment_id) SELECT pg_temp.k(1000+r*100+p),pg_temp.k(1010+r),pg_temp.k(300+p) FROM generate_series(1,2) r, unnest(ARRAY[20,22]) p;
SELECT pg_temp.file(1201,12,NULL,pg_temp.k(1011)), pg_temp.file(1202,12,NULL,pg_temp.k(1012)),
  pg_temp.file(1203,20,pg_temp.k(1120)), pg_temp.file(1204,20,pg_temp.k(1120)), pg_temp.file(1205,22,pg_temp.k(1122));
INSERT INTO assignment_revision_assets(id,revision_id,asset_id,position) VALUES (gen_random_uuid(),pg_temp.k(1011),pg_temp.k(1201),1), (gen_random_uuid(),pg_temp.k(1012),pg_temp.k(1202),1);
INSERT INTO submissions(id,recipient_id,attempt_no,state) VALUES (pg_temp.k(1210),pg_temp.k(1120),1,'submitted'), (pg_temp.k(1211),pg_temp.k(1122),1,'submitted');
INSERT INTO submission_revisions(id,submission_id,revision,response,submitted_at) VALUES
  (pg_temp.k(1221),pg_temp.k(1210),1,'{}',now()-interval '30 minutes'), (pg_temp.k(1222),pg_temp.k(1210),2,'{}',now()-interval '20 minutes'), (pg_temp.k(1223),pg_temp.k(1211),1,'{}',now()-interval '25 minutes');
INSERT INTO submission_assets(id,revision_id,asset_id) VALUES (gen_random_uuid(),pg_temp.k(1221),pg_temp.k(1203)), (gen_random_uuid(),pg_temp.k(1222),pg_temp.k(1204)), (gen_random_uuid(),pg_temp.k(1223),pg_temp.k(1205));

-- A curriculum with one released file and one that is not in the release.
SELECT pg_temp.file(1301,10), pg_temp.file(1302,10);
INSERT INTO courses(id,publisher_id,title) VALUES (pg_temp.k(1310),pg_temp.k(1),'Life science');
INSERT INTO course_versions(id,course_id,revision,title,state,published_at) VALUES (pg_temp.k(1311),pg_temp.k(1310),1,'Life science','published',now()-interval '1 day');
INSERT INTO course_units(id,course_version_id,title,position) VALUES (pg_temp.k(1312),pg_temp.k(1311),'Unit',1);
INSERT INTO lessons(id,unit_id,title,position) VALUES (pg_temp.k(1313),pg_temp.k(1312),'Lesson',1);
INSERT INTO activities(id,lesson_id,title,kind,position,configuration) VALUES (pg_temp.k(1314),pg_temp.k(1313),'Cell diagram','reading',1,'{}'), (pg_temp.k(1315),pg_temp.k(1313),'Answer key','reading',2,'{}');
INSERT INTO activity_assets(id,activity_id,asset_id,position) VALUES (gen_random_uuid(),pg_temp.k(1314),pg_temp.k(1301),1), (gen_random_uuid(),pg_temp.k(1315),pg_temp.k(1302),1);
INSERT INTO asset_rights_grants(id,asset_id,grantee_id,purpose,valid_from) VALUES (pg_temp.k(1316),pg_temp.k(1301),pg_temp.k(1),'instruction',now()-interval '1 day'), (pg_temp.k(1317),pg_temp.k(1302),pg_temp.k(1),'instruction',now()-interval '1 day');
INSERT INTO content_manifests(id,course_version_id,digest,approved_by,published_at) VALUES (pg_temp.k(1318),pg_temp.k(1311),repeat('b',64),pg_temp.k(10),now()-interval '1 day');
INSERT INTO content_manifest_items(id,manifest_id,asset_id,rights_grant_id,digest,usage_kind) VALUES (gen_random_uuid(),pg_temp.k(1318),pg_temp.k(1301),pg_temp.k(1316),repeat('a',64),'instruction');
INSERT INTO publication_review_decisions(id,course_version_id,reviewer_id,decision,claim_key,decided_at) VALUES (pg_temp.k(1319),pg_temp.k(1311),pg_temp.k(10),'approved','fixture',now()-interval '1 day');
INSERT INTO course_adoptions(id,operation_id,course_version_id,approved_by,valid_from) VALUES (pg_temp.k(1320),pg_temp.k(4),pg_temp.k(1311),pg_temp.k(10),now()-interval '1 day');
INSERT INTO class_curriculum_adoptions(id,class_id,adoption_id,valid_from) VALUES (gen_random_uuid(),pg_temp.k(56),pg_temp.k(1320),now()-interval '1 day');

-- Papers with the child's application: one is about custody, one is unnamed, one unchecked, one removed.
INSERT INTO applications(id,deployment_id,person_id,state) VALUES (pg_temp.k(1401),pg_temp.k(54),pg_temp.k(22),'draft');
SELECT pg_temp.file(n,30) FROM generate_series(1411,1415) n;
INSERT INTO application_documents(upload_id,application_id,kind,file_name,scan_provider,scan_reference,scanned_at,removed_at) VALUES
  (pg_temp.k(1411),pg_temp.k(1401),'proof_of_age','birth.pdf','fixture','fixture',now(),NULL),
  (pg_temp.k(1412),pg_temp.k(1401),'guardianship','court order.pdf','fixture','fixture',now(),NULL),
  (pg_temp.k(1413),pg_temp.k(1401),'other','anything.pdf','fixture','fixture',now(),NULL),
  (pg_temp.k(1414),pg_temp.k(1401),'proof_of_address','unchecked.pdf',NULL,NULL,NULL,NULL),
  (pg_temp.k(1415),pg_temp.k(1401),'prior_records','removed.pdf','fixture','fixture',now(),now());

-- Site certificates, one in each hall, and one filed away.
SELECT pg_temp.file(n,10) FROM generate_series(1501,1503) n;
INSERT INTO site_compliance_uploads(upload_id,organization_id,site_id,file_name,scan_provider,scan_reference,scanned_at) SELECT pg_temp.k(n),pg_temp.k(1),pg_temp.k(site),'permit-'||n||'.pdf','fixture','fixture',now() FROM (VALUES (1501,3),(1502,7),(1503,3)) v(n,site);
INSERT INTO site_compliance_documents(id,site_id,organization_id,document_type,title,created_by,updated_by,file_upload_id,archived_at) SELECT pg_temp.k(n+10),pg_temp.k(site),pg_temp.k(1),'fire_inspection',title,pg_temp.k(10),pg_temp.k(10),pg_temp.k(n),gone
  FROM (VALUES (1501,3,'North fire inspection',NULL::timestamptz),(1502,7,'South fire inspection',NULL),(1503,3,'Old fire inspection',now())) v(n,site,title,gone);

-- A transcript issued twice and a revoked diploma for Ada, and a transcript for the child.
INSERT INTO capabilities(id,code,name) VALUES (gen_random_uuid(),'institutional_academic_record','Official academic records') ON CONFLICT (code) DO NOTHING;
INSERT INTO operation_capabilities(id,operation_id,capability_id,capability_code,enabled) SELECT pg_temp.k(1600),pg_temp.k(4),id,code,true FROM capabilities WHERE code='institutional_academic_record';
INSERT INTO academic_student_records(id,person_id,institution_id,student_number,status) SELECT pg_temp.k(1600+n),pg_temp.k(n),pg_temp.k(1),'docs-'||n,'active' FROM unnest(ARRAY[20,22]) n;
INSERT INTO academic_record_issuances(id,student_record_id,issuer_id,operation_id,operation_capability_id,capability_code,capability_enabled,kind,snapshot,issued_at,supersedes_id)
  SELECT pg_temp.k(n),pg_temp.k(1600+who),pg_temp.k(1),pg_temp.k(4),pg_temp.k(1600),'institutional_academic_record',true,kind,'{}',now()-interval '1 hour',pg_temp.k(prior)
  FROM (VALUES (1631,20,'transcript',NULL),(1632,20,'transcript',1631),(1633,20,'diploma',NULL),(1634,22,'transcript',NULL),(1635,20,'report_card',NULL)) v(n,who,kind,prior) ORDER BY n;
INSERT INTO diploma_revocations(id,issuance_id,operation_id,revoked_by,reason) VALUES (gen_random_uuid(),pg_temp.k(1633),pg_temp.k(4),pg_temp.k(14),'Synthetic');
-- Ada's transcript released to Ben and to the outsider, whose copy was taken back.
INSERT INTO credential_releases(id,operation_id,issuance_id,recipient_id,purpose,expires_at,state,authorized_by,revoked_at,revoked_by) VALUES
  (pg_temp.k(1641),pg_temp.k(4),pg_temp.k(1632),pg_temp.k(21),'transfer',now()+interval '1 day','authorized',pg_temp.k(14),NULL,NULL),
  (pg_temp.k(1642),pg_temp.k(4),pg_temp.k(1632),pg_temp.k(40),'transfer',now()+interval '1 day','revoked',pg_temp.k(14),now(),pg_temp.k(14));

-- Certificates for finishing Sailing, for Ada and the child.
INSERT INTO completion_policy_versions(id,owner_id,code,revision,requires_course_completion,requires_verified_time,rules,state) VALUES (pg_temp.k(1700),pg_temp.k(1),'fixture-docs',1,false,false,'{}','published');
INSERT INTO class_outcomes(id,class_enrollment_id,class_id,kind,result,actor_id,decided_at,completion_policy_version_id)
  SELECT pg_temp.k(1700+n),pg_temp.k(330+n),pg_temp.k(57),'completion','{"result":"complete"}',pg_temp.k(12),now()-interval '1 hour',pg_temp.k(1700) FROM unnest(ARRAY[20,22]) n;
INSERT INTO credential_definitions(id,issuer_id,title) VALUES (pg_temp.k(1750),pg_temp.k(1),'Sailing certificate');
INSERT INTO credential_versions(id,definition_id,revision,requires_completion,requirements,state,award_kind,award_class_id,award_author_id,award_approver_id)
  VALUES (pg_temp.k(1751),pg_temp.k(1750),1,true,'{}','published','completion_certificate',pg_temp.k(57),pg_temp.k(12),pg_temp.k(10));
INSERT INTO credential_issuances(id,credential_version_id,person_id,issued_by,issued_at,snapshot,issuer_id,verification_code)
  SELECT pg_temp.k(1760+n),pg_temp.k(1751),pg_temp.k(n),pg_temp.k(10),now()-interval '10 minutes',
    '{"kind":"completion_certificate","title":"Sailing certificate","issuerName":"Harbor school","recipientName":"Fixture","classTitle":"Sailing"}',pg_temp.k(1),'docs-'||n FROM unnest(ARRAY[20,22]) n;
INSERT INTO credential_outcome_evidence(id,issuance_id,outcome_id) SELECT gen_random_uuid(),pg_temp.k(1760+n),pg_temp.k(1700+n) FROM unnest(ARRAY[20,22]) n;

-- A material the guardian 30 bought for the child, and one Ada bought.
INSERT INTO currencies(id,code,minor_units) VALUES (gen_random_uuid(),'USD',2) ON CONFLICT DO NOTHING;
INSERT INTO prices(id,offering_version_id,amount,currency,valid_from) VALUES (pg_temp.k(1800),pg_temp.k(53),5,'USD',now()-interval '1 day');
SELECT pg_temp.file(1801,10);
INSERT INTO material_listings(id,offering_version_id,operation_id,asset_id,file_name,created_by) VALUES (pg_temp.k(1802),pg_temp.k(53),pg_temp.k(4),pg_temp.k(1801),'tides.pdf',pg_temp.k(10));
INSERT INTO purchase_orders(id,buyer_person_id,seller_organization_id,currency,request_key,state) VALUES (pg_temp.k(1810),pg_temp.k(30),pg_temp.k(1),'USD',gen_random_uuid(),'completed'), (pg_temp.k(1811),pg_temp.k(20),pg_temp.k(1),'USD',gen_random_uuid(),'completed');
INSERT INTO purchase_order_lines(id,order_id,offering_version_id,price_id,quantity,unit_amount,currency,beneficiary_person_id,state) VALUES
  (pg_temp.k(1820),pg_temp.k(1810),pg_temp.k(53),pg_temp.k(1800),1,5,'USD',pg_temp.k(22),'fulfilled'), (pg_temp.k(1821),pg_temp.k(1811),pg_temp.k(53),pg_temp.k(1800),1,5,'USD',pg_temp.k(20),'fulfilled');
INSERT INTO entitlements(id,offering_version_id,person_id,valid_from,state) VALUES (pg_temp.k(1830),pg_temp.k(53),pg_temp.k(22),now()-interval '1 hour','active'), (pg_temp.k(1831),pg_temp.k(53),pg_temp.k(20),now()-interval '1 hour','active');
INSERT INTO purchase_fulfillments(id,line_id,entitlement_id,quantity,request_key,state) VALUES (gen_random_uuid(),pg_temp.k(1820),pg_temp.k(1830),1,gen_random_uuid(),'active'), (gen_random_uuid(),pg_temp.k(1821),pg_temp.k(1831),1,gen_random_uuid(),'active');

-- What person n finds in one group, as "source:title" by name, in a chosen workspace.
CREATE FUNCTION pg_temp.act(n integer, org integer DEFAULT NULL) RETURNS text LANGUAGE sql AS
  $$ SELECT set_config('becomuna.actor_person_id', pg_temp.k(n)::text, true),
       set_config('becomuna.workspace_organization_id', coalesce(pg_temp.k(org)::text,''), true),
       set_config('becomuna.workspace_operation_ids', '', true),
       set_config('becomuna.workspace_organization_wide', (org IS NOT NULL)::text, true); SELECT 'fixture-docs-'||n $$;
CREATE FUNCTION pg_temp.finds(n integer, org integer, part text, q text DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(d.source||':'||d.title, ', ' ORDER BY d.source COLLATE "C", d.title COLLATE "C", d.item_key), '') FROM (SELECT pg_temp.act(n,org) AS digest) a,
    LATERAL becomuna_auth.my_documents(pg_temp.k(600+n), a.digest, NULL, part, q, 100, NULL, NULL) d $$;
CREATE FUNCTION pg_temp.same(got text, want text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION '%: expected "%", got "%"', why, want, got; END IF; END $$;
CREATE FUNCTION pg_temp.nothing(people integer[], org integer, part text, why text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n integer; BEGIN FOREACH n IN ARRAY people LOOP PERFORM pg_temp.same(pg_temp.finds(n,org,part),'',why||' ('||n||')'); END LOOP; END $$;

-- Each group, for whoever has something in it.
SELECT pg_temp.same(pg_temp.finds(20,NULL,'mine'),'credential:Sailing certificate, material:Tide tables, official-record:Transcript, submission:Volcano report','Ada''s own');
SELECT pg_temp.same(pg_temp.finds(22,NULL,'mine'),'application-document:Application document, application-document:Proof of age, credential:Sailing certificate, material:Tide tables, official-record:Transcript, submission:Volcano report','the child''s own');
SELECT pg_temp.same(pg_temp.finds(30,NULL,NULL),'application-document:Application document, application-document:Proof of age, credential:Sailing certificate, material:Tide tables, official-record:Transcript','the guardian, for the child');
SELECT pg_temp.same(pg_temp.finds(30,NULL,'shared'),pg_temp.finds(30,NULL,NULL),'all of it is shared, none is theirs');
SELECT pg_temp.same(pg_temp.finds(21,NULL,'shared'),'released-record:Transcript','a copy the school released');
SELECT pg_temp.same(pg_temp.finds(20,NULL,'classes'),'assignment-file:Volcano report, class-material:Cell diagram','a learner''s published class files');
SELECT pg_temp.same(pg_temp.finds(12,1,NULL),'student-work:Volcano report, student-work:Volcano report','the teacher, the latest from each learner');
SELECT pg_temp.same(pg_temp.finds(10,1,NULL),'site-document:North fire inspection, site-document:South fire inspection','whoever manages the organization');
SELECT pg_temp.same(pg_temp.finds(11,1,NULL),'site-document:North fire inspection','a site leader and their own site');
SELECT pg_temp.same(pg_temp.finds(14,1,NULL),'application-document:Proof of age, official-record:Transcript, official-record:Transcript','the registrar');

-- Who finds nothing.
SELECT pg_temp.nothing(ARRAY[13,31],NULL,NULL,'a guardian who only pays, and one whose authority was revoked');
SELECT pg_temp.nothing(ARRAY[13,31],1,NULL,'the same, naming the organization');
SELECT pg_temp.nothing(ARRAY[40],1,NULL,'another school''s staff naming this one; their released copy was taken back');
SELECT pg_temp.nothing(ARRAY[40],2,NULL,'another school''s staff in their own');
SELECT pg_temp.nothing(ARRAY[30,40],1,'classes','someone outside the class');
SELECT pg_temp.same(pg_temp.finds(21,1,'classes'),'class-material:Cell diagram','a learner the assignment was not given to');
SELECT pg_temp.nothing(ARRAY[10,11,12,14],NULL,NULL,'staff files need the organization they are working in');
SELECT pg_temp.nothing(ARRAY[10,11,12,14],2,NULL,'and only that one');

-- Custody papers are found by nobody.
DO $$ DECLARE n integer; BEGIN FOREACH n IN ARRAY ARRAY[10,11,12,13,14,20,21,22,30,31,40] LOOP
  PERFORM pg_temp.same(pg_temp.finds(n,1,NULL,'court'),'','custody papers ('||n||')'); END LOOP; END $$;

-- Search, details and pages.
SELECT pg_temp.same(pg_temp.finds(14,1,NULL,'minor transcript'),'official-record:Transcript','by the person and the kind');
SELECT pg_temp.same(pg_temp.finds(30,NULL,NULL,'TIDES'),'material:Tide tables','by file name');
SELECT pg_temp.same(pg_temp.finds(30,NULL,NULL,'%%'),'','wildcards are text');
SELECT pg_temp.same(pg_temp.finds(30,NULL,NULL,'--'),'','punctuation alone finds nothing');
SELECT pg_temp.same((SELECT string_agg(concat_ws(':',d.versions,(d.document_id=pg_temp.k(1204)),(d.class_id=pg_temp.k(56)),(d.revision_id=pg_temp.k(1222)),(d.record_id=pg_temp.k(1001)),d.byte_size,d.person_name),',')
  FROM pg_temp.act(12,1) a, becomuna_auth.my_documents(pg_temp.k(612),a,NULL,'classes','ada',10,NULL,NULL) d),'2:t:t:t:t:2204:Ada Fixture','the latest version and where it is');
SELECT pg_temp.same((SELECT string_agg(d.versions::text||(d.document_id=pg_temp.k(1632)),',') FROM pg_temp.act(20) a, becomuna_auth.my_documents(pg_temp.k(620),a,NULL,'mine','transcript',10,NULL,NULL) d),'2true','the transcript that replaced the first');
DO $$
DECLARE a text := pg_temp.act(30); seen text[] := '{}'; r record; at timestamptz; key text; pages integer := 0;
BEGIN
  LOOP
    SELECT * INTO r FROM becomuna_auth.my_documents(pg_temp.k(630),a,NULL,NULL,NULL,1,at,key);
    EXIT WHEN NOT FOUND;
    seen := seen || r.item_key; at := r.place::timestamptz; key := r.item_key; pages := pages + 1;
    IF pages > 20 THEN RAISE EXCEPTION 'pages do not end'; END IF;
  END LOOP;
  IF cardinality(seen) <> 5 OR cardinality(seen) <> (SELECT count(DISTINCT x) FROM unnest(seen) x) THEN
    RAISE EXCEPTION 'pages repeat or miss a document: %', seen; END IF;
END $$;

-- Every listed file is one its own download gives the same person.
DO $$
DECLARE n integer; a text; d record; ok boolean; s uuid; checked integer := 0;
BEGIN
  FOREACH n IN ARRAY ARRAY[10,11,12,14,20,21,22,30] LOOP
    a := pg_temp.act(n,1); s := pg_temp.k(600+n);
    FOR d IN SELECT * FROM becomuna_auth.my_documents(s,a,NULL,NULL,NULL,100,NULL,NULL) LOOP
      ok := CASE d.source
        WHEN 'application-document' THEN EXISTS (SELECT 1 FROM becomuna_auth.read_application_document(d.record_id,d.document_id) f WHERE f.state='verified')
        WHEN 'official-record' THEN EXISTS (SELECT 1 FROM becomuna_auth.issued_record_document(d.document_id))
        WHEN 'released-record' THEN EXISTS (SELECT 1 FROM becomuna_auth.open_credential_release(s,a,d.document_id))
        WHEN 'credential' THEN becomuna_auth.require_current_credential_artifact(s,a,d.organization_id,d.document_id,coalesce(d.person_id,pg_temp.k(n)),d.operation_id) IS NOT NULL
        WHEN 'material' THEN EXISTS (SELECT 1 FROM becomuna_auth.download_material(s,a,d.document_id))
        WHEN 'submission' THEN EXISTS (SELECT 1 FROM becomuna_auth.read_file_upload(s,a,d.operation_id,d.document_id))
        WHEN 'assignment-file' THEN EXISTS (SELECT 1 FROM becomuna_auth.read_learner_assignment_files(s,a,d.class_id,d.record_id) f WHERE f.asset_id=d.document_id)
        WHEN 'class-material' THEN EXISTS (SELECT 1 FROM becomuna_auth.read_learner_curriculum_file(s,a,d.class_id,d.record_id,d.document_id))
        WHEN 'student-work' THEN EXISTS (SELECT 1 FROM becomuna_auth.read_teacher_submission_file(s,a,d.class_id,d.revision_id,d.document_id))
        WHEN 'site-document' THEN EXISTS (SELECT 1 FROM becomuna_auth.read_site_compliance_document_file(d.organization_id,d.site_id,d.document_id)) END;
      IF ok IS NOT TRUE THEN RAISE EXCEPTION '% lists % and cannot open it', n, d.item_key; END IF;
      checked := checked + 1;
    END LOOP;
  END LOOP;
  IF checked < 25 THEN RAISE EXCEPTION 'only % documents were checked', checked; END IF;
END $$;

-- What ends takes its documents with it.
SAVEPOINT ended;
UPDATE role_assignments SET revoked_at=now() WHERE person_id IN (pg_temp.k(10),pg_temp.k(11),pg_temp.k(12),pg_temp.k(14));
SELECT pg_temp.nothing(ARRAY[10,11,12,14],1,NULL,'former staff');
ROLLBACK TO ended;
UPDATE class_staff_assignments SET valid_to=now() WHERE class_id=pg_temp.k(56);
SELECT pg_temp.nothing(ARRAY[12],1,NULL,'a teacher who left the class');
ROLLBACK TO ended;
UPDATE guardian_authorities SET revoked_at=now() WHERE id=pg_temp.k(60);
SELECT pg_temp.nothing(ARRAY[30],1,NULL,'after the guardianship was revoked');
ROLLBACK TO ended;
UPDATE credential_releases SET state='revoked',revoked_at=now(),revoked_by=pg_temp.k(14) WHERE id=pg_temp.k(1641);
SELECT pg_temp.nothing(ARRAY[21],NULL,'shared','after the released copy was taken back');
ROLLBACK TO ended;
UPDATE class_enrollments SET state='withdrawn',ends_at=now() WHERE id=pg_temp.k(320);
SELECT pg_temp.nothing(ARRAY[20],NULL,'classes','after leaving the class');
SELECT pg_temp.same(pg_temp.finds(20,NULL,'mine'),'credential:Sailing certificate, material:Tide tables, official-record:Transcript','and their own work in it');
ROLLBACK TO ended;
UPDATE assignments SET state='withdrawn' WHERE id=pg_temp.k(1001);
INSERT INTO publication_review_decisions(id,course_version_id,reviewer_id,decision,claim_key,decided_at) VALUES (gen_random_uuid(),pg_temp.k(1311),pg_temp.k(10),'withdrawn','fixture',now());
SELECT pg_temp.nothing(ARRAY[20],NULL,'classes','after the class material was withdrawn');
ROLLBACK TO ended;

-- Another program's workspace holds none of this one's files.
SELECT pg_temp.act(12,1), set_config('becomuna.workspace_operation_ids',gen_random_uuid()::text,true), set_config('becomuna.workspace_organization_wide','false',true);
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.my_documents(pg_temp.k(612),'fixture-docs-12',NULL,NULL,NULL,10,NULL,NULL)),'0','another program workspace');
SELECT set_config('becomuna.actor_person_id',pg_temp.k(14)::text,true);
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.my_documents(pg_temp.k(614),'fixture-docs-14',NULL,NULL,NULL,10,NULL,NULL)),'0','another program workspace, records');

-- 0301: the same list, asked from a record, with the files of staff.
CREATE FUNCTION pg_temp.has(n integer, org integer, part text, person integer DEFAULT NULL, class integer DEFAULT NULL, q text DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(d.source||':'||coalesce(d.file_name,d.title), ', ' ORDER BY d.source COLLATE "C", coalesce(d.file_name,d.title) COLLATE "C", d.item_key), '') FROM (SELECT pg_temp.act(n,org) AS digest) a,
    LATERAL becomuna_auth.find_documents(pg_temp.k(600+n), a.digest, NULL, part, q, 100, NULL, NULL, pg_temp.k(person), pg_temp.k(class)) d $$;
SAVEPOINT records;
INSERT INTO file_upload_names(upload_id,file_name) VALUES (pg_temp.k(1201),'lava.pdf'), (pg_temp.k(1204),'ada report.pdf');
-- What the administrator, the site leader and a launch kept. One upload has
-- not been checked, one is about safeguarding, one is somebody's own evidence.
SELECT pg_temp.file(n,11) FROM generate_series(1901,1906) n;
UPDATE file_upload_intents SET activated_asset_id=NULL,scan_provider=NULL,scan_reference=NULL,activated_at=NULL WHERE id=pg_temp.k(1904);
INSERT INTO documents(id,owner_id,title,classification) VALUES (pg_temp.k(1911),pg_temp.k(1),'Lease','restricted'), (pg_temp.k(1912),pg_temp.k(1),'Charter','restricted'),
  (pg_temp.k(1914),pg_temp.k(1),'Unchecked paper','restricted'), (pg_temp.k(1915),pg_temp.k(1),'Record basis','restricted'), (pg_temp.k(1916),pg_temp.k(1),'Consent','restricted');
INSERT INTO document_versions(id,document_id,revision,asset_id,digest) VALUES (pg_temp.k(1921),pg_temp.k(1911),1,pg_temp.k(1901),repeat('a',64)), (pg_temp.k(1922),pg_temp.k(1911),2,pg_temp.k(1902),repeat('a',64)),
  (pg_temp.k(1923),pg_temp.k(1912),1,pg_temp.k(1903),repeat('a',64)), (pg_temp.k(1924),pg_temp.k(1914),1,pg_temp.k(1904),repeat('a',64)),
  (pg_temp.k(1925),pg_temp.k(1915),1,pg_temp.k(1905),repeat('a',64)), (pg_temp.k(1926),pg_temp.k(1916),1,pg_temp.k(1906),repeat('a',64));
SET LOCAL session_replication_role = replica;
INSERT INTO safeguarding_evidence(id,case_id,document_version_id,recorded_by,recorded_at) VALUES (gen_random_uuid(),gen_random_uuid(),pg_temp.k(1925),pg_temp.k(11),now());
INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,purpose,basis,evidence_id,valid_from,valid_to)
  VALUES (gen_random_uuid(),pg_temp.k(22),pg_temp.k(12),pg_temp.k(104),gen_random_uuid(),gen_random_uuid(),pg_temp.k(10),'learning','statutory',pg_temp.k(1926),now(),now()+interval '1 day');
INSERT INTO launch_workflows(id,operation_id,site_id,owner_id,state) VALUES (pg_temp.k(1931),pg_temp.k(4),pg_temp.k(3),pg_temp.k(1),'draft');
INSERT INTO launch_inputs(id,launch_id,kind,label,document_version_id,digest,rights_basis,created_by) VALUES
  (pg_temp.k(1932),pg_temp.k(1931),'document','The lease',pg_temp.k(1921),repeat('a',64),'owned',pg_temp.k(11)), (pg_temp.k(1933),pg_temp.k(1931),'document','Basis',pg_temp.k(1925),repeat('a',64),'owned',pg_temp.k(11));
SET LOCAL session_replication_role = origin;

SELECT pg_temp.same(pg_temp.has(11,1,NULL),'site-document:permit-1501.pdf, uploaded-document:Charter, uploaded-document:Lease','a site leader, with what they uploaded');
SELECT pg_temp.same(pg_temp.has(10,1,'organization'),'site-document:permit-1501.pdf, site-document:permit-1502.pdf, uploaded-document:Lease','the administrator, by the launch only');
SELECT pg_temp.same(pg_temp.has(12,1,NULL),'assignment-attachment:Secret draft, assignment-attachment:lava.pdf, class-curriculum:Cell diagram, student-work:Volcano report, student-work:ada report.pdf','the teacher');
SELECT pg_temp.same(pg_temp.has(12,1,NULL,NULL,NULL,'lava'),'assignment-attachment:lava.pdf','found by the name it was sent with');
-- The uploader has the newest of two versions; the launch names the first.
SELECT pg_temp.same((SELECT string_agg(coalesce(d.versions::text,'-')||(d.document_id=pg_temp.k(1922))||(d.record_id=pg_temp.k(1931)),',') FROM pg_temp.act(11,1) a, becomuna_auth.find_documents(pg_temp.k(611),a,NULL,'organization','lease',10,NULL,NULL) d),'2truefalse','the newest version');
SELECT pg_temp.same((SELECT string_agg(coalesce(d.versions::text,'-')||(d.document_id=pg_temp.k(1921))||(d.record_id=pg_temp.k(1931)),',') FROM pg_temp.act(10,1) a, becomuna_auth.find_documents(pg_temp.k(610),a,NULL,'organization','lease',10,NULL,NULL) d),'-truetrue','the version the launch names');
SELECT pg_temp.same((SELECT string_agg(v.revision::text,',') FROM pg_temp.act(11,1) a, becomuna_auth.read_document_versions(pg_temp.k(611),a,pg_temp.k(1921)) v),'2,1','the uploader reads every version');
SELECT pg_temp.same((SELECT string_agg(v.revision::text,',') FROM pg_temp.act(10,1) a, becomuna_auth.read_document_versions(pg_temp.k(610),a,pg_temp.k(1921)) v),'1','the launch gives one');
DO $$ DECLARE t record; BEGIN
  FOR t IN SELECT * FROM (VALUES (10,1922),(10,1923),(10,1925),(11,1924),(11,1925),(11,1926),(12,1921),(14,1921),(20,1921),(40,1921)) v(n,version) LOOP
    IF EXISTS (SELECT 1 FROM pg_temp.act(t.n,1) a, becomuna_auth.read_document_versions(pg_temp.k(600+t.n),a,pg_temp.k(t.version))) THEN
      RAISE EXCEPTION '% opens version %', t.n, t.version; END IF;
  END LOOP;
END $$;

-- One record's documents are the ones already in the reader's list.
SELECT pg_temp.same(pg_temp.has(14,1,NULL,22),'application-document:birth.pdf, official-record:Transcript','the registrar, on the child''s record');
SELECT pg_temp.same(pg_temp.has(12,1,NULL,20),'student-work:ada report.pdf','the teacher, on Ada''s record');
SELECT pg_temp.same(pg_temp.has(10,1,NULL,22),'','an administrator with no part in enrollment');
SELECT pg_temp.same(pg_temp.has(40,1,NULL,22),'','another school''s staff');
SELECT pg_temp.same(pg_temp.has(40,2,NULL,22),'','another school''s staff in their own');
SELECT pg_temp.same(pg_temp.has(12,1,NULL,NULL,57),'','a class the teacher does not teach');
SELECT pg_temp.same(pg_temp.has(20,NULL,NULL,NULL,56),'assignment-file:lava.pdf, class-material:Cell diagram, submission:ada report.pdf','a learner, on the class');
SELECT pg_temp.same(pg_temp.has(21,NULL,NULL,NULL,56),'class-material:Cell diagram','a learner without the assignment');
DO $$ DECLARE n integer; BEGIN FOREACH n IN ARRAY ARRAY[10,11,12,13,14,20,21,22,30,31,40] LOOP
  PERFORM pg_temp.same(pg_temp.has(n,1,NULL,22,NULL,'court'),'','custody papers on the record ('||n||')');
  PERFORM pg_temp.same(pg_temp.has(n,1,NULL,NULL,NULL,'basis'),'','safeguarding evidence ('||n||')');
  PERFORM pg_temp.same(pg_temp.has(n,1,NULL,NULL,NULL,'consent'),'','evidence about a learner ('||n||')');
  PERFORM pg_temp.same(pg_temp.has(n,1,NULL,NULL,NULL,'unchecked'),'','an unchecked file ('||n||')');
END LOOP; END $$;

-- The new files open for whoever finds them, and for nobody else.
DO $$
DECLARE n integer; a text; d record; ok boolean; checked integer := 0;
BEGIN
  FOREACH n IN ARRAY ARRAY[10,11,12] LOOP
    a := pg_temp.act(n,1);
    FOR d IN SELECT * FROM becomuna_auth.find_documents(pg_temp.k(600+n),a,NULL,NULL,NULL,100,NULL,NULL) LOOP
      ok := CASE d.source
        WHEN 'assignment-attachment' THEN EXISTS (SELECT 1 FROM becomuna_auth.read_staff_assignment_file(pg_temp.k(600+n),a,d.class_id,d.record_id,d.document_id))
        WHEN 'class-curriculum' THEN EXISTS (SELECT 1 FROM becomuna_auth.read_staff_curriculum_file(pg_temp.k(600+n),a,d.class_id,d.record_id,d.document_id))
        WHEN 'uploaded-document' THEN EXISTS (SELECT 1 FROM becomuna_auth.read_document_versions(pg_temp.k(600+n),a,d.document_id) v WHERE v.version_id=d.document_id)
        ELSE NULL END;
      IF ok IS FALSE THEN RAISE EXCEPTION '% lists % and cannot open it', n, d.item_key; END IF;
      IF ok THEN checked := checked + 1; END IF;
    END LOOP;
  END LOOP;
  IF checked <> 6 THEN RAISE EXCEPTION 'checked % new files', checked; END IF;
  -- Not released, so not offered to staff here either.
  a := pg_temp.act(12,1);
  IF EXISTS (SELECT 1 FROM becomuna_auth.read_staff_curriculum_file(pg_temp.k(612),a,pg_temp.k(56),pg_temp.k(1315),pg_temp.k(1302))) THEN RAISE EXCEPTION 'an unreleased file opens'; END IF;
  FOREACH n IN ARRAY ARRAY[10,14,20,40] LOOP
    a := pg_temp.act(n,1);
    BEGIN PERFORM * FROM becomuna_auth.read_staff_assignment_file(pg_temp.k(600+n),a,pg_temp.k(56),pg_temp.k(1002),pg_temp.k(1202)); RAISE EXCEPTION 'allowed: draft file (%)', n;
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN PERFORM * FROM becomuna_auth.read_staff_curriculum_file(pg_temp.k(600+n),a,pg_temp.k(56),pg_temp.k(1314),pg_temp.k(1301)); RAISE EXCEPTION 'allowed: class curriculum (%)', n;
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;
END $$;

-- Names: the sender gives one, once; only people who may see the file read it.
DO $$ DECLARE a text := pg_temp.act(20); BEGIN
  PERFORM becomuna_auth.name_file_upload(pg_temp.k(620),a,pg_temp.k(1203),' first draft.pdf ');
  PERFORM becomuna_auth.name_file_upload(pg_temp.k(620),a,pg_temp.k(1203),'other.pdf');
  PERFORM pg_temp.same((SELECT file_name FROM file_upload_names WHERE upload_id=pg_temp.k(1203)),'first draft.pdf','the first name stays');
  BEGIN PERFORM becomuna_auth.name_file_upload(pg_temp.k(620),a,pg_temp.k(1205),'mine.pdf'); RAISE EXCEPTION 'allowed: naming another person''s file';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM pg_temp.same((SELECT string_agg(f.file_name,', ' ORDER BY f.file_name COLLATE "C") FROM becomuna_auth.assignment_file_names(pg_temp.k(620),a,pg_temp.k(56),ARRAY[pg_temp.k(1001),pg_temp.k(1002)]) f),'ada report.pdf, lava.pdf','a learner''s names');
  a := pg_temp.act(21);
  PERFORM pg_temp.same((SELECT count(*)::text FROM becomuna_auth.assignment_file_names(pg_temp.k(621),a,pg_temp.k(56),ARRAY[pg_temp.k(1001),pg_temp.k(1002)])),'0','names for a learner without the assignment');
END $$;

-- What ends takes them with it.
SAVEPOINT over;
UPDATE class_staff_assignments SET valid_to=now() WHERE class_id=pg_temp.k(56);
SELECT pg_temp.same(pg_temp.has(12,1,NULL),'','a teacher who left the class');
ROLLBACK TO over;
UPDATE role_assignments SET revoked_at=now() WHERE person_id IN (pg_temp.k(10),pg_temp.k(11));
SELECT pg_temp.same(pg_temp.has(11,1,'organization')||pg_temp.has(10,1,'organization'),'','former leaders');
ROLLBACK TO over;
SET LOCAL session_replication_role = replica;
UPDATE launch_inputs SET redacted_at=now(),redacted_by=pg_temp.k(11),redaction_reason='Synthetic';
SET LOCAL session_replication_role = origin;
SELECT pg_temp.same(pg_temp.has(10,1,'organization',NULL,NULL,'lease'),'','after the source was removed from the launch');
ROLLBACK TO over;
-- The list released before this one is unchanged.
SELECT pg_temp.same(pg_temp.finds(12,1,NULL),'student-work:Volcano report, student-work:Volcano report','the earlier list');
ROLLBACK TO records;

DO $$ DECLARE f regprocedure; BEGIN
  PERFORM pg_temp.act(10);
  BEGIN PERFORM * FROM becomuna_auth.my_documents(pg_temp.k(611),'fixture-docs-11',NULL,NULL,NULL,10,NULL,NULL); RAISE EXCEPTION 'allowed: another session';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM * FROM becomuna_auth.my_documents(pg_temp.k(610),'fixture-docs-10',NULL,'health',NULL,10,NULL,NULL); RAISE EXCEPTION 'allowed: an unknown group';
  EXCEPTION WHEN check_violation THEN NULL; END;
  FOREACH f IN ARRAY ARRAY['becomuna_auth.my_document_rows(uuid,text,uuid,text)','becomuna_auth.may_open_own_upload(uuid,text,uuid,uuid)',
    'becomuna_auth.may_open_class_work(uuid,text,uuid)','becomuna_auth.issued_record_versions(uuid)','becomuna_auth.work_document_rows(uuid,text,uuid,text)',
    'becomuna_auth.openable_document_versions(uuid,text,uuid,uuid)','becomuna_auth.released_class_files(uuid)','becomuna_auth.document_is_about_a_person(uuid)','becomuna_auth.may_keep_documents(uuid,text,uuid)']::regprocedure[] LOOP
    IF has_function_privilege('becomuna_app',f,'EXECUTE') THEN RAISE EXCEPTION '% is granted', f; END IF;
  END LOOP;
  IF NOT has_function_privilege('becomuna_app','becomuna_auth.my_documents(uuid,text,uuid,text,text,integer,timestamptz,text)','EXECUTE') THEN RAISE EXCEPTION 'the list is not granted'; END IF;
END $$;
ROLLBACK;
