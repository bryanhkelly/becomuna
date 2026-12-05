-- Disposable closure fixture after instruction location command scenario.
INSERT INTO entity_refs(id,kind,organization_id) VALUES('040b0000-0000-4000-8000-000000000401','organization','00000000-0000-4000-8000-000000000001');
INSERT INTO entity_refs(id,kind,operation_id) VALUES('040b0000-0000-4000-8000-000000000402','operation','00000000-0000-4000-8000-000000000004');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
 VALUES('040b0000-0000-4000-8000-000000000403','00000000-0000-4000-8000-00000000000c',becomuna_auth.staff_role('registrar','organization'),'040b0000-0000-4000-8000-000000000401',now()-interval '1 hour');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',true);
DO $test$
DECLARE sess uuid:='040b0000-0000-4000-8000-000000000335'; digest text:=repeat('b',64);
 org uuid:='00000000-0000-4000-8000-000000000001'; cls uuid:='00000000-0000-4000-8000-000000000010'; ce uuid:='00000000-0000-4000-8000-000000000012';
 p1 uuid:='040b0000-0000-4000-8000-000000000404'; p2 uuid:='040b0000-0000-4000-8000-000000000405'; a1 uuid:='040b0000-0000-4000-8000-000000000406'; a2 uuid:='040b0000-0000-4000-8000-000000000407';
 outcome uuid:='040b0000-0000-4000-8000-000000000408'; t1 timestamptz:=now()-interval '2 hours'; t2 timestamptz:=now()-interval '1 hour';
BEGIN
 PERFORM becomuna_auth.publish_completion_policy(sess,digest,org,p1,'closure-policy',1,false,false,NULL,'{}');
 PERFORM becomuna_auth.publish_completion_policy(sess,digest,org,p1,'closure-policy',1,false,false,NULL,'{}');
 BEGIN
 PERFORM becomuna_auth.publish_completion_policy(sess,digest,org,p1,'closure-policy',1,false,true,30,'{}');
 RAISE EXCEPTION 'changed policy payload accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 PERFORM becomuna_auth.adopt_class_completion_policy(sess,digest,a1,cls,p1,t1);
 PERFORM becomuna_auth.adopt_class_completion_policy(sess,digest,a1,cls,p1,t1);
 BEGIN
 PERFORM becomuna_auth.adopt_class_completion_policy(sess,digest,a1,cls,p1,t1+interval '1 minute');
 RAISE EXCEPTION 'changed effective time accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 PERFORM becomuna_auth.record_class_completion(sess,digest,ce,outcome,p1,'{"result":"complete"}');
 PERFORM becomuna_auth.record_class_completion(sess,digest,ce,outcome,p1,'{"result":"complete"}');
 BEGIN
 PERFORM becomuna_auth.record_class_completion(sess,digest,ce,outcome,p1,'{"result":"different"}');
 RAISE EXCEPTION 'changed outcome payload accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 PERFORM becomuna_auth.publish_completion_policy(sess,digest,org,p2,'closure-policy',2,false,true,30,'{}');
 PERFORM becomuna_auth.adopt_class_completion_policy(sess,digest,a2,cls,p2,t2);
 -- Replay original outcome after replacement policy becomes current.
 PERFORM becomuna_auth.record_class_completion(sess,digest,ce,outcome,p1,'{"result":"complete"}');
 BEGIN
 PERFORM becomuna_auth.adopt_class_completion_policy(sess,digest,'040b0000-0000-4000-8000-000000000409',cls,p1,t1+interval '10 minutes');
 RAISE EXCEPTION 'backdated adoption accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'completion policy adoption must advance timeline' THEN RAISE; END IF; END;
 BEGIN
 PERFORM becomuna_auth.record_class_completion(sess,digest,ce,'040b0000-0000-4000-8000-000000000410',p2,'{"result":"complete"}');
 RAISE EXCEPTION 'missing verified time accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'verified learning time requirement unmet' THEN RAISE; END IF; END;
END $test$;
RESET ROLE;
DO $verify$
BEGIN
 IF (SELECT count(*) FROM completion_policy_versions WHERE code='closure-policy')<>2 THEN RAISE EXCEPTION 'policy replay duplicate'; END IF;
 IF NOT EXISTS(SELECT 1 FROM class_completion_policies a JOIN class_completion_policies b ON a.valid_to=b.valid_from WHERE a.id='040b0000-0000-4000-8000-000000000406' AND b.id='040b0000-0000-4000-8000-000000000407' AND b.valid_to IS NULL) THEN RAISE EXCEPTION 'policy timeline not closed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM class_outcomes WHERE id='040b0000-0000-4000-8000-000000000408' AND supersedes_id='00000000-0000-4000-8000-00000000001d' AND is_current AND completion_policy_version_id='040b0000-0000-4000-8000-000000000404') THEN RAISE EXCEPTION 'outcome lineage missing'; END IF;
 IF (SELECT count(*) FROM class_outcomes WHERE class_enrollment_id='00000000-0000-4000-8000-000000000012' AND kind='completion')<>2 THEN RAISE EXCEPTION 'outcome replay duplicate'; END IF;
 IF (SELECT state FROM class_enrollments WHERE id='00000000-0000-4000-8000-000000000012')<>'completed' THEN RAISE EXCEPTION 'enrollment not completed'; END IF;
 IF EXISTS(SELECT 1 FROM credit_awards) THEN RAISE EXCEPTION 'noncredit completion granted credits'; END IF;
 BEGIN
 UPDATE completion_policy_versions SET rules='{"changed":true}' WHERE id='040b0000-0000-4000-8000-000000000404';
 RAISE EXCEPTION 'published policy mutable'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'published completion policy content is immutable' THEN RAISE; END IF; END;
 BEGIN
 INSERT INTO class_completion_policies(id,class_id,policy_version_id,valid_from) VALUES('040b0000-0000-4000-8000-000000000411','00000000-0000-4000-8000-000000000010','040b0000-0000-4000-8000-000000000404',now());
 RAISE EXCEPTION 'overlapping policy accepted'; EXCEPTION WHEN exclusion_violation THEN NULL; END;
END $verify$;
