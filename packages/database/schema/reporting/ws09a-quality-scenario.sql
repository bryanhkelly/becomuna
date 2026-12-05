-- Run on isolated fixture after capture scenarios. All writes rolled back.
DO $test$
DECLARE owner uuid:='10000000-0000-4000-8000-000000000013'; scope uuid:='10000001-0000-4000-8000-000000000013'; other_owner uuid:='10000000-0000-4000-8000-000000000014';
 preparer uuid:='00000000-0000-4000-8000-00000000000b'; reviewer uuid:='00000000-0000-4000-8000-00000000000c';
 a uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); ev uuid:=gen_random_uuid(); m uuid; rate_m uuid; x uuid; y uuid; z uuid; r uuid; old uuid; q record; n int:=0;
BEGIN
 SELECT v.id INTO STRICT m FROM public.metric_versions v JOIN public.metric_definitions md ON md.id=v.metric_id WHERE md.code='sites_created_still_active' AND v.revision=1;
 SELECT v.id INTO STRICT rate_m FROM public.metric_versions v JOIN public.metric_definitions md ON md.id=v.metric_id WHERE md.code='attendance_present_or_late_rate' AND v.revision=1;
 BEGIN
 INSERT INTO public.assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES(a,owner,'synthetic/coverage/'||a,'text/plain','synthetic-quality-digest','owned');
 INSERT INTO public.documents(id,owner_id,title,classification) VALUES(d,owner,'Synthetic coverage evidence','internal');
 INSERT INTO public.document_versions(id,document_id,revision,asset_id,digest) VALUES(ev,d,1,a,'synthetic-quality-digest');
 x:=becomuna_reporting.capture_metric(owner,scope,m,'2025-01-01','2025-01-02');
 SELECT * INTO STRICT q FROM becomuna_reporting.capture_quality(x,interval '1 day');
 IF q.expected_scopes<>1 OR q.contributing_scopes<>0 OR q.missing_scopes<>1 OR q.coverage_state<>'unverified' OR q.value_state<>'unavailable' OR q.candidate_value IS NOT NULL THEN RAISE EXCEPTION 'missing data falsely complete'; END IF; n:=n+1;
 y:=becomuna_reporting.capture_metric(owner,scope,m,'2025-01-02','2025-01-03');
 INSERT INTO becomuna_reporting.coverage_attestations(observation_id,scope_id,owner_id,state,covered_through,evidence_version_id,evidence_digest,preparer_id,reviewer_id)
 VALUES(y,scope,owner,'partial','2025-01-02T12:00Z',ev,'synthetic-quality-digest',preparer,reviewer);
 SELECT * INTO STRICT q FROM becomuna_reporting.capture_quality(y,interval '1 day');
 IF q.coverage_state<>'partial' OR q.attested_scopes<>1 OR q.complete_scopes<>0 OR q.value_state<>'unavailable' THEN RAISE EXCEPTION 'partial evidence falsely complete'; END IF; n:=n+1;
 INSERT INTO becomuna_reporting.coverage_attestations(observation_id,scope_id,owner_id,state,covered_through,evidence_version_id,evidence_digest,preparer_id,reviewer_id)
 VALUES(x,scope,owner,'complete','2025-01-02T00:00Z',ev,'synthetic-quality-digest',preparer,reviewer);
 SELECT * INTO STRICT q FROM becomuna_reporting.capture_quality(x,interval '1 day');
 IF q.coverage_state<>'attested_complete' OR q.value_state<>'attested_zero_candidate' OR q.candidate_value IS DISTINCT FROM 0::numeric OR q.complete_scopes<>1 OR q.oldest_coverage_watermark IS DISTINCT FROM '2025-01-02T00:00Z'::timestamptz OR (SELECT value FROM public.metric_observations WHERE id=x) IS NOT NULL THEN RAISE EXCEPTION 'zero candidate or original missingness mismatch'; END IF; n:=n+1;
 r:=becomuna_reporting.capture_metric(owner,scope,rate_m,'2025-01-01','2025-01-02');
 INSERT INTO becomuna_reporting.coverage_attestations(observation_id,scope_id,owner_id,state,covered_through,evidence_version_id,evidence_digest,preparer_id,reviewer_id)
 VALUES(r,scope,owner,'complete','2025-01-02T00:00Z',ev,'synthetic-quality-digest',preparer,reviewer);
 SELECT * INTO STRICT q FROM becomuna_reporting.capture_quality(r,interval '1 day');
 IF q.value_state<>'unavailable' OR q.candidate_value IS NOT NULL OR q.coverage_state<>'attested_complete' THEN RAISE EXCEPTION 'undefined rate became zero'; END IF; n:=n+1;
 z:=becomuna_reporting.capture_metric(owner,scope,m,'2025-01-03','2025-01-04');
 BEGIN INSERT INTO becomuna_reporting.coverage_attestations(observation_id,scope_id,owner_id,state,covered_through,evidence_version_id,evidence_digest,preparer_id,reviewer_id)
 VALUES(z,scope,other_owner,'complete','2025-01-04T00:00Z',ev,'synthetic-quality-digest',preparer,reviewer);
 RAISE EXCEPTION 'foreign owner accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'coverage scope not in captured population' THEN RAISE; END IF; n:=n+1; END;
 BEGIN INSERT INTO becomuna_reporting.coverage_attestations(observation_id,scope_id,owner_id,state,covered_through,evidence_version_id,evidence_digest,preparer_id,reviewer_id)
 VALUES(z,scope,owner,'complete','2025-01-04T00:00Z',ev,'wrong-digest',preparer,reviewer);
 RAISE EXCEPTION 'wrong digest accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'coverage evidence ownership or digest mismatch' THEN RAISE; END IF; n:=n+1; END;
 BEGIN INSERT INTO becomuna_reporting.coverage_attestations(observation_id,scope_id,owner_id,state,covered_through,evidence_version_id,evidence_digest,preparer_id,reviewer_id)
 VALUES(z,scope,owner,'complete','2025-01-03T12:00Z',ev,'synthetic-quality-digest',preparer,reviewer);
 RAISE EXCEPTION 'short coverage accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'coverage watermark incompatible with captured period' THEN RAISE; END IF; n:=n+1; END;
 BEGIN INSERT INTO becomuna_reporting.coverage_attestations(observation_id,scope_id,owner_id,state,covered_through,evidence_version_id,evidence_digest,preparer_id,reviewer_id)
 VALUES(z,scope,owner,'complete','2025-01-04T00:00Z',ev,'synthetic-quality-digest',preparer,preparer);
 RAISE EXCEPTION 'self-review accepted'; EXCEPTION WHEN check_violation THEN n:=n+1; END;
 BEGIN UPDATE becomuna_reporting.coverage_attestations SET state='complete' WHERE observation_id=y;
 RAISE EXCEPTION 'attestation mutation accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'immutable coverage attestation' THEN RAISE; END IF; n:=n+1; END;
 SELECT id INTO STRICT old FROM public.metric_observations WHERE capture_contract='ws09a-v1' AND capture_state='available' AND supersedes_id IS NULL;
 SELECT * INTO STRICT q FROM becomuna_reporting.capture_quality(old,interval '1 second');
 IF q.freshness_state<>'stale' OR q.coverage_state<>'superseded' OR q.candidate_value IS NOT NULL THEN RAISE EXCEPTION 'stale/superseded status mismatch'; END IF; n:=n+1;
 IF COALESCE(has_table_privilege(to_regrole('becomuna_api_runtime')::oid,'becomuna_reporting.coverage_attestations','SELECT'), false) OR has_function_privilege('becomuna_app','becomuna_reporting.capture_quality(uuid,interval)','EXECUTE') THEN RAISE EXCEPTION 'quality exposed'; END IF; n:=n+1;
 SET CONSTRAINTS ws09a_complete_capture IMMEDIATE;
 RAISE SQLSTATE 'PZ001';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL;
 END;
 IF n<>11 THEN RAISE EXCEPTION 'expected eleven checks, got %',n; END IF;
END $test$;
