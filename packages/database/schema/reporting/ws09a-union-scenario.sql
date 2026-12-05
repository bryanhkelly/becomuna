-- All owners, scopes and reviewer actors are fictional canonical seed records.
DO $uniontest$
DECLARE
 v_denom constant uuid:='10000000-0000-4000-8000-000000000011';
 v_denom_scope constant uuid:='10000001-0000-4000-8000-000000000011';
 v_other constant uuid:='10000000-0000-4000-8000-000000000099';
 v_actor constant uuid:='10000000-0000-4000-8000-000000001007';
 v_scopes uuid[]:=ARRAY['10000001-0000-4000-8000-000000000013'::uuid,'10000001-0000-4000-8000-000000002001'::uuid,'10000001-0000-4000-8000-000000000014'::uuid];
 v_grants uuid[]:=ARRAY[]::uuid[]; v_rel uuid; v_grant uuid; v_scope uuid;
 v_type_org uuid:=gen_random_uuid(); v_type_site uuid:=gen_random_uuid();
 v_metric uuid; v_metric_id uuid; v_result record; rejected boolean;
 v_from timestamptz:='2026-01-01T00:00Z'; v_to timestamptz:=statement_timestamp();
BEGIN
 SELECT v.id,d.id INTO STRICT v_metric,v_metric_id FROM public.metric_versions v JOIN public.metric_definitions d ON d.id=v.metric_id WHERE d.code='sites_created_still_active' AND v.revision=1;
 INSERT INTO public.relationship_types(id,code,source_kind,target_kind)
 VALUES(v_type_org,'ws09a_union_org','organization','organization'),(v_type_site,'ws09a_union_site','site','organization');
 FOREACH v_scope IN ARRAY v_scopes LOOP
  v_rel:=gen_random_uuid(); v_grant:=gen_random_uuid();
  INSERT INTO public.relationships(id,source_id,target_id,type_id,state,proposed_by,accepted_by,valid_from)
  VALUES(v_rel,v_scope,v_denom_scope,CASE WHEN v_scope=v_scopes[2] THEN v_type_site ELSE v_type_org END,'accepted',v_actor,v_actor,now()-interval '1 day');
  INSERT INTO public.reporting_grants(id,relationship_id,grantee_id,scope_id,aggregation,min_cell_size,valid_from)
  VALUES(v_grant,v_rel,v_denom,v_scope,'aggregate_only',5,now()-interval '1 day');
  INSERT INTO public.reporting_grant_metrics(id,grant_id,metric_id) VALUES(gen_random_uuid(),v_grant,v_metric_id);
  v_grants:=array_append(v_grants,v_grant);
 END LOOP;
 SELECT * INTO STRICT v_result FROM becomuna_reporting.granted_union_candidate(v_denom,v_metric,v_from,v_to,v_grants);
 IF v_result.value IS DISTINCT FROM 2::numeric OR v_result.fact_count<>2 OR v_result.disclosure_status<>'suppressed' THEN RAISE EXCEPTION 'overlapping grant union double counted or exposed small cell'; END IF;
 rejected:=false;
 BEGIN PERFORM becomuna_reporting.granted_union_candidate(v_other,v_metric,v_from,v_to,v_grants); EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'foreign grantee accepted'; END IF;
 rejected:=false;
 BEGIN PERFORM becomuna_reporting.granted_union_candidate(v_denom,v_metric,v_from,v_to,array_append(v_grants,v_grants[1])); EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'duplicate grant accepted'; END IF;
 UPDATE public.reporting_grants SET revoked_at=now() WHERE id=v_grants[3];
 rejected:=false;
 BEGIN PERFORM becomuna_reporting.granted_union_candidate(v_denom,v_metric,v_from,v_to,v_grants); EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'revoked grant accepted in union'; END IF;
END
$uniontest$;
