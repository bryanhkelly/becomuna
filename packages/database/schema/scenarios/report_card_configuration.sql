-- Canonical 0057 report card configuration, teacher checkpoint and
-- authorization acceptance on the synthetic core fixture. Rolls back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'report card acceptance requires a disposable test database';
  END IF;
END $guard$;

-- Owner-only fixture helper: a person with an operation-scoped role carrying
-- the given permissions and an authenticated self session (digest = label).
CREATE FUNCTION pg_temp.report_card_actor(p_label text, p_permissions text[])
RETURNS TABLE(person_id uuid, session_id uuid) LANGUAGE plpgsql AS $$
DECLARE person uuid:=gen_random_uuid(); acct uuid:=gen_random_uuid(); self_grant uuid:=gen_random_uuid();
 sess uuid:=gen_random_uuid(); role_id uuid:=gen_random_uuid(); wanted text; perm uuid;
BEGIN
 INSERT INTO persons(id,given_name,family_name,status) VALUES(person,'Synthetic',p_label,'active');
 IF cardinality(p_permissions)>0 THEN
  INSERT INTO roles(id,code,name) VALUES(role_id,'report_card_'||role_id,'Report card acceptance');
  FOREACH wanted IN ARRAY p_permissions LOOP
   INSERT INTO permissions AS p(id,code) VALUES(gen_random_uuid(),wanted) ON CONFLICT ON CONSTRAINT permissions_code_key DO NOTHING;
   SELECT p.id INTO STRICT perm FROM permissions p WHERE p.code=wanted;
   INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),role_id,perm);
  END LOOP;
  INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
  VALUES(gen_random_uuid(),person,role_id,'00000000-0000-4000-8000-0000000000a4',now()-interval '1 hour');
 END IF;
 INSERT INTO accounts(id,status) VALUES(acct,'active');
 INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
 VALUES(self_grant,acct,person,'self',now()-interval '1 hour');
 INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,
  authenticated_at,last_activity_at,authentication_method)
 VALUES(sess,acct,p_label,now()+interval '1 hour',person,self_grant,now()-interval '1 minute',now(),'password');
 INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
 VALUES(gen_random_uuid(),sess,acct,person,self_grant,'self','self',now()-interval '1 minute');
 RETURN QUERY SELECT person,sess;
END $$;

CREATE TEMP TABLE report_card_fixture(kind text PRIMARY KEY, person_id uuid, session_id uuid);
INSERT INTO report_card_fixture SELECT 'registrar',* FROM pg_temp.report_card_actor('report-card-registrar',ARRAY['issue_academic_record']);
INSERT INTO report_card_fixture SELECT 'teacher',* FROM pg_temp.report_card_actor('report-card-teacher',ARRAY['write_gradebook']);
INSERT INTO report_card_fixture SELECT 'outsider',* FROM pg_temp.report_card_actor('report-card-outsider',ARRAY[]::text[]);
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from)
SELECT gen_random_uuid(),'00000000-0000-4000-8000-000000000010',person_id,'teacher',now()-interval '1 hour'
FROM report_card_fixture WHERE kind='teacher';
INSERT INTO academic_years(id,operation_id,name,starts_on,ends_on)
VALUES('5c000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004','Synthetic year',
 date_trunc('year',now())::date,(date_trunc('year',now())+interval '1 year - 1 day')::date);
INSERT INTO academic_terms(id,year_id,name,starts_on,ends_on)
VALUES('5c000000-0000-4000-8000-000000000002','5c000000-0000-4000-8000-000000000001','Synthetic term',
 date_trunc('year',now())::date,(date_trunc('year',now())+interval '1 year - 1 day')::date);
GRANT SELECT ON report_card_fixture TO becomuna_app;

SET LOCAL ROLE becomuna_app;
DO $scenario$
DECLARE
 op uuid:='00000000-0000-4000-8000-000000000004';
 cls uuid:='00000000-0000-4000-8000-000000000010';
 term uuid:='5c000000-0000-4000-8000-000000000002';
 period uuid:='5c000000-0000-4000-8000-000000000010';
 checkpoint uuid:='5c000000-0000-4000-8000-000000000011';
 binding uuid:='5c000000-0000-4000-8000-000000000012';
 letter_bands jsonb:='[{"label":"A","minPercent":90},{"label":"B","minPercent":80},{"label":"C","minPercent":0}]';
 starts date:=date_trunc('year',now())::date;
 registrar uuid; teacher uuid; outsider uuid;
 reg_p uuid; tea_p uuid; out_p uuid;
