-- Weekly class patterns: clock times across the start of daylight saving time,
-- each reason a date cannot be used, all or nothing, and one creation however
-- often it is asked for. HTTP refusals are proven in
-- class-session-patterns.test.ts. Rolled back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
 IF current_database() NOT LIKE 'becomuna_test_%' THEN
  RAISE EXCEPTION 'the class pattern scenario requires a disposable test database';
 END IF;
END $guard$;
DO $scenario$
DECLARE
 org uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); other_op uuid:=gen_random_uuid(); site uuid:=gen_random_uuid();
 cal uuid:=gen_random_uuid(); other_cal uuid:=gen_random_uuid(); own_cal uuid:=gen_random_uuid();
 staff uuid:=gen_random_uuid(); teacher uuid:=gen_random_uuid(); helper uuid:=gen_random_uuid();
 dep uuid:=gen_random_uuid(); other_dep uuid:=gen_random_uuid(); role_key uuid:=gen_random_uuid(); perm_key uuid; scope_ref uuid:=gen_random_uuid();
 acct uuid:=gen_random_uuid(); self_grant uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); digest text:='class-pattern-'||staff::text;
 cls uuid:=gen_random_uuid(); second uuid:=gen_random_uuid(); foreign_cls uuid:=gen_random_uuid(); offering uuid;
 pattern uuid:=gen_random_uuid(); keys text[]; found text; n integer; z text:='America/Los_Angeles';
