-- Disposable fixture after academic closure scenarios; synthetic sessions only.
DO $roles$
DECLARE r uuid;
BEGIN
 r:=becomuna_auth.ensure_role('closure_funding_finance','Closure fixture finance');
 PERFORM becomuna_auth.ensure_role_permission(r,'write_finance');
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
 ('040b0000-0000-4000-8000-000000000501','00000000-0000-4000-8000-00000000000b',r,'040b0000-0000-4000-8000-000000000202',now()-interval '1 hour'),
 ('040b0000-0000-4000-8000-000000000502','00000000-0000-4000-8000-00000000000c',r,'040b0000-0000-4000-8000-000000000401',now()-interval '1 hour');
END $roles$;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
SELECT * FROM becomuna_auth.publish_funding_opportunity('040b0000-0000-4000-8000-000000000103',repeat('a',64),'00000000-0000-4000-8000-000000000002','040b0000-0000-4000-8000-000000000503','040b0000-0000-4000-8000-000000000504','040b0000-0000-4000-8000-000000000505','closure-opportunity','Synthetic restricted funding',100,'USD');
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',true);
SELECT * FROM becomuna_auth.submit_funding_application('040b0000-0000-4000-8000-000000000335',repeat('b',64),'040b0000-0000-4000-8000-000000000505','040b0000-0000-4000-8000-000000000506','00000000-0000-4000-8000-000000000001',100,'USD');
DO $unauthorized$
BEGIN
 BEGIN
 PERFORM becomuna_auth.award_funding_application('040b0000-0000-4000-8000-000000000335',repeat('b',64),'040b0000-0000-4000-8000-000000000506','040b0000-0000-4000-8000-000000000507','040b0000-0000-4000-8000-000000000508','00000000-0000-4000-8000-000000000009',100,'040b0000-0000-4000-8000-000000000509','00000000-0000-4000-8000-00000000000b',100,'money');
 RAISE EXCEPTION 'applicant self-award accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $unauthorized$;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
DO $test$
DECLARE s uuid:='040b0000-0000-4000-8000-000000000103'; d text:=repeat('a',64);
 app uuid:='040b0000-0000-4000-8000-000000000506'; aw uuid:='040b0000-0000-4000-8000-000000000507'; al uuid:='040b0000-0000-4000-8000-000000000508'; ben uuid:='040b0000-0000-4000-8000-000000000509'; dep uuid:='00000000-0000-4000-8000-000000000009'; learner uuid:='00000000-0000-4000-8000-00000000000b';
 c1 uuid:='040b0000-0000-4000-8000-000000000510'; c2 uuid:='040b0000-0000-4000-8000-000000000511'; b uuid:='040b0000-0000-4000-8000-000000000512'; req uuid:='040b0000-0000-4000-8000-000000000513'; disb uuid:='040b0000-0000-4000-8000-000000000514';
BEGIN
 PERFORM becomuna_auth.award_funding_application(s,d,app,aw,al,dep,100,ben,learner,100,'money');
 PERFORM becomuna_auth.award_funding_application(s,d,app,aw,al,dep,100,ben,learner,100,'money');
 BEGIN
 PERFORM becomuna_auth.award_funding_application(s,d,app,aw,al,dep,100,ben,learner,99,'money');
 RAISE EXCEPTION 'changed benefit payload accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
 PERFORM becomuna_auth.award_funding_application(s,d,app,'040b0000-0000-4000-8000-000000000515','040b0000-0000-4000-8000-000000000516',dep,1,'040b0000-0000-4000-8000-000000000517',learner,1,'money');
 RAISE EXCEPTION 'overawarded application accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'awards exceed funding application' THEN RAISE; END IF; END;
 PERFORM becomuna_auth.submit_funding_claim(s,d,al,c1,60,b,req);
 PERFORM becomuna_auth.submit_funding_claim(s,d,al,c1,60,b,req);
 BEGIN
 PERFORM becomuna_auth.submit_funding_claim(s,d,al,c1,60,'040b0000-0000-4000-8000-000000000518',req);
 RAISE EXCEPTION 'changed budget accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
 PERFORM becomuna_auth.submit_funding_claim(s,d,al,c2,50,b,'040b0000-0000-4000-8000-000000000519');
 RAISE EXCEPTION 'overclaimed allocation accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'claims exceed funding allocation' THEN RAISE; END IF; END;
 PERFORM becomuna_auth.submit_funding_claim(s,d,al,c2,40,b,'040b0000-0000-4000-8000-000000000519');
 PERFORM becomuna_auth.reconcile_funding_disbursement(s,d,c1,disb,60,'closure-receipt');
 PERFORM becomuna_auth.reconcile_funding_disbursement(s,d,c1,disb,60,'closure-receipt');
END $test$;
RESET ROLE;
DO $verify$
DECLARE aw uuid:='040b0000-0000-4000-8000-000000000507'; al uuid:='040b0000-0000-4000-8000-000000000508'; c1 uuid:='040b0000-0000-4000-8000-000000000510';
BEGIN
 IF (SELECT count(*) FROM funding_awards WHERE application_id='040b0000-0000-4000-8000-000000000506')<>1 THEN RAISE EXCEPTION 'award replay duplicated'; END IF;
 IF (SELECT sum(amount) FROM funding_claims WHERE allocation_id=al AND state IN ('submitted','approved'))<>100 THEN RAISE EXCEPTION 'claim balance incorrect'; END IF;
 IF (SELECT count(*) FROM funding_disbursements WHERE award_id=aw AND state='received')<>1 THEN RAISE EXCEPTION 'received evidence missing'; END IF;
 IF EXISTS(SELECT 1 FROM funding_disbursements WHERE award_id=aw AND state='reconciled') THEN RAISE EXCEPTION 'receipt mistaken for reconciliation'; END IF;
 BEGIN
 INSERT INTO funding_disbursements(id,award_id,claim_id,amount,reference,received_at,state,currency) VALUES(gen_random_uuid(),aw,c1,1,'overclaim',now(),'received','USD');
 RAISE EXCEPTION 'claim disbursement exceeded'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'disbursements exceed funding claim' THEN RAISE; END IF; END;
 BEGIN
 INSERT INTO funding_disbursements(id,award_id,amount,reference,received_at,state,currency) VALUES(gen_random_uuid(),aw,41,'overaward',now(),'received','USD');
 RAISE EXCEPTION 'award disbursement exceeded'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'disbursements exceed funding award' THEN RAISE; END IF; END;
 BEGIN UPDATE funding_allocations SET amount=99 WHERE id=al; RAISE EXCEPTION 'allocation reduced below claims'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'allocation below committed claims' THEN RAISE; END IF; END;
 BEGIN UPDATE funding_awards SET amount=99 WHERE id=aw; RAISE EXCEPTION 'award reduced below allocations'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'award amount below committed funding' THEN RAISE; END IF; END;
END $verify$;
