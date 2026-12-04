-- Run after capture and dimension scenarios, then filtered capture DDL. Test records rolled back.
DO $test$
DECLARE o public.metric_observations%ROWTYPE; f record; filters jsonb; site_filter jsonb; x uuid; y uuid; z uuid; corrected uuid; p jsonb; n int:=0;
BEGIN
 SELECT * INTO STRICT o FROM public.metric_observations WHERE capture_contract='ws09a-v1' AND capture_state='available' AND supersedes_id IS NULL AND capture_filters='{}';
 SELECT g.area_id,t.tag_id,r.network_id,r.relationship_id,cf.site_id INTO STRICT f
 FROM becomuna_reporting.current_facts cf JOIN becomuna_reporting.fact_geography g USING(metric_code,source_id,owner_id)
 JOIN becomuna_reporting.fact_current_tags t USING(metric_code,source_id,owner_id)
 JOIN becomuna_reporting.fact_formal_relationships r USING(metric_code,source_id,owner_id)
 WHERE cf.metric_code='sites_created_still_active' AND cf.owner_id=o.capture_owner_id AND r.network_id IS NOT NULL;
 filters:=jsonb_build_object('area',f.area_id,'tag',f.tag_id,'network',f.network_id,'relationship',f.relationship_id);
 site_filter:=jsonb_build_object('site',f.site_id);
 BEGIN
 x:=becomuna_reporting.capture_metric_filtered(o.capture_owner_id,o.scope_id,o.metric_version_id,o.period_start,o.period_end+1,NULL,NULL,filters);
 IF NOT EXISTS(SELECT 1 FROM public.metric_observations WHERE id=x AND value=1 AND capture_filters=filters AND capture_fact_count=1) THEN RAISE EXCEPTION 'filtered capture mismatch'; END IF; n:=n+1;
 SELECT fact_projection->'dimension_evidence' INTO STRICT p FROM public.metric_observation_sources WHERE observation_id=x;
 IF jsonb_array_length(p->'geography')<>1 OR jsonb_array_length(p->'tags_at_capture')<>1 OR jsonb_array_length(p->'relationships_at_capture')<>1 OR p->'geography'->0->>'boundary_version' IS NULL OR p->'tags_at_capture'->0->>'assignment' IS NULL OR p->'relationships_at_capture'->0->>'relationship' IS DISTINCT FROM f.relationship_id::text THEN RAISE EXCEPTION 'dimension lineage missing'; END IF; n:=n+1;
 IF becomuna_reporting.capture_metric_filtered(o.capture_owner_id,o.scope_id,o.metric_version_id,o.period_start,o.period_end+1,NULL,NULL,jsonb_build_object('relationship',f.relationship_id,'network',f.network_id,'tag',f.tag_id,'area',f.area_id)) IS DISTINCT FROM x THEN RAISE EXCEPTION 'canonical replay failed'; END IF; n:=n+1;
 y:=becomuna_reporting.capture_metric_filtered(o.capture_owner_id,o.scope_id,o.metric_version_id,o.period_start,o.period_end+1,NULL,NULL,site_filter);
 IF y=x OR NOT EXISTS(SELECT 1 FROM public.metric_observations WHERE id=y AND value=1 AND capture_filters=site_filter) THEN RAISE EXCEPTION 'distinct filter roots failed'; END IF; n:=n+1;
 z:=becomuna_reporting.capture_metric_filtered(o.capture_owner_id,o.scope_id,o.metric_version_id,o.period_start,o.period_end+1,NULL,NULL,jsonb_build_object('site',gen_random_uuid()));
 IF NOT EXISTS(SELECT 1 FROM public.metric_observations WHERE id=z AND value IS NULL AND capture_state='unavailable' AND capture_fact_count=0) THEN RAISE EXCEPTION 'empty cohort treated as zero'; END IF; n:=n+1;
 BEGIN PERFORM becomuna_reporting.capture_metric_filtered(o.capture_owner_id,o.scope_id,o.metric_version_id,o.period_start,o.period_end+1,NULL,NULL,'{"bad":"x"}'); RAISE EXCEPTION 'bad filter accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid capture filters' THEN RAISE; END IF; n:=n+1; END;
 BEGIN PERFORM becomuna_reporting.capture_metric_filtered(gen_random_uuid(),o.scope_id,o.metric_version_id,o.period_start,o.period_end+1,NULL,NULL,filters); RAISE EXCEPTION 'foreign tenant accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'scope not owned by capture tenant' THEN RAISE; END IF; n:=n+1; END;
 BEGIN PERFORM becomuna_reporting.capture_metric_filtered(o.capture_owner_id,o.scope_id,o.metric_version_id,o.period_start,o.period_end+1,NULL,x,site_filter); RAISE EXCEPTION 'cross-filter correction accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'incompatible correction predecessor' THEN RAISE; END IF; n:=n+1; END;
 IF becomuna_reporting.capture_metric(o.capture_owner_id,o.scope_id,o.metric_version_id,o.period_start,o.period_end+1,NULL,NULL) IS DISTINCT FROM o.id THEN RAISE EXCEPTION 'legacy replay changed'; END IF; n:=n+1;
 UPDATE public.relationships SET valid_to=now() WHERE id=f.relationship_id;
 BEGIN PERFORM becomuna_reporting.capture_metric_filtered(o.capture_owner_id,o.scope_id,o.metric_version_id,o.period_start,o.period_end+1,NULL,NULL,filters); RAISE EXCEPTION 'changed cohort silently overwritten';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'changed inputs require explicit correction predecessor' THEN RAISE; END IF; n:=n+1; END;
 corrected:=becomuna_reporting.capture_metric_filtered(o.capture_owner_id,o.scope_id,o.metric_version_id,o.period_start,o.period_end+1,NULL,x,filters);
 IF NOT EXISTS(SELECT 1 FROM public.metric_observations WHERE id=corrected AND supersedes_id=x AND capture_state='unavailable' AND value IS NULL) OR (SELECT fact_projection->'dimension_evidence' FROM public.metric_observation_sources WHERE observation_id=x) IS DISTINCT FROM p THEN RAISE EXCEPTION 'correction or lineage mismatch'; END IF; n:=n+1;
 IF becomuna_reporting.capture_metric_filtered(o.capture_owner_id,o.scope_id,o.metric_version_id,o.period_start,o.period_end+1,NULL,x,filters) IS DISTINCT FROM corrected THEN RAISE EXCEPTION 'filtered correction replay failed'; END IF; n:=n+1;
 SET CONSTRAINTS ws09a_complete_capture IMMEDIATE;
 IF COALESCE(has_function_privilege(to_regrole('becomuna_api_runtime')::oid,'becomuna_reporting.capture_metric_filtered(uuid,uuid,uuid,date,date,text,uuid,jsonb)','EXECUTE'), false) OR has_schema_privilege('becomuna_app','becomuna_reporting','USAGE') THEN RAISE EXCEPTION 'runtime access exposed'; END IF; n:=n+1;
 RAISE SQLSTATE 'PZ001';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL; END;
 IF n<>13 THEN RAISE EXCEPTION 'expected thirteen checks, got %',n; END IF;
END $test$;
