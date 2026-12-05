-- Isolated synthetic fixture; all writes rolled back.
DO $test$
DECLARE org uuid:='10000000-0000-4000-8000-000000000013'; scope uuid:='10000001-0000-4000-8000-000000000013'; foreign_org uuid:='10000000-0000-4000-8000-000000000014';
 actors uuid[]:=ARRAY['00000000-0000-4000-8000-00000000000b'::uuid,'00000000-0000-4000-8000-00000000000c'::uuid,'00000000-0000-4000-8000-00000000000d'::uuid];
 sessions uuid[]:='{}'; digests text[]:='{}'; assignments uuid[]:='{}'; roles uuid[]:='{}'; acct uuid; grant_id uuid; sess uuid; tok text; role_id uuid; ra uuid; i int; m uuid; o uuid; req uuid; n int:=0;
BEGIN
 BEGIN
 FOR i IN 1..3 LOOP
 acct:=gen_random_uuid(); grant_id:=gen_random_uuid(); sess:=gen_random_uuid(); tok:=repeat(i::text,64); role_id:=gen_random_uuid(); ra:=gen_random_uuid();
 INSERT INTO public.accounts(id,status) VALUES(acct,'active');
 INSERT INTO public.account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES(grant_id,acct,actors[i],'self',now()-interval '1 hour');
 INSERT INTO public.auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method) VALUES(sess,acct,tok,now()+interval '1 hour',actors[i],grant_id,now()-interval '1 minute',now()-interval '1 minute','oidc');
 INSERT INTO public.auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from) VALUES(gen_random_uuid(),sess,acct,actors[i],grant_id,'self','self',now()-interval '1 minute');
 INSERT INTO public.roles(id,code,name) VALUES(role_id,'ws09a_review_fixture_'||i,'Synthetic reporting fixture');
 IF i=1 THEN PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_prepare'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_review'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_read_status'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_revoke');
 ELSIF i=2 THEN PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_review'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_read_status'); END IF;
 INSERT INTO public.role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES(ra,actors[i],role_id,scope,now()-interval '1 hour');
 sessions:=array_append(sessions,sess); digests:=array_append(digests,tok); assignments:=array_append(assignments,ra); roles:=array_append(roles,role_id);
 END LOOP;
 SELECT v.id INTO STRICT m FROM public.metric_versions v JOIN public.metric_definitions md ON md.id=v.metric_id WHERE md.code='sites_created_still_active' AND v.revision=1;
 o:=becomuna_reporting.capture_metric(org,scope,m,'2025-02-01','2025-02-02');
 PERFORM set_config('becomuna.actor_person_id',actors[1]::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.reporting_observation_status(sessions[1],digests[1],org,o) x WHERE x.observation_id=o AND x.metric_version_id=m AND x.period_start='2025-02-01' AND x.period_end_exclusive='2025-02-02' AND x.review_state='not_prepared' AND x.disclosure_state='withheld') THEN RAISE EXCEPTION 'observation metadata mismatch'; END IF; n:=n+1;
 IF EXISTS(SELECT 1 FROM becomuna_auth.reporting_observation_status(sessions[1],digests[1],org,gen_random_uuid())) THEN RAISE EXCEPTION 'unknown observation exposed'; END IF; n:=n+1;
 BEGIN PERFORM becomuna_auth.reporting_observation_status(sessions[1],digests[1],foreign_org,o); RAISE EXCEPTION 'foreign organization accepted'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 req:=becomuna_auth.reporting_prepare_review(sessions[1],digests[1],org,o);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.reporting_observation_status(sessions[1],digests[1],org,o) x WHERE x.review_id=req AND x.review_state='awaiting_review') THEN RAISE EXCEPTION 'review state mismatch'; END IF; n:=n+1;
 PERFORM becomuna_auth.reporting_revoke_review(sessions[1],digests[1],org,req);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.reporting_observation_status(sessions[1],digests[1],org,o) x WHERE x.review_state='revoked' AND x.disclosure_state='withheld') THEN RAISE EXCEPTION 'revocation state mismatch'; END IF; n:=n+1;
 PERFORM set_config('becomuna.actor_person_id',actors[3]::text,true);
 BEGIN PERFORM becomuna_auth.reporting_observation_status(sessions[3],digests[3],org,o); RAISE EXCEPTION 'unprivileged read accepted'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 SET CONSTRAINTS ws09a_complete_capture IMMEDIATE;
 RAISE SQLSTATE 'PZ001';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL;
 END;
 IF n<>6 THEN RAISE EXCEPTION 'expected six checks, got %',n; END IF;
END $test$;
