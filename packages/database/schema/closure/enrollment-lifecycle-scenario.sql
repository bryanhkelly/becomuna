-- Run once on disposable DB after canonical core.sql and enrollment candidate.
INSERT INTO accounts(id,status) VALUES('040b0000-0000-4000-8000-000000000101','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
 VALUES('040b0000-0000-4000-8000-000000000102','040b0000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000000b','self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
 VALUES('040b0000-0000-4000-8000-000000000103','040b0000-0000-4000-8000-000000000101',repeat('a',64),now()+interval '1 hour','00000000-0000-4000-8000-00000000000b','040b0000-0000-4000-8000-000000000102',now()-interval '1 hour',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
 VALUES('040b0000-0000-4000-8000-000000000104','040b0000-0000-4000-8000-000000000103','040b0000-0000-4000-8000-000000000101','00000000-0000-4000-8000-00000000000b','040b0000-0000-4000-8000-000000000102','self','self',now()-interval '1 hour');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
SELECT * FROM becomuna_auth.withdraw_class_enrollment('040b0000-0000-4000-8000-000000000103',repeat('a',64),'00000000-0000-4000-8000-000000000019',NULL);
SELECT * FROM becomuna_auth.withdraw_class_enrollment('040b0000-0000-4000-8000-000000000103',repeat('a',64),'00000000-0000-4000-8000-000000000019',NULL);
DO $deny$
BEGIN
 BEGIN PERFORM 1 FROM public.enrollment_lifecycle_events; RAISE EXCEPTION 'raw history exposed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $deny$;
RESET ROLE;
DO $scenario$
DECLARE ce uuid:='00000000-0000-4000-8000-000000000019'; parent uuid:='00000000-0000-4000-8000-000000000018'; learner uuid:='00000000-0000-4000-8000-000000000014'; placement uuid:='040b0000-0000-4000-8000-000000000105';
BEGIN
 IF (SELECT count(*) FROM enrollment_lifecycle_events WHERE event_kind='baseline')<>4 THEN RAISE EXCEPTION 'incorrect baseline'; END IF;
 IF (SELECT count(*) FROM enrollment_lifecycle_events WHERE class_enrollment_id=ce)<>2 THEN RAISE EXCEPTION 'withdrawal replay duplicated history'; END IF;
 IF NOT EXISTS(SELECT 1 FROM enrollment_lifecycle_events WHERE class_enrollment_id=ce AND revision=2 AND state='withdrawn' AND ends_at IS NOT NULL AND actor_context_id='00000000-0000-4000-8000-00000000000b' AND credit_mode='noncredit') THEN RAISE EXCEPTION 'withdrawal evidence missing'; END IF;
 INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
 VALUES(placement,'00000000-0000-4000-8000-000000000017',parent,learner,'active','credit',now(),'00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-000000000004');
 UPDATE class_enrollments SET state='active' WHERE id=placement;
 IF NOT EXISTS(SELECT 1 FROM enrollment_lifecycle_events WHERE class_enrollment_id=placement AND revision=1 AND event_kind='created' AND credit_mode='credit') THEN RAISE EXCEPTION 'credit placement evidence missing'; END IF;
 BEGIN
 UPDATE class_enrollments SET state='completed',ends_at=now() WHERE id=placement;
 RAISE EXCEPTION 'rollback fixture' USING ERRCODE='P0002';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 IF (SELECT count(*) FROM enrollment_lifecycle_events WHERE class_enrollment_id=placement)<>1 OR (SELECT state FROM class_enrollments WHERE id=placement)<>'active' THEN RAISE EXCEPTION 'rollback or no-op failed'; END IF;
 UPDATE class_enrollments SET state='completed',ends_at=now() WHERE id=placement;
 UPDATE enrollments SET state='completed',ends_at=now() WHERE id=parent;
 IF NOT EXISTS(SELECT 1 FROM enrollment_lifecycle_events WHERE enrollment_id=parent AND class_enrollment_id IS NULL AND revision=2 AND state='completed') THEN RAISE EXCEPTION 'program lifecycle missing'; END IF;
 BEGIN UPDATE enrollment_lifecycle_events SET state='pending' WHERE class_enrollment_id=placement; RAISE EXCEPTION 'history mutable';
 EXCEPTION WHEN check_violation THEN NULL; END;
 IF has_table_privilege('becomuna_api_runtime','public.enrollment_lifecycle_events','SELECT,INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'runtime history exposed'; END IF;
END $scenario$;
