-- Run after union scenario on isolated synthetic ecosystem. All writes rolled back.
DO $test$
DECLARE grantee uuid:='10000000-0000-4000-8000-000000000011'; owner uuid:='10000000-0000-4000-8000-000000000013'; site_scope uuid:='10000001-0000-4000-8000-000000002001'; org_scope uuid:='10000001-0000-4000-8000-000000000013'; other_owner uuid:='10000000-0000-4000-8000-000000000014'; other_scope uuid:='10000001-0000-4000-8000-000000000014';
 preparer uuid:='00000000-0000-4000-8000-00000000000b'; reviewer uuid:='00000000-0000-4000-8000-00000000000c';
 m uuid; mid uuid; grants uuid[]; g uuid:=gen_random_uuid(); rel uuid:=gen_random_uuid(); rt uuid:=gen_random_uuid(); a uuid; d uuid; ev uuid; ev2 uuid; x uuid; y uuid; prior uuid; q record; n int:=0; o uuid;
BEGIN
 SELECT v.id,md.id INTO STRICT m,mid FROM public.metric_versions v JOIN public.metric_definitions md ON md.id=v.metric_id WHERE md.code='sites_created_still_active' AND v.revision=1;
 SELECT array_agg(grant_id ORDER BY grant_id) INTO grants FROM becomuna_reporting.eligible_grant_metrics WHERE grantee_id=grantee AND metric_id=mid AND scope_id IN (org_scope,site_scope);
 IF cardinality(grants)<>2 THEN RAISE EXCEPTION 'expected two existing grants'; END IF;
 BEGIN
 INSERT INTO public.relationship_types(id,code,source_kind,target_kind) VALUES(rt,'ws09a_quality_other_org','organization','organization');
 INSERT INTO public.relationships(id,source_id,target_id,type_id,state,proposed_by,accepted_by,valid_from) VALUES(rel,other_scope,'10000001-0000-4000-8000-000000000011',rt,'accepted','10000000-0000-4000-8000-000000001007','10000000-0000-4000-8000-000000001007',now()-interval '1 day');
 INSERT INTO public.reporting_grants(id,relationship_id,grantee_id,scope_id,aggregation,min_cell_size,valid_from) VALUES(g,rel,grantee,other_scope,'aggregate_only',5,now()-interval '1 day');
 INSERT INTO public.reporting_grant_metrics(id,grant_id,metric_id) VALUES(gen_random_uuid(),g,mid);
 grants:=array_append(grants,g);
 FOREACH o IN ARRAY ARRAY[owner,other_owner] LOOP
 a:=gen_random_uuid(); d:=gen_random_uuid();
 INSERT INTO public.assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES(a,o,'synthetic/quality/'||a,'text/plain','synthetic-union-digest','owned');
 INSERT INTO public.documents(id,owner_id,title,classification) VALUES(d,o,'Synthetic coverage evidence','internal');
 IF o=owner THEN ev:=gen_random_uuid(); INSERT INTO public.document_versions(id,document_id,revision,asset_id,digest) VALUES(ev,d,1,a,'synthetic-union-digest');
 ELSE ev2:=gen_random_uuid(); INSERT INTO public.document_versions(id,document_id,revision,asset_id,digest) VALUES(ev2,d,1,a,'synthetic-union-digest'); END IF;
 END LOOP;
 x:=becomuna_reporting.capture_granted_union(grantee,m,'2025-01-01','2025-01-02',grants,NULL,NULL,'{}');
 SELECT * INTO STRICT q FROM becomuna_reporting.capture_quality(x,interval '1 day');
 IF q.expected_scopes<>3 OR q.contributing_scopes<>0 OR q.missing_scopes<>3 OR q.coverage_state<>'unverified' THEN RAISE EXCEPTION 'expected scopes mismatch'; END IF; n:=n+1;
 INSERT INTO becomuna_reporting.coverage_attestations(observation_id,scope_id,owner_id,state,covered_through,evidence_version_id,evidence_digest,preparer_id,reviewer_id) VALUES(x,org_scope,owner,'partial','2025-01-01T12:00Z',ev,'synthetic-union-digest',preparer,reviewer) RETURNING id INTO prior;
 INSERT INTO becomuna_reporting.coverage_attestations(observation_id,scope_id,owner_id,state,covered_through,evidence_version_id,evidence_digest,preparer_id,reviewer_id) VALUES(x,site_scope,owner,'complete','2025-01-02T00:00Z',ev,'synthetic-union-digest',preparer,reviewer);
 SELECT * INTO STRICT q FROM becomuna_reporting.capture_quality(x,interval '1 day');
 IF q.attested_scopes<>2 OR q.complete_scopes<>1 OR q.missing_scopes<>1 OR q.coverage_state<>'partial' OR q.candidate_value IS NOT NULL THEN RAISE EXCEPTION 'partial union coverage mismatch'; END IF; n:=n+1;
 INSERT INTO becomuna_reporting.coverage_attestations(observation_id,scope_id,owner_id,state,covered_through,evidence_version_id,evidence_digest,preparer_id,reviewer_id,supersedes_id) VALUES(x,org_scope,owner,'complete','2025-01-02T00:00Z',ev,'synthetic-union-digest',preparer,reviewer,prior);
 SELECT * INTO STRICT q FROM becomuna_reporting.capture_quality(x,interval '1 day');
 IF q.attested_scopes<>2 OR q.complete_scopes<>2 OR q.coverage_state<>'partial' OR (SELECT state FROM becomuna_reporting.coverage_attestations WHERE id=prior)<>'partial' THEN RAISE EXCEPTION 'coverage correction mismatch'; END IF; n:=n+1;
 BEGIN INSERT INTO becomuna_reporting.coverage_attestations(observation_id,scope_id,owner_id,state,covered_through,evidence_version_id,evidence_digest,preparer_id,reviewer_id,supersedes_id) VALUES(x,other_scope,other_owner,'complete','2025-01-02T00:00Z',ev2,'synthetic-union-digest',preparer,reviewer,prior);
 RAISE EXCEPTION 'cross-scope predecessor accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'incompatible coverage predecessor' THEN RAISE; END IF; n:=n+1; END;
 INSERT INTO becomuna_reporting.coverage_attestations(observation_id,scope_id,owner_id,state,covered_through,evidence_version_id,evidence_digest,preparer_id,reviewer_id) VALUES(x,other_scope,other_owner,'complete','2025-01-02T00:00Z',ev2,'synthetic-union-digest',preparer,reviewer);
 SELECT * INTO STRICT q FROM becomuna_reporting.capture_quality(x,interval '1 day');
 IF q.expected_scopes<>3 OR q.complete_scopes<>3 OR q.coverage_state<>'attested_complete' OR q.candidate_value IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION 'complete union mismatch'; END IF; n:=n+1;
 y:=becomuna_reporting.capture_granted_union(grantee,m,'2026-01-01',(now() AT TIME ZONE 'UTC')::date+1,grants,NULL,NULL,'{}');
 SELECT * INTO STRICT q FROM becomuna_reporting.capture_quality(y,interval '1 day');
 IF q.expected_scopes<>3 OR q.contributing_scopes<>3 OR q.candidate_value IS DISTINCT FROM 2::numeric OR q.coverage_state<>'unverified' THEN RAISE EXCEPTION 'contribution not distinguished from coverage'; END IF; n:=n+1;
 BEGIN INSERT INTO becomuna_reporting.coverage_attestations(observation_id,scope_id,owner_id,state,covered_through,evidence_version_id,evidence_digest,preparer_id,reviewer_id) VALUES(y,org_scope,owner,'complete',((now() AT TIME ZONE 'UTC')::date+1)::timestamp AT TIME ZONE 'UTC',ev,'synthetic-union-digest',preparer,reviewer);
 RAISE EXCEPTION 'open period complete'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'coverage watermark incompatible with captured period' THEN RAISE; END IF; n:=n+1; END;
 UPDATE public.reporting_grants SET revoked_at=now() WHERE id=g;
 SELECT * INTO STRICT q FROM becomuna_reporting.capture_quality(x,interval '1 day');
 IF q.coverage_state<>'ineligible' OR q.value_state<>'ineligible' OR q.candidate_value IS NOT NULL THEN RAISE EXCEPTION 'revoked quality value exposed'; END IF; n:=n+1;
 SET CONSTRAINTS ws09a_complete_capture IMMEDIATE;
 RAISE SQLSTATE 'PZ001';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL;
 END;
 IF n<>8 THEN RAISE EXCEPTION 'expected eight checks, got %',n; END IF;
END $test$;
