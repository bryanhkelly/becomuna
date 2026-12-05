-- Disposable privacy fixture following the earlier closure scenarios.
-- Test only canonical consent operations; no live data or external disclosure.
INSERT INTO entity_refs(id,kind,class_id) VALUES('040b0000-0000-4000-8000-000000000701','class','00000000-0000-4000-8000-000000000010');
INSERT INTO consent_scopes(id,controller_id,scope_id,purpose,policy_version)
VALUES('040b0000-0000-4000-8000-000000000702','00000000-0000-4000-8000-000000000001','040b0000-0000-4000-8000-000000000701','class_enrollment','closure-privacy-v1');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',true);
SELECT * FROM becomuna_auth.publish_registration_consent_policy('040b0000-0000-4000-8000-000000000335',repeat('b',64),'00000000-0000-4000-8000-000000000016','00000000-0000-4000-8000-00000000001a','closure-privacy-v1','Closure fixture registration consent policy.',repeat('c',64),'040b0000-0000-4000-8000-000000000703');
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
DO $test$
DECLARE s uuid:='040b0000-0000-4000-8000-000000000103'; d text:=repeat('a',64);
 person uuid:='00000000-0000-4000-8000-00000000000b'; cls uuid:='00000000-0000-4000-8000-000000000016';
 scope_id uuid:='040b0000-0000-4000-8000-000000000704'; c1 uuid:='040b0000-0000-4000-8000-000000000705'; c2 uuid:='040b0000-0000-4000-8000-000000000706'; c3 uuid:='040b0000-0000-4000-8000-000000000707';
BEGIN
 BEGIN
 PERFORM becomuna_auth.accept_enrollment_consent(s,d,person,cls,c1,'040b0000-0000-4000-8000-000000000702','closure-privacy-v1',repeat('c',64),true);
 RAISE EXCEPTION 'wrong class scope accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 PERFORM becomuna_auth.accept_enrollment_consent(s,d,person,cls,c1,scope_id,'closure-privacy-v1',repeat('c',64),true);
 PERFORM becomuna_auth.accept_enrollment_consent(s,d,person,cls,c1,scope_id,'closure-privacy-v1',repeat('c',64),true);
 PERFORM becomuna_auth.revoke_enrollment_consent(s,d,c1,c2);
 PERFORM becomuna_auth.revoke_enrollment_consent(s,d,c1,c2);
 BEGIN
 PERFORM becomuna_auth.revoke_enrollment_consent(s,d,c1,'040b0000-0000-4000-8000-000000000708');
 RAISE EXCEPTION 'stale revocation accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'enrollment consent unavailable' THEN RAISE; END IF; END;
 BEGIN
 PERFORM becomuna_auth.revoke_enrollment_consent(s,d,'8a38d485-f042-4e5b-a5e5-5b2458b8f88e','040b0000-0000-4000-8000-000000000709');
 RAISE EXCEPTION 'enrollment command altered marketing consent'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'enrollment consent unavailable' THEN RAISE; END IF; END;
 PERFORM becomuna_auth.accept_enrollment_consent(s,d,person,cls,c3,scope_id,'closure-privacy-v1',repeat('c',64),true);
END $test$;
RESET ROLE;
DO $verify$
DECLARE current_id uuid;
BEGIN
 IF (SELECT array_agg(decision ORDER BY CASE id WHEN '040b0000-0000-4000-8000-000000000705' THEN 1 WHEN '040b0000-0000-4000-8000-000000000706' THEN 2 ELSE 3 END) FROM consents WHERE consent_scope_id='040b0000-0000-4000-8000-000000000704') IS DISTINCT FROM ARRAY['granted','revoked','granted'] THEN RAISE EXCEPTION 'consent chronology incorrect'; END IF;
 IF NOT EXISTS(SELECT 1 FROM consents WHERE id='040b0000-0000-4000-8000-000000000707' AND supersedes_id='040b0000-0000-4000-8000-000000000706' AND is_current) THEN RAISE EXCEPTION 'regrant did not preserve chain'; END IF;
 SELECT becomuna_auth.require_enrollment_consent('00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000000016','register') INTO current_id;
 IF current_id IS DISTINCT FROM '040b0000-0000-4000-8000-000000000707'::uuid THEN RAISE EXCEPTION 'wrong current consent'; END IF;
 BEGIN UPDATE consents SET decision='denied' WHERE id='040b0000-0000-4000-8000-000000000705'; RAISE EXCEPTION 'historical consent mutable'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'consent decision is immutable; append a successor' THEN RAISE; END IF; END;
 BEGIN UPDATE consent_scopes SET purpose='marketing' WHERE id='040b0000-0000-4000-8000-000000000704'; RAISE EXCEPTION 'scope mutable'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'issued evidence is immutable; append a revision' THEN RAISE; END IF; END;
 BEGIN UPDATE audit_events SET details='{}' WHERE id='040b0000-0000-4000-8000-000000000703'; RAISE EXCEPTION 'audit evidence mutable'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'issued evidence is immutable; append a revision' THEN RAISE; END IF; END;
END $verify$;
