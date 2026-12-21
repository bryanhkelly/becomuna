-- 0162 Program configuration cleanup. Grade on record with an age
-- fallback, the minors age cap, age exceptions for one learner in one
-- class, credential issuers limited to the organization and its
-- relationships, and the Workforce certificate blueprint's revision 2.
-- Runs after program_configuration.sql on the class_age_policy.sql
-- fixtures (deployment 1500 of operation 0004, enrollment 1502 of learner
-- 000b). Rolled back.
\set ON_ERROR_STOP on
BEGIN;

-- Grade levels read as numbers.
DO $$ BEGIN
  IF becomuna_auth.program_grade_number('Pre-K') <> -1 OR becomuna_auth.program_grade_number('K') <> 0
     OR becomuna_auth.program_grade_number('12th') <> 12 OR becomuna_auth.program_grade_number('Grade 7') <> 7
     OR becomuna_auth.program_grade_number('13') IS NOT NULL OR becomuna_auth.program_grade_number('senior') IS NOT NULL
  THEN RAISE EXCEPTION 'grade levels read wrongly'; END IF;
END $$;

-- The program behind deployment 1500 becomes a draft for grades 9-12 that
-- allows age exceptions.
UPDATE program_versions SET state='draft' WHERE id=(
  SELECT ov.program_version_id FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id
  WHERE d.id='00000000-0000-4000-8000-000000001500');
INSERT INTO program_version_settings(program_version_id,organization_id,audience,minor_basis,minor_bands,min_age,age_exceptions_allowed,created_by,updated_by)
SELECT ov.program_version_id,op.operator_id,'minors','grade','{grade_9_12}',0,true,
  '00000000-0000-4000-8000-00000000000c','00000000-0000-4000-8000-00000000000c'
FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id JOIN operations op ON op.id=d.operation_id
WHERE d.id='00000000-0000-4000-8000-000000001500';
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at) VALUES ('00000000-0000-4000-8000-000000002e60','00000000-0000-4000-8000-000000001500','High school cohort','active','facilitated',now()-interval '1 hour',now()+interval '1 day');

-- cross_domain.sql places learner 000b in grade 10 at this operator;
-- end those placements here so the age checks below run without a grade
-- on record.
UPDATE academic_placements ap SET valid_to=now()-interval '60 days'
FROM academic_student_records sr
WHERE sr.id=ap.student_record_id AND sr.person_id='00000000-0000-4000-8000-00000000000b'
  AND ap.valid_from < now()-interval '60 days' AND ap.valid_to IS NULL;
DO $$ BEGIN
  IF becomuna_auth.program_learner_grade('00000000-0000-4000-8000-00000000000b',
       (SELECT operator_id FROM operations WHERE id='00000000-0000-4000-8000-000000000004'), current_date) IS NOT NULL
  THEN RAISE EXCEPTION 'learner still has a grade on record'; END IF;
END $$;

-- Without a grade on record, an 18-year-old is refused from a minors
-- program even though the grade band's ages reach 19; a 16-year-old is
-- admitted by age.
UPDATE person_operation_profiles SET birth_date=(now()-interval '18 years 2 months')::date WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
DO $$ BEGIN BEGIN INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002e61','00000000-0000-4000-8000-000000002e60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004'); RAISE EXCEPTION '18-year-old accepted into a minors program'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%not eligible for the program audience%' THEN RAISE; END IF; END; END $$;
UPDATE person_operation_profiles SET birth_date=(now()-interval '16 years')::date WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
SAVEPOINT sixteen;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002e62','00000000-0000-4000-8000-000000002e60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004');
ROLLBACK TO SAVEPOINT sixteen;

-- A grade on record decides: grade 7 refuses a 16-year-old, grade 12
-- admits an 18-year-old.
INSERT INTO academic_years(id,operation_id,name,starts_on,ends_on) VALUES ('00000000-0000-4000-8000-000000002e70','00000000-0000-4000-8000-000000000004','Scenario year',(now()-interval '30 days')::date,(now()+interval '300 days')::date);
INSERT INTO academic_student_records(id,person_id,institution_id,student_number,status)
SELECT '00000000-0000-4000-8000-000000002e71','00000000-0000-4000-8000-00000000000b',op.operator_id,'SCENARIO-0162','active'
FROM operations op WHERE op.id='00000000-0000-4000-8000-000000000004';
INSERT INTO academic_placements(id,student_record_id,enrollment_id,year_id,grade_level,valid_from)
VALUES ('00000000-0000-4000-8000-000000002e72','00000000-0000-4000-8000-000000002e71','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-000000002e70','Grade 7',now()-interval '30 days');
DO $$ BEGIN BEGIN INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002e63','00000000-0000-4000-8000-000000002e60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004'); RAISE EXCEPTION 'grade 7 accepted into grades 9-12'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%not eligible for the program audience%' THEN RAISE; END IF; END; END $$;
UPDATE academic_placements SET grade_level='12th' WHERE id='00000000-0000-4000-8000-000000002e72';
UPDATE person_operation_profiles SET birth_date=(now()-interval '18 years 2 months')::date WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
SAVEPOINT twelfth;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002e64','00000000-0000-4000-8000-000000002e60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004');
ROLLBACK TO SAVEPOINT twelfth;
DELETE FROM academic_placements WHERE id='00000000-0000-4000-8000-000000002e72';

