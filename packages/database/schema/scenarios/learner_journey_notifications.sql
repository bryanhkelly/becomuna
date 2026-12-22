-- Canonical 0173 learner journeys on the synthetic core fixture: a learner's
-- own program reads, recording a requirement met only with a matching
-- outcome, information-request cancellation returning an application to
-- review, and the notifications each change sends. Rolls back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'learner journey acceptance requires a disposable test database';
  END IF;
END $guard$;

-- Owner-only fixture helper: an authenticated self session for a person,
-- optionally holding an operation-scoped role with one permission.
CREATE FUNCTION pg_temp.journey_session(p_person uuid, p_label text, p_role text, p_permission text)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE acct uuid:=gen_random_uuid(); self_grant uuid:=gen_random_uuid();
 sess uuid:=gen_random_uuid(); role_ref uuid; perm uuid; scope_ref uuid;
BEGIN
 IF p_role IS NOT NULL THEN
  INSERT INTO roles(id,code,name) VALUES(gen_random_uuid(),p_role,p_role) ON CONFLICT ON CONSTRAINT roles_code_key DO NOTHING;
  SELECT r.id INTO STRICT role_ref FROM roles r WHERE r.code=p_role;
  INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),p_permission) ON CONFLICT ON CONSTRAINT permissions_code_key DO NOTHING;
  SELECT p.id INTO STRICT perm FROM permissions p WHERE p.code=p_permission;
  INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),role_ref,perm) ON CONFLICT DO NOTHING;
  SELECT e.id INTO scope_ref FROM entity_refs e
  WHERE e.kind='operation' AND e.operation_id='00000000-0000-4000-8000-000000000004'
  ORDER BY e.created_at, e.id LIMIT 1;
  IF scope_ref IS NULL THEN RAISE EXCEPTION 'operation scope fixture missing'; END IF;
  INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
  VALUES(gen_random_uuid(),p_person,role_ref,scope_ref,now()-interval '1 hour');
 END IF;
 INSERT INTO accounts(id,status) VALUES(acct,'active');
 INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
 VALUES(self_grant,acct,p_person,'self',now()-interval '1 hour');
 INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,
  authenticated_at,last_activity_at,authentication_method)
 VALUES(sess,acct,p_label,now()+interval '1 hour',p_person,self_grant,now()-interval '1 minute',now(),'password');
 INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
 VALUES(gen_random_uuid(),sess,acct,p_person,self_grant,'self','self',now()-interval '1 minute');
 RETURN sess;
END $$;

CREATE TEMP TABLE journey_fixture(kind text PRIMARY KEY, person_id uuid, session_id uuid);
GRANT SELECT ON journey_fixture TO becomuna_app;
-- Ada learns; a new registrar holds write_enrollment over the operation.
INSERT INTO persons(id,given_name,family_name,status) VALUES
 ('16600000-0000-4000-8000-000000000001','Rae','Registrar','active');
INSERT INTO journey_fixture VALUES
 ('learner','00000000-0000-4000-8000-00000000000b',
  pg_temp.journey_session('00000000-0000-4000-8000-00000000000b','journey-learner',NULL,NULL)),
 ('registrar','16600000-0000-4000-8000-000000000001',
  pg_temp.journey_session('16600000-0000-4000-8000-000000000001','journey-registrar','journey_registrar','write_enrollment'));

-- Two competency requirements of the fixture offering, both assigned to
-- Ada's program enrollment, and one current outcome that meets only the
-- first. The outcome exists before the assignments, so nothing reconciles
-- it automatically.
INSERT INTO competencies(id,owner_id,code,title) VALUES
 ('16600000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000001','journey-a','Journey A'),
 ('16600000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','journey-b','Journey B');
INSERT INTO competency_versions(id,competency_id,revision,criteria,state) VALUES
 ('16600000-0000-4000-8000-000000000020','16600000-0000-4000-8000-000000000010',1,'{}','published'),
 ('16600000-0000-4000-8000-000000000021','16600000-0000-4000-8000-000000000011',1,'{}','published');
INSERT INTO learning_requirements(id,offering_version_id,competency_version_id,rule) VALUES
 ('16600000-0000-4000-8000-000000000030','00000000-0000-4000-8000-000000000008',
  '16600000-0000-4000-8000-000000000020','{"title":"Prompting basics"}'),
 ('16600000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000008',
  '16600000-0000-4000-8000-000000000021','{"title":"Responsible use"}');
