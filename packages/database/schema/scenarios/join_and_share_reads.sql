-- 0272 on the synthetic core fixture. What the reads offer is what the 0270
-- commands accept: every offered teacher can be shared with until the offered
-- end and no longer, everyone else is refused, and a pair already shared is
-- gone from the list. A teacher reads their own shares only. The running
-- session is named only to a learner who may join it, and only that learner's
-- own online connection reports contact. Rolls back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'join and share acceptance requires a disposable test database';
  END IF;
END $guard$;

INSERT INTO entity_refs(id,organization_id,kind)
SELECT '27200000-0000-4000-8000-0000000000a2','00000000-0000-4000-8000-000000000002','organization'
WHERE NOT EXISTS (SELECT 1 FROM entity_refs WHERE kind='organization' AND organization_id='00000000-0000-4000-8000-000000000002');
INSERT INTO entity_refs(id,operation_id,kind)
SELECT '27200000-0000-4000-8000-0000000000a3','00000000-0000-4000-8000-000000000004','operation'
WHERE NOT EXISTS (SELECT 1 FROM entity_refs WHERE kind='operation' AND operation_id='00000000-0000-4000-8000-000000000004');

-- 1 adult learner whose class enrollment ends, 2 teacher, 3 teacher leaving in
-- ten days, 4 assistant, 5 teacher whose role is in another organization,
-- 6 guardian with instruction authority for 8, 7 guardian without it, 8 child
-- with no enrollment end, 9 nobody in this class.
INSERT INTO persons(id,given_name,family_name,status)
SELECT ('27200000-0000-4000-8000-00000000000'||n)::uuid,'Person '||n,'Sharing','active' FROM generate_series(1,9) n;
INSERT INTO accounts(id,status)
SELECT ('27200000-0000-4000-8000-00000000001'||n)::uuid,'active' FROM generate_series(1,9) n;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
SELECT ('27200000-0000-4000-8000-00000000002'||n)::uuid,('27200000-0000-4000-8000-00000000001'||n)::uuid,
  ('27200000-0000-4000-8000-00000000000'||n)::uuid,'self',now()-interval '1 hour' FROM generate_series(1,9) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
SELECT ('27200000-0000-4000-8000-00000000003'||n)::uuid,('27200000-0000-4000-8000-00000000001'||n)::uuid,'sharing-'||n,
  now()+interval '1 hour',('27200000-0000-4000-8000-00000000000'||n)::uuid,('27200000-0000-4000-8000-00000000002'||n)::uuid,
  now(),now(),'password' FROM generate_series(1,9) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,grant_kind,mode,valid_from)
SELECT gen_random_uuid(),id,account_id,actor_person_id,self_grant_id,'self','self',now()
FROM auth_sessions WHERE token_digest LIKE 'sharing-%';
SELECT becomuna_auth.ensure_role('teacher','Teacher');
SELECT becomuna_auth.ensure_role_permission(r.id,'read_learner') FROM roles r WHERE r.code='teacher';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
SELECT ('27200000-0000-4000-8000-00000000004'||v.n)::uuid,('27200000-0000-4000-8000-00000000000'||v.n)::uuid,
  r.id,e.id,now()-interval '1 hour'
FROM (VALUES
  (2,'operation','00000000-0000-4000-8000-000000000004'::uuid),
  (3,'operation','00000000-0000-4000-8000-000000000004'),
  (4,'operation','00000000-0000-4000-8000-000000000004'),
  (5,'organization','00000000-0000-4000-8000-000000000002')
) AS v(n,kind,target)
JOIN entity_refs e ON e.kind=v.kind AND coalesce(e.organization_id,e.operation_id)=v.target
JOIN roles r ON r.code='teacher';
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES
 ('27200000-0000-4000-8000-000000000048','27200000-0000-4000-8000-000000000006','27200000-0000-4000-8000-000000000008','{"kind":"care","instruction":true}','27200000-0000-4000-8000-000000000009',now()-interval '1 hour'),
 ('27200000-0000-4000-8000-000000000049','27200000-0000-4000-8000-000000000007','27200000-0000-4000-8000-000000000008','{"kind":"care","enrollment":true}','27200000-0000-4000-8000-000000000009',now()-interval '1 hour');

INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity,starts_at) VALUES
 ('27200000-0000-4000-8000-000000000050','00000000-0000-4000-8000-000000000009','Sharing practice','active','online_live',10,now()-interval '1 day'),
 ('27200000-0000-4000-8000-000000000051','00000000-0000-4000-8000-000000000009','Room practice','active','onsite',10,now()-interval '1 day');
INSERT INTO entity_refs(id,class_id,kind) VALUES
 ('27200000-0000-4000-8000-0000000000a5','27200000-0000-4000-8000-000000000050','class');
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from,valid_to) VALUES
 (gen_random_uuid(),'27200000-0000-4000-8000-000000000050','27200000-0000-4000-8000-000000000002','teacher',now()-interval '1 hour',NULL),
 (gen_random_uuid(),'27200000-0000-4000-8000-000000000050','27200000-0000-4000-8000-000000000002','grader',now()-interval '1 hour',now()+interval '1 day'),
 (gen_random_uuid(),'27200000-0000-4000-8000-000000000050','27200000-0000-4000-8000-000000000003','instructor',now()-interval '1 hour',date_trunc('day',now())+interval '10 days'),
 (gen_random_uuid(),'27200000-0000-4000-8000-000000000050','27200000-0000-4000-8000-000000000004','assistant',now()-interval '1 hour',NULL),
 (gen_random_uuid(),'27200000-0000-4000-8000-000000000050','27200000-0000-4000-8000-000000000005','teacher',now()-interval '1 hour',NULL);
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at)
SELECT ('27200000-0000-4000-8000-00000000006'||n)::uuid,('27200000-0000-4000-8000-00000000000'||n)::uuid,
  '00000000-0000-4000-8000-000000000009','active',now()-interval '1 day' FROM unnest(ARRAY[1,8]) n;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,ends_at,deployment_id,operation_id)
SELECT ('27200000-0000-4000-8000-0000000000'||(CASE c WHEN 50 THEN 7 ELSE 9 END)||n)::uuid,('27200000-0000-4000-8000-0000000000'||c)::uuid,
  ('27200000-0000-4000-8000-00000000006'||n)::uuid,('27200000-0000-4000-8000-00000000000'||n)::uuid,'active','noncredit',
  now()-interval '1 day',CASE n WHEN 1 THEN date_trunc('day',now())+interval '30 days' END,
  '00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-000000000004'
FROM unnest(ARRAY[1,8]) n, unnest(ARRAY[50,51]) c;

INSERT INTO calendars(id,operation_id,name,timezone) VALUES
 ('27200000-0000-4000-8000-000000000080','00000000-0000-4000-8000-000000000004','Sharing calendar','UTC');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
SELECT ('27200000-0000-4000-8000-00000000008'||n)::uuid,'27200000-0000-4000-8000-000000000080','Session '||n,'instruction',
  now()-interval '10 minutes',now()+interval '1 hour','scheduled' FROM generate_series(1,3) n;
-- Sessions 1 online and running, 2 online with nothing running, 3 in a room.
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state,actual_start) VALUES
 ('27200000-0000-4000-8000-0000000000b1','27200000-0000-4000-8000-000000000050','online_live','27200000-0000-4000-8000-000000000081','in_progress',now()-interval '10 minutes'),
 ('27200000-0000-4000-8000-0000000000b2','27200000-0000-4000-8000-000000000050','online_live','27200000-0000-4000-8000-000000000082','scheduled',NULL),
 ('27200000-0000-4000-8000-0000000000b3','27200000-0000-4000-8000-000000000051','onsite','27200000-0000-4000-8000-000000000083','in_progress',now()-interval '10 minutes');
