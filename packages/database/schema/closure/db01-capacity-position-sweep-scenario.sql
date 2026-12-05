-- Catalog expression regression, not authenticated business acceptance.
DO $$
DECLARE t text; col text; minimum integer; expr text; v integer; accepted boolean; checked integer:=0;
BEGIN
 FOR t,col,minimum IN SELECT * FROM (VALUES ('spaces','capacity',0),('course_units','position',1),('lessons','position',1),('activities','position',1),('offering_courses','position',1),('activity_assets','position',1),('classes','capacity',0),('session_activities','position',1),('submissions','attempt_no',1),('assessment_version_items','position',1),('rubric_criteria','position',1),('gradebook_items','max_points',0),('gradebook_items','weight',0),('evaluation_revisions','points',0),('registration_windows','capacity',0),('curriculum_pack_courses','position',1)) AS f(t,c,m) LOOP
  SELECT pg_get_expr(k.conbin,k.conrelid) INTO STRICT expr FROM pg_constraint k WHERE k.conrelid=format('public.%I',t)::regclass AND k.conname=t||'_'||col||'_minimum' AND k.convalidated;
  FOREACH v IN ARRAY ARRAY[-1,0,1,2] LOOP
   EXECUTE format('SELECT (%s) FROM (SELECT $1::numeric AS %I) s',expr,col) INTO accepted USING v;
   IF accepted IS DISTINCT FROM (v>=minimum) THEN RAISE EXCEPTION 'unexpected bound: % % %',t,col,v; END IF;
   checked:=checked+1;
  END LOOP;
 END LOOP;
 IF checked<>64 THEN RAISE EXCEPTION 'incomplete test'; END IF;
END $$;
