-- Records are offered by name only to people whose command would accept them. Fixtures roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('f4000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES
  (pg_temp.k(1),'Choice school','active'), (pg_temp.k(2),'Other school','active');
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
  (pg_temp.k(3),'Choice hall','physical','UTC','active',pg_temp.k(1));
INSERT INTO operations(id,operator_id,name,kind,status) VALUES
  (pg_temp.k(4),pg_temp.k(1),'Choice operation','school','active'),
  (pg_temp.k(5),pg_temp.k(1),'Second operation','school','active'),
  (pg_temp.k(6),pg_temp.k(2),'Other operation','school','active');
INSERT INTO networks(id,owner_id,name,status) VALUES
  (pg_temp.k(7),pg_temp.k(1),'Choice network','active'), (pg_temp.k(8),pg_temp.k(2),'Other network','active');
INSERT INTO entity_refs(id,organization_id,operation_id,network_id,kind) VALUES
  (pg_temp.k(10),pg_temp.k(1),NULL,NULL,'organization'), (pg_temp.k(11),pg_temp.k(2),NULL,NULL,'organization'),
  (pg_temp.k(12),NULL,pg_temp.k(4),NULL,'operation'), (pg_temp.k(13),NULL,pg_temp.k(5),NULL,'operation'),
  (pg_temp.k(14),NULL,NULL,pg_temp.k(7),'network'), (pg_temp.k(15),NULL,NULL,pg_temp.k(8),'network');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  (pg_temp.k(20),'Manager','Choice','active'), (pg_temp.k(21),'Registrar','Choice','active'),
  (pg_temp.k(22),'Teacher','Choice','active'), (pg_temp.k(23),'Learner','Choice','active'),
  (pg_temp.k(24),'Finance','Choice','active'), (pg_temp.k(25),'Elsewhere','Choice','active');
INSERT INTO roles(id,code,name) VALUES (pg_temp.k(30),'choice_manager','m'),(pg_temp.k(31),'choice_registrar','r'),
  (pg_temp.k(32),'choice_teacher','t'),(pg_temp.k(33),'choice_finance','f');
INSERT INTO permissions(id,code)
  SELECT gen_random_uuid(), code FROM unnest(ARRAY['manage_organization','write_enrollment','write_catalog',
    'issue_academic_record','write_gradebook','write_finance']) code ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id)
  SELECT gen_random_uuid(), v.role, p.id FROM (VALUES (pg_temp.k(30),'manage_organization'),(pg_temp.k(31),'write_enrollment'),
    (pg_temp.k(31),'write_catalog'),(pg_temp.k(31),'issue_academic_record'),(pg_temp.k(32),'write_gradebook'),
    (pg_temp.k(33),'write_finance')) v(role,code) JOIN permissions p ON p.code=v.code;
