-- My Learning: one entry for each class, exact hours, and nobody else's records. Fixtures roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('f9100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'North college','active'), (pg_temp.k(2),'South college','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(3),pg_temp.k(1),'North learning','school','active'), (pg_temp.k(4),pg_temp.k(2),'South learning','school','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES (pg_temp.k(10),'Nora','Fixture','active'), (pg_temp.k(11),'Omar','Fixture','active'), (pg_temp.k(12),'Vera','Fixture','active');
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(20),pg_temp.k(1),'Leadership','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(21),pg_temp.k(20),1,'Fixture','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(22),pg_temp.k(20),'Leadership','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(23),pg_temp.k(22),pg_temp.k(21),1,'{}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(24),pg_temp.k(3),pg_temp.k(23),'North run','active'), (pg_temp.k(25),pg_temp.k(4),pg_temp.k(23),'South run','active');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at) VALUES
  (pg_temp.k(30),pg_temp.k(24),'Begun twice','active','self_paced',now()-interval '40 days'),
  (pg_temp.k(31),pg_temp.k(25),'Finished','completed','self_paced',now()-interval '90 days');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES
  (pg_temp.k(40),pg_temp.k(10),pg_temp.k(24),'withdrawn',now()-interval '40 days'), (pg_temp.k(41),pg_temp.k(10),pg_temp.k(24),'active',now()-interval '20 days'),
  (pg_temp.k(42),pg_temp.k(10),pg_temp.k(25),'completed',now()-interval '90 days'), (pg_temp.k(43),pg_temp.k(11),pg_temp.k(24),'active',now()-interval '20 days');
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,ends_at,deployment_id,operation_id) VALUES
  (pg_temp.k(50),pg_temp.k(30),pg_temp.k(40),pg_temp.k(10),'withdrawn','noncredit',now()-interval '40 days',now()-interval '30 days',pg_temp.k(24),pg_temp.k(3)),
  (pg_temp.k(51),pg_temp.k(30),pg_temp.k(41),pg_temp.k(10),'active','noncredit',now()-interval '20 days',NULL,pg_temp.k(24),pg_temp.k(3)),
  (pg_temp.k(52),pg_temp.k(31),pg_temp.k(42),pg_temp.k(10),'completed','noncredit',now()-interval '90 days',now()-interval '10 days',pg_temp.k(25),pg_temp.k(4)),
  (pg_temp.k(53),pg_temp.k(30),pg_temp.k(43),pg_temp.k(11),'active','noncredit',now()-interval '20 days',NULL,pg_temp.k(24),pg_temp.k(3));
-- Only the evidence behind the hours is left out; the reads do not look at it.
SET LOCAL session_replication_role = replica;
INSERT INTO verified_learning_time(id,enrollment_id,class_enrollment_id,source_key,occurred_on,minutes,methodology,evidence_id,verified_by,verified_at,decision,supersedes_id,is_current)
SELECT pg_temp.k(60+n), pg_temp.k(en), pg_temp.k(ce), 'fixture-'||source, DATE '2026-11-01', minutes, 'fixture', pg_temp.k(90), pg_temp.k(12), now(), decision, pg_temp.k(60+earlier), current
FROM (VALUES (1,40,50,1,30,'verified',NULL,true), (2,41,51,2,45.5,'verified',NULL,true), (3,42,52,3,60,'verified',NULL,true),
  (4,42,NULL,4,15,'verified',NULL,true), (5,41,51,5,500,'verified',NULL,false), (6,41,51,5,0,'voided',5,true), (7,43,53,6,1000,'verified',NULL,true)) v(n,en,ce,source,minutes,decision,earlier,current);
SET LOCAL session_replication_role = origin;
INSERT INTO accounts(id,status) SELECT pg_temp.k(400+n),'active' FROM generate_series(10,12) n;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) SELECT pg_temp.k(500+n),pg_temp.k(400+n),pg_temp.k(n),'self',now()-interval '1 hour' FROM generate_series(10,12) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(600+n),pg_temp.k(400+n),'fixture-learning-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(500+n),now()-interval '1 minute',now(),'password' FROM generate_series(10,12) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(600+n),pg_temp.k(400+n),pg_temp.k(n),pg_temp.k(500+n),'self','self',now()-interval '1 minute' FROM generate_series(10,12) n;

CREATE FUNCTION pg_temp.same(got text, want text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION '%: expected "%", got "%"', why, want, got; END IF; END $$;
CREATE FUNCTION pg_temp.summary(n integer) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('becomuna.actor_person_id', pg_temp.k(n)::text, true);
  RETURN becomuna_auth.my_learning_summary(pg_temp.k(600+n), 'fixture-learning-'||n);
END $$;
CREATE FUNCTION pg_temp.classes(s jsonb) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(concat_ws('|', c->>'title', c->>'organizationName', c->>'state', trim_scale((c->>'confirmedMinutes')::numeric)), ', ' ORDER BY place)
  FROM jsonb_array_elements(s->'classes') WITH ORDINALITY x(c, place) $$;

-- A class begun twice is one class, with the hours of both times. Hours the
-- school withdrew are not counted; hours outside any class count in the total.
SELECT pg_temp.same(pg_temp.classes(pg_temp.summary(10)), 'Begun twice|North college|active|75.5, Finished|South college|completed|60', 'classes of both schools');
SELECT pg_temp.same(trim_scale((pg_temp.summary(10)->'totals'->>'confirmedMinutes')::numeric)::text, '150.5', 'all confirmed time');
SELECT pg_temp.same(pg_temp.summary(10)->'totals'->>'completed', '1', 'finished classes');
SELECT pg_temp.same(pg_temp.classes(pg_temp.summary(11)), 'Begun twice|North college|active|1000', 'another learner');
SELECT pg_temp.same(coalesce(pg_temp.classes(pg_temp.summary(12)), ''), '', 'someone who learns nowhere');

-- A session answers for its own person only.
DO $$
BEGIN
  PERFORM set_config('becomuna.actor_person_id', pg_temp.k(10)::text, true);
  PERFORM becomuna_auth.my_learning_summary(pg_temp.k(611), 'fixture-learning-11');
  RAISE EXCEPTION 'another person''s session was accepted';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;

-- The learner pages stay open to someone who left every program.
CREATE FUNCTION pg_temp.learner(n integer) RETURNS text LANGUAGE plpgsql AS $$
BEGIN PERFORM set_config('becomuna.actor_person_id', pg_temp.k(n)::text, true); RETURN (SELECT learner::text FROM becomuna_auth.actor_participation()); END $$;
UPDATE class_enrollments SET state='withdrawn', ends_at=now() WHERE id=pg_temp.k(53);
UPDATE enrollments SET state='withdrawn', ends_at=now() WHERE id=pg_temp.k(43);
SELECT pg_temp.same(pg_temp.learner(11), 'true', 'someone who left');
SELECT pg_temp.same(pg_temp.learner(12), 'false', 'someone who never enrolled');
ROLLBACK;
