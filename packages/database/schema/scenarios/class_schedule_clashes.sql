-- Clashes of a class session that API builders cannot stage: a private
-- appointment, a class of another program, a closure's edge, a session that
-- would clash with itself, and what the audit keeps. Warnings and refusals over
-- HTTP are proven in class-schedule-clashes.test.ts. Rolled back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
 IF current_database() NOT LIKE 'becomuna_test_%' THEN
  RAISE EXCEPTION 'the class schedule scenario requires a disposable test database';
 END IF;
END $guard$;
DO $scenario$
DECLARE
 org uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); other_op uuid:=gen_random_uuid(); site uuid:=gen_random_uuid();
 cal uuid:=gen_random_uuid(); other_cal uuid:=gen_random_uuid(); own_cal uuid:=gen_random_uuid();
 staff uuid:=gen_random_uuid(); teacher uuid:=gen_random_uuid(); helper uuid:=gen_random_uuid();
 dep uuid:=gen_random_uuid(); other_dep uuid:=gen_random_uuid(); role_key uuid:=gen_random_uuid(); perm_key uuid; scope_ref uuid:=gen_random_uuid();
 acct uuid:=gen_random_uuid(); self_grant uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); digest text:='class-clashes-'||staff::text;
 cls uuid:=gen_random_uuid(); second uuid:=gen_random_uuid(); foreign_cls uuid:=gen_random_uuid(); offering uuid;
 made uuid:=gen_random_uuid(); made_event uuid:=gen_random_uuid(); keys text[]; found text; n integer;
 -- 6 PM to 8 PM in Los Angeles.
 s timestamptz:='2027-01-19 18:00' AT TIME ZONE 'America/Los_Angeles'; e timestamptz:='2027-01-19 20:00' AT TIME ZONE 'America/Los_Angeles';