-- The registrar works in one operation, the rest in the whole organization.
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  (gen_random_uuid(),pg_temp.k(20),pg_temp.k(30),pg_temp.k(10),now()-interval '1 day'),
  (gen_random_uuid(),pg_temp.k(21),pg_temp.k(31),pg_temp.k(12),now()-interval '1 day'),
  (gen_random_uuid(),pg_temp.k(22),pg_temp.k(32),pg_temp.k(12),now()-interval '1 day'),
  (gen_random_uuid(),pg_temp.k(24),pg_temp.k(33),pg_temp.k(10),now()-interval '1 day'),
  (gen_random_uuid(),pg_temp.k(25),pg_temp.k(30),pg_temp.k(11),now()-interval '1 day'),
  (gen_random_uuid(),pg_temp.k(25),pg_temp.k(33),pg_temp.k(11),now()-interval '1 day');
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(40),pg_temp.k(1),'Choice program','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state)
  VALUES (pg_temp.k(41),pg_temp.k(40),1,'Choice','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(42),pg_temp.k(40),'Choice offering','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state)
  VALUES (pg_temp.k(43),pg_temp.k(42),pg_temp.k(41),1,'{}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES
  (pg_temp.k(44),pg_temp.k(4),pg_temp.k(43),'Autumn','active'), (pg_temp.k(45),pg_temp.k(5),pg_temp.k(43),'Winter','active');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES
  (pg_temp.k(46),pg_temp.k(44),'Choice class','active','onsite',10);
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES
  (gen_random_uuid(),pg_temp.k(46),pg_temp.k(22),'teacher',now()-interval '1 day');
INSERT INTO cohorts(id,deployment_id,code,title,state) VALUES
  (pg_temp.k(47),pg_temp.k(44),'A','Morning group','active'), (pg_temp.k(48),pg_temp.k(45),'B','Unseen group','active');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES
  (pg_temp.k(49),pg_temp.k(23),pg_temp.k(44),'active',now()-interval '1 day');
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES
  (pg_temp.k(50),pg_temp.k(46),pg_temp.k(49),pg_temp.k(23),'active','credit',now()-interval '1 day',pg_temp.k(44),pg_temp.k(4));
INSERT INTO entity_refs(id,kind,class_id) VALUES (pg_temp.k(73),'class',pg_temp.k(46)) ON CONFLICT DO NOTHING;
INSERT INTO consent_scopes(id,controller_id,scope_id,purpose,policy_version)
  SELECT pg_temp.k(74),pg_temp.k(1),ref.id,'study_group_participation','v1' FROM entity_refs ref WHERE ref.class_id=pg_temp.k(46);
INSERT INTO tags(id,owner_id,label) VALUES (pg_temp.k(51),pg_temp.k(1),'Pilot');
INSERT INTO entity_tags(id,entity_id,tag_id) VALUES (pg_temp.k(52),pg_temp.k(12),pg_temp.k(51));
INSERT INTO survey_definitions(id,owner_id,code,title,purpose) VALUES (pg_temp.k(53),pg_temp.k(1),'choice','Family survey','feedback');
INSERT INTO survey_versions(id,survey_id,revision,locale,state) VALUES (pg_temp.k(54),pg_temp.k(53),1,'en','draft');
INSERT INTO sender_identities(id,organization_id,channel,address,verified_at) VALUES
  (pg_temp.k(55),pg_temp.k(1),'email','news@choice.test',now()), (pg_temp.k(56),pg_temp.k(1),'email','new@choice.test',NULL);
INSERT INTO currencies(id,code,minor_units) VALUES (pg_temp.k(71),'USD',2) ON CONFLICT DO NOTHING;
INSERT INTO funding_programs(id,sponsor_id,title,eligibility,state) VALUES (pg_temp.k(57),pg_temp.k(1),'Fund','{}','active');
INSERT INTO funding_program_versions(id,program_id,revision,eligibility_policy,terms,state,published_at) VALUES
  (pg_temp.k(70),pg_temp.k(57),1,'{}','{}','published',now());
INSERT INTO funding_opportunities(id,program_version_id,program_id,funder_id,reference,title,state) VALUES
  (pg_temp.k(58),pg_temp.k(70),pg_temp.k(57),pg_temp.k(1),'F-1','Learner fund','open');
INSERT INTO funding_applications(id,opportunity_id,applicant_id,amount,currency,state,submitted_at) VALUES
  (pg_temp.k(59),pg_temp.k(58),pg_temp.k(2),50,'USD','submitted',now());
INSERT INTO assessments(id,owner_id,title) VALUES (pg_temp.k(60),pg_temp.k(1),'Quiz');
INSERT INTO assessment_versions(id,assessment_id,revision,configuration,state,published_at) VALUES
  (pg_temp.k(61),pg_temp.k(60),1,'{}','published',now()), (pg_temp.k(62),pg_temp.k(60),2,'{}','draft',NULL);
INSERT INTO assessment_administrations(id,assessment_version_id,class_id,opens_at,state,purpose,requires_access_grant,requires_result_review) VALUES
  (pg_temp.k(63),pg_temp.k(61),pg_temp.k(46),now()-interval '1 hour','open','assessed',false,false),
  (pg_temp.k(64),pg_temp.k(61),pg_temp.k(46),now()-interval '1 hour','open','assessed',true,false),
  (pg_temp.k(65),pg_temp.k(61),pg_temp.k(46),now()-interval '1 hour','draft','assessed',false,false);
DO $$ BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO becomuna_app',
    (SELECT nspname FROM pg_namespace WHERE oid = pg_my_temp_schema()));
END $$;

SET LOCAL ROLE becomuna_app;
DO $$
DECLARE
  expected record;
  kind_name text;
  seen text;
