-- 0160 Program configuration. A configured program's audience and credit
-- answers are enforced on every enrollment path by the class_enrollments
-- trigger; a class designation may not widen the program's audience; the
-- settings and credentials keep their integrity. Runs after
-- class_age_policy.sql on its fixtures (deployment 1500 of operation 0004,
-- enrollment 1502 of learner 000b). Rolled back.
\set ON_ERROR_STOP on
BEGIN;

-- The program version behind deployment 1500 becomes a configured draft
-- for minors in two non-adjacent age bands, with no answers yet.
UPDATE program_versions SET state='draft' WHERE id=(
  SELECT ov.program_version_id FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id
  WHERE d.id='00000000-0000-4000-8000-000000001500');
INSERT INTO program_version_settings(program_version_id,organization_id,audience,minor_basis,minor_bands,min_age,created_by,updated_by)
SELECT ov.program_version_id,op.operator_id,'minors','age','{age_8_10,age_14_17}',0,
  '00000000-0000-4000-8000-00000000000c','00000000-0000-4000-8000-00000000000c'
FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id JOIN operations op ON op.id=d.operation_id
WHERE d.id='00000000-0000-4000-8000-000000001500';
DO $$ BEGIN
 IF (SELECT min_age FROM program_version_settings s JOIN offering_versions ov ON ov.program_version_id=s.program_version_id
     JOIN deployments d ON d.offering_version_id=ov.id WHERE d.id='00000000-0000-4000-8000-000000001500')<>8
  OR (SELECT max_age FROM program_version_settings s JOIN offering_versions ov ON ov.program_version_id=s.program_version_id
     JOIN deployments d ON d.offering_version_id=ov.id WHERE d.id='00000000-0000-4000-8000-000000001500')<>17
 THEN RAISE EXCEPTION 'derived age range is wrong'; END IF;
END $$;

INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at) VALUES ('00000000-0000-4000-8000-000000002d60','00000000-0000-4000-8000-000000001500','Configured cohort','active','facilitated',now()-interval '1 hour',now()+interval '1 day');

-- Under 18 without a birth date is refused.
UPDATE person_operation_profiles SET birth_date=NULL WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
DO $$ BEGIN BEGIN INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002d61','00000000-0000-4000-8000-000000002d60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004'); RAISE EXCEPTION 'enrollment without a birth date accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%program audience requires a recorded birth date%' THEN RAISE; END IF; END; END $$;

-- An age between the selected bands is refused; each band admits.
UPDATE person_operation_profiles SET birth_date=(now()-interval '12 years')::date WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
DO $$ BEGIN BEGIN INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002d62','00000000-0000-4000-8000-000000002d60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004'); RAISE EXCEPTION 'age 12 accepted between bands'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%not eligible for the program audience%' THEN RAISE; END IF; END; END $$;
UPDATE person_operation_profiles SET birth_date=(now()-interval '9 years')::date WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
SAVEPOINT nine;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002d63','00000000-0000-4000-8000-000000002d60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004');
ROLLBACK TO SAVEPOINT nine;
UPDATE person_operation_profiles SET birth_date=(now()-interval '15 years')::date WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
SAVEPOINT fifteen;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002d64','00000000-0000-4000-8000-000000002d60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004');
ROLLBACK TO SAVEPOINT fifteen;

-- An adult is refused from a minors program.
UPDATE person_operation_profiles SET birth_date=(now()-interval '30 years')::date WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
DO $$ BEGIN BEGIN INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002d65','00000000-0000-4000-8000-000000002d60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004'); RAISE EXCEPTION 'adult accepted into a minors program'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%not eligible for the program audience%' THEN RAISE; END IF; END; END $$;

-- Age measured on a cutoff date: 9 on the cutoff admits a learner who is
-- 12 today.
UPDATE program_version_settings SET age_measured_on='cutoff_date',age_cutoff_date=(now()-interval '3 years')::date
WHERE program_version_id=(SELECT ov.program_version_id FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id WHERE d.id='00000000-0000-4000-8000-000000001500');
UPDATE person_operation_profiles SET birth_date=(now()-interval '12 years')::date WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
SAVEPOINT cutoff;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002d66','00000000-0000-4000-8000-000000002d60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004');
ROLLBACK TO SAVEPOINT cutoff;
UPDATE program_version_settings SET age_measured_on='program_start',age_cutoff_date=NULL
WHERE program_version_id=(SELECT ov.program_version_id FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id WHERE d.id='00000000-0000-4000-8000-000000001500');
UPDATE person_operation_profiles SET birth_date=(now()-interval '9 years')::date WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';

-- Credit and audit need a program that awards credit.
DO $$ BEGIN BEGIN INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002d67','00000000-0000-4000-8000-000000002d60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','credit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004'); RAISE EXCEPTION 'credit enrollment accepted without credit'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%does not award credit%' THEN RAISE; END IF; END; END $$;

