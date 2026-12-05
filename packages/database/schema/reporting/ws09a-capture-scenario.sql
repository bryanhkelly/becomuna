-- Run only after the canonical synthetic ecosystem seed in a new disposable database.
DO $scenario$
DECLARE
 v_owner constant uuid:='10000000-0000-4000-8000-000000000013';
 v_scope constant uuid:='10000001-0000-4000-8000-000000000013';
 v_other constant uuid:='10000000-0000-4000-8000-000000000099';
 v_site constant uuid:='10000000-0000-4000-8000-000000002001';
 v_site_scope constant uuid:='10000001-0000-4000-8000-000000002001';
 v_denom constant uuid:='10000000-0000-4000-8000-000000000011';
 v_denom_scope constant uuid:='10000001-0000-4000-8000-000000000011';
 v_actor constant uuid:='10000000-0000-4000-8000-000000001007';
 v_metric uuid; v_metric_id uuid; a uuid; replay uuid; correction uuid; rejected boolean;
 start_date date:='2026-01-01'; end_date date:=(current_date+1);
 v_type uuid:=gen_random_uuid(); v_rel uuid:=gen_random_uuid(); v_grant uuid:=gen_random_uuid();
BEGIN
 SELECT v.id,m.id INTO STRICT v_metric,v_metric_id FROM public.metric_versions v JOIN public.metric_definitions m ON m.id=v.metric_id
 WHERE m.code='sites_created_still_active' AND v.revision=1;
 IF (SELECT value FROM becomuna_reporting.owner_aggregate(v_owner,start_date::timestamptz,end_date::timestamptz) WHERE metric_code='sites_created_still_active') IS DISTINCT FROM 1::numeric THEN RAISE EXCEPTION 'site rollup mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_reporting.owner_aggregate(v_other,start_date::timestamptz,end_date::timestamptz) WHERE metric_code='sites_created_still_active') THEN RAISE EXCEPTION 'tenant leaked site'; END IF;
 a:=becomuna_reporting.capture_metric(v_owner,v_scope,v_metric,start_date,end_date);
 replay:=becomuna_reporting.capture_metric(v_owner,v_scope,v_metric,start_date,end_date);
 IF a IS NULL OR a IS DISTINCT FROM replay THEN RAISE EXCEPTION 'capture replay failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.metric_observations o JOIN public.metric_observation_sources pin ON pin.observation_id=o.id WHERE o.id=a AND o.value=1 AND o.capture_fact_count=1 AND o.capture_state='available' AND pin.site_id=v_site) THEN RAISE EXCEPTION 'source pin mismatch'; END IF;
 rejected:=false;
 BEGIN PERFORM becomuna_reporting.capture_metric(v_other,v_scope,v_metric,start_date,end_date); EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'foreign scope accepted'; END IF;
 rejected:=false;
 BEGIN UPDATE public.metric_observations SET value=999 WHERE id=a; EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'capture mutable'; END IF;
 rejected:=false;
 BEGIN UPDATE public.metric_observation_sources SET deduplication_key='tampered' WHERE observation_id=a; EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'pin mutable'; END IF;
 INSERT INTO public.relationship_types(id,code,source_kind,target_kind) VALUES(v_type,'ws09a_acceptance_affiliation','organization','organization');
 INSERT INTO public.relationships(id,source_id,target_id,type_id,state,proposed_by,accepted_by,valid_from)
 VALUES(v_rel,v_scope,v_denom_scope,v_type,'accepted',v_actor,v_actor,now()-interval '1 day');
 INSERT INTO public.reporting_grants(id,relationship_id,grantee_id,scope_id,aggregation,min_cell_size,valid_from)
 VALUES(v_grant,v_rel,v_denom,v_scope,'aggregate_only',5,now()-interval '1 day');
 IF becomuna_reporting.capture_disclosure_status(a,v_grant,v_denom) IS DISTINCT FROM 'ineligible' THEN RAISE EXCEPTION 'unallowlisted metric accepted'; END IF;
 INSERT INTO public.reporting_grant_metrics(id,grant_id,metric_id) VALUES(gen_random_uuid(),v_grant,v_metric_id);
 IF becomuna_reporting.capture_disclosure_status(a,v_grant,v_denom) IS DISTINCT FROM 'suppressed' THEN RAISE EXCEPTION 'small cell not suppressed'; END IF;
 IF becomuna_reporting.capture_disclosure_status(a,v_grant,v_other) IS DISTINCT FROM 'ineligible' THEN RAISE EXCEPTION 'wrong grantee accepted'; END IF;
 UPDATE public.reporting_grants SET revoked_at=now() WHERE id=v_grant;
 IF becomuna_reporting.capture_disclosure_status(a,v_grant,v_denom) IS DISTINCT FROM 'ineligible' THEN RAISE EXCEPTION 'revoked grant accepted'; END IF;
 UPDATE public.sites SET status='suspended' WHERE id=v_site;
 rejected:=false;
 BEGIN PERFORM becomuna_reporting.capture_metric(v_owner,v_scope,v_metric,start_date,end_date); EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'changed inputs created competing root'; END IF;
 correction:=becomuna_reporting.capture_metric(v_owner,v_scope,v_metric,start_date,end_date,NULL,a);
 IF correction IS NULL OR correction=a OR NOT EXISTS(SELECT 1 FROM public.metric_observations o WHERE o.id=correction AND o.supersedes_id=a AND o.capture_state='unavailable' AND o.value IS NULL AND o.capture_fact_count=0 AND o.population_count=0) THEN RAISE EXCEPTION 'unavailable correction mismatch'; END IF;
 IF (SELECT value FROM public.metric_observations WHERE id=a) IS DISTINCT FROM 1::numeric THEN RAISE EXCEPTION 'historical capture changed'; END IF;
 IF becomuna_reporting.capture_metric(v_owner,v_scope,v_metric,start_date,end_date,NULL,a) IS DISTINCT FROM correction THEN RAISE EXCEPTION 'correction replay failed'; END IF;
 IF becomuna_reporting.capture_disclosure_status(correction,gen_random_uuid(),v_other) IS DISTINCT FROM 'ineligible' THEN RAISE EXCEPTION 'missing grant allowed'; END IF;
 UPDATE public.sites SET status='active' WHERE id=v_site;
 RAISE NOTICE 'WS09A capture/replay/correction/immutability/isolation/disclosure scenarios passed';
END
$scenario$;
