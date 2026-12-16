-- Disposable database only, with canonical migrations already applied.
-- No changes survive the transaction. Not a production acceptance claim.
\set ON_ERROR_STOP on
BEGIN;
\ir class-age-policy.sql

DO $$
DECLARE
  x record;
  got record;
  rejected boolean:=false;
BEGIN
  FOR x IN SELECT * FROM (VALUES
    ('adult_only',false,date '2008-12-16',true,'eligible','self_departure'),
    ('adult_only',false,date '2008-12-17',true,'ineligible','self_departure'),
    ('adult_only',false,NULL::date,true,'review_required','self_departure'),
    ('minor_only',true,date '2008-12-17',true,'eligible','authorized_pickup'),
    ('minor_only',true,date '2008-12-16',true,'ineligible','self_departure'),
    ('minor_only',true,date '2012-01-01',false,'eligible','not_applicable'),
    ('minor_only',false,date '2012-01-01',true,'eligible','self_departure'),
    ('all_ages',true,date '2000-01-01',true,'eligible','self_departure'),
    ('all_ages',true,date '2012-01-01',true,'eligible','authorized_pickup'),
    ('all_ages',true,NULL::date,true,'eligible','review_required'),
    ('all_ages',false,NULL::date,true,'eligible','self_departure'),
    ('all_ages',true,date '2030-01-01',true,'eligible','review_required'),
    (NULL::text,NULL::boolean,date '2000-01-01',true,'review_required','review_required')
  ) v(classification,pickup,birth_date,in_person,eligibility,departure_policy)
  LOOP
    SELECT * INTO STRICT got FROM becomuna_auth.evaluate_class_age_policy(
      x.classification,x.pickup,x.birth_date,date '2026-12-16',x.in_person);
    IF got.eligibility IS DISTINCT FROM x.eligibility
      OR got.departure_policy IS DISTINCT FROM x.departure_policy THEN
      RAISE EXCEPTION 'age-policy outcome mismatch for %: got %',x,got;
    END IF;
  END LOOP;

  BEGIN
    PERFORM becomuna_auth.evaluate_class_age_policy(
      'adult_only',true,date '2000-01-01',date '2026-12-16',true);
  EXCEPTION WHEN invalid_parameter_value THEN rejected:=true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'adult-only pickup policy must be rejected';
  END IF;
END $$;

ROLLBACK;
