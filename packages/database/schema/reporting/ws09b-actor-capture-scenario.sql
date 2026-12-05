-- Isolated synthetic fixtures; writes rolled back.
DO $test$
DECLARE org uuid:='10000000-0000-4000-8000-000000000013'; scope uuid:='10000001-0000-4000-8000-000000000013'; foreign_org uuid:='10000000-0000-4000-8000-000000000014';
 actors uuid[]:=ARRAY['00000000-0000-4000-8000-00000000000b'::uuid,'00000000-0000-4000-8000-00000000000c'::uuid,'00000000-0000-4000-8000-00000000000d'::uuid];
 sessions uuid[]:='{}'; digests text[]:='{}'; assignments uuid[]:='{}'; roles uuid[]:='{}'; acct uuid; grant_id uuid; sess uuid; tok text; role_id uuid; ra uuid; i int; m uuid; o uuid; req uuid; att uuid; proposal2 uuid; a uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); ev uuid:=gen_random_uuid(); n int:=0; q record;
BEGIN
 BEGIN
 FOR i IN 1..3 LOOP
 acct:=gen_random_uuid(); grant_id:=gen_random_uuid(); sess:=gen_random_uuid(); tok:=repeat(i::text,64); role_id:=gen_random_uuid(); ra:=gen_random_uuid();
 INSERT INTO public.accounts(id,status) VALUES(acct,'active');
 INSERT INTO public.account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES(grant_id,acct,actors[i],'self',now()-interval '1 hour');
 INSERT INTO public.auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method) VALUES(sess,acct,tok,now()+interval '1 hour',actors[i],grant_id,now()-interval '1 minute',now()-interval '1 minute','oidc');
 INSERT INTO public.auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from) VALUES(gen_random_uuid(),sess,acct,actors[i],grant_id,'self','self',now()-interval '1 minute');
 INSERT INTO public.roles(id,code,name) VALUES(role_id,'ws09a_capture_fixture_'||i,'Synthetic reporting fixture');
 IF i=1 THEN PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_capture'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_coverage_review'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_coverage_prepare'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_capture');
 ELSIF i=2 THEN PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_coverage_review'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_coverage_prepare'); END IF;
 INSERT INTO public.role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES(ra,actors[i],role_id,scope,now()-interval '1 hour');
 sessions:=array_append(sessions,sess); digests:=array_append(digests,tok); assignments:=array_append(assignments,ra); roles:=array_append(roles,role_id);
 END LOOP;

 SELECT v.id INTO STRICT m FROM public.metric_versions v JOIN public.metric_definitions md ON md.id=v.metric_id WHERE md.code='sites_created_still_active' AND v.revision=1;
 INSERT INTO public.assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES(a,org,'synthetic/actor-coverage/'||a,'text/plain','synthetic-actor-digest','owned');
 INSERT INTO public.documents(id,owner_id,title,classification) VALUES(d,org,'Synthetic coverage evidence','internal');
 INSERT INTO public.document_versions(id,document_id,revision,asset_id,digest) VALUES(ev,d,1,a,'synthetic-actor-digest');
 PERFORM set_config('becomuna.actor_person_id',actors[1]::text,true);
 BEGIN PERFORM becomuna_auth.reporting_capture(sessions[1],'invalid',org,scope,m,'2025-03-01','2025-03-02','{}',NULL,NULL,'{}'); RAISE EXCEPTION 'bad token accepted'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 BEGIN PERFORM becomuna_auth.reporting_capture(sessions[1],digests[1],foreign_org,scope,m,'2025-03-01','2025-03-02','{}',NULL,NULL,'{}'); RAISE EXCEPTION 'foreign organization accepted'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 o:=becomuna_auth.reporting_capture(sessions[1],digests[1],org,scope,m,'2025-03-01','2025-03-02','{}',NULL,NULL,'{}');
 IF o IS NULL OR becomuna_auth.reporting_capture(sessions[1],digests[1],org,scope,m,'2025-03-01','2025-03-02','{}',NULL,NULL,'{}') IS DISTINCT FROM o OR (SELECT count(*) FROM becomuna_reporting.capture_actor_receipts WHERE observation_id=o AND actor_id=actors[1] AND session_id=sessions[1])<>1 THEN RAISE EXCEPTION 'capture provenance replay failed'; END IF; n:=n+1;
 BEGIN PERFORM becomuna_auth.reporting_propose_coverage(sessions[1],digests[1],org,o,scope,'complete','2025-03-02',ev,'bad',NULL); RAISE EXCEPTION 'bad evidence accepted'; EXCEPTION WHEN check_violation THEN n:=n+1; END;
 req:=becomuna_auth.reporting_propose_coverage(sessions[1],digests[1],org,o,scope,'partial','2025-03-01T12:00Z',ev,'synthetic-actor-digest',NULL);
 IF EXISTS(SELECT 1 FROM becomuna_reporting.coverage_attestations WHERE observation_id=o) THEN RAISE EXCEPTION 'proposal alone attested'; END IF; n:=n+1;
 BEGIN PERFORM becomuna_auth.reporting_decide_coverage(sessions[1],digests[1],org,req,'approved'); RAISE EXCEPTION 'self approval accepted'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 PERFORM set_config('becomuna.actor_person_id',actors[3]::text,true);
 BEGIN PERFORM becomuna_auth.reporting_decide_coverage(sessions[3],digests[3],org,req,'approved'); RAISE EXCEPTION 'unprivileged approval accepted'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 PERFORM set_config('becomuna.actor_person_id',actors[2]::text,true);
 att:=becomuna_auth.reporting_decide_coverage(sessions[2],digests[2],org,req,'approved');
 IF NOT EXISTS(SELECT 1 FROM becomuna_reporting.coverage_attestations WHERE id=att AND preparer_id=actors[1] AND reviewer_id=actors[2] AND state='partial') THEN RAISE EXCEPTION 'approved evidence mismatch'; END IF; n:=n+1;
 BEGIN PERFORM becomuna_auth.reporting_decide_coverage(sessions[2],digests[2],org,req,'approved'); RAISE EXCEPTION 'duplicate decision accepted'; EXCEPTION WHEN unique_violation THEN n:=n+1; END;
 PERFORM set_config('becomuna.actor_person_id',actors[1]::text,true);
 BEGIN PERFORM becomuna_auth.reporting_propose_coverage(sessions[1],digests[1],org,o,scope,'complete','2025-03-02',ev,'synthetic-actor-digest',NULL); RAISE EXCEPTION 'missing predecessor accepted'; EXCEPTION WHEN check_violation THEN n:=n+1; END;
 req:=becomuna_auth.reporting_propose_coverage(sessions[1],digests[1],org,o,scope,'complete','2025-03-02',ev,'synthetic-actor-digest',att);
 proposal2:=becomuna_auth.reporting_propose_coverage(sessions[1],digests[1],org,o,scope,'complete','2025-03-02',ev,'synthetic-actor-digest',att);
 PERFORM set_config('becomuna.actor_person_id',actors[2]::text,true);
 PERFORM becomuna_auth.reporting_decide_coverage(sessions[2],digests[2],org,req,'approved');
 SELECT * INTO q FROM becomuna_reporting.capture_quality(o,interval '1 day');
 IF q.coverage_state<>'attested_complete' OR q.value_state<>'attested_zero_candidate' THEN RAISE EXCEPTION 'coverage correction mismatch'; END IF; n:=n+1;
 BEGIN PERFORM becomuna_auth.reporting_decide_coverage(sessions[2],digests[2],org,proposal2,'approved'); RAISE EXCEPTION 'stale proposal accepted'; EXCEPTION WHEN check_violation THEN n:=n+1; END;
 UPDATE public.role_assignments SET revoked_at=now() WHERE id=assignments[2];
 BEGIN PERFORM becomuna_auth.reporting_decide_coverage(sessions[2],digests[2],org,proposal2,'rejected'); RAISE EXCEPTION 'revoked reviewer accepted'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 IF COALESCE(has_schema_privilege(to_regrole('becomuna_api_runtime')::oid,'becomuna_reporting','USAGE'),false) OR has_function_privilege('becomuna_app','becomuna_reporting.actor_capture(uuid,text,uuid,uuid,uuid,date,date,uuid[],text,uuid,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'runtime exposure'; END IF; n:=n+1;
 SET CONSTRAINTS ws09a_complete_capture IMMEDIATE;
 RAISE SQLSTATE 'PZ001';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL;
 END;
 IF n<>14 THEN RAISE EXCEPTION 'expected fourteen checks, got %',n; END IF;
END $test$;
