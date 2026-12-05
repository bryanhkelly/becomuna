-- Catalog expression regression only.
DO $$
DECLARE t text; col text; expr text; v numeric; accepted boolean; checked integer:=0;
BEGIN
 FOR t,col IN SELECT * FROM (VALUES ('funding_applications','amount'),('funding_budget_lines','limit_amount'),('professional_compensation_terms','rate')) AS f(t,c) LOOP
  SELECT pg_get_expr(k.conbin,k.conrelid) INTO STRICT expr FROM pg_constraint k WHERE k.conrelid=format('public.%I',t)::regclass AND k.conname=t||'_'||col||'_nonnegative' AND k.convalidated;
  FOREACH v IN ARRAY ARRAY[-1,-0.01,0,0.01,100]::numeric[] LOOP
   EXECUTE format('SELECT (%s) FROM (SELECT $1::numeric AS %I) s',expr,col) INTO accepted USING v;
   IF accepted IS DISTINCT FROM (v>=0) THEN RAISE EXCEPTION 'unexpected amount check: % % %',t,col,v; END IF;
   checked:=checked+1;
  END LOOP;
 END LOOP;
 IF checked<>15 THEN RAISE EXCEPTION 'incomplete test'; END IF;
END $$;
