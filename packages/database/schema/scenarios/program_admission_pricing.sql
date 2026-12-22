-- 0167 Program admission and pricing. A configured draft's admission,
-- capacity, price and refund answers stay consistent, its registration
-- windows are frozen once the version leaves draft, and only the commands
-- write them. Uses the fixtures of program_configuration.sql (deployment
-- 1500). Rolled back.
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
CREATE TEMP TABLE admission_target AS
  SELECT ov.program_version_id AS id FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id
  WHERE d.id='00000000-0000-4000-8000-000000001500';

-- Unanswered until the steps are saved.
DO $$ BEGIN
 IF (SELECT admission IS NOT NULL OR price_model IS NOT NULL OR waitlist OR family_enrollment
       OR cardinality(funding_sources) > 0
     FROM program_version_settings WHERE program_version_id=(SELECT id FROM admission_target))
 THEN RAISE EXCEPTION 'admission or pricing answered before the steps'; END IF;
END $$;

-- Admission: known methods, a capacity within limits, a waitlist needs one.
DO $$ BEGIN BEGIN UPDATE program_version_settings SET admission='lottery' WHERE program_version_id=(SELECT id FROM admission_target);
  RAISE EXCEPTION 'unknown admission accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%admission_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET capacity=0 WHERE program_version_id=(SELECT id FROM admission_target);
  RAISE EXCEPTION 'a capacity of zero accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%admission_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET waitlist=true WHERE program_version_id=(SELECT id FROM admission_target);
  RAISE EXCEPTION 'a waitlist without a capacity accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%admission_check%' THEN RAISE; END IF; END; END $$;
-- Pricing: a priced model has an amount and currency; others have none.
DO $$ BEGIN BEGIN UPDATE program_version_settings SET price_model='tuition' WHERE program_version_id=(SELECT id FROM admission_target);
  RAISE EXCEPTION 'tuition without an amount accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%price_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET price_model='free',price_amount=10,currency='USD' WHERE program_version_id=(SELECT id FROM admission_target);
  RAISE EXCEPTION 'a free program with a price accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%price_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET price_model='tuition',price_amount=10 WHERE program_version_id=(SELECT id FROM admission_target);
  RAISE EXCEPTION 'an amount without a currency accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%price_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET price_model='tuition',price_amount=10,currency='usd' WHERE program_version_id=(SELECT id FROM admission_target);
  RAISE EXCEPTION 'a lowercase currency accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%price_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET price_model='subscription',price_amount=10,currency='USD' WHERE program_version_id=(SELECT id FROM admission_target);
  RAISE EXCEPTION 'a subscription without a billing interval accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%price_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET price_model='tuition',price_amount=10,currency='USD',billing_interval='month' WHERE program_version_id=(SELECT id FROM admission_target);
  RAISE EXCEPTION 'tuition with a billing interval accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%price_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET refund_policy='custom' WHERE program_version_id=(SELECT id FROM admission_target);
  RAISE EXCEPTION 'custom refunds without terms accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%refund_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET funding_sources='{lottery}' WHERE program_version_id=(SELECT id FROM admission_target);
  RAISE EXCEPTION 'unknown funding source accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%funding_check%' THEN RAISE; END IF; END; END $$;
-- Registration windows: named, forward, late registration after closing, at most ten.
DO $$ BEGIN BEGIN INSERT INTO program_version_registration_windows(id,program_version_id,label,opens_on,closes_on,position)
  VALUES ('00000000-0000-4000-8000-000000003a01',(SELECT id FROM admission_target),' padded ','2027-07-01','2027-08-20',1);
  RAISE EXCEPTION 'untrimmed label accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%registration_windows_label_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN INSERT INTO program_version_registration_windows(id,program_version_id,label,opens_on,closes_on,late_until,position)
  VALUES ('00000000-0000-4000-8000-000000003a02',(SELECT id FROM admission_target),'Fall','2027-07-01','2027-08-20','2027-08-20',1);
  RAISE EXCEPTION 'late registration ending at closing accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%registration_windows_span_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN INSERT INTO program_version_registration_windows(id,program_version_id,label,opens_on,closes_on,position)
  VALUES ('00000000-0000-4000-8000-000000003a03',(SELECT id FROM admission_target),'Fall','2027-07-01','2027-08-20',11);
  RAISE EXCEPTION 'an eleventh window accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%registration_windows_position_check%' THEN RAISE; END IF; END; END $$;

-- A draft accepts consistent answers.
UPDATE program_version_settings SET admission='application',commitment='full_program',capacity=24,waitlist=true,
  family_enrollment=true,price_model='subscription',price_amount=45,currency='USD',billing_interval='month',
  refund_policy='custom',refund_terms='Full refund until the second session.',funding_sources='{esa,scholarship}'
WHERE program_version_id=(SELECT id FROM admission_target);
INSERT INTO program_version_registration_windows(id,program_version_id,label,opens_on,closes_on,late_until,position)
VALUES ('00000000-0000-4000-8000-000000003a04',(SELECT id FROM admission_target),'Fall registration','2027-07-01','2027-08-20','2027-09-03',1);
DO $$ DECLARE settings jsonb := becomuna_auth.program_settings_json((SELECT id FROM admission_target)); BEGIN
 IF settings->'admission'->>'admission' <> 'application'
  OR jsonb_array_length(settings->'admission'->'registrationWindows') <> 1
  OR settings->'pricing'->>'billingInterval' <> 'month'
  OR settings->'pricing'->'fundingSources' <> '["esa","scholarship"]'::jsonb
 THEN RAISE EXCEPTION 'the settings read does not show admission and pricing'; END IF;
END $$;

-- Once the version leaves draft its registration windows are frozen.
UPDATE program_versions SET state='published',published_at=coalesce(published_at,now()) WHERE id=(SELECT id FROM admission_target);
DO $$ BEGIN BEGIN DELETE FROM program_version_registration_windows WHERE id='00000000-0000-4000-8000-000000003a04';
  RAISE EXCEPTION 'published registration window removed'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%frozen once the version leaves draft%' THEN RAISE; END IF; END; END $$;

-- Only the commands write them; the application role reads the new options.
DO $$ BEGIN
 IF has_table_privilege('becomuna_app','program_version_registration_windows','SELECT')
  OR has_table_privilege('becomuna_app','program_version_registration_windows','INSERT')
  OR has_function_privilege('becomuna_app','becomuna_auth.freeze_program_registration_windows()','EXECUTE')
  OR NOT has_function_privilege('becomuna_app','becomuna_auth.set_program_admission(uuid,text,uuid,uuid,integer,jsonb,uuid)','EXECUTE')
  OR NOT has_function_privilege('becomuna_app','becomuna_auth.set_program_pricing(uuid,text,uuid,uuid,integer,jsonb,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'program admission and pricing privileges are wrong'; END IF;
END $$;
SET ROLE becomuna_app;
DO $$ BEGIN
 IF jsonb_array_length(becomuna_auth.program_configuration_options()->'admissions')<>4
  OR jsonb_array_length(becomuna_auth.program_configuration_options()->'priceModels')<>5
  OR jsonb_array_length(becomuna_auth.program_configuration_options()->'refundPolicies')<>4
  OR jsonb_array_length(becomuna_auth.program_configuration_options()->'fundingSources')<>6
 THEN RAISE EXCEPTION 'the application role cannot read the admission and pricing options'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
\echo 'program admission and pricing passed (rolled back)'
