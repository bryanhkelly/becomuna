-- Operational enrollment and attendance scorecard; all fixture writes roll back.
-- Uses canonical core facts: two enrollments for one learner and one current late decision.
DO $test$
DECLARE org constant uuid:='00000000-0000-4000-8000-000000000001'; scope uuid; foreign_org constant uuid:='10000000-0000-4000-8000-000000000014';
 actors uuid[]:=ARRAY['00000000-0000-4000-8000-00000000000b'::uuid,'00000000-0000-4000-8000-00000000000c'::uuid,'00000000-0000-4000-8000-00000000000d'::uuid];
 metric_codes constant text[]:=ARRAY['unique_enrolled_learners','class_enrollment_records','attested_attendance','attendance_present_or_late_rate'];
 expected_codes constant text[]:=ARRAY['attendance_present_or_late_rate','attested_attendance','class_enrollment_records','completion_decisions','funding_reconciled_receipts','sessions_ended','sites_created_still_active','unique_enrolled_learners','verified_minutes'];
 sessions uuid[]:='{}'; digests text[]:='{}'; observations uuid[]:='{}'; requests uuid[]:='{}'; acct uuid; grant_id uuid; sess uuid; tok text; role_id uuid; ra uuid; i int; m uuid; o uuid; req uuid; n int:=0; a uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); ev uuid:=gen_random_uuid(); proposal uuid;