BEGIN
 SELECT session_id INTO STRICT registrar FROM report_card_fixture WHERE kind='registrar';
 SELECT session_id INTO STRICT teacher FROM report_card_fixture WHERE kind='teacher';
 SELECT session_id INTO STRICT outsider FROM report_card_fixture WHERE kind='outsider';
 SELECT person_id INTO STRICT reg_p FROM report_card_fixture WHERE kind='registrar';
 SELECT person_id INTO STRICT tea_p FROM report_card_fixture WHERE kind='teacher';
 SELECT person_id INTO STRICT out_p FROM report_card_fixture WHERE kind='outsider';
 PERFORM set_config('becomuna.workspace_organization_id','00000000-0000-4000-8000-000000000001',true);
 PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
 PERFORM set_config('becomuna.workspace_organization_wide','false',true);

 -- Grading periods: validated, idempotent on exact replay, conflict on change.
 BEGIN
  PERFORM set_config('becomuna.actor_person_id',out_p::text,true);
  PERFORM becomuna_auth.create_report_card_period(outsider,'report-card-outsider',op,period,term,'q1','Quarter one',
   starts,starts+89,NULL,NULL);
  RAISE EXCEPTION 'outsider created a grading period';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM set_config('becomuna.actor_person_id',reg_p::text,true);
  PERFORM becomuna_auth.create_report_card_period(registrar,'report-card-registrar',op,period,term,'q1','Quarter one',
   starts+89,starts,NULL,NULL);
  RAISE EXCEPTION 'inverted grading period accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM set_config('becomuna.actor_person_id',reg_p::text,true);
 IF becomuna_auth.create_report_card_period(registrar,'report-card-registrar',op,period,term,'q1','Quarter one',
   starts,starts+89,NULL,NULL)<>period
 OR becomuna_auth.create_report_card_period(registrar,'report-card-registrar',op,period,term,'q1','Quarter one',
   starts,starts+89,NULL,NULL)<>period THEN RAISE EXCEPTION 'grading period receipt mismatch'; END IF;
 BEGIN
  PERFORM set_config('becomuna.actor_person_id',reg_p::text,true);
  PERFORM becomuna_auth.create_report_card_period(registrar,'report-card-registrar',op,period,term,'q1','Renamed quarter',
   starts,starts+89,NULL,NULL);
  RAISE EXCEPTION 'changed grading period replay accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 PERFORM set_config('becomuna.actor_person_id',reg_p::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_report_card_periods(registrar,'report-card-registrar',op,50,NULL)
   WHERE period_id=period AND title='Quarter one') THEN RAISE EXCEPTION 'grading period not listed'; END IF;

 -- Class checkpoint windows resolve in an explicit valid zone.
 BEGIN
  PERFORM set_config('becomuna.actor_person_id',reg_p::text,true);
  PERFORM becomuna_auth.create_report_card_checkpoint(registrar,'report-card-registrar',op,cls,checkpoint,period,
   'q1-final','Quarter one','final','Not/AZone');
  RAISE EXCEPTION 'invalid checkpoint timezone accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM set_config('becomuna.actor_person_id',reg_p::text,true);
 IF becomuna_auth.create_report_card_checkpoint(registrar,'report-card-registrar',op,cls,checkpoint,period,
   'q1-final','Quarter one','final','America/Chicago')<>checkpoint THEN RAISE EXCEPTION 'checkpoint receipt mismatch'; END IF;
 PERFORM set_config('becomuna.actor_person_id',reg_p::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_report_card_checkpoints(registrar,'report-card-registrar',op,cls,50,NULL)
   WHERE checkpoint_id=checkpoint AND period_id=period AND kind='final'
     AND window_start=(starts::timestamp AT TIME ZONE 'America/Chicago'))
 THEN RAISE EXCEPTION 'checkpoint window not listed in the chosen zone'; END IF;

 -- Policies require well-formed descending bands with a zero floor.
 BEGIN
  PERFORM set_config('becomuna.actor_person_id',reg_p::text,true);
  PERFORM becomuna_auth.configure_class_period_grading_policy(registrar,'report-card-registrar',op,cls,binding,
   gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'Synthetic letters',
   '[{"label":"A","minPercent":90}]',now()-interval '1 year',now()+interval '1 year');
  RAISE EXCEPTION 'bands without a zero floor accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM set_config('becomuna.actor_person_id',reg_p::text,true);
 IF becomuna_auth.configure_class_period_grading_policy(registrar,'report-card-registrar',op,cls,binding,
   '5c000000-0000-4000-8000-000000000013','5c000000-0000-4000-8000-000000000014',
   '5c000000-0000-4000-8000-000000000015','5c000000-0000-4000-8000-000000000016','Synthetic letters',
   letter_bands,date_trunc('year',now()),date_trunc('year',now())+interval '1 year')<>binding
 THEN RAISE EXCEPTION 'policy receipt mismatch'; END IF;
 PERFORM set_config('becomuna.actor_person_id',reg_p::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.list_class_period_grading_policies(registrar,'report-card-registrar',op,cls,50,NULL) p
   WHERE binding_id=binding AND method='total_points' AND p.bands=letter_bands)
 THEN RAISE EXCEPTION 'configured policy not listed'; END IF;

 -- Teachers see only their assigned Class checkpoints; others are denied.
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.teacher_report_card_checkpoints(teacher,'report-card-teacher',cls,50,NULL)
   WHERE checkpoint_id=checkpoint AND period_title='Quarter one') THEN RAISE EXCEPTION 'teacher checkpoint missing'; END IF;
 BEGIN
  PERFORM set_config('becomuna.actor_person_id',out_p::text,true);
  PERFORM becomuna_auth.teacher_report_card_checkpoints(outsider,'report-card-outsider',cls,50,NULL);
  RAISE EXCEPTION 'outsider read teacher checkpoints';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM set_config('becomuna.actor_person_id',reg_p::text,true);
  PERFORM becomuna_auth.teacher_report_card_checkpoints(registrar,'report-card-registrar',cls,50,NULL);
  RAISE EXCEPTION 'unassigned registrar read teacher checkpoints';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- The fixture enrollment is noncredit, so no grade rows are previewed or
 -- publishable; nothing is inferred for learners outside the credit roster.
 PERFORM set_config('becomuna.actor_person_id',tea_p::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.preview_teacher_period_grades(teacher,'report-card-teacher',cls,checkpoint,50,NULL))
 THEN RAISE EXCEPTION 'noncredit enrollment previewed for a report card'; END IF;
 PERFORM set_config('becomuna.actor_person_id',reg_p::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.report_card_period_preview(registrar,'report-card-registrar',op,cls,checkpoint,50,NULL))
 THEN RAISE EXCEPTION 'noncredit enrollment offered for publication'; END IF;
END
$scenario$;
RESET ROLE;
ROLLBACK;
