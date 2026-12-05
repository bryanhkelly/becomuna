-- Isolated synthetic ecosystem; all test changes rolled back.
DO $test$
DECLARE grantee uuid:='10000000-0000-4000-8000-000000000011'; grantee_scope uuid:='10000001-0000-4000-8000-000000000011'; actor uuid:='10000000-0000-4000-8000-000000001007';
 scopes uuid[]:=ARRAY['10000001-0000-4000-8000-000000000013'::uuid,'10000001-0000-4000-8000-000000002001'::uuid,'10000001-0000-4000-8000-000000000014'::uuid];
 grants uuid[]:='{}'; rel uuid; g uuid; scope uuid; org_type uuid:=gen_random_uuid(); site_type uuid:=gen_random_uuid(); m uuid; mid uuid; x uuid; y uuid; z uuid; direct uuid; p jsonb; start_date date:='2026-01-01'; end_date date:=(now() AT TIME ZONE 'UTC')::date+1; n int:=0;
BEGIN
 SELECT v.id,d.id INTO STRICT m,mid FROM public.metric_versions v JOIN public.metric_definitions d ON d.id=v.metric_id WHERE d.code='sites_created_still_active' AND v.revision=1;
 BEGIN
 INSERT INTO public.relationship_types(id,code,source_kind,target_kind) VALUES(org_type,'ws09a_union_capture_org','organization','organization'),(site_type,'ws09a_union_capture_site','site','organization');
 FOREACH scope IN ARRAY scopes LOOP
  rel:=gen_random_uuid(); g:=gen_random_uuid();
  INSERT INTO public.relationships(id,source_id,target_id,type_id,state,proposed_by,accepted_by,valid_from) VALUES(rel,scope,grantee_scope,CASE WHEN scope=scopes[2] THEN site_type ELSE org_type END,'accepted',actor,actor,now()-interval '1 day');
  INSERT INTO public.reporting_grants(id,relationship_id,grantee_id,scope_id,aggregation,min_cell_size,valid_from) VALUES(g,rel,grantee,scope,'aggregate_only',CASE WHEN scope=scopes[3] THEN 7 ELSE 5 END,now()-interval '1 day');
  INSERT INTO public.reporting_grant_metrics(id,grant_id,metric_id) VALUES(gen_random_uuid(),g,mid);
  grants:=array_append(grants,g);
 END LOOP;
 x:=becomuna_reporting.capture_granted_union(grantee,m,start_date,end_date,grants,NULL,NULL,'{}');
 IF NOT EXISTS(SELECT 1 FROM public.metric_observations WHERE id=x AND value=2 AND capture_fact_count=2 AND population_count=2 AND capture_disclosure_floor=7 AND jsonb_array_length(capture_grant_evidence)=3) THEN RAISE EXCEPTION 'union count or grant manifest mismatch'; END IF; n:=n+1;
 IF (SELECT count(DISTINCT fact_projection->>'owner_id') FROM public.metric_observation_sources WHERE observation_id=x)<>2 OR (SELECT max(jsonb_array_length(fact_projection->'matching_grants')) FROM public.metric_observation_sources WHERE observation_id=x)<>2 THEN RAISE EXCEPTION 'union provenance mismatch'; END IF; n:=n+1;
 IF becomuna_reporting.capture_granted_union(grantee,m,start_date,end_date,ARRAY[grants[3],grants[1],grants[2]],NULL,NULL,'{}') IS DISTINCT FROM x THEN RAISE EXCEPTION 'grant order replay failed'; END IF; n:=n+1;
 IF becomuna_reporting.union_capture_disclosure_status(x,grantee)<>'suppressed' OR becomuna_reporting.union_capture_disclosure_status(x,gen_random_uuid())<>'ineligible' OR becomuna_reporting.capture_disclosure_status(x,grants[1],grantee)<>'ineligible' THEN RAISE EXCEPTION 'disclosure isolation failed'; END IF; n:=n+1;
 direct:=becomuna_reporting.capture_metric(grantee,grantee_scope,m,start_date,end_date,NULL,NULL);
 IF direct=x OR NOT EXISTS(SELECT 1 FROM public.metric_observations WHERE id=direct AND cardinality(capture_grant_ids)=0) THEN RAISE EXCEPTION 'direct scope collided with union'; END IF; n:=n+1;
 y:=becomuna_reporting.capture_granted_union(grantee,m,start_date,end_date,grants,NULL,NULL,jsonb_build_object('site','10000000-0000-4000-8000-000000002001'));
 IF NOT EXISTS(SELECT 1 FROM public.metric_observations WHERE id=y AND value=1 AND capture_fact_count=1) THEN RAISE EXCEPTION 'union filter failed'; END IF; n:=n+1;
 z:=becomuna_reporting.capture_granted_union(grantee,m,start_date,end_date,grants,NULL,NULL,jsonb_build_object('site',gen_random_uuid()));
 IF NOT EXISTS(SELECT 1 FROM public.metric_observations WHERE id=z AND value IS NULL AND capture_state='unavailable') THEN RAISE EXCEPTION 'empty union not unavailable'; END IF; n:=n+1;
 BEGIN PERFORM becomuna_reporting.capture_granted_union(grantee,m,start_date,end_date,array_append(grants,grants[1]),NULL,NULL,'{}'); RAISE EXCEPTION 'duplicate accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid requested union scope' THEN RAISE; END IF; n:=n+1; END;
 BEGIN PERFORM becomuna_reporting.capture_granted_union(grantee,m,start_date,end_date,ARRAY[gen_random_uuid()],NULL,NULL,'{}'); RAISE EXCEPTION 'unknown accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'union includes ineligible grant' THEN RAISE; END IF; n:=n+1; END;
 BEGIN PERFORM becomuna_reporting.capture_granted_union(grantee,m,start_date,end_date,grants,NULL,direct,'{}'); RAISE EXCEPTION 'direct predecessor accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'incompatible correction predecessor' THEN RAISE; END IF; n:=n+1; END;
 SELECT capture_grant_evidence INTO p FROM public.metric_observations WHERE id=x;
 UPDATE public.reporting_grants SET min_cell_size=8 WHERE id=grants[3];
 IF becomuna_reporting.union_capture_disclosure_status(x,grantee)<>'ineligible' THEN RAISE EXCEPTION 'changed grant still eligible'; END IF; n:=n+1;
 BEGIN PERFORM becomuna_reporting.capture_granted_union(grantee,m,start_date,end_date,grants,NULL,NULL,'{}'); RAISE EXCEPTION 'changed grant silently replaced';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'changed inputs require explicit correction predecessor' THEN RAISE; END IF; n:=n+1; END;
 y:=becomuna_reporting.capture_granted_union(grantee,m,start_date,end_date,grants,NULL,x,'{}');
 IF NOT EXISTS(SELECT 1 FROM public.metric_observations WHERE id=y AND supersedes_id=x AND value=2 AND capture_disclosure_floor=8) OR (SELECT capture_grant_evidence FROM public.metric_observations WHERE id=x) IS DISTINCT FROM p THEN RAISE EXCEPTION 'grant correction lost evidence'; END IF; n:=n+1;
 UPDATE public.reporting_grants SET revoked_at=now() WHERE id=grants[3];
 IF becomuna_reporting.union_capture_disclosure_status(y,grantee)<>'ineligible' THEN RAISE EXCEPTION 'revoked capture eligible'; END IF;
 BEGIN PERFORM becomuna_reporting.capture_granted_union(grantee,m,start_date,end_date,grants,NULL,x,'{}'); RAISE EXCEPTION 'revoked replay accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'union includes ineligible grant' THEN RAISE; END IF; n:=n+1; END;
 SET CONSTRAINTS ws09a_complete_capture IMMEDIATE;
 IF COALESCE(has_function_privilege(to_regrole('becomuna_api_runtime')::oid,'becomuna_reporting.capture_granted_union(uuid,uuid,date,date,uuid[],text,uuid,jsonb)','EXECUTE'), false) OR has_schema_privilege('becomuna_app','becomuna_reporting','USAGE') THEN RAISE EXCEPTION 'runtime exposure'; END IF; n:=n+1;
 RAISE SQLSTATE 'PZ001';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL;
 END;
 IF n<>15 THEN RAISE EXCEPTION 'expected fifteen checks, got %',n; END IF;
END $test$;