BEGIN
 BEGIN
 INSERT INTO public.entity_refs(id,organization_id,kind) VALUES(gen_random_uuid(),org,'organization') RETURNING id INTO scope;
 FOR i IN 1..3 LOOP
 acct:=gen_random_uuid(); grant_id:=gen_random_uuid(); sess:=gen_random_uuid(); tok:=repeat(i::text,64); role_id:=gen_random_uuid(); ra:=gen_random_uuid();
 INSERT INTO public.accounts(id,status) VALUES(acct,'active');
 INSERT INTO public.account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES(grant_id,acct,actors[i],'self',now()-interval '1 hour');
 INSERT INTO public.auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method) VALUES(sess,acct,tok,now()+interval '1 hour',actors[i],grant_id,now()-interval '1 minute',now()-interval '1 minute','oidc');
 INSERT INTO public.auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from) VALUES(gen_random_uuid(),sess,acct,actors[i],grant_id,'self','self',now()-interval '1 minute');
 INSERT INTO public.roles(id,code,name) VALUES(role_id,'ws09f_operational_fixture_'||i,'Synthetic operational reporting fixture');
 IF i=1 THEN PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_capture'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_coverage_prepare'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_prepare'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_review'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_read_status'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_revoke');
 ELSIF i=2 THEN PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_coverage_review'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_review'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_read_status'); END IF;
 INSERT INTO public.role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES(ra,actors[i],role_id,scope,now()-interval '1 hour');
 sessions:=array_append(sessions,sess); digests:=array_append(digests,tok);
 END LOOP;
 PERFORM set_config('becomuna.actor_person_id',actors[1]::text,true);
 FOR i IN 1..cardinality(metric_codes) LOOP
 SELECT v.id INTO STRICT m FROM public.metric_versions v JOIN public.metric_definitions md ON md.id=v.metric_id WHERE md.code=metric_codes[i] AND v.revision=1;
 o:=becomuna_auth.reporting_capture(sessions[1],digests[1],org,scope,m,'2026-06-01','2026-06-03','{}',NULL,NULL,'{}');
 observations:=array_append(observations,o);
 END LOOP;
 IF (SELECT count(*) FROM becomuna_auth.reporting_executive_scorecard(sessions[1],digests[1],org,'2026-06-01','2026-06-03','USD'))<>9
 OR (SELECT array_agg(x.metric_code ORDER BY x.metric_code) FROM becomuna_auth.reporting_executive_scorecard(sessions[1],digests[1],org,'2026-06-01','2026-06-03','USD') x) IS DISTINCT FROM expected_codes THEN RAISE EXCEPTION 'scorecard metric catalog mismatch'; END IF; n:=n+1;
 IF (SELECT count(*) FROM becomuna_auth.reporting_executive_scorecard(sessions[1],digests[1],org,'2026-06-01','2026-06-03','USD') x WHERE x.metric_code=ANY(metric_codes) AND x.observation_id=ANY(observations) AND x.state='not_prepared' AND x.value_text IS NULL)<>4 THEN RAISE EXCEPTION 'unapproved operational values exposed'; END IF; n:=n+1;
 IF EXISTS(SELECT 1 FROM becomuna_auth.reporting_executive_scorecard(sessions[1],digests[1],org,'2026-06-03','2026-06-04','USD') x WHERE x.observation_id IS NOT NULL OR x.state<>'not_captured' OR x.value_text IS NOT NULL) THEN RAISE EXCEPTION 'missing period was not isolated from zero'; END IF; n:=n+1;
 BEGIN PERFORM becomuna_auth.reporting_executive_scorecard(sessions[1],digests[1],foreign_org,'2026-06-01','2026-06-03','USD'); RAISE EXCEPTION 'foreign organization accepted'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 PERFORM set_config('becomuna.actor_person_id',actors[3]::text,true);
 BEGIN PERFORM becomuna_auth.reporting_executive_scorecard(sessions[3],digests[3],org,'2026-06-01','2026-06-03','USD'); RAISE EXCEPTION 'restricted role accepted'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 PERFORM set_config('becomuna.actor_person_id',actors[1]::text,true);
 BEGIN PERFORM becomuna_auth.reporting_executive_scorecard(sessions[1],digests[1],org,'2026-06-03','2026-06-01','USD'); RAISE EXCEPTION 'invalid period accepted'; EXCEPTION WHEN check_violation THEN n:=n+1; END;
 INSERT INTO public.assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES(a,org,'synthetic/operational-scorecard/'||a,'text/plain','synthetic-operational-scorecard','owned');
 INSERT INTO public.documents(id,owner_id,title,classification) VALUES(d,org,'Synthetic operational scorecard evidence','internal');
 INSERT INTO public.document_versions(id,document_id,revision,asset_id,digest) VALUES(ev,d,1,a,'synthetic-operational-scorecard');
 FOR i IN 1..cardinality(metric_codes) LOOP
 PERFORM set_config('becomuna.actor_person_id',actors[1]::text,true);
 proposal:=becomuna_auth.reporting_propose_coverage(sessions[1],digests[1],org,observations[i],scope,'complete','2026-06-03',ev,'synthetic-operational-scorecard',NULL);
 PERFORM set_config('becomuna.actor_person_id',actors[2]::text,true);
 PERFORM becomuna_auth.reporting_decide_coverage(sessions[2],digests[2],org,proposal,'approved');
 PERFORM set_config('becomuna.actor_person_id',actors[1]::text,true);
 req:=becomuna_auth.reporting_prepare_review(sessions[1],digests[1],org,observations[i]);
 requests:=array_append(requests,req);
 PERFORM set_config('becomuna.actor_person_id',actors[2]::text,true);
 PERFORM becomuna_auth.reporting_decide_review(sessions[2],digests[2],org,req,'approved');
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.reporting_executive_scorecard(sessions[2],digests[2],org,'2026-06-01','2026-06-03','USD') x WHERE x.metric_code='unique_enrolled_learners' AND x.state='approved_internal_only' AND x.value_text::numeric=1) THEN RAISE EXCEPTION 'approved distinct learner missing'; END IF; n:=n+1;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.reporting_executive_scorecard(sessions[2],digests[2],org,'2026-06-01','2026-06-03','USD') x WHERE x.metric_code='class_enrollment_records' AND x.state='approved_internal_only' AND x.value_text::numeric=2) THEN RAISE EXCEPTION 'approved enrollment count missing'; END IF; n:=n+1;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.reporting_executive_scorecard(sessions[2],digests[2],org,'2026-06-01','2026-06-03','USD') x WHERE x.metric_code='attested_attendance' AND x.state='approved_internal_only' AND x.value_text::numeric=1) THEN RAISE EXCEPTION 'approved attendance count missing'; END IF; n:=n+1;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.reporting_executive_scorecard(sessions[2],digests[2],org,'2026-06-01','2026-06-03','USD') x WHERE x.metric_code='attendance_present_or_late_rate' AND x.state='approved_internal_only' AND x.value_text::numeric=100) THEN RAISE EXCEPTION 'approved attendance rate missing'; END IF; n:=n+1;
 IF NOT EXISTS(SELECT 1 FROM public.metric_observations WHERE id=observations[1] AND value=1 AND capture_fact_count=2 AND population_count=1)
 OR NOT EXISTS(SELECT 1 FROM public.metric_observations WHERE id=observations[2] AND value=2 AND capture_fact_count=2) THEN RAISE EXCEPTION 'enrollment capture cardinality mismatch'; END IF; n:=n+1;
 IF (SELECT count(*) FROM public.metric_observation_sources WHERE observation_id=observations[3])<>1
 OR NOT EXISTS(SELECT 1 FROM public.metric_observation_sources WHERE observation_id=observations[3] AND session_attendance_id='00000000-0000-4000-8000-000000001007' AND fact_projection->>'supersedes_id'='00000000-0000-4000-8000-000000000096') THEN RAISE EXCEPTION 'current attendance correction lineage mismatch'; END IF; n:=n+1;
 FOR i IN 1..cardinality(requests) LOOP
 PERFORM set_config('becomuna.actor_person_id',actors[1]::text,true);
 PERFORM becomuna_auth.reporting_revoke_review(sessions[1],digests[1],org,requests[i]);
 END LOOP;
 IF (SELECT count(*) FROM becomuna_auth.reporting_executive_scorecard(sessions[1],digests[1],org,'2026-06-01','2026-06-03','USD') x WHERE x.metric_code=ANY(metric_codes) AND x.state='revoked' AND x.value_text IS NULL)<>4 THEN RAISE EXCEPTION 'revoked operational value exposed'; END IF; n:=n+1;
 SET CONSTRAINTS ws09a_complete_capture IMMEDIATE;
 RAISE SQLSTATE 'PZ001';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL;
 END;
 IF n<>13 THEN RAISE EXCEPTION 'expected thirteen checks, got %',n; END IF;
END $test$;
