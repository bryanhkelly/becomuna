-- Isolated synthetic fixture; all writes rolled back.
DO $test$
DECLARE org uuid:='10000000-0000-4000-8000-000000000013'; scope uuid:='10000001-0000-4000-8000-000000000013'; grantee uuid:='10000000-0000-4000-8000-000000000011'; grantee_scope uuid:='10000001-0000-4000-8000-000000000011';
 actors uuid[]:=ARRAY['00000000-0000-4000-8000-00000000000b'::uuid,'00000000-0000-4000-8000-00000000000c'::uuid,'00000000-0000-4000-8000-00000000000d'::uuid];
 sessions uuid[]:='{}'; digests text[]:='{}'; assignments uuid[]:='{}'; roles uuid[]:='{}'; acct uuid; grant_id uuid; sess uuid; tok text; role_id uuid; ra uuid; i int; m uuid; mid uuid; grants uuid[]; o uuid; req uuid; att uuid; a uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); ev uuid:=gen_random_uuid(); n int:=0;
BEGIN
 BEGIN
 FOR i IN 1..3 LOOP
 acct:=gen_random_uuid(); grant_id:=gen_random_uuid(); sess:=gen_random_uuid(); tok:=repeat(i::text,64); role_id:=gen_random_uuid(); ra:=gen_random_uuid();
 INSERT INTO public.accounts(id,status) VALUES(acct,'active');
 INSERT INTO public.account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES(grant_id,acct,actors[i],'self',now()-interval '1 hour');
 INSERT INTO public.auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method) VALUES(sess,acct,tok,now()+interval '1 hour',actors[i],grant_id,now()-interval '1 minute',now()-interval '1 minute','oidc');
 INSERT INTO public.auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from) VALUES(gen_random_uuid(),sess,acct,actors[i],grant_id,'self','self',now()-interval '1 minute');
 INSERT INTO public.roles(id,code,name) VALUES(role_id,'ws09a_actor_union_fixture_'||i,'Synthetic reporting fixture');
 IF i=1 THEN PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_capture'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_coverage_review'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_coverage_prepare'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_capture');
 ELSIF i=2 THEN PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_coverage_prepare'); PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_coverage_review'); ELSE PERFORM becomuna_auth.ensure_role_permission(role_id,'reporting_coverage_review'); END IF;
 INSERT INTO public.role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES(ra,actors[i],role_id,CASE WHEN i=1 THEN grantee_scope ELSE scope END,now()-interval '1 hour');
 sessions:=array_append(sessions,sess); digests:=array_append(digests,tok); assignments:=array_append(assignments,ra); roles:=array_append(roles,role_id);
 END LOOP;


 SELECT v.id,md.id INTO STRICT m,mid FROM public.metric_versions v JOIN public.metric_definitions md ON md.id=v.metric_id WHERE md.code='sites_created_still_active' AND v.revision=1;
 SELECT array_agg(g.grant_id ORDER BY g.grant_id) INTO grants FROM becomuna_reporting.eligible_grant_metrics g WHERE g.grantee_id=grantee AND g.scope_id=scope AND g.metric_id=mid;
 IF cardinality(grants)<>1 THEN RAISE EXCEPTION 'expected one grant'; END IF;
 INSERT INTO public.assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES(a,org,'synthetic/actor-union/'||a,'text/plain','synthetic-union-actor-digest','owned');
 INSERT INTO public.documents(id,owner_id,title,classification) VALUES(d,org,'Synthetic coverage evidence','internal');
 INSERT INTO public.document_versions(id,document_id,revision,asset_id,digest) VALUES(ev,d,1,a,'synthetic-union-actor-digest');
 PERFORM set_config('becomuna.actor_person_id',actors[1]::text,true);
 o:=becomuna_auth.reporting_capture(sessions[1],digests[1],grantee,NULL,m,'2025-04-01','2025-04-02',grants,NULL,NULL,'{}');
 IF NOT EXISTS(SELECT 1 FROM public.metric_observations WHERE id=o AND capture_owner_id=grantee AND capture_grant_ids=grants) OR NOT EXISTS(SELECT 1 FROM becomuna_reporting.capture_actor_receipts WHERE observation_id=o AND actor_id=actors[1]) THEN RAISE EXCEPTION 'actor union capture mismatch'; END IF; n:=n+1;
 BEGIN PERFORM becomuna_auth.reporting_propose_coverage(sessions[1],digests[1],grantee,o,scope,'complete','2025-04-02',ev,'synthetic-union-actor-digest',NULL); RAISE EXCEPTION 'grantee attested contributor scope'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 PERFORM set_config('becomuna.actor_person_id',actors[2]::text,true);
 req:=becomuna_auth.reporting_propose_coverage(sessions[2],digests[2],org,o,scope,'complete','2025-04-02',ev,'synthetic-union-actor-digest',NULL);
 PERFORM set_config('becomuna.actor_person_id',actors[1]::text,true);
 BEGIN PERFORM becomuna_auth.reporting_decide_coverage(sessions[1],digests[1],grantee,req,'approved'); RAISE EXCEPTION 'grantee approved contributor evidence'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 PERFORM set_config('becomuna.actor_person_id',actors[3]::text,true);
 att:=becomuna_auth.reporting_decide_coverage(sessions[3],digests[3],org,req,'approved');
 IF NOT EXISTS(SELECT 1 FROM becomuna_reporting.coverage_attestations WHERE id=att AND owner_id=org AND preparer_id=actors[2] AND reviewer_id=actors[3]) THEN RAISE EXCEPTION 'contributor approval mismatch'; END IF; n:=n+1;
 PERFORM set_config('becomuna.actor_person_id',actors[2]::text,true);
 req:=becomuna_auth.reporting_propose_coverage(sessions[2],digests[2],org,o,scope,'complete','2025-04-02',ev,'synthetic-union-actor-digest',att);
 UPDATE public.reporting_grants SET revoked_at=now() WHERE id=grants[1];
 PERFORM set_config('becomuna.actor_person_id',actors[3]::text,true);
 BEGIN PERFORM becomuna_auth.reporting_decide_coverage(sessions[3],digests[3],org,req,'approved'); RAISE EXCEPTION 'revoked grant coverage accepted'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 PERFORM set_config('becomuna.actor_person_id',actors[1]::text,true);
 BEGIN PERFORM becomuna_auth.reporting_capture(sessions[1],digests[1],grantee,NULL,m,'2025-04-01','2025-04-02',grants,NULL,NULL,'{}'); RAISE EXCEPTION 'revoked replay accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'union includes ineligible grant' THEN RAISE; END IF; n:=n+1; END;
 SET CONSTRAINTS ws09a_complete_capture IMMEDIATE;
 RAISE SQLSTATE 'PZ001';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL;
 END;
 IF n<>6 THEN RAISE EXCEPTION 'expected six checks, got %',n; END IF;
END $test$;
