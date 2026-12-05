-- Catalog expression regression, not authenticated business acceptance.
DO $$
DECLARE t text; finish_col text; start_col text; expr text; typ text; a text; b text; accepted boolean; expected boolean; checked integer:=0;
BEGIN
 FOR t,finish_col,start_col IN SELECT * FROM (VALUES ('deployments','ends_at','starts_at'),('classes','ends_at','starts_at'),('availability_windows','ends_at','starts_at'),('resource_reservations','ends_at','starts_at'),('physical_presence','departed_at','arrived_at')) AS f(t,x,y) LOOP
  SELECT pg_get_expr(c.conbin,c.conrelid) INTO STRICT expr FROM pg_constraint c WHERE c.conrelid=format('public.%I',t)::regclass AND c.conname=t||'_positive_duration' AND c.convalidated;
  SELECT format_type(atttypid,atttypmod) INTO STRICT typ FROM pg_attribute WHERE attrelid=format('public.%I',t)::regclass AND attname=start_col;
  FOR a,b,expected IN SELECT * FROM (VALUES ('2026-01-02'::text,'2026-01-01'::text,false),('2026-01-01','2026-01-01',false),('2026-01-01','2026-01-02',true),('2026-01-01',NULL,true),(NULL,'2026-01-02',true),(NULL,NULL,true)) v LOOP
   EXECUTE format('SELECT (%s) FROM (SELECT $1::%s AS %I,$2::%s AS %I) s',expr,typ,start_col,typ,finish_col) INTO accepted USING a,b;
   IF accepted IS DISTINCT FROM expected THEN RAISE EXCEPTION 'unexpected duration result: % % %',t,a,b; END IF;
   checked:=checked+1;
  END LOOP;
 END LOOP;
 IF checked<>30 THEN RAISE EXCEPTION 'incomplete test'; END IF;
END $$;
