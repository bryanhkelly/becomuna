-- Disposable rehearsal of the successor to 0239 using the real authorization
-- and graduation commands. Apply the candidate to the compiled schema first.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'Graduation confirmation acceptance needs a disposable database';
  END IF;
END $$;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('fd000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Graduation school','active'), (pg_temp.k(2),'Different school','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(3),pg_temp.k(1),'School program','school','active'), (pg_temp.k(4),pg_temp.k(2),'Other program','school','active');
INSERT INTO entity_refs(id,organization_id,operation_id,kind) VALUES
  (pg_temp.k(101),pg_temp.k(1),NULL,'organization'), (pg_temp.k(102),pg_temp.k(2),NULL,'organization'),
  (pg_temp.k(103),NULL,pg_temp.k(3),'operation'), (pg_temp.k(104),NULL,pg_temp.k(4),'operation');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  (pg_temp.k(10),'Registrar','Rehearsal','active'), (pg_temp.k(11),'Learner','Rehearsal','active'), (pg_temp.k(12),'Other','Learner','active');
INSERT INTO academic_student_records(id,person_id,institution_id,student_number,status)
VALUES (pg_temp.k(20),pg_temp.k(11),pg_temp.k(1),'G-1','active'), (pg_temp.k(21),pg_temp.k(12),pg_temp.k(2),'G-1','active');
INSERT INTO capabilities(id,code,name) VALUES (pg_temp.k(31),'institutional_academic_record','Official academic records') ON CONFLICT (code) DO NOTHING;
INSERT INTO operation_capabilities(id,operation_id,capability_id,capability_code,enabled)
SELECT pg_temp.k(32),pg_temp.k(3),id,code,true FROM capabilities WHERE code='institutional_academic_record';
INSERT INTO roles(id,code,name) VALUES (pg_temp.k(40),'graduation_test_registrar','Graduation registrar');
INSERT INTO permissions(id,code) VALUES (pg_temp.k(42),'issue_academic_record'),(pg_temp.k(43),'read_academic_record') ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id)
SELECT gen_random_uuid(),pg_temp.k(40),id FROM permissions WHERE code IN ('issue_academic_record','read_academic_record');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
VALUES (pg_temp.k(44),pg_temp.k(10),pg_temp.k(40),pg_temp.k(103),now()-interval '1 hour');
INSERT INTO accounts(id,status) VALUES (pg_temp.k(50),'active'),(pg_temp.k(51),'active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES
  (pg_temp.k(60),pg_temp.k(50),pg_temp.k(10),'self',now()-interval '1 hour'),
  (pg_temp.k(61),pg_temp.k(51),pg_temp.k(11),'self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
VALUES (pg_temp.k(70),pg_temp.k(50),'graduation-reg',now()+interval '1 hour',pg_temp.k(10),pg_temp.k(60),now()-interval '1 minute',now(),'password'),
  (pg_temp.k(71),pg_temp.k(51),'graduation-learner',now()+interval '1 hour',pg_temp.k(11),pg_temp.k(61),now()-interval '1 minute',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
VALUES (pg_temp.k(80),pg_temp.k(70),pg_temp.k(50),pg_temp.k(10),pg_temp.k(60),'self','self',now()-interval '1 minute'),
  (pg_temp.k(81),pg_temp.k(71),pg_temp.k(51),pg_temp.k(11),pg_temp.k(61),'self','self',now()-interval '1 minute');
SET LOCAL ROLE becomuna_app;
DO $scenario$
DECLARE
  op uuid:=pg_temp.k(3); student uuid:=pg_temp.k(20); sess uuid:=pg_temp.k(70);
  digest text:='graduation-reg'; math uuid; service uuid; original uuid:=pg_temp.k(200);
  updated uuid:=pg_temp.k(201); service_confirm uuid:=pg_temp.k(202);
  initial jsonb:='[{"title":"Mathematics","subject":"Math","credits":"4"},{"title":"Service hours"}]';
  display_only jsonb:='[{"title":"service hours"},{"title":"MATHEMATICS","subject":"math","credits":"4.00"}]';
BEGIN
  PERFORM set_config('becomuna.actor_person_id',pg_temp.k(10)::text,true);
  PERFORM set_config('becomuna.workspace_organization_id',pg_temp.k(1)::text,true);
  PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
  PERFORM set_config('becomuna.workspace_organization_wide','false',true);
  PERFORM becomuna_auth.publish_graduation_requirements(sess,digest,op,pg_temp.k(1001),initial);
  SELECT requirement_id INTO STRICT math FROM becomuna_auth.graduation_progress(student,op) WHERE title='Mathematics';
  SELECT requirement_id INTO STRICT service FROM becomuna_auth.graduation_progress(student,op) WHERE title='Service hours';
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.list_graduation_requirements(op) g
    CROSS JOIN LATERAL jsonb_array_elements(g.lines) line
    WHERE g.requirement_set_id = pg_temp.k(1001) AND line->>'title' = 'Mathematics'
      AND line->>'requirementId' = math::text) THEN
    RAISE EXCEPTION 'Authorized requirement list did not return stable identity';
  END IF;
  PERFORM becomuna_auth.confirm_graduation_requirement(sess,digest,original,op,student,math,pg_temp.k(1001),'Transfer evidence for four credits');
  PERFORM becomuna_auth.confirm_graduation_requirement(sess,digest,service_confirm,op,student,service,pg_temp.k(1001),'Verified service');
  IF NOT (SELECT eligible FROM becomuna_auth.graduation_eligibility(student,pg_temp.k(1001))) THEN
    RAISE EXCEPTION 'Initial confirmations must satisfy initial criteria';
  END IF;
  PERFORM becomuna_auth.publish_graduation_requirements(sess,digest,op,pg_temp.k(1002),display_only);
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.graduation_progress(student,op) WHERE requirement_id=math AND met AND confirmation_id=original)
     OR NOT EXISTS (SELECT 1 FROM becomuna_auth.graduation_progress(student,op) WHERE requirement_id=service AND met AND confirmation_id=service_confirm) THEN
    RAISE EXCEPTION 'Normalization/reorder invalidated presentation-only changes';
  END IF;
  -- An explicitly identified rename is presentation-only; it does not invent
  -- a new requirement or revive obsolete evidence.
  PERFORM becomuna_auth.publish_graduation_requirements(sess,digest,op,pg_temp.k(1007),
    jsonb_build_array(jsonb_build_object('title','Mathematics studies','subject','Math','credits','4','requirementId',math),
      jsonb_build_object('title','Community service','requirementId',service)));
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.graduation_progress(student,op) WHERE requirement_id=math AND title='Mathematics studies' AND met AND confirmation_id=original)
    OR NOT EXISTS (SELECT 1 FROM becomuna_auth.graduation_progress(student,op) WHERE requirement_id=service AND title='Community service' AND met AND confirmation_id=service_confirm) THEN
    RAISE EXCEPTION 'Stable-identity rename invalidated valid evidence';
  END IF;
  IF becomuna_auth.publish_graduation_requirements(sess,digest,op,pg_temp.k(1007),
    jsonb_build_array(jsonb_build_object('title','Mathematics studies','subject','Math','credits','4','requirementId',math),
      jsonb_build_object('title','Community service','requirementId',service))) <> 3 THEN
    RAISE EXCEPTION 'Exact publication replay did not return original version';
  END IF;
  BEGIN
    PERFORM becomuna_auth.publish_graduation_requirements(sess,digest,op,pg_temp.k(1007),
      jsonb_build_array(jsonb_build_object('title','Mathematics studies','subject','Math','credits','4','requirementId',service),
        jsonb_build_object('title','Community service','requirementId',math)));
    RAISE EXCEPTION 'Mismatched publication identity replay accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    PERFORM becomuna_auth.publish_graduation_requirements(sess,digest,op,pg_temp.k(1008),
      jsonb_build_array(jsonb_build_object('title','Foreign requirement','requirementId',pg_temp.k(9999))));
    RAISE EXCEPTION 'Unrecognized requirement identity accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- Keep IDs when renaming back while increasing credits.
  PERFORM becomuna_auth.publish_graduation_requirements(sess,digest,op,pg_temp.k(1003),
    jsonb_build_array(jsonb_build_object('title','Mathematics','subject','Math','credits','6','requirementId',math),
      jsonb_build_object('title','Service hours','requirementId',service)));
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.graduation_progress(student,op) WHERE requirement_id=math AND NOT met AND confirmation_id IS NULL)
    OR NOT EXISTS (SELECT 1 FROM becomuna_auth.graduation_progress(student,op) WHERE requirement_id=service AND met AND confirmation_id=service_confirm)
    OR (SELECT eligible FROM becomuna_auth.graduation_eligibility(student,pg_temp.k(1003))) THEN
    RAISE EXCEPTION 'Changed criteria retained a confirmation or invalidated unrelated evidence';
  END IF;
  BEGIN
    PERFORM becomuna_auth.record_graduation_decision(sess,digest,pg_temp.k(300),student,pg_temp.k(1003),'approved',NULL);
    RAISE EXCEPTION 'Approved with outdated criteria';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- An exact replay returns its original receipt, never restoring an old confirmation.
  IF becomuna_auth.confirm_graduation_requirement(sess,digest,original,op,student,math,pg_temp.k(1001),'Transfer evidence for four credits')<>original
    OR NOT EXISTS (SELECT 1 FROM becomuna_auth.graduation_progress(student,op) WHERE requirement_id=math AND NOT met) THEN
    RAISE EXCEPTION 'Exact replay changed current eligibility';
  END IF;
  BEGIN
    PERFORM becomuna_auth.confirm_graduation_requirement(sess,digest,original,op,student,math,pg_temp.k(1001),'Different note');
    RAISE EXCEPTION 'Changed replay accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  -- A screen rendered before the increased credits cannot confirm the new requirement.
  BEGIN
    PERFORM becomuna_auth.confirm_graduation_requirement(sess,digest,gen_random_uuid(),op,student,math,pg_temp.k(1002),'Stale screen');
    RAISE EXCEPTION 'Confirmation from retired set accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM becomuna_auth.confirm_graduation_requirement(sess,digest,gen_random_uuid(),op,student,math,NULL,'Missing observed set');
    RAISE EXCEPTION 'Confirmation without observed set accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM becomuna_auth.confirm_graduation_requirement(sess,digest,original,op,student,math,pg_temp.k(1003),'Transfer evidence for four credits');
    RAISE EXCEPTION 'Changed observed set accepted on replay';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    PERFORM becomuna_auth.confirm_graduation_requirement(sess,digest,gen_random_uuid(),op,student,math,'Legacy bypass');
    RAISE EXCEPTION 'Legacy signature accepted without observed set';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM becomuna_auth.confirm_graduation_requirement(sess,digest,updated,op,student,math,pg_temp.k(1003),'Transfer evidence for six credits');
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.graduation_progress(student,op) WHERE requirement_id=math AND met AND confirmation_id=updated) THEN
    RAISE EXCEPTION 'New assessment could not satisfy updated criteria';
  END IF;
  PERFORM becomuna_auth.publish_graduation_requirements(sess,digest,op,pg_temp.k(1004),initial);
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.graduation_progress(student,op) WHERE requirement_id=math AND NOT met AND confirmation_id IS NULL) THEN
    RAISE EXCEPTION 'Returning to prior criteria revived outdated evidence';
  END IF;
  PERFORM becomuna_auth.publish_graduation_requirements(sess,digest,op,pg_temp.k(1005),'[{"title":"Mathematics","subject":"Math","credits":"4"}]');
  PERFORM becomuna_auth.publish_graduation_requirements(sess,digest,op,pg_temp.k(1006),initial);
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.graduation_progress(student,op) WHERE requirement_id=service AND NOT met AND confirmation_id IS NULL) THEN
    RAISE EXCEPTION 'Removing and restoring requirement revived evidence';
  END IF;
  PERFORM becomuna_auth.confirm_graduation_requirement(sess,digest,pg_temp.k(203),op,student,service,pg_temp.k(1006),'Current service evidence');
  -- Reusing the old title for a genuinely new item must not duplicate or
  -- inherit an identity claimed explicitly by the renamed item.
  PERFORM becomuna_auth.publish_graduation_requirements(sess,digest,op,pg_temp.k(1009),
    jsonb_build_array(jsonb_build_object('title','Mathematics','subject','Math','credits','4','requirementId',math),
      jsonb_build_object('title','Service hours'),
      jsonb_build_object('title','Community service','requirementId',service)));
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.graduation_progress(student,op)
      WHERE requirement_id=service AND title='Community service' AND met AND confirmation_id=pg_temp.k(203))
    OR NOT EXISTS (SELECT 1 FROM becomuna_auth.graduation_progress(student,op)
      WHERE requirement_id<>service AND title='Service hours' AND NOT met AND confirmation_id IS NULL) THEN
    RAISE EXCEPTION 'A newly reused title inherited the renamed item identity or evidence';
  END IF;
  BEGIN
    PERFORM becomuna_auth.publish_graduation_requirements(sess,digest,op,pg_temp.k(1010),
      jsonb_build_array(jsonb_build_object('title','First title','requirementId',service),
        jsonb_build_object('title','Second title','requirementId',service)));
    RAISE EXCEPTION 'Duplicate supplied requirement identity accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM becomuna_auth.confirm_graduation_requirement(sess,digest,gen_random_uuid(),op,pg_temp.k(21),math,pg_temp.k(1009),'Cross-tenant');
    RAISE EXCEPTION 'Cross-tenant confirmation accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id',pg_temp.k(11)::text,true);
  BEGIN
    PERFORM becomuna_auth.confirm_graduation_requirement(pg_temp.k(71),'graduation-learner',gen_random_uuid(),op,student,math,pg_temp.k(1009),'Self-confirmation');
    RAISE EXCEPTION 'Learner confirmed their own requirement';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $scenario$;
RESET ROLE;
DO $$ BEGIN
  IF (SELECT count(*) FROM graduation_confirmations c JOIN requirement_versions v ON v.id=c.requirement_version_id
      JOIN graduation_requirement_lines line ON line.requirement_version_id=v.id AND line.graduation_requirement_id=c.requirement_set_id
      WHERE c.operation_id=pg_temp.k(3) AND c.invalidated_at IS NOT NULL AND c.requirement_id=v.requirement_id) <> 3 THEN
    RAISE EXCEPTION 'Historical confirmation provenance was not preserved';
  END IF;
END $$;
ROLLBACK;
