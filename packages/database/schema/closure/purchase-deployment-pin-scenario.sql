-- Disposable fixture: two deployments of the same offering version.
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES('040b0000-0000-4000-8000-000000000821','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000008','Alternate deployment','active');
INSERT INTO prices(id,offering_version_id,amount,currency,valid_from) VALUES('040b0000-0000-4000-8000-000000000822','00000000-0000-4000-8000-000000000008',25,'USD',now()-interval '1 hour');
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES('040b0000-0000-4000-8000-000000000823','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000d','{"purchase":true}','00000000-0000-4000-8000-00000000000c',now()-interval '1 hour');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
DO $personal$
DECLARE s uuid:='040b0000-0000-4000-8000-000000000103'; d text:=repeat('a',64); dep uuid:='00000000-0000-4000-8000-000000000009'; alt uuid:='040b0000-0000-4000-8000-000000000821'; price uuid:='040b0000-0000-4000-8000-000000000822'; o uuid:='040b0000-0000-4000-8000-000000000824'; l uuid:='040b0000-0000-4000-8000-000000000825'; k uuid:='040b0000-0000-4000-8000-000000000826'; b uuid:='00000000-0000-4000-8000-00000000000d'; go uuid:='040b0000-0000-4000-8000-000000000827'; gl uuid:='040b0000-0000-4000-8000-000000000828'; gk uuid:='040b0000-0000-4000-8000-000000000829';
BEGIN
 PERFORM becomuna_auth.submit_personal_purchase(s,d,dep,price,o,l,k);
 PERFORM becomuna_auth.submit_personal_purchase(s,d,dep,price,o,l,k);
 BEGIN PERFORM becomuna_auth.submit_personal_purchase(s,d,alt,price,o,l,k); RAISE EXCEPTION 'personal deployment mismatch accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 PERFORM becomuna_auth.submit_guardian_purchase(s,d,dep,price,b,go,gl,gk);
 PERFORM becomuna_auth.submit_guardian_purchase(s,d,dep,price,b,go,gl,gk);
 BEGIN PERFORM becomuna_auth.submit_guardian_purchase(s,d,alt,price,b,go,gl,gk); RAISE EXCEPTION 'guardian deployment mismatch accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
END $personal$;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',true);
DO $institution$
DECLARE s uuid:='040b0000-0000-4000-8000-000000000335'; d text:=repeat('b',64); dep uuid:='00000000-0000-4000-8000-000000000009'; alt uuid:='040b0000-0000-4000-8000-000000000821'; price uuid:='040b0000-0000-4000-8000-000000000822'; org uuid:='00000000-0000-4000-8000-000000000001'; o uuid:='040b0000-0000-4000-8000-000000000830'; l uuid:='040b0000-0000-4000-8000-000000000831'; k uuid:='040b0000-0000-4000-8000-000000000832';
BEGIN
 PERFORM becomuna_auth.submit_institutional_purchase(s,d,org,dep,price,3,o,l,k);
 PERFORM becomuna_auth.submit_institutional_purchase(s,d,org,dep,price,3,o,l,k);
 BEGIN PERFORM becomuna_auth.submit_institutional_purchase(s,d,org,alt,price,3,o,l,k); RAISE EXCEPTION 'institution deployment mismatch accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
END $institution$;
RESET ROLE;
DO $verify$
BEGIN
 IF (SELECT count(*) FROM purchase_order_lines WHERE id IN ('040b0000-0000-4000-8000-000000000825','040b0000-0000-4000-8000-000000000828','040b0000-0000-4000-8000-000000000831') AND requested_deployment_id='00000000-0000-4000-8000-000000000009')<>3 THEN RAISE EXCEPTION 'deployment pin missing'; END IF;
 BEGIN UPDATE purchase_order_lines SET requested_deployment_id='040b0000-0000-4000-8000-000000000821' WHERE id='040b0000-0000-4000-8000-000000000825'; RAISE EXCEPTION 'pin mutable'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'purchase deployment pin is immutable' THEN RAISE; END IF; END;
END $verify$;