INSERT INTO session_staff(id,session_id,person_id,role)
SELECT gen_random_uuid(),('27200000-0000-4000-8000-0000000000b'||n)::uuid,'27200000-0000-4000-8000-000000000002','teacher' FROM generate_series(1,3) n;
INSERT INTO session_participants(id,session_id,class_enrollment_id)
SELECT ('27200000-0000-4000-8000-0000000000c'||n)::uuid,('27200000-0000-4000-8000-0000000000b'||n)::uuid,
  ('27200000-0000-4000-8000-0000000000'||(CASE n WHEN 3 THEN 91 ELSE 71 END))::uuid FROM generate_series(1,3) n;
INSERT INTO session_delivery_runs(id,session_id,delivery_mode,facilitator_id,state,started_at) VALUES
 ('27200000-0000-4000-8000-0000000000d1','27200000-0000-4000-8000-0000000000b1','online_live','27200000-0000-4000-8000-000000000002','running',now()-interval '10 minutes'),
 ('27200000-0000-4000-8000-0000000000d3','27200000-0000-4000-8000-0000000000b3','onsite','27200000-0000-4000-8000-000000000002','running',now()-interval '10 minutes');

-- Acts as person n; `refused` expects the refusal and `value` returns one text.
CREATE FUNCTION pg_temp.refused(n integer, command text, expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('becomuna.actor_person_id','27200000-0000-4000-8000-00000000000'||n,true);
  BEGIN
    EXECUTE command USING ('27200000-0000-4000-8000-00000000003'||n)::uuid,'sharing-'||n;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%'||expected||'%' THEN RAISE; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'person % was allowed: %',n,command;
END $$;
CREATE FUNCTION pg_temp.value(n integer, command text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE found_value text;
BEGIN
  PERFORM set_config('becomuna.actor_person_id','27200000-0000-4000-8000-00000000000'||n,true);
  EXECUTE command INTO found_value USING ('27200000-0000-4000-8000-00000000003'||n)::uuid,'sharing-'||n;
  RETURN found_value;
END $$;
CREATE FUNCTION pg_temp.expect(label text, seen text, wanted text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF seen IS DISTINCT FROM wanted THEN RAISE EXCEPTION '%: % instead of %',label,seen,wanted; END IF;
END $$;
DO $temp$ BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO becomuna_app',(SELECT nspname FROM pg_namespace WHERE oid=pg_my_temp_schema()));
END $temp$;
GRANT EXECUTE ON FUNCTION pg_temp.refused(integer,text,text),pg_temp.value(integer,text),pg_temp.expect(text,text,text) TO becomuna_app;
SET LOCAL ROLE becomuna_app;

-- The offered teachers, and the same answer from the command for each person.
DO $options$
DECLARE offered text := $q$SELECT string_agg(right(grantee_id::text,1),',' ORDER BY grantee_id) FROM becomuna_auth.learner_record_share_options($1,$2,'27200000-0000-4000-8000-00000000000%s')$q$;
  latest text := $q$SELECT latest_valid_to::text FROM becomuna_auth.learner_record_share_options($1,$2,'27200000-0000-4000-8000-00000000000%s') WHERE grantee_id='27200000-0000-4000-8000-00000000000%s'$q$;
  share text := $q$SELECT grant_id::text FROM becomuna_auth.share_learner_record($1,$2,'27200000-0000-4000-8000-0000000000%s','27200000-0000-4000-8000-00000000007%s','27200000-0000-4000-8000-00000000000%s',%L)$q$;
  v record; until timestamptz;
BEGIN
  PERFORM pg_temp.expect('the learner''s teachers',pg_temp.value(1,format(offered,1)),'2,3');
  PERFORM pg_temp.expect('the guardian''s teachers',pg_temp.value(6,format(offered,8)),'2,3');
  PERFORM pg_temp.refused(7,format(offered,8),'not authorized');
  PERFORM pg_temp.refused(2,format(offered,1),'not authorized');
  PERFORM pg_temp.refused(9,format(offered,1),'not authorized');
  PERFORM pg_temp.refused(1,format(offered,8),'not authorized');
  PERFORM pg_temp.expect('no class, no teacher',pg_temp.value(9,format(offered,9)),NULL);
  FOR v IN SELECT * FROM unnest(ARRAY[4,5,9,1]) AS x(person) LOOP
    PERFORM pg_temp.refused(1,format(share,'e0',1,v.person,now()+interval '1 day'),'not a teacher of this class');
  END LOOP;
  PERFORM pg_temp.refused(7,format(share,'e0',8,2,now()+interval '1 day'),'not authorized');
  -- The enrollment ends first, the teacher leaves first, and nothing ends.
  PERFORM pg_temp.expect('enrollment end',pg_temp.value(1,format(latest,1,2))::timestamptz::text,(date_trunc('day',now())+interval '30 days')::text);
  PERFORM pg_temp.expect('teacher end',pg_temp.value(1,format(latest,1,3))::timestamptz::text,(date_trunc('day',now())+interval '10 days')::text);
  PERFORM pg_temp.expect('longest share',pg_temp.value(6,format(latest,8,2))::timestamptz::text,(now()+interval '366 days')::text);
  FOR v IN SELECT * FROM (VALUES (1,1,2,'e1'),(1,1,3,'e2'),(6,8,2,'e3')) AS x(actor,learner,teacher,id) LOOP
    until:=pg_temp.value(v.actor,format(latest,v.learner,v.teacher))::timestamptz;
    PERFORM pg_temp.refused(v.actor,format(share,v.id,v.learner,v.teacher,until+interval '1 minute'),'');
    PERFORM pg_temp.expect('shared until the offered end',
      right(pg_temp.value(v.actor,format(share,v.id,v.learner,v.teacher,until)),2),v.id);
  END LOOP;
  PERFORM pg_temp.expect('nobody left to offer',pg_temp.value(1,format(offered,1)),NULL);
  PERFORM pg_temp.expect('one left to offer',pg_temp.value(6,format(offered,8)),'3');
END $options$;

-- The commands stamp the wall clock, which is after this transaction's now().
RESET ROLE;
SET LOCAL session_replication_role=replica;
UPDATE individual_access_grants SET valid_from=now()-interval '1 minute' WHERE id::text LIKE '27200000-%';
UPDATE consents SET recorded_at=now()-interval '1 minute' WHERE subject_id::text LIKE '27200000-%';
SET LOCAL session_replication_role=origin;
SET LOCAL ROLE becomuna_app;

DO $mine$
DECLARE mine text := $q$SELECT string_agg(right(learner_id::text,1),',' ORDER BY learner_id) FROM becomuna_auth.my_class_record_shares($1,$2,'27200000-0000-4000-8000-0000000000%s')$q$;
BEGIN
  PERFORM pg_temp.expect('the teacher''s shares',pg_temp.value(2,format(mine,50)),'1,8');
  PERFORM pg_temp.expect('the other teacher''s shares',pg_temp.value(3,format(mine,50)),'1');
  PERFORM pg_temp.expect('another class',pg_temp.value(2,format(mine,51)),NULL);
  PERFORM pg_temp.expect('the assistant',pg_temp.value(4,format(mine,50)),NULL);
  PERFORM pg_temp.expect('the learner who shared',pg_temp.value(1,format(mine,50)),NULL);
  PERFORM pg_temp.value(1,$q$SELECT grant_id::text FROM becomuna_auth.revoke_learner_record_share($1,$2,'27200000-0000-4000-8000-0000000000e1')$q$);
  PERFORM pg_temp.expect('after the learner took it back',pg_temp.value(2,format(mine,50)),'8');
  PERFORM pg_temp.expect('offered again',pg_temp.value(1,$q$SELECT string_agg(right(grantee_id::text,1),',') FROM becomuna_auth.learner_record_share_options($1,$2,'27200000-0000-4000-8000-000000000001')$q$),'2');
END $mine$;

DO $online$
DECLARE run text := $q$SELECT right(run_id::text,2)||' '||coalesce(right(connection_id::text,2),'-') FROM becomuna_auth.instruction_joinable_online_run($1,$2,'27200000-0000-4000-8000-0000000000%s')$q$;
  joining text := $q$SELECT connection_id::text FROM becomuna_auth.instruction_join_online_session($1,$2,'27200000-0000-4000-8000-0000000000%s','27200000-0000-4000-8000-0000000000f1','27200000-0000-4000-8000-0000000000f2')$q$;
  beat text := $q$SELECT right(becomuna_auth.instruction_online_heartbeat($1,$2,'27200000-0000-4000-8000-0000000000f1')::text,2)$q$;
BEGIN
  PERFORM pg_temp.expect('the learner''s run',pg_temp.value(1,format(run,'b1')),'d1 -');
  PERFORM pg_temp.expect('nothing running',pg_temp.value(1,format(run,'b2')),NULL);
  PERFORM pg_temp.expect('a class in a room',pg_temp.value(1,format(run,'b3')),NULL);
  PERFORM pg_temp.refused(1,format(joining,'d3'),'not delivered online');
  -- The teacher, a classmate not in the session and a stranger.
  PERFORM pg_temp.expect('the teacher',pg_temp.value(2,format(run,'b1')),NULL);
  PERFORM pg_temp.expect('not in the session',pg_temp.value(8,format(run,'b1')),NULL);
  PERFORM pg_temp.expect('a stranger',pg_temp.value(9,format(run,'b1')),NULL);
  PERFORM pg_temp.refused(2,format(joining,'d1'),'not authorized');
  PERFORM pg_temp.refused(8,format(joining,'d1'),'not authorized');
  PERFORM pg_temp.refused(9,format(joining,'d1'),'not authorized');
  PERFORM pg_temp.value(1,format(joining,'d1'));
  PERFORM pg_temp.expect('already joined',pg_temp.value(1,format(run,'b1')),'d1 f1');
  PERFORM pg_temp.refused(1,replace(beat,'instruction_online','instruction_device'),'device policy rejected heartbeat');
  PERFORM pg_temp.refused(2,beat,'not authorized');
  PERFORM pg_temp.refused(8,beat,'not authorized');
  PERFORM pg_temp.expect('contact',pg_temp.value(1,beat),'f1');
  PERFORM pg_temp.expect('contact again',pg_temp.value(1,beat),'f1');
  PERFORM pg_temp.expect('no such connection',pg_temp.value(1,replace(beat,'0000000000f1','0000000000f9')),NULL);
END $online$;
RESET ROLE;
DO $contact$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM session_device_connections WHERE id='27200000-0000-4000-8000-0000000000f1' AND last_contact_at>=connected_at) THEN
    RAISE EXCEPTION 'the contact was not recorded'; END IF;
  UPDATE session_device_connections SET disconnected_at=clock_timestamp() WHERE id='27200000-0000-4000-8000-0000000000f1';
END $contact$;
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.refused(1,$q$SELECT becomuna_auth.instruction_online_heartbeat($1,$2,'27200000-0000-4000-8000-0000000000f1')$q$,'not authorized');
RESET ROLE;
-- Losing the enrollment ends both reads.
UPDATE class_enrollments SET ends_at=now()-interval '1 minute' WHERE id='27200000-0000-4000-8000-000000000071';
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.expect('no longer enrolled, no run',pg_temp.value(1,$q$SELECT run_id::text FROM becomuna_auth.instruction_joinable_online_run($1,$2,'27200000-0000-4000-8000-0000000000b1')$q$),NULL);
SELECT pg_temp.expect('no longer enrolled, no teachers',pg_temp.value(1,$q$SELECT grantee_id::text FROM becomuna_auth.learner_record_share_options($1,$2,'27200000-0000-4000-8000-000000000001')$q$),NULL);
RESET ROLE;
DO $grants$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['learner_record_share_options(uuid,text,uuid)','my_class_record_shares(uuid,text,uuid)',
    'instruction_joinable_online_run(uuid,text,uuid)','instruction_online_heartbeat(uuid,text,uuid)'] LOOP
    IF has_function_privilege('public','becomuna_auth.'||f,'EXECUTE') OR NOT has_function_privilege('becomuna_app','becomuna_auth.'||f,'EXECUTE') THEN
      RAISE EXCEPTION 'execute privilege mismatch: %',f; END IF;
  END LOOP;
END $grants$;
ROLLBACK;