BEGIN
 INSERT INTO organizations(id,name,status,settings_timezone) VALUES(org,'Synthetic Pattern School','active','America/Los_Angeles');
 INSERT INTO operations(id,operator_id,name,kind,status) VALUES
  (op,org,'Synthetic program','community_learning','active'),(other_op,org,'Synthetic other program','community_learning','active');
 INSERT INTO persons(id,given_name,family_name,status) VALUES
  (staff,'Synthetic','Scheduler','active'),(teacher,'Tess','Teacher','active'),(helper,'Hal','Helper','active');
 INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES(site,'West','physical','America/Los_Angeles','active',org);
 INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES(gen_random_uuid(),op,site,now()-interval '9 days');
 INSERT INTO calendars(id,operation_id,name,timezone,owner_person_id) VALUES
  (cal,op,'Program calendar','America/Los_Angeles',NULL),(other_cal,other_op,'Other calendar','America/Los_Angeles',NULL),
  (own_cal,op,'Private','America/Los_Angeles',teacher);
 SELECT id INTO STRICT offering FROM offering_versions ORDER BY id LIMIT 1;
 INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at) VALUES
  (dep,op,offering,'Program','active',now()-interval '9 days'),(other_dep,other_op,offering,'Other program','active',now()-interval '9 days');
 INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at) VALUES
  (cls,dep,'Algebra','active','onsite',now()-interval '1 day','2027-03-24 00:00-07'),
  (second,dep,'Botany','active','onsite',now()-interval '1 day','2028-01-01'),
  (foreign_cls,other_dep,'Elsewhere','active','onsite',now()-interval '1 day','2028-01-01');
 INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES
  (gen_random_uuid(),cls,teacher,'teacher',now()-interval '1 day'),(gen_random_uuid(),cls,helper,'assistant',now()-interval '1 day'),
  (gen_random_uuid(),second,teacher,'teacher',now()-interval '1 day'),(gen_random_uuid(),foreign_cls,teacher,'teacher',now()-interval '1 day');
 -- Closed on Thursday, March 11.
 INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
 VALUES(op,cal,'Staff day','other','2027-03-11' ::timestamp AT TIME ZONE 'America/Los_Angeles','2027-03-12'::timestamp AT TIME ZONE 'America/Los_Angeles','scheduled');
 INSERT INTO operation_closures(id,operation_id,event_id,name,kind,starts_on,ends_on,declared_by,cancelled_sessions)
 VALUES(op,op,op,'Staff day','staff_day','2027-03-11','2027-03-11',staff,0);

 INSERT INTO entity_refs(id,kind,operation_id) VALUES(scope_ref,'operation',op);
 INSERT INTO roles(id,code,name) VALUES(role_key,'class_pattern_'||role_key,'Scheduler');
 INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),'write_catalog') ON CONFLICT(code) DO NOTHING;
 SELECT id INTO STRICT perm_key FROM permissions WHERE code='write_catalog';
 INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),role_key,perm_key);
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES(gen_random_uuid(),staff,role_key,scope_ref,now()-interval '1 hour');
 INSERT INTO accounts(id,status) VALUES(acct,'active');
 INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES(self_grant,acct,staff,'self',now()-interval '1 hour');
 INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
 VALUES(sid,acct,digest,now()+interval '1 hour',staff,self_grant,now()-interval '1 minute',now(),'password');
 INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
 VALUES(gen_random_uuid(),sid,acct,staff,self_grant,'self','self',now()-interval '1 minute');
 PERFORM set_config('becomuna.actor_person_id',staff::text,true);
 PERFORM set_config('becomuna.workspace_organization_id',org::text,true);
 PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
 PERFORM set_config('becomuna.workspace_organization_wide','false',true);

 SET LOCAL ROLE becomuna_app;
 -- Tuesdays and Thursdays, 6 to 8 PM. Clocks change on Sunday, March 14.
 SELECT string_agg(c.occurs_on::text||' '||to_char(c.starts_at AT TIME ZONE 'UTC','HH24:MI')||coalesce(' '||c.problem,'')
   ||coalesce(' '||(c.clashes->0->>'title'),''),',' ORDER BY c.occurs_on) INTO found
 FROM becomuna_auth.class_session_pattern_check(cls,ARRAY[2,4],'2027-03-09','2027-03-25','18:00','20:00',z) c;
 IF found<>'2027-03-09 02:00,2027-03-11 02:00 Staff day,2027-03-16 01:00,2027-03-18 01:00,2027-03-23 01:00,2027-03-25 01:00 outside_class' THEN
  RAISE EXCEPTION 'the dates read %',found; END IF;
 -- 2:15 to 2:45 AM does not exist on March 14; it is read an hour later.
 SELECT string_agg((c.starts_at AT TIME ZONE z)::text||coalesce(c.problem,''),',') INTO found
 FROM becomuna_auth.class_session_pattern_check(cls,ARRAY[7],'2027-03-14','2027-03-14','02:15','02:45',z) c;
 IF found<>'2027-03-14 03:15:00' THEN RAISE EXCEPTION 'a skipped hour reads %',found; END IF;
 SELECT string_agg(c.problem,',') INTO found
 FROM becomuna_auth.class_session_pattern_check(cls,ARRAY[7],'2027-03-14','2027-03-14','02:45','03:15',z) c;
 IF found IS DISTINCT FROM 'no_such_time' THEN RAISE EXCEPTION 'a time that ends before it starts reads %',found; END IF;

 -- One date that cannot be used, or a closure nobody accepted: nothing is made.
 BEGIN
  PERFORM becomuna_auth.create_class_session_pattern(sid,digest,pattern,cls,cal,'Algebra',ARRAY[2,4],
   '2027-03-09','2027-03-25','18:00','20:00',z,ARRAY['2027-03-11']::date[],org,op,NULL);
  RAISE EXCEPTION 'a date outside the class was created';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.create_class_session_pattern(sid,digest,pattern,cls,cal,'Algebra',ARRAY[2,4],
   '2027-03-09','2027-03-25','18:00','20:00',z,ARRAY['2027-03-25']::date[],org,op,NULL);
  RAISE EXCEPTION 'a closed day was created unasked';
 EXCEPTION WHEN exclusion_violation THEN NULL; END;
 IF EXISTS(SELECT 1 FROM becomuna_auth.class_session_schedule(cls)) THEN RAISE EXCEPTION 'part of a pattern was created'; END IF;

 SELECT c.session_count INTO n FROM becomuna_auth.create_class_session_pattern(sid,digest,pattern,cls,cal,'Algebra',ARRAY[4,2],
  '2027-03-09','2027-03-25','18:00','20:00',z,ARRAY['2027-03-25','2027-03-11']::date[],org,op,NULL) c;
 IF n<>4 THEN RAISE EXCEPTION '% sessions were created',n; END IF;
 SELECT string_agg((s.scheduled_start AT TIME ZONE z)::text,',' ORDER BY s.scheduled_start) INTO found FROM becomuna_auth.class_session_schedule(cls) s;
 IF found<>'2027-03-09 18:00:00,2027-03-16 18:00:00,2027-03-18 18:00:00,2027-03-23 18:00:00' THEN RAISE EXCEPTION 'the sessions read %',found; END IF;
 -- Asked again, in another order: the same answer, nothing more.
 IF NOT (SELECT c.repeated AND c.session_count=4 FROM becomuna_auth.create_class_session_pattern(sid,digest,pattern,cls,cal,'Algebra',ARRAY[2,4],
  '2027-03-09','2027-03-25','18:00','20:00',z,ARRAY['2027-03-11','2027-03-25']::date[],org,op,NULL) c) THEN RAISE EXCEPTION 'a repeat is not a repeat'; END IF;
 -- The same id for something else, and the same times under another id.
 BEGIN
  PERFORM becomuna_auth.create_class_session_pattern(sid,digest,pattern,cls,cal,'Other',ARRAY[2,4],
   '2027-03-09','2027-03-25','18:00','20:00',z,ARRAY['2027-03-11','2027-03-25']::date[],org,op,NULL);
  RAISE EXCEPTION 'one id made two patterns';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.create_class_session_pattern(sid,digest,gen_random_uuid(),cls,cal,'Algebra',ARRAY[2],
   '2027-03-09','2027-03-09','18:00','20:00',z,'{}',org,op,NULL);
  RAISE EXCEPTION 'the same time was created twice';
 EXCEPTION WHEN check_violation THEN NULL; END;
 IF (SELECT count(*) FROM becomuna_auth.class_session_schedule(cls))<>4 THEN RAISE EXCEPTION 'a refusal changed the schedule'; END IF;

 BEGIN
  PERFORM becomuna_auth.class_session_pattern_check(foreign_cls,ARRAY[2],'2027-03-09','2027-03-09','18:00','20:00',z);
  RAISE EXCEPTION 'another program''s class was read';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.create_class_session_pattern(sid,digest,gen_random_uuid(),foreign_cls,other_cal,'X',ARRAY[2],
   '2027-03-09','2027-03-09','18:00','20:00',z,'{}',org,other_op,NULL);
  RAISE EXCEPTION 'another program''s class was placed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.class_session_pattern_check(cls,ARRAY[2],'2027-03-09','2027-03-09','18:00','20:00','Mars/Base');
  RAISE EXCEPTION 'a zone that does not exist was used';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  PERFORM 1 FROM class_session_patterns;
  RAISE EXCEPTION 'patterns are readable directly';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
END $scenario$;
ROLLBACK;
