-- Canonical 0175 learning requirement automation on the synthetic core
-- fixture: a new program enrollment is assigned its offering's requirements,
-- a new current class outcome meets the requirement it matches, a superseded
-- outcome does not, and provisioning again keeps the live assignment. Rolls
-- back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'learning requirement automation acceptance requires a disposable test database';
  END IF;
END $guard$;

-- A learner new to the fixture, and a competency requirement of the fixture
-- offering version (Harbor AI cohort, deployed as the June 2026 cohort).
INSERT INTO persons(id,given_name,family_name,status) VALUES
 ('17500000-0000-4000-8000-000000000001','Lea','Learner','active');
INSERT INTO competencies(id,owner_id,code,title) VALUES
 ('17500000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000001','automation-a','Automation A'),
 ('17500000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','automation-b','Automation B');
INSERT INTO competency_versions(id,competency_id,revision,criteria,state) VALUES
 ('17500000-0000-4000-8000-000000000020','17500000-0000-4000-8000-000000000010',1,'{}','published'),
 ('17500000-0000-4000-8000-000000000021','17500000-0000-4000-8000-000000000011',1,'{}','published');
INSERT INTO learning_requirements(id,offering_version_id,competency_version_id,rule) VALUES
 ('17500000-0000-4000-8000-000000000030','00000000-0000-4000-8000-000000000008',
  '17500000-0000-4000-8000-000000000020','{"title":"Automation A"}'),
 ('17500000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000008',
  '17500000-0000-4000-8000-000000000021','{"title":"Automation B"}');

-- Enrolling assigns both requirements.
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES
 ('17500000-0000-4000-8000-000000000040','17500000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000009','active',now());
DO $enrolled$
BEGIN
  IF (SELECT count(*) FROM learner_requirement_assignments
      WHERE enrollment_id='17500000-0000-4000-8000-000000000040'
        AND requirement_id IN ('17500000-0000-4000-8000-000000000030','17500000-0000-4000-8000-000000000031')
        AND state='assigned' AND assigned_by IS NULL) <> 2
  THEN RAISE EXCEPTION 'enrolling did not assign the offering requirements'; END IF;
  -- Every requirement of the offering is assigned, not only these two.
  IF EXISTS (
    SELECT 1 FROM learning_requirements r
    WHERE r.offering_version_id='00000000-0000-4000-8000-000000000008'
      AND NOT EXISTS (SELECT 1 FROM learner_requirement_assignments a
                      WHERE a.enrollment_id='17500000-0000-4000-8000-000000000040'
                        AND a.requirement_id=r.id)
  ) THEN RAISE EXCEPTION 'an offering requirement was not assigned'; END IF;
  -- Provisioning again keeps the live assignments; the registrar command
  -- calls this helper, which no migration created before 0175.
  IF (SELECT count(*) FROM becomuna_auth.provision_learning_requirements_for_enrollment(
        '17500000-0000-4000-8000-000000000040', NULL)
      WHERE requirement_id IN ('17500000-0000-4000-8000-000000000030','17500000-0000-4000-8000-000000000031')) <> 2
    OR (SELECT count(*) FROM learner_requirement_assignments
        WHERE enrollment_id='17500000-0000-4000-8000-000000000040'
          AND requirement_id='17500000-0000-4000-8000-000000000030') <> 1
  THEN RAISE EXCEPTION 'provisioning again duplicated an assignment'; END IF;
END
$enrolled$;

-- A withdrawn enrollment is not provisioned.
INSERT INTO persons(id,given_name,family_name,status) VALUES
 ('17500000-0000-4000-8000-000000000002','Wes','Withdrawn','active');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at,ends_at) VALUES
 ('17500000-0000-4000-8000-000000000041','17500000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000009','withdrawn',now()-interval '2 days',now()-interval '1 day');
DO $withdrawn$
BEGIN
  IF EXISTS (SELECT 1 FROM learner_requirement_assignments
             WHERE enrollment_id='17500000-0000-4000-8000-000000000041')
  THEN RAISE EXCEPTION 'a withdrawn enrollment was provisioned'; END IF;
END
$withdrawn$;

-- A current class outcome meets the requirement it matches, and only that.
-- Its own Class in the fixture deployment: the fixture Classes are full by
-- the time this scenario runs.
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity,starts_at) VALUES
 ('17500000-0000-4000-8000-000000000070','00000000-0000-4000-8000-000000000009',
  'Automation practice','active','onsite',10,now());
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES
 ('17500000-0000-4000-8000-000000000050','17500000-0000-4000-8000-000000000070',
  '17500000-0000-4000-8000-000000000040','17500000-0000-4000-8000-000000000001',
  'active','noncredit',now(),'00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-000000000004');
INSERT INTO class_outcomes(id,class_enrollment_id,class_id,kind,result,actor_id,decided_at) VALUES
 ('17500000-0000-4000-8000-000000000060','17500000-0000-4000-8000-000000000050',
  '17500000-0000-4000-8000-000000000070','completion',
  '{"competencyVersionId":"17500000-0000-4000-8000-000000000020"}',
  '00000000-0000-4000-8000-00000000000c',now());
DO $outcome$
BEGIN
  IF (SELECT state FROM learner_requirement_assignments
      WHERE enrollment_id='17500000-0000-4000-8000-000000000040'
        AND requirement_id='17500000-0000-4000-8000-000000000030') <> 'satisfied'
    OR (SELECT outcome_id FROM learner_requirement_assignments
        WHERE enrollment_id='17500000-0000-4000-8000-000000000040'
          AND requirement_id='17500000-0000-4000-8000-000000000030')
       IS DISTINCT FROM '17500000-0000-4000-8000-000000000060'::uuid
  THEN RAISE EXCEPTION 'a matching outcome did not meet its requirement'; END IF;
  IF (SELECT state FROM learner_requirement_assignments
      WHERE enrollment_id='17500000-0000-4000-8000-000000000040'
        AND requirement_id='17500000-0000-4000-8000-000000000031') <> 'assigned'
  THEN RAISE EXCEPTION 'an outcome met a requirement it does not match'; END IF;
END
$outcome$;

-- An outcome recorded as not current changes nothing.
INSERT INTO class_outcomes(id,class_enrollment_id,class_id,kind,result,actor_id,decided_at,is_current) VALUES
 ('17500000-0000-4000-8000-000000000061','17500000-0000-4000-8000-000000000050',
  '17500000-0000-4000-8000-000000000070','pass_fail',
  '{"competencyVersionId":"17500000-0000-4000-8000-000000000021"}',
  '00000000-0000-4000-8000-00000000000c',now(),false);
DO $not_current$
BEGIN
  IF (SELECT state FROM learner_requirement_assignments
      WHERE enrollment_id='17500000-0000-4000-8000-000000000040'
        AND requirement_id='17500000-0000-4000-8000-000000000031') <> 'assigned'
  THEN RAISE EXCEPTION 'an outcome that is not current met a requirement'; END IF;
  IF has_function_privilege('public','becomuna_auth.provision_learning_requirements_for_enrollment(uuid,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.provision_learning_requirements_for_enrollment(uuid,uuid)','EXECUTE')
  THEN RAISE EXCEPTION 'execute privilege mismatch'; END IF;
END
$not_current$;
ROLLBACK;
