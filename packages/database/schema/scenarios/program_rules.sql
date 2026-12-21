-- 0165 Program rules. A configured draft's attendance, completion, ratio and
-- eligibility answers stay within their limits, its eligibility rules are
-- frozen once the version leaves draft, and only the command writes them.
-- Uses the fixtures of program_configuration.sql (deployment 1500). Rolled
-- back.
\set ON_ERROR_STOP on
BEGIN;

UPDATE program_versions SET state='draft' WHERE id=(
  SELECT ov.program_version_id FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id
  WHERE d.id='00000000-0000-4000-8000-000000001500');
INSERT INTO program_version_settings(program_version_id,organization_id,audience,minor_basis,minor_bands,min_age,created_by,updated_by)
SELECT ov.program_version_id,op.operator_id,'minors','age','{age_8_10}',0,
  '00000000-0000-4000-8000-00000000000c','00000000-0000-4000-8000-00000000000c'
FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id JOIN operations op ON op.id=d.operation_id
WHERE d.id='00000000-0000-4000-8000-000000001500';
CREATE TEMP TABLE rules_target AS
  SELECT ov.program_version_id AS id FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id
  WHERE d.id='00000000-0000-4000-8000-000000001500';

-- Unanswered until the step is saved.
DO $$ BEGIN
 IF (SELECT attendance_style FROM program_version_settings WHERE program_version_id=(SELECT id FROM rules_target)) IS NOT NULL
  OR (SELECT assessment_required OR curriculum_approval_required FROM program_version_settings WHERE program_version_id=(SELECT id FROM rules_target))
 THEN RAISE EXCEPTION 'rules answered before the step'; END IF;
END $$;

-- Each answer stays within its limits.
DO $$ BEGIN BEGIN UPDATE program_version_settings SET attendance_style='weekly' WHERE program_version_id=(SELECT id FROM rules_target);
  RAISE EXCEPTION 'unknown attendance style accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%program_version_settings_attendance_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET minimum_attendance_percent=101 WHERE program_version_id=(SELECT id FROM rules_target);
  RAISE EXCEPTION 'attendance over 100 percent accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%attendance_percent_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET minimum_seat_hours=0 WHERE program_version_id=(SELECT id FROM rules_target);
  RAISE EXCEPTION 'zero hours accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%seat_hours_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET learners_per_adult=0 WHERE program_version_id=(SELECT id FROM rules_target);
  RAISE EXCEPTION 'a ratio of zero accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%ratio_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN INSERT INTO program_version_eligibility_rules(id,program_version_id,kind,description,verification,position)
  VALUES ('00000000-0000-4000-8000-000000002e01',(SELECT id FROM rules_target),'zodiac','Born in spring','document',1);
  RAISE EXCEPTION 'unknown eligibility kind accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%eligibility_rules_kind_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN INSERT INTO program_version_eligibility_rules(id,program_version_id,kind,description,verification,position)
  VALUES ('00000000-0000-4000-8000-000000002e02',(SELECT id FROM rules_target),'residency',' padded ','document',1);
  RAISE EXCEPTION 'untrimmed description accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%eligibility_rules_description_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN INSERT INTO program_version_eligibility_rules(id,program_version_id,kind,description,verification,position)
  VALUES ('00000000-0000-4000-8000-000000002e03',(SELECT id FROM rules_target),'residency','Lives nearby','document',11);
  RAISE EXCEPTION 'an eleventh rule accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%eligibility_rules_position_check%' THEN RAISE; END IF; END; END $$;

-- A draft accepts valid answers.
UPDATE program_version_settings SET attendance_style='daily_sign_in_out',minimum_attendance_percent=80,
  minimum_seat_hours=12.5,assessment_required=true,learners_per_adult=10,curriculum_approval_required=true
WHERE program_version_id=(SELECT id FROM rules_target);
INSERT INTO program_version_eligibility_rules(id,program_version_id,kind,description,verification,position)
VALUES ('00000000-0000-4000-8000-000000002e04',(SELECT id FROM rules_target),'residency','Lives in the district','document',1);

-- Once the version leaves draft its rules are frozen.
UPDATE program_versions SET state='published',published_at=coalesce(published_at,now()) WHERE id=(SELECT id FROM rules_target);
DO $$ BEGIN BEGIN UPDATE program_version_settings SET learners_per_adult=20 WHERE program_version_id=(SELECT id FROM rules_target);
  RAISE EXCEPTION 'published rules changed'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%frozen once the version leaves draft%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN DELETE FROM program_version_eligibility_rules WHERE id='00000000-0000-4000-8000-000000002e04';
  RAISE EXCEPTION 'published eligibility rule removed'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%frozen once the version leaves draft%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN INSERT INTO program_version_eligibility_rules(id,program_version_id,kind,description,verification,position)
  VALUES ('00000000-0000-4000-8000-000000002e05',(SELECT id FROM rules_target),'income','Below the limit','staff_review',2);
  RAISE EXCEPTION 'published eligibility rule added'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%frozen once the version leaves draft%' THEN RAISE; END IF; END; END $$;

-- Only the command writes them; the application role reads the new options.
DO $$ BEGIN
 IF has_table_privilege('becomuna_app','program_version_eligibility_rules','SELECT')
  OR has_table_privilege('becomuna_app','program_version_eligibility_rules','INSERT')
  OR has_function_privilege('becomuna_app','becomuna_auth.freeze_program_eligibility_rules()','EXECUTE')
  OR NOT has_function_privilege('becomuna_app','becomuna_auth.set_program_rules(uuid,text,uuid,uuid,integer,jsonb,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'program rules privileges are wrong'; END IF;
END $$;
SET ROLE becomuna_app;
DO $$ BEGIN
 IF jsonb_array_length(becomuna_auth.program_configuration_options()->'eligibilityKinds')<>6
  OR jsonb_array_length(becomuna_auth.program_configuration_options()->'eligibilityVerifications')<>3
  OR jsonb_array_length(becomuna_auth.program_configuration_options()->'attendanceStyles')<>2
 THEN RAISE EXCEPTION 'the application role cannot read the rules options'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
\echo 'program rules passed (rolled back)'