-- An approved exception for this class admits a 30-year-old; a request
-- alone does not, nor an approval while the program disallows exceptions.
UPDATE person_operation_profiles SET birth_date=(now()-interval '30 years')::date WHERE person_id='00000000-0000-4000-8000-00000000000b' AND operation_id='00000000-0000-4000-8000-000000000004';
INSERT INTO program_age_exceptions(id,organization_id,class_id,person_id,program_version_id,reason,requested_by)
SELECT '00000000-0000-4000-8000-000000002e80',s.organization_id,'00000000-0000-4000-8000-000000002e60','00000000-0000-4000-8000-00000000000b',s.program_version_id,'Returning adult finishing a credit.','00000000-0000-4000-8000-00000000000c'
FROM program_version_settings s JOIN offering_versions ov ON ov.program_version_id=s.program_version_id
JOIN deployments d ON d.offering_version_id=ov.id WHERE d.id='00000000-0000-4000-8000-000000001500';
DO $$ BEGIN BEGIN INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002e65','00000000-0000-4000-8000-000000002e60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004'); RAISE EXCEPTION 'requested exception admitted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%not eligible for the program audience%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN INSERT INTO program_age_exceptions(id,organization_id,class_id,person_id,program_version_id,reason,requested_by)
  SELECT '00000000-0000-4000-8000-000000002e81',organization_id,class_id,person_id,program_version_id,'Second request.',requested_by FROM program_age_exceptions WHERE id='00000000-0000-4000-8000-000000002e80';
  RAISE EXCEPTION 'second open exception accepted'; EXCEPTION WHEN unique_violation THEN NULL; END; END $$;
UPDATE program_age_exceptions SET state='approved',decided_by='00000000-0000-4000-8000-00000000000c',decided_at=now(),revision=2 WHERE id='00000000-0000-4000-8000-000000002e80';
SAVEPOINT excepted;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002e66','00000000-0000-4000-8000-000000002e60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004');
ROLLBACK TO SAVEPOINT excepted;
UPDATE program_version_settings SET age_exceptions_allowed=false
WHERE program_version_id=(SELECT program_version_id FROM program_age_exceptions WHERE id='00000000-0000-4000-8000-000000002e80');
DO $$ BEGIN BEGIN INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES ('00000000-0000-4000-8000-000000002e67','00000000-0000-4000-8000-000000002e60','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','active','noncredit',now(),'00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004'); RAISE EXCEPTION 'exception admitted while disallowed'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%not eligible for the program audience%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_age_exceptions SET decided_by=NULL WHERE id='00000000-0000-4000-8000-000000002e80';
  RAISE EXCEPTION 'decision without a decider accepted'; EXCEPTION WHEN check_violation THEN NULL; END; END $$;

-- A credential issuer is the program's organization or one it has an
-- accepted, current relationship with.
DO $$ DECLARE stranger uuid := '00000000-0000-4000-8000-000000002e90'; version uuid; owner uuid; BEGIN
  SELECT s.program_version_id, s.organization_id INTO version, owner FROM program_version_settings s
  JOIN offering_versions ov ON ov.program_version_id=s.program_version_id
  JOIN deployments d ON d.offering_version_id=ov.id WHERE d.id='00000000-0000-4000-8000-000000001500';
  INSERT INTO organizations(id,name,status) VALUES (stranger,'Unrelated Academy','active');
  BEGIN
    INSERT INTO program_version_credentials(id,program_version_id,outcome,credential_type,issuer_organization_id,completion_rule,position)
    VALUES ('00000000-0000-4000-8000-000000002e91',version,'certificate','badge',stranger,'Finish the course.',1);
    RAISE EXCEPTION 'unrelated issuer accepted';
  EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%credential issuer is not available%' THEN RAISE; END IF;
  END;
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.program_issuer_organizations(owner) WHERE organization_id=owner AND NOT related)
     OR EXISTS (SELECT 1 FROM becomuna_auth.program_issuer_organizations(owner) WHERE organization_id=stranger)
  THEN RAISE EXCEPTION 'issuer list is wrong'; END IF;
END $$;

-- Workforce certificate revision 2: adults, older teens by exception.
DO $$ DECLARE f jsonb; BEGIN
  SELECT v.settings->'fields' INTO f FROM program_blueprint_versions v JOIN program_blueprints b ON b.id=v.blueprint_id
  WHERE b.code='workforce_certificate' AND v.state='published';
  IF f IS NULL OR f->'audience'->>'value'<>'adults' OR f ? 'minorBands' OR f ? 'minorBasis'
     OR (f->'ageExceptionsAllowed'->>'value')::boolean IS NOT TRUE
     OR (SELECT state FROM program_blueprint_versions v JOIN program_blueprints b ON b.id=v.blueprint_id
         WHERE b.code='workforce_certificate' AND v.revision=1)<>'retired'
  THEN RAISE EXCEPTION 'workforce certificate revision 2 is wrong'; END IF;
END $$;

-- The application role reaches the exception table only through commands.
DO $$ BEGIN
  IF has_table_privilege('becomuna_app','program_age_exceptions','SELECT')
     OR has_function_privilege('public','becomuna_auth.decide_program_age_exception(uuid,text,uuid,uuid,integer,text,text,uuid)','EXECUTE')
     OR has_function_privilege('becomuna_app','becomuna_auth.program_issuer_organizations(uuid)','EXECUTE')
  THEN RAISE EXCEPTION 'program exception access is too wide'; END IF;
END $$;

ROLLBACK;
