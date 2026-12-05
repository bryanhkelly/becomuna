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
 IF (SELECT count(*) FROM becomuna_auth.reporting_metric_catalog(sessions[1],digests[1],grantee))<>22 THEN RAISE EXCEPTION 'catalog count mismatch'; END IF; n:=n+1;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.reporting_metric_catalog(sessions[1],digests[1],grantee) c WHERE c.metric_version_id=m AND c.metric_code='sites_created_still_active') THEN RAISE EXCEPTION 'metric metadata mismatch'; END IF; n:=n+1;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.reporting_grant_options(sessions[1],digests[1],grantee,m,NULL,100) g WHERE g.grant_id=grants[1] AND g.scope_id=scope) THEN RAISE EXCEPTION 'eligible grant missing'; END IF; n:=n+1;
 BEGIN PERFORM becomuna_auth.reporting_metric_catalog(sessions[1],'invalid',grantee); RAISE EXCEPTION 'invalid token accepted'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 BEGIN PERFORM becomuna_auth.reporting_grant_options(sessions[1],digests[1],org,m,NULL,100); RAISE EXCEPTION 'foreign org accepted'; EXCEPTION WHEN insufficient_privilege THEN n:=n+1; END;
 UPDATE public.reporting_grants SET revoked_at=now() WHERE id=grants[1];
 IF EXISTS(SELECT 1 FROM becomuna_auth.reporting_grant_options(sessions[1],digests[1],grantee,m,NULL,100) g WHERE g.grant_id=grants[1]) THEN RAISE EXCEPTION 'revoked grant discovered'; END IF; n:=n+1;
 SET CONSTRAINTS ws09a_complete_capture IMMEDIATE;
 RAISE SQLSTATE 'PZ001';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL;
 END;
 IF n<>6 THEN RAISE EXCEPTION 'expected six checks, got %',n; END IF;
END $test$;