-- Earlier scenarios may already have given Ada's class enrollment a root
-- outcome of some kinds (one root per kind), and the match does not depend
-- on the kind, so the outcome takes the first kind she does not have yet.
INSERT INTO class_outcomes(id,class_enrollment_id,class_id,kind,result,actor_id,decided_at)
SELECT '16600000-0000-4000-8000-000000000040','00000000-0000-4000-8000-000000000012',
  '00000000-0000-4000-8000-000000000010',free.kind,
  '{"competencyVersionId":"16600000-0000-4000-8000-000000000020"}',
  '00000000-0000-4000-8000-00000000000c',now()-interval '1 hour'
FROM (
  SELECT k.kind FROM unnest(ARRAY['completion','pass_fail','mastery_summary']) WITH ORDINALITY AS k(kind, n)
  WHERE NOT EXISTS (
    SELECT 1 FROM class_outcomes co
    WHERE co.class_enrollment_id='00000000-0000-4000-8000-000000000012'
      AND co.kind=k.kind AND (co.supersedes_id IS NULL OR co.is_current))
  ORDER BY k.n LIMIT 1
) free;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM class_outcomes WHERE id='16600000-0000-4000-8000-000000000040') THEN
    RAISE EXCEPTION 'no free outcome kind left on the fixture class enrollment';
  END IF;
END $$;
INSERT INTO learner_requirement_assignments(id,enrollment_id,requirement_id,state) VALUES
 ('16600000-0000-4000-8000-000000000050','00000000-0000-4000-8000-000000000011',
  '16600000-0000-4000-8000-000000000030','assigned'),
 ('16600000-0000-4000-8000-000000000051','00000000-0000-4000-8000-000000000011',
  '16600000-0000-4000-8000-000000000031','assigned');

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
DO $learner$
DECLARE
  learner_session uuid := (SELECT session_id FROM journey_fixture WHERE kind='learner');
  enrollment constant uuid := '00000000-0000-4000-8000-000000000011';
  outcome constant uuid := '16600000-0000-4000-8000-000000000040';
  met constant uuid := '16600000-0000-4000-8000-000000000050';
  unmet constant uuid := '16600000-0000-4000-8000-000000000051';
  failed boolean;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM becomuna_auth.my_program_enrollments(101,NULL)
    WHERE enrollment_id=enrollment AND is_self AND deployment_name='June 2026 cohort'
      AND offering_title='Harbor AI cohort' AND class_placements>=1
  ) THEN RAISE EXCEPTION 'learner program enrollment read mismatch'; END IF;
  IF (SELECT count(*) FROM becomuna_auth.my_enrollment_requirements(enrollment,101,NULL)
      WHERE assignment_id IN (met, unmet)) <> 2
    OR NOT EXISTS (
      SELECT 1 FROM becomuna_auth.my_enrollment_requirements(enrollment,101,NULL)
      WHERE assignment_id=met AND rule->>'title'='Prompting basics'
    )
  THEN RAISE EXCEPTION 'learner requirement read mismatch'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM becomuna_auth.my_enrollment_outcome_options(enrollment)
    WHERE outcome_id=outcome AND meets_assignment_ids=ARRAY[met]
  ) THEN RAISE EXCEPTION 'outcome options mismatch'; END IF;

  -- An outcome that does not meet the requirement is refused for a learner.
  failed := false;
  BEGIN
    PERFORM becomuna_auth.transition_learner_requirement_assignment(
      learner_session,'journey-learner',unmet,'assigned','satisfied',outcome);
  EXCEPTION WHEN check_violation THEN failed := true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'learner met a requirement with a non-matching outcome'; END IF;
  -- Waiving stays a staff decision.
  failed := false;
  BEGIN
    PERFORM becomuna_auth.transition_learner_requirement_assignment(
      learner_session,'journey-learner',unmet,'assigned','waived',NULL);
  EXCEPTION WHEN insufficient_privilege THEN failed := true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'learner waived a requirement'; END IF;
  -- The matching outcome meets it.
  IF (SELECT state FROM becomuna_auth.transition_learner_requirement_assignment(
      learner_session,'journey-learner',met,'assigned','satisfied',outcome)) <> 'satisfied'
  THEN RAISE EXCEPTION 'learner could not record a matching outcome'; END IF;
END
$learner$;

