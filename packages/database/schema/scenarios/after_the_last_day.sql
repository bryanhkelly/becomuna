-- Until when the learners of a class can finish and write once it has ended, and
-- who has to be an adult for it. Time cannot be moved through the API. Rolls back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('fd130000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Evening school','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(4),pg_temp.k(1),'Evening classes','community_learning','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES (pg_temp.k(20),'Adult','Fixture','active'),(pg_temp.k(21),'Minor','Fixture','active');
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date) VALUES
  (gen_random_uuid(),pg_temp.k(20),pg_temp.k(4),'Adult','1990-01-01'),(gen_random_uuid(),pg_temp.k(21),pg_temp.k(4),'Minor',(now()-interval '12 years')::date);
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(50),pg_temp.k(1),'Evening','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(51),pg_temp.k(50),1,'Fixture','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(52),pg_temp.k(50),'Evening','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(53),pg_temp.k(52),pg_temp.k(51),1,'{}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(54),pg_temp.k(4),pg_temp.k(53),'Evening','active');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity,starts_at,ends_at)
  SELECT pg_temp.k(100+n),pg_temp.k(54),title,state,'onsite',20,now()+starts,now()+ends FROM (VALUES
    (1,'going on, with a minor','active',interval '-30 days',interval '1 day'),
    (2,'ended, adults','active','-30 days','-13 days'),
    (3,'ended, with a minor','active','-30 days','-13 days'),
    (4,'ended long ago','active','-60 days','-15 days'),
    (5,'closed by staff','completed','-30 days','-1 day'),
    (6,'not started','active','1 day','30 days')) v(n,title,state,starts,ends);
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) SELECT pg_temp.k(200+n),pg_temp.k(n),pg_temp.k(54),'active',now()-interval '40 days' FROM generate_series(20,21) n;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
  SELECT gen_random_uuid(),pg_temp.k(100+c),pg_temp.k(200+p),pg_temp.k(p),'active','noncredit',now()-interval '30 days',pg_temp.k(54),pg_temp.k(4)
  FROM (VALUES (1,21),(2,20),(3,20),(3,21),(4,20),(5,20),(6,20)) v(c,p);
DO $$
DECLARE seen text;
BEGIN
  SELECT string_agg(c.title||': '||becomuna_auth.class_open_to_finish(c.id)||' '||becomuna_auth.class_open_to_write(c.id),E'\n' ORDER BY c.id) INTO seen
  FROM classes c WHERE c.deployment_id=pg_temp.k(54);
  IF seen IS DISTINCT FROM concat_ws(E'\n','going on, with a minor: true true','ended, adults: true true',
    'ended, with a minor: true false','ended long ago: false false','closed by staff: false false','not started: false false') THEN
    RAISE EXCEPTION 'open to finish and to write: %',seen; END IF;
  -- The end of the program place counts too.
  UPDATE deployments SET ends_at=now()-interval '15 days' WHERE id=pg_temp.k(54);
  IF becomuna_auth.class_open_to_finish(pg_temp.k(102)) THEN RAISE EXCEPTION 'open after the program ended'; END IF;
END $$;
SET LOCAL ROLE becomuna_app;
DO $$
BEGIN
  PERFORM becomuna_auth.class_open_to_write(pg_temp.k(103));
  RAISE EXCEPTION 'the app role can ask whether a class has a learner under 18';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
RESET ROLE;
ROLLBACK;
