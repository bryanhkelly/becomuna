-- 0166 Program calendar. A configured draft's dates, calendar source,
-- meeting pattern, times and delivery stay consistent, its calendar dates are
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
CREATE TEMP TABLE calendar_target AS
  SELECT ov.program_version_id AS id FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id
  WHERE d.id='00000000-0000-4000-8000-000000001500';

-- Unanswered until the step is saved.
DO $$ BEGIN
 IF (SELECT meeting_pattern IS NOT NULL OR starts_on IS NOT NULL OR ongoing OR site_id IS NOT NULL
     FROM program_version_settings WHERE program_version_id=(SELECT id FROM calendar_target))
 THEN RAISE EXCEPTION 'calendar answered before the step'; END IF;
END $$;

-- Dates run forward, and an ongoing program has no end date.
DO $$ BEGIN BEGIN UPDATE program_version_settings SET starts_on='2027-09-07',ends_on='2027-09-01' WHERE program_version_id=(SELECT id FROM calendar_target);
  RAISE EXCEPTION 'end before start accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%program_version_settings_dates_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET starts_on='2027-09-07',ends_on='2027-12-14',ongoing=true WHERE program_version_id=(SELECT id FROM calendar_target);
  RAISE EXCEPTION 'ongoing with an end date accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%program_version_settings_dates_check%' THEN RAISE; END IF; END; END $$;
-- Following an academic year names one; the own calendar names none.
DO $$ BEGIN BEGIN UPDATE program_version_settings SET calendar_source='academic_year' WHERE program_version_id=(SELECT id FROM calendar_target);
  RAISE EXCEPTION 'academic year source without a year accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%calendar_source_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET calendar_source='district' WHERE program_version_id=(SELECT id FROM calendar_target);
  RAISE EXCEPTION 'unknown calendar source accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%calendar_source_check%' THEN RAISE; END IF; END; END $$;
-- Patterns, days, times and delivery stay within their values.
DO $$ BEGIN BEGIN UPDATE program_version_settings SET meeting_pattern='fortnightly' WHERE program_version_id=(SELECT id FROM calendar_target);
  RAISE EXCEPTION 'unknown pattern accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%pattern_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET days_of_week='{funday}' WHERE program_version_id=(SELECT id FROM calendar_target);
  RAISE EXCEPTION 'unknown weekday accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%days_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET start_time='17:00',end_time='15:30' WHERE program_version_id=(SELECT id FROM calendar_target);
  RAISE EXCEPTION 'meeting ending before it starts accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%times_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET start_time='15:30' WHERE program_version_id=(SELECT id FROM calendar_target);
  RAISE EXCEPTION 'a start time without an end accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%times_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET delivery_mode='onsite',onsite_days_per_week=2 WHERE program_version_id=(SELECT id FROM calendar_target);
  RAISE EXCEPTION 'onsite days outside blended accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%delivery_check%' THEN RAISE; END IF; END; END $$;
-- Calendar dates: known kinds, trimmed names, a term with an end, at most sixty.
DO $$ BEGIN BEGIN INSERT INTO program_version_calendar_dates(id,program_version_id,kind,name,starts_on,position)
  VALUES ('00000000-0000-4000-8000-000000002f01',(SELECT id FROM calendar_target),'party','Fun day','2027-10-01',1);
  RAISE EXCEPTION 'unknown date kind accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%calendar_dates_kind_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN INSERT INTO program_version_calendar_dates(id,program_version_id,kind,name,starts_on,position)
  VALUES ('00000000-0000-4000-8000-000000002f02',(SELECT id FROM calendar_target),'holiday',' padded ','2027-10-01',1);
  RAISE EXCEPTION 'untrimmed date name accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%calendar_dates_name_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN INSERT INTO program_version_calendar_dates(id,program_version_id,kind,name,starts_on,position)
  VALUES ('00000000-0000-4000-8000-000000002f03',(SELECT id FROM calendar_target),'term','Fall','2027-09-07',1);
  RAISE EXCEPTION 'a term without an end accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%calendar_dates_span_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN INSERT INTO program_version_calendar_dates(id,program_version_id,kind,name,starts_on,ends_on,position)
  VALUES ('00000000-0000-4000-8000-000000002f04',(SELECT id FROM calendar_target),'closure','Break','2027-10-15','2027-10-11',1);
  RAISE EXCEPTION 'a closure ending before it starts accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%calendar_dates_span_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN INSERT INTO program_version_calendar_dates(id,program_version_id,kind,name,starts_on,position)
  VALUES ('00000000-0000-4000-8000-000000002f05',(SELECT id FROM calendar_target),'holiday','Holiday','2027-10-01',61);
  RAISE EXCEPTION 'a sixty-first date accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%calendar_dates_position_check%' THEN RAISE; END IF; END; END $$;