-- People unrelated to Ada read none of it.
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000000014',true);
DO $unrelated$
BEGIN
  IF EXISTS (SELECT 1 FROM becomuna_auth.my_program_enrollments(101,NULL)
             WHERE enrollment_id='00000000-0000-4000-8000-000000000011')
    OR EXISTS (SELECT 1 FROM becomuna_auth.my_enrollment_requirements('00000000-0000-4000-8000-000000000011',101,NULL))
    OR EXISTS (SELECT 1 FROM becomuna_auth.my_enrollment_outcome_options('00000000-0000-4000-8000-000000000011'))
    OR EXISTS (SELECT 1 FROM becomuna_auth.my_admission_applications(101,NULL)
               WHERE person_id='00000000-0000-4000-8000-00000000000b')
  THEN RAISE EXCEPTION 'unrelated person read a learner journey'; END IF;
END
$unrelated$;

RESET ROLE;
DO $requirement_notice$
BEGIN
  IF (SELECT state FROM learner_requirement_assignments
      WHERE id='16600000-0000-4000-8000-000000000051') <> 'assigned'
    OR (SELECT outcome_id FROM learner_requirement_assignments
        WHERE id='16600000-0000-4000-8000-000000000050') <> '16600000-0000-4000-8000-000000000040'
  THEN RAISE EXCEPTION 'requirement persistence mismatch'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM notifications
    WHERE person_id='00000000-0000-4000-8000-00000000000b'
      AND payload->>'event'='requirement.changed'
      AND payload->>'assignmentId'='16600000-0000-4000-8000-000000000050'
      AND payload->>'state'='satisfied' AND payload->>'family'='false'
  ) THEN RAISE EXCEPTION 'requirement notification missing'; END IF;
END
$requirement_notice$;

-- An application under review: a registrar asks for information, then
-- cancels the request; the application returns to review with its
-- submission time.
INSERT INTO applications(id,deployment_id,person_id,submitted_at,state) VALUES
 ('16600000-0000-4000-8000-000000000060','00000000-0000-4000-8000-000000000009',
  '00000000-0000-4000-8000-00000000000b',now()-interval '2 days','under_review');

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','16600000-0000-4000-8000-000000000001',true);
DO $registrar$
DECLARE
  registrar_session uuid := (SELECT session_id FROM journey_fixture WHERE kind='registrar');
  application constant uuid := '16600000-0000-4000-8000-000000000060';
  request constant uuid := '16600000-0000-4000-8000-000000000061';
BEGIN
  IF (SELECT application_state FROM becomuna_auth.request_admission_application_information(
      registrar_session,'journey-registrar',application,request,'Please add a reference.')) <> 'draft'
  THEN RAISE EXCEPTION 'information request did not return the application'; END IF;
  IF (SELECT application_state FROM becomuna_auth.cancel_admission_application_information_request(
      registrar_session,'journey-registrar',request)) <> 'under_review'
  THEN RAISE EXCEPTION 'cancelled request left the application as a draft'; END IF;
END
$registrar$;

SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
DO $applicant$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM becomuna_auth.my_admission_applications(101,NULL)
    WHERE application_id='16600000-0000-4000-8000-000000000060' AND is_self
      AND application_state='under_review' AND open_information_requests=0
      AND deployment_name='June 2026 cohort'
  ) THEN RAISE EXCEPTION 'applicant application read mismatch'; END IF;
END
$applicant$;

RESET ROLE;
DO $persisted$
BEGIN
  IF (SELECT submitted_at FROM applications WHERE id='16600000-0000-4000-8000-000000000060') IS NULL
  THEN RAISE EXCEPTION 'submission time was lost'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM notifications
    WHERE person_id='00000000-0000-4000-8000-00000000000b'
      AND payload->>'event'='admission.information.requested'
      AND payload->>'requestId'='16600000-0000-4000-8000-000000000061'
  ) THEN RAISE EXCEPTION 'information request notification missing'; END IF;
  IF has_function_privilege('public','becomuna_auth.my_program_enrollments(integer,uuid)','EXECUTE')
    OR NOT has_function_privilege('becomuna_app','becomuna_auth.my_program_enrollments(integer,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.outcome_meets_learning_requirement(uuid,uuid)','EXECUTE')
  THEN RAISE EXCEPTION 'execute privilege mismatch'; END IF;
END
$persisted$;
ROLLBACK;