-- Credit without an issuer is refused; a yes needs a credential of its kind.
DO $$ BEGIN BEGIN INSERT INTO program_version_credentials(id,program_version_id,outcome,credential_type,unit_type,unit_amount,position)
  SELECT '00000000-0000-4000-8000-000000002d70',ov.program_version_id,'credit','high_school','carnegie_unit',1,1
  FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id WHERE d.id='00000000-0000-4000-8000-000000001500';
  RAISE EXCEPTION 'credit without an issuer accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%program_version_credentials_issuer_check%' THEN RAISE; END IF; END; END $$;
UPDATE program_version_settings SET is_credit=true,is_certificate=false
WHERE program_version_id=(SELECT ov.program_version_id FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id WHERE d.id='00000000-0000-4000-8000-000000001500');
DO $$ BEGIN BEGIN SET CONSTRAINTS program_version_settings_outcomes IMMEDIATE; RAISE EXCEPTION 'credit yes without a credit type accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%do not match the credentials%' THEN RAISE; END IF; END; END $$;
SET CONSTRAINTS ALL DEFERRED;
INSERT INTO program_version_credentials(id,program_version_id,outcome,credential_type,issuer_name,unit_type,unit_amount,position)
SELECT '00000000-0000-4000-8000-000000002d71',ov.program_version_id,'credit','high_school','Harbor High School','carnegie_unit',0.5,1
FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id WHERE d.id='00000000-0000-4000-8000-000000001500';
SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002d68','00000000-0000-4000-8000-000000002d60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','credit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004');

-- A class designation may narrow the audience, never widen it.
DO $$ BEGIN BEGIN UPDATE classes SET age_classification='adult_only',authorized_pickup_required=false WHERE id='00000000-0000-4000-8000-000000002d60'; RAISE EXCEPTION 'class widened a minors program to adults'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%would widen the program audience%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE classes SET age_classification='all_ages',authorized_pickup_required=true WHERE id='00000000-0000-4000-8000-000000002d60'; RAISE EXCEPTION 'class widened a minors program to all ages'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%would widen the program audience%' THEN RAISE; END IF; END; END $$;
UPDATE classes SET age_classification='minor_only',authorized_pickup_required=true WHERE id='00000000-0000-4000-8000-000000002d60';

-- Once the version leaves draft its settings and credentials are frozen.
UPDATE program_versions SET state='published',published_at=coalesce(published_at,now()) WHERE id=(
  SELECT ov.program_version_id FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id
  WHERE d.id='00000000-0000-4000-8000-000000001500');
DO $$ BEGIN BEGIN UPDATE program_version_settings SET family_participation='guardian_may_attend'
  WHERE program_version_id=(SELECT ov.program_version_id FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id WHERE d.id='00000000-0000-4000-8000-000000001500');
  RAISE EXCEPTION 'published settings changed'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%frozen once the version leaves draft%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN DELETE FROM program_version_credentials WHERE id='00000000-0000-4000-8000-000000002d71'; SET CONSTRAINTS ALL IMMEDIATE;
  RAISE EXCEPTION 'published credentials changed'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%frozen once the version leaves draft%' THEN RAISE; END IF; END; END $$;
SET CONSTRAINTS ALL DEFERRED;

-- Bands must fit the audience; every audience needs a band or a custom range.
DO $$ BEGIN
 IF (SELECT count(*) FROM program_blueprint_versions WHERE state='published')<>18
  OR (SELECT count(*) FROM program_blueprints WHERE owner_id IS NULL)<>18
 THEN RAISE EXCEPTION 'starting catalog is incomplete'; END IF;
 IF has_table_privilege('becomuna_app','program_version_settings','SELECT')
  OR has_table_privilege('becomuna_app','program_version_credentials','SELECT')
  OR has_table_privilege('becomuna_app','program_blueprints','SELECT')
  OR has_table_privilege('becomuna_app','program_blueprint_versions','SELECT')
  OR has_function_privilege('becomuna_app','becomuna_auth.require_program_author(uuid,text,uuid)','EXECUTE')
  OR has_function_privilege('becomuna_app','becomuna_auth.enforce_program_audience()','EXECUTE')
  OR has_function_privilege('becomuna_app','becomuna_auth.apply_program_audience(uuid,jsonb,uuid)','EXECUTE')
  OR NOT has_function_privilege('becomuna_app','becomuna_auth.create_configured_program(uuid,text,uuid,uuid,uuid,uuid,text,text,jsonb,uuid)','EXECUTE')
  OR NOT has_function_privilege('becomuna_app','becomuna_auth.set_program_outcomes(uuid,text,uuid,uuid,integer,boolean,boolean,jsonb,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'program configuration privileges are wrong'; END IF;
END $$;
-- The application role reads the catalogs through the options function.
SET ROLE becomuna_app;
DO $$ BEGIN
 IF jsonb_array_length(becomuna_auth.program_configuration_options()->'bands')<>14
  OR jsonb_array_length(becomuna_auth.program_configuration_options()->'credentialTypes')<>10
 THEN RAISE EXCEPTION 'the application role cannot read the program catalogs'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
\echo 'program configuration passed (rolled back)'
