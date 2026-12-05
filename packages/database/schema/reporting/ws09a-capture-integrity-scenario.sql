-- Run after capture scenario and integrity candidate on isolated fixture database.
-- Positive and legacy test records are rolled back within subtransactions.
DO $test$
DECLARE o public.metric_observations%ROWTYPE; empty_o uuid; other_site uuid; legacy uuid:=gen_random_uuid(); pin uuid:=gen_random_uuid(); fresh uuid; replay uuid; n integer:=0;
BEGIN
 SELECT * INTO STRICT o FROM public.metric_observations WHERE capture_contract='ws09a-v1' AND capture_state='available' AND supersedes_id IS NULL;
 SELECT id INTO STRICT empty_o FROM public.metric_observations WHERE supersedes_id=o.id AND capture_state='unavailable';
 SELECT id INTO other_site FROM public.sites WHERE id NOT IN (SELECT site_id FROM public.metric_observation_sources WHERE observation_id=o.id AND site_id IS NOT NULL) LIMIT 1;
 BEGIN
  INSERT INTO public.metric_observation_sources(id,observation_id,site_id,fact_at,fact_projection,deduplication_key,deduplication_namespace)
  VALUES(gen_random_uuid(),o.id,other_site,now(),'{}','extra','test');
  RAISE EXCEPTION 'append accepted';
 EXCEPTION WHEN check_violation THEN IF SQLERRM <> 'reporting capture evidence count mismatch' THEN RAISE; END IF; n:=n+1; END;
 BEGIN
  INSERT INTO public.metric_observation_sources(id,observation_id,site_id,fact_at,fact_projection,deduplication_key,deduplication_namespace)
  VALUES(gen_random_uuid(),empty_o,other_site,now(),'{}','extra','test');
  RAISE EXCEPTION 'unavailable pin accepted';
 EXCEPTION WHEN check_violation THEN IF SQLERRM <> 'reporting capture evidence count mismatch' THEN RAISE; END IF; n:=n+1; END;
 BEGIN UPDATE public.metric_versions SET calculation=calculation||'{"tampered":true}' WHERE id=o.metric_version_id; RAISE EXCEPTION 'metric edit accepted';
 EXCEPTION WHEN check_violation THEN IF SQLERRM <> 'immutable reporting metric version' THEN RAISE; END IF; n:=n+1; END;
 BEGIN UPDATE public.metric_definitions SET name='tampered' WHERE id=(SELECT metric_id FROM public.metric_versions WHERE id=o.metric_version_id); RAISE EXCEPTION 'definition edit accepted';
 EXCEPTION WHEN check_violation THEN IF SQLERRM <> 'immutable reporting metric identity' THEN RAISE; END IF; n:=n+1; END;
 BEGIN
  INSERT INTO public.metric_observations(id,metric_version_id,scope_id,value,period_start,period_end,computed_at,source_cutoff_at,population_count,input_digest,capture_contract,capture_state,capture_fact_count,capture_owner_id,capture_currency,capture_key)
  VALUES(gen_random_uuid(),o.metric_version_id,o.scope_id,o.value,o.period_start,o.period_end,now(),now(),o.population_count,o.input_digest,o.capture_contract,o.capture_state,o.capture_fact_count,o.capture_owner_id,o.capture_currency,gen_random_uuid()::text);
  RAISE EXCEPTION 'duplicate root accepted';
 EXCEPTION WHEN unique_violation THEN IF SQLERRM NOT LIKE '%ws09a_one_capture_root%' AND SQLERRM NOT LIKE '%ws09a_one_filtered_capture_root%' AND SQLERRM NOT LIKE '%ws09a_one_union_aware_capture_root%' THEN RAISE; END IF; n:=n+1; END;
 BEGIN
  INSERT INTO public.metric_observations(id,metric_version_id,scope_id,value,period_start,period_end,computed_at,source_cutoff_at,population_count,input_digest,capture_contract,capture_state,capture_fact_count,capture_owner_id,capture_currency,capture_key)
  VALUES(gen_random_uuid(),o.metric_version_id,o.scope_id,1,o.period_start-1,o.period_end,now(),now(),1,o.input_digest,o.capture_contract,'available',1,o.capture_owner_id,o.capture_currency,gen_random_uuid()::text);
  SET CONSTRAINTS ws09a_complete_capture IMMEDIATE;
  RAISE EXCEPTION 'incomplete capture accepted';
 EXCEPTION WHEN check_violation THEN IF SQLERRM <> 'reporting capture evidence count mismatch' THEN RAISE; END IF; n:=n+1; END;
 BEGIN
  INSERT INTO public.metric_observations(id,metric_version_id,scope_id,value,period_start,period_end,computed_at,source_cutoff_at,population_count,input_digest)
  VALUES(legacy,o.metric_version_id,o.scope_id,1,o.period_start,o.period_end,now(),now(),1,gen_random_uuid()::text);
  INSERT INTO public.metric_observation_sources(id,observation_id,site_id,fact_at,fact_projection,deduplication_key,deduplication_namespace)
  VALUES(pin,legacy,other_site,now(),'{}','legacy','test');
  BEGIN UPDATE public.metric_observation_sources SET observation_id=o.id WHERE id=pin; RAISE EXCEPTION 'legacy pin moved';
  EXCEPTION WHEN check_violation THEN IF SQLERRM <> 'cannot move evidence into reporting capture' THEN RAISE; END IF; n:=n+1; END;
  RAISE SQLSTATE 'PZ001';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL; END;
 BEGIN
  fresh:=becomuna_reporting.capture_metric(o.capture_owner_id,o.scope_id,o.metric_version_id,o.period_start-2,o.period_end+1,o.capture_currency);
  replay:=becomuna_reporting.capture_metric(o.capture_owner_id,o.scope_id,o.metric_version_id,o.period_start-2,o.period_end+1,o.capture_currency);
  IF fresh IS NULL OR fresh IS DISTINCT FROM replay THEN RAISE EXCEPTION 'fresh replay failed'; END IF;
  SET CONSTRAINTS ws09a_complete_capture IMMEDIATE;
  IF (SELECT capture_fact_count FROM public.metric_observations WHERE id=fresh) IS DISTINCT FROM (SELECT count(*) FROM public.metric_observation_sources WHERE observation_id=fresh) THEN RAISE EXCEPTION 'valid capture count mismatch'; END IF;
  n:=n+1;
  RAISE SQLSTATE 'PZ001';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL; END;
 BEGIN
  INSERT INTO public.metric_observations(id,metric_version_id,scope_id,value,period_start,period_end,computed_at,source_cutoff_at,population_count,input_digest,capture_contract,capture_state,capture_fact_count,capture_owner_id,capture_currency,capture_key,supersedes_id)
  VALUES(gen_random_uuid(),o.metric_version_id,o.scope_id,NULL,o.period_start-3,o.period_end,now(),now(),0,o.input_digest,o.capture_contract,'unavailable',0,o.capture_owner_id,o.capture_currency,gen_random_uuid()::text,empty_o);
  RAISE EXCEPTION 'incompatible predecessor accepted';
 EXCEPTION WHEN check_violation THEN IF SQLERRM <> 'incompatible reporting capture predecessor' THEN RAISE; END IF; n:=n+1; END;
 BEGIN
  INSERT INTO public.metric_observations(id,metric_version_id,scope_id,value,period_start,period_end,computed_at,source_cutoff_at,population_count,input_digest,capture_contract,capture_state,capture_fact_count,capture_owner_id,capture_currency,capture_key,supersedes_id)
  VALUES(gen_random_uuid(),o.metric_version_id,o.scope_id,NULL,o.period_start,o.period_end,now(),now(),0,o.input_digest,o.capture_contract,'unavailable',0,o.capture_owner_id,o.capture_currency,gen_random_uuid()::text,o.id);
  RAISE EXCEPTION 'second successor accepted';
 EXCEPTION WHEN unique_violation THEN IF SQLERRM NOT LIKE '%supersedes_id%' THEN RAISE; END IF; n:=n+1; END;
 IF n<>10 THEN RAISE EXCEPTION 'expected ten checks, got %',n; END IF;
END $test$;