BEGIN
  -- Person, kind, and the labels seen; 'denied' means the read is refused.
  FOR expected IN SELECT * FROM (VALUES
    (20,'network','Choice network'), (20,'tag_assignment','Pilot'), (20,'survey_version','Family survey'),
    (20,'sender','news@choice.test'), (20,'funding_application','denied'), (20,'item_bank','denied'),
    (20,'cohort',NULL), (20,'assessment_version',NULL), (20,'class_placement','Learner Choice'),
    (20,'participation_policy','v1'), (20,'metric_observation','denied'), (21,'class_placement',NULL),
    (21,'participation_policy','denied'), (22,'class_placement',NULL), (23,'class_placement',NULL),
    (21,'cohort','Morning group'), (21,'program_enrollment','Learner Choice'), (21,'survey_version','denied'),
    (21,'network','denied'), (21,'funding_claim','denied'), (21,'assessment_administration',NULL),
    (22,'assessment_version','Quiz'), (22,'assessment_administration','Quiz,Quiz,Quiz'), (22,'cohort',NULL),
    (22,'coverage_proposal','denied'), (22,'curriculum_file','denied'),
    (24,'funding_application','Other school'), (24,'funding_opportunity','Learner fund'), (24,'sender','denied'),
    (23,'network','denied'), (23,'cohort',NULL), (23,'program_enrollment',NULL), (23,'document_version',NULL),
    (23,'assessment_version',NULL), (23,'brand_version',NULL), (23,'course_version',NULL),
    (25,'network','denied'), (25,'sender','denied'), (25,'funding_application','denied'), (25,'cohort',NULL),
    (25,'program_enrollment',NULL), (25,'assessment_version',NULL)
  ) AS v(person, kind, labels) LOOP
    PERFORM set_config('becomuna.actor_person_id', pg_temp.k(expected.person)::text, true);
    BEGIN
      SELECT string_agg(label, ',' ORDER BY label) INTO seen
        FROM becomuna_auth.list_record_choices(pg_temp.k(1), expected.kind);
    EXCEPTION WHEN insufficient_privilege THEN seen := 'denied';
    END;
    IF seen IS DISTINCT FROM expected.labels THEN
      RAISE EXCEPTION 'choices of % for person %: expected %, saw %', expected.kind, expected.person, expected.labels, seen;
    END IF;
  END LOOP;

  -- Search, the related record and pages.
  PERFORM set_config('becomuna.actor_person_id', pg_temp.k(22)::text, true);
  IF (SELECT count(*) FROM becomuna_auth.list_record_choices(pg_temp.k(1),'assessment_administration',pg_temp.k(46))) <> 3
    OR (SELECT count(*) FROM becomuna_auth.list_record_choices(pg_temp.k(1),'assessment_administration',pg_temp.k(47))) <> 0
    OR (SELECT count(*) FROM becomuna_auth.list_record_choices(pg_temp.k(1),'assessment_administration',NULL,'choice CLASS')) <> 3
    OR (SELECT count(*) FROM becomuna_auth.list_record_choices(pg_temp.k(1),'assessment_administration',NULL,'nothing')) <> 0
    OR (SELECT count(*) FROM becomuna_auth.list_record_choices(pg_temp.k(1),'assessment_administration',NULL,NULL,2)) <> 2
    OR (SELECT count(*) FROM becomuna_auth.list_record_choices(pg_temp.k(1),'assessment_administration',NULL,NULL,2,pg_temp.k(64))) <> 1
  THEN RAISE EXCEPTION 'choices do not narrow or page'; END IF;

  -- The selected workspace limits the list even for someone with the role.
  PERFORM set_config('becomuna.actor_person_id', pg_temp.k(21)::text, true);
  PERFORM set_config('becomuna.workspace_organization_id', pg_temp.k(1)::text, true);
  PERFORM set_config('becomuna.workspace_organization_wide', 'false', true);
  PERFORM set_config('becomuna.workspace_operation_ids', pg_temp.k(5)::text, true);
  IF EXISTS (SELECT 1 FROM becomuna_auth.list_record_choices(pg_temp.k(1),'cohort')) THEN
    RAISE EXCEPTION 'choices left the selected operation';
  END IF;
  PERFORM set_config('becomuna.workspace_organization_id', pg_temp.k(2)::text, true);
  BEGIN
    PERFORM becomuna_auth.list_record_choices(pg_temp.k(1),'cohort');
    RAISE EXCEPTION 'choices left the selected organization';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('becomuna.workspace_organization_id', '', true);

  -- Every kind can be read, and an unknown one is refused.
  FOREACH kind_name IN ARRAY ARRAY['repeat_authorization','prior_class_enrollment','seat_hold','class_grade',
    'official_grade','graduation_requirement','graduation_decision','assessment_result','document_version',
    'brand_version','course_version','competency_version','class_placement','class_calendar','class_room','class_session','admission_offer',
    'registered_file'] LOOP
    PERFORM becomuna_auth.list_record_choices(pg_temp.k(1), kind_name);
  END LOOP;
  BEGIN
    PERFORM becomuna_auth.list_record_choices(pg_temp.k(1), 'person');
    RAISE EXCEPTION 'an unlisted kind was read';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- A learner sees only the assessment they may start.
  PERFORM set_config('becomuna.actor_person_id', pg_temp.k(23)::text, true);
  IF (SELECT array_agg(administration_id) FROM becomuna_auth.my_open_assessments(pg_temp.k(46)))
    IS DISTINCT FROM ARRAY[pg_temp.k(63)] THEN
    RAISE EXCEPTION 'open assessments are wrong';
  END IF;
  PERFORM set_config('becomuna.actor_person_id', pg_temp.k(25)::text, true);
  IF EXISTS (SELECT 1 FROM becomuna_auth.my_open_assessments(pg_temp.k(46))) THEN
    RAISE EXCEPTION 'an outsider saw a class assessment';
  END IF;
END $$;
ROLLBACK;