BEGIN
 INSERT INTO organizations(id,name,status,settings_timezone) VALUES(org,'Synthetic Clash School','active','America/Los_Angeles');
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
  (cls,dep,'Algebra','active','onsite',now()-interval '1 day','2028-01-01'),
  (second,dep,'Botany','active','onsite',now()-interval '1 day','2028-01-01'),
  (foreign_cls,other_dep,'Elsewhere','active','onsite',now()-interval '1 day','2028-01-01');
 INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES
  (gen_random_uuid(),cls,teacher,'teacher',now()-interval '1 day'),(gen_random_uuid(),cls,helper,'assistant',now()-interval '1 day'),
  (gen_random_uuid(),second,teacher,'teacher',now()-interval '1 day'),(gen_random_uuid(),foreign_cls,teacher,'teacher',now()-interval '1 day');
 INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
  (cls,cal,'Botany lab','instruction',s+interval '1 hour',e,'scheduled'),
  (second,other_cal,'Secret class','instruction',s,s+interval '30 minutes','scheduled'),
  (foreign_cls,own_cal,'Private doctor visit','other',s,e,'scheduled'),
  (dep,cal,'Ends as we begin','instruction',s-interval '1 hour',s,'scheduled');
 INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES
  (cls,second,'onsite',cls,'scheduled'),(second,foreign_cls,'onsite',second,'scheduled'),(dep,second,'onsite',dep,'scheduled');
 -- Closed on the 20th; the 19th is only its neighbour.
 INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
 VALUES(op,cal,'Staff day','other','2027-01-20' ::timestamp AT TIME ZONE 'America/Los_Angeles','2027-01-21'::timestamp AT TIME ZONE 'America/Los_Angeles','scheduled');
 INSERT INTO operation_closures(id,operation_id,event_id,name,kind,starts_on,ends_on,declared_by,cancelled_sessions)
 VALUES(op,op,op,'Staff day','staff_day','2027-01-20','2027-01-20',staff,0);

 INSERT INTO entity_refs(id,kind,operation_id) VALUES(scope_ref,'operation',op);
 INSERT INTO roles(id,code,name) VALUES(role_key,'class_clash_'||role_key,'Scheduler');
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
 -- Three bookings: only the class this person may schedule is named.
 SELECT string_agg(coalesce(c.title,'-')||'/'||(c.starts_at IS NULL)::text||'/'||c.person_name,',' ORDER BY c.title NULLS LAST),array_agg(c.clash_key)
 INTO found,keys FROM becomuna_auth.class_schedule_check(cls,NULL,s,e) c;
 IF found<>'Botany lab/false/Tess Teacher,-/true/Tess Teacher,-/true/Tess Teacher' THEN
  RAISE EXCEPTION 'clashes read %',found; END IF;
 -- A closure begins at its own midnight.
 SELECT count(*) FILTER(WHERE kind='closure') INTO n FROM becomuna_auth.class_schedule_check(cls,NULL,
  '2027-01-19 23:00' AT TIME ZONE 'America/Los_Angeles','2027-01-20 00:00' AT TIME ZONE 'America/Los_Angeles');
 IF n<>0 THEN RAISE EXCEPTION 'the day before a closure is closed'; END IF;
 SELECT string_agg(kind||':'||title,',') INTO found FROM becomuna_auth.class_schedule_check(cls,NULL,
  '2027-01-19 23:00' AT TIME ZONE 'America/Los_Angeles','2027-01-20 00:01' AT TIME ZONE 'America/Los_Angeles');
 IF found<>'closure:Staff day' THEN RAISE EXCEPTION 'a closed day reads %',found; END IF;

 -- Nobody accepted, or accepted less than there is: nothing is written.
 BEGIN
  PERFORM becomuna_auth.schedule_class_session(sid,digest,cls,made,made_event,cal,'Algebra 1',s,e,org,op,keys[1:2]);
  RAISE EXCEPTION 'an unseen clash was scheduled';
 EXCEPTION WHEN exclusion_violation THEN NULL; END;
 PERFORM becomuna_auth.schedule_class_session(sid,digest,cls,made,made_event,cal,'Algebra 1',s,e,org,op,keys);
 -- The same request again changes and records nothing, even without the keys.
 PERFORM becomuna_auth.schedule_class_session(sid,digest,cls,made,made_event,cal,'Algebra 1',s,e,org,op,NULL);
 -- A session does not clash with itself, and a moved one is checked afresh.
 PERFORM becomuna_auth.move_class_session(sid,digest,made,org,op,s,e,s+interval '3 hours',e+interval '3 hours',NULL);
 BEGIN
  PERFORM becomuna_auth.move_class_session(sid,digest,made,org,op,s+interval '3 hours',e+interval '3 hours',s,e,NULL);
  RAISE EXCEPTION 'a session moved onto a clash unasked';
 EXCEPTION WHEN exclusion_violation THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.class_schedule_check(foreign_cls,NULL,s,e);
  RAISE EXCEPTION 'another program''s class was checked';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.class_session_clashes(cls,NULL,s,e);
  RAISE EXCEPTION 'clashes are readable directly';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 SELECT string_agg(a.actor_id::text||jsonb_array_length(a.details->'clashes')::text||(a.details::text LIKE '%doctor%')::text,',') INTO found
 FROM audit_events a WHERE a.action='class_schedule.clash_accepted' AND a.object_id=made;
 IF found IS DISTINCT FROM staff::text||'3false' THEN RAISE EXCEPTION 'the audit reads %',found; END IF;
 IF (SELECT starts_at FROM calendar_events WHERE id=made_event)<>s+interval '3 hours' THEN RAISE EXCEPTION 'the session did not move'; END IF;

 -- The people of a class still read its schedule; a stranger does not.
 SET LOCAL ROLE becomuna_app;
 SELECT string_agg(coalesce(time_zone,'-'),',') INTO found FROM becomuna_auth.class_session_schedule(cls);
 IF found<>'America/Los_Angeles' THEN RAISE EXCEPTION 'the schedule reads %',found; END IF;
 PERFORM set_config('becomuna.actor_person_id',helper::text,true);
 IF (SELECT count(*) FROM becomuna_auth.class_session_schedule(cls))<>1
  OR (SELECT count(*) FROM becomuna_auth.my_schedule_time_zones('class',ARRAY[cls,second]))<>1
  OR (SELECT count(*) FROM becomuna_auth.schedulable_class(cls))<>0 THEN RAISE EXCEPTION 'class staff read the wrong things'; END IF;
 PERFORM set_config('becomuna.actor_person_id',gen_random_uuid()::text,true);
 IF EXISTS(SELECT 1 FROM becomuna_auth.class_session_schedule(cls))
  OR EXISTS(SELECT 1 FROM becomuna_auth.my_schedule_time_zones('class',ARRAY[cls]))
  OR EXISTS(SELECT 1 FROM becomuna_auth.my_schedule_time_zones('session',ARRAY[made])) THEN RAISE EXCEPTION 'a stranger reads the schedule'; END IF;
 RESET ROLE;
END $scenario$;
ROLLBACK;
