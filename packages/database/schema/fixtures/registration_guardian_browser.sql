-- Disposable browser regression only. A family program of Harbor
-- (organization 0013) with open registration for two Classes: "Family
-- clay studio", which requires a registration consent and has two seats,
-- and "Family robotics", whose only seat is taken. Ruth Guardian (persona
-- guardian, person 1005) holds enrollment authority for her child, Mila
-- Harbor, and registers her: consent, then enrollment in the studio, and the
-- waitlist for robotics.
BEGIN;

INSERT INTO programs(id,publisher_id,title,status)
VALUES('10000011-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000013','Browser family program','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state)
VALUES('10000011-0000-4000-8000-000000000002','10000011-0000-4000-8000-000000000001',1,'Synthetic browser acceptance','{}','draft');
INSERT INTO offerings(id,program_id,title,status)
VALUES('10000011-0000-4000-8000-000000000003','10000011-0000-4000-8000-000000000001','Family program offering','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state,published_at)
VALUES('10000011-0000-4000-8000-000000000004','10000011-0000-4000-8000-000000000003','10000011-0000-4000-8000-000000000002',1,'{}','published',now()-interval '2 days');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at,ends_at)
VALUES('10000011-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000003001','10000011-0000-4000-8000-000000000004','Browser family program','active',now()-interval '1 day',now()+interval '30 days');
INSERT INTO deployment_sites(id,deployment_id,site_id)
VALUES('10000011-0000-4000-8000-000000000006','10000011-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000002001');
INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id)
VALUES('10000011-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000003001','10000000-0000-4000-8000-000000000013','program',now()-interval '2 days','approved','10000011-0000-4000-8000-000000000005');

INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity,starts_at,ends_at)
VALUES
  ('10000011-0000-4000-8000-000000000008','10000011-0000-4000-8000-000000000005','Family clay studio','active','onsite',2,now()-interval '1 day',now()+interval '30 days'),
  ('10000011-0000-4000-8000-000000000009','10000011-0000-4000-8000-000000000005','Family robotics','active','onsite',1,now()-interval '1 day',now()+interval '30 days');
INSERT INTO entity_refs(id,class_id,kind)
VALUES
  ('10000011-0000-4000-8000-000000000010','10000011-0000-4000-8000-000000000008','class'),
  ('10000011-0000-4000-8000-000000000011','10000011-0000-4000-8000-000000000009','class');
INSERT INTO registration_windows(id,deployment_id,class_id,opens_at,audience,eligibility,state,consent_version,consent_text,consent_digest)
VALUES
  ('10000011-0000-4000-8000-000000000012','10000011-0000-4000-8000-000000000005','10000011-0000-4000-8000-000000000008',now()-interval '2 days','open','{}','open',
   'family-2026-12','Harbor family registration consent: instruction, records and emergency contact for the registered child.',
   encode(sha256(convert_to('Harbor family registration consent: instruction, records and emergency contact for the registered child.','UTF8')),'hex')),
  ('10000011-0000-4000-8000-000000000013','10000011-0000-4000-8000-000000000005','10000011-0000-4000-8000-000000000009',now()-interval '2 days','open','{}','open',
   NULL,NULL,NULL);

-- Mila Harbor is nine; Ruth Guardian may enroll her.
INSERT INTO persons(id,given_name,family_name,status)
VALUES('10000011-0000-4000-8000-000000000020','Mila','Harbor','active');
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date)
VALUES('10000011-0000-4000-8000-000000000021','10000011-0000-4000-8000-000000000020','10000000-0000-4000-8000-000000003001','Mila Harbor',(now()-interval '9 years')::date);
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
VALUES('10000011-0000-4000-8000-000000000022','10000000-0000-4000-8000-000000001005','10000011-0000-4000-8000-000000000020',
  '{"kind":"parent","enrollment":true,"attendance":true,"conference":true}','10000000-0000-4000-8000-000000001006',now()-interval '1 day');

-- Robotics is full: another learner holds its only seat.
INSERT INTO persons(id,given_name,family_name,status)
VALUES('10000011-0000-4000-8000-000000000030','Noor','Seated','active');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at)
VALUES('10000011-0000-4000-8000-000000000031','10000011-0000-4000-8000-000000000030','10000011-0000-4000-8000-000000000005','active',now()-interval '1 hour');
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
VALUES('10000011-0000-4000-8000-000000000032','10000011-0000-4000-8000-000000000009','10000011-0000-4000-8000-000000000031',
  '10000011-0000-4000-8000-000000000030','active','noncredit',now()-interval '1 hour',
  '10000011-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000003001');

COMMIT;
