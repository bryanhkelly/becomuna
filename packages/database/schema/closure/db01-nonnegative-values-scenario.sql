-- Catalog expression regression only; not business-command acceptance.
DO $$
DECLARE t text; col text; expr text; v integer; accepted boolean; checked integer:=0;
BEGIN
 FOR t,col IN SELECT * FROM (VALUES ('item_versions','max_points'),('assessment_item_scores','points'),('assessment_results','max_points'),('assessment_results','points'),('rubric_criteria','max_points'),('rubric_scores','points'),('credit_awards','credits'),('conference_slots','capacity'),('partner_payables','amount'),('funding_allocations','amount')) AS f(t,c) LOOP
  SELECT pg_get_expr(k.conbin,k.conrelid) INTO STRICT expr FROM pg_constraint k WHERE k.conrelid=format('public.%I',t)::regclass AND k.conname=t||'_'||col||'_nonnegative' AND k.convalidated;
  FOREACH v IN ARRAY ARRAY[-1,0,1,100] LOOP
   EXECUTE format('SELECT (%s) FROM (SELECT $1::numeric AS %I) s',expr,col) INTO accepted USING v;
   IF accepted IS DISTINCT FROM (v>=0) THEN RAISE EXCEPTION 'unexpected numeric check: % % %',t,col,v; END IF;
   checked:=checked+1;
  END LOOP;
 END LOOP;
 IF checked<>40 THEN RAISE EXCEPTION 'incomplete test'; END IF;
END $$;