-- A draft accepts consistent answers.
UPDATE program_version_settings SET starts_on='2027-09-07',ends_on='2027-12-14',calendar_source='own',
  meeting_pattern='weekly',days_of_week='{tuesday,thursday}',start_time='15:30',end_time='17:00',
  timezone='America/Chicago',delivery_mode='blended',onsite_days_per_week=2,onsite_supervised=true,
  site_id=(SELECT id FROM sites ORDER BY id LIMIT 1)
WHERE program_version_id=(SELECT id FROM calendar_target);
INSERT INTO program_version_calendar_dates(id,program_version_id,kind,name,starts_on,ends_on,position)
VALUES ('00000000-0000-4000-8000-000000002f06',(SELECT id FROM calendar_target),'term','Fall','2027-09-07','2027-12-14',1);
DO $$ BEGIN
 IF (becomuna_auth.program_settings_json((SELECT id FROM calendar_target))->'calendar'->>'pattern') <> 'weekly'
  OR jsonb_array_length(becomuna_auth.program_settings_json((SELECT id FROM calendar_target))->'calendar'->'dates') <> 1
 THEN RAISE EXCEPTION 'the settings read does not show the calendar'; END IF;
END $$;

-- Once the version leaves draft its calendar dates are frozen.
UPDATE program_versions SET state='published',published_at=coalesce(published_at,now()) WHERE id=(SELECT id FROM calendar_target);
DO $$ BEGIN BEGIN DELETE FROM program_version_calendar_dates WHERE id='00000000-0000-4000-8000-000000002f06';
  RAISE EXCEPTION 'published calendar date removed'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%frozen once the version leaves draft%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN INSERT INTO program_version_calendar_dates(id,program_version_id,kind,name,starts_on,position)
  VALUES ('00000000-0000-4000-8000-000000002f07',(SELECT id FROM calendar_target),'holiday','Snow day','2027-12-01',2);
  RAISE EXCEPTION 'published calendar date added'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%frozen once the version leaves draft%' THEN RAISE; END IF; END; END $$;

-- Only the command writes them; the application role reads the new options.
DO $$ BEGIN
 IF has_table_privilege('becomuna_app','program_version_calendar_dates','SELECT')
  OR has_table_privilege('becomuna_app','program_version_calendar_dates','INSERT')
  OR has_function_privilege('becomuna_app','becomuna_auth.freeze_program_calendar_dates()','EXECUTE')
  OR has_function_privilege('becomuna_app','becomuna_auth.program_calendar_json(uuid)','EXECUTE')
  OR NOT has_function_privilege('becomuna_app','becomuna_auth.set_program_calendar(uuid,text,uuid,uuid,integer,jsonb,uuid)','EXECUTE')
  OR NOT has_function_privilege('becomuna_app','becomuna_auth.program_calendar_choices(uuid,text,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'program calendar privileges are wrong'; END IF;
END $$;
SET ROLE becomuna_app;
DO $$ BEGIN
 IF jsonb_array_length(becomuna_auth.program_configuration_options()->'meetingPatterns')<>5
  OR jsonb_array_length(becomuna_auth.program_configuration_options()->'calendarDateKinds')<>8
  OR jsonb_array_length(becomuna_auth.program_configuration_options()->'deliveryModes')<>5
  OR jsonb_array_length(becomuna_auth.program_configuration_options()->'weekdays')<>7
 THEN RAISE EXCEPTION 'the application role cannot read the calendar options'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
\echo 'program calendar passed (rolled back)'
