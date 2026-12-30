-- Front desk rules an API test cannot stage: a room arrival in the past, an
-- adult student, and enough school days to cross each attendance threshold.
-- Sign-ins, calls, custody holds and denied readers are proven over HTTP in
-- school-office.test.ts. Rolled back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
 IF current_database() NOT LIKE 'becomuna_test_%' THEN
  RAISE EXCEPTION 'the school office scenario requires a disposable test database';
 END IF;
END $guard$;
DO $scenario$
DECLARE
 op uuid:='00000000-0000-4000-8000-000000000004';
 org uuid:='00000000-0000-4000-8000-000000000001';
 site uuid:='00000000-0000-4000-8000-000000000003';
 dep uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); guardian uuid:=gen_random_uuid();
 collector uuid:=gen_random_uuid(); authority uuid:=gen_random_uuid(); pickup uuid:=gen_random_uuid();
 child uuid:=gen_random_uuid(); adult uuid:=gen_random_uuid();
 en_child uuid:=gen_random_uuid(); en_adult uuid:=gen_random_uuid();
 cal uuid:=gen_random_uuid(); room uuid:=gen_random_uuid(); event uuid:=gen_random_uuid(); block uuid:=gen_random_uuid();
 presence uuid:=gen_random_uuid(); marked uuid:=gen_random_uuid();
 scope_ref uuid; role_key uuid:=gen_random_uuid(); perm text; perm_key uuid;
 acct uuid:=gen_random_uuid(); self_grant uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
 digest text:='school-office-'||staff::text;
 zone text:=becomuna_auth.school_office_timezone('00000000-0000-4000-8000-000000000004');
 day date:=(now() AT TIME ZONE zone)::date-1;
 morning timestamptz:=(day::timestamp+interval '9 hours') AT TIME ZONE zone;
 leaving uuid:=gen_random_uuid(); lesson uuid:=gen_random_uuid(); entry uuid; gone record; state text; missed bigint; found text; d integer;
 held timestamptz; enrolled bigint; unmarked bigint;
BEGIN
 INSERT INTO entity_refs(id,kind,operation_id) SELECT gen_random_uuid(),'operation',op
  WHERE NOT EXISTS(SELECT 1 FROM entity_refs WHERE kind='operation' AND operation_id=op);
 SELECT id INTO STRICT scope_ref FROM entity_refs WHERE kind='operation' AND operation_id=op ORDER BY id LIMIT 1;
 INSERT INTO persons(id,given_name,family_name,status) VALUES
  (staff,'Synthetic','Office','active'),(guardian,'Synthetic','Guardian','active'),
  (collector,'Synthetic','Collector','active'),(child,'Synthetic','Child','active'),(adult,'Synthetic','Adult','active');
 INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date)
 VALUES(gen_random_uuid(),adult,op,'Synthetic Adult',day-interval '19 years'),(gen_random_uuid(),child,op,'Synthetic Child',day-interval '9 years');
 INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at)
 VALUES(dep,op,'00000000-0000-4000-8000-000000000008','School office fixture','active',morning-interval '60 days');
 INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id)
 VALUES(gen_random_uuid(),op,org,'program',morning-interval '60 days','approved',dep);
 INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES(gen_random_uuid(),dep,site);
 INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES
  (en_child,child,dep,'active',morning-interval '50 days'),(en_adult,adult,dep,'active',morning-interval '50 days');
 INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
 VALUES(authority,guardian,child,'{"attendance":true,"custody":true}',staff,morning-interval '50 days');
 INSERT INTO pickup_authorizations(id,dependent_id,collector_id,guardian_authority_id,relationship,valid_from)
 VALUES(pickup,child,collector,authority,'Aunt',morning-interval '50 days');
 INSERT INTO calendars(id,operation_id,name,timezone) VALUES(cal,op,'School office',zone);
 INSERT INTO spaces(id,site_id,name,kind,status,capacity) VALUES(room,site,'Office scenario room','classroom','active',20);
 INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
 VALUES(event,cal,'Homeroom','instruction',morning,morning+interval '5 hours','completed');
 INSERT INTO supervision_blocks(id,operation_id,event_id,space_id) VALUES(block,op,event,room);
 -- Five hours of class for the child that day.
 INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state)
 VALUES(gen_random_uuid(),event,room,morning,morning+interval '5 hours','confirmed');
 INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES(lesson,dep,'Homeroom','active','onsite',20);
 INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
 VALUES(gen_random_uuid(),lesson,en_child,child,'active','noncredit',morning-interval '50 days',dep,op);
 INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES(gen_random_uuid(),lesson,'onsite',event,'completed');
 INSERT INTO physical_presence(id,block_id,enrollment_id,person_id,recorded_by,arrived_at)
 VALUES(presence,block,en_child,child,staff,morning);
 INSERT INTO roles(id,code,name) VALUES(role_key,'school_office_'||role_key,'School office');
 FOREACH perm IN ARRAY ARRAY['read_attendance','write_attendance'] LOOP
  INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),perm) ON CONFLICT(code) DO NOTHING;
  SELECT id INTO STRICT perm_key FROM permissions WHERE code=perm;
  INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),role_key,perm_key);
 END LOOP;
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
 VALUES(gen_random_uuid(),staff,role_key,scope_ref,now()-interval '1 hour');
 INSERT INTO accounts(id,status) VALUES(acct,'active');
 INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
 VALUES(self_grant,acct,staff,'self',now()-interval '1 hour');
 INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
 VALUES(sid,acct,digest,now()+interval '1 hour',staff,self_grant,now()-interval '1 minute',now(),'password');
 INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
 VALUES(gen_random_uuid(),sid,acct,staff,self_grant,'self','self',now()-interval '1 minute');
 PERFORM set_config('becomuna.actor_person_id',staff::text,true);
 PERFORM set_config('becomuna.workspace_organization_id',org::text,true);
 PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
 PERFORM set_config('becomuna.workspace_organization_wide','false',true);
 SET LOCAL ROLE becomuna_app;

 -- The tables and the shared helpers are closed to the application role.
 BEGIN
  PERFORM 1 FROM public.school_office_entries;
  RAISE EXCEPTION 'office entries are readable directly';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM 1 FROM public.absence_contacts;
  RAISE EXCEPTION 'absence contacts are readable directly';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM 1 FROM becomuna_auth.school_office_rows(op,day);
  RAISE EXCEPTION 'office rows are readable directly';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;

 -- In the room and unmarked, a child is here.
 SELECT s.status INTO found FROM becomuna_auth.school_office_students(op,day,'all',NULL,100,NULL) s WHERE s.enrollment_id=en_child;
 IF found IS DISTINCT FROM 'here' THEN RAISE EXCEPTION 'a room arrival shows as %',found; END IF;
 PERFORM becomuna_auth.record_daily_attendance_decision(sid,digest,marked,en_child,day,'present',NULL,ARRAY[presence]);

 -- Leaving at the desk closes the room and records who took the child.
 SELECT r.attendance_state INTO state FROM becomuna_auth.record_school_office_entry(sid,digest,leaving,gen_random_uuid(),
  en_child,'departure',morning+interval '2 hours','appointment',true,NULL,pickup,NULL) r;
 IF state<>'partial' THEN RAISE EXCEPTION 'early departure left %',state; END IF;
 RESET ROLE;
 IF NOT EXISTS(SELECT 1 FROM physical_presence p JOIN pickup_events e ON e.presence_id=p.id
   WHERE p.id=presence AND p.departed_at=morning+interval '2 hours' AND e.decision='released'
     AND e.collector_id=collector AND e.authorization_id=pickup AND e.actor_id=staff)
 THEN RAISE EXCEPTION 'the room still holds a child who left'; END IF;
 SET LOCAL ROLE becomuna_app;
 IF (becomuna_auth.school_office_student(op,en_child,day)->'classTime') IS DISTINCT FROM '{"scheduledMinutes":300,"missedMinutes":180}'::jsonb
 THEN RAISE EXCEPTION 'class time missed is %',becomuna_auth.school_office_student(op,en_child,day)->'classTime'; END IF;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.my_daily_attendance(op,100,NULL) a
   WHERE a.enrollment_id=en_child AND a.is_current AND a.state='partial' AND a.excused)
 THEN RAISE EXCEPTION 'official attendance does not say the early departure was excused'; END IF;
 -- Taking it back returns the day to present, with its room arrival.
 SELECT r.attendance_state INTO state FROM becomuna_auth.void_school_office_entry(sid,digest,leaving,'Wrong child') r;
 IF state<>'present' THEN RAISE EXCEPTION 'removing the departure left %',state; END IF;

 -- An adult student signs out alone; a child in the same program cannot.
 SELECT r.attendance_state INTO state FROM becomuna_auth.record_school_office_entry(sid,digest,gen_random_uuid(),gen_random_uuid(),
  en_adult,'departure',morning+interval '1 hour','appointment',true,NULL,NULL,NULL) r;
 IF state<>'partial' THEN RAISE EXCEPTION 'an adult could not sign out'; END IF;
 BEGIN
  PERFORM becomuna_auth.record_school_office_entry(sid,digest,gen_random_uuid(),gen_random_uuid(),
   en_child,'departure',morning+interval '3 hours','appointment',true,NULL,NULL,NULL);
  RAISE EXCEPTION 'a child signed out alone';
 EXCEPTION WHEN check_violation THEN
  IF SQLERRM<>'office release needs an authorized collector' THEN RAISE; END IF;
 END;

 -- One missed day of nine is too soon to say; of ten it is a tenth,
 -- of twenty a twentieth, and of twenty-one it is no concern.
 RESET ROLE;
 PERFORM set_config('becomuna.actor_person_id',staff::text,true);
 FOR d IN 1..20 LOOP
  INSERT INTO daily_attendance(id,enrollment_id,attendance_date,state,recorded_by,is_current)
  VALUES(gen_random_uuid(),en_child,day-d,CASE d WHEN 1 THEN 'excused' ELSE 'present' END,staff,true);
  SELECT c.level,c.missed_days INTO found,missed FROM becomuna_auth.school_attendance_concerns(op,100) c WHERE c.enrollment_id=en_child;
  IF found IS DISTINCT FROM (CASE WHEN d+1<10 THEN NULL WHEN d+1=10 THEN 'chronic' WHEN d+1<=20 THEN 'at_risk' END)
  THEN RAISE EXCEPTION '1 missed of % days is %',d+1,found; END IF;
 END LOOP;

 -- Four earlier days had class and nobody marked them: enrolled, not missed.
 -- A cancelled class, and one before the child enrolled, are not school days.
 FOREACH d IN ARRAY ARRAY[22,23,24,25,26,52] LOOP
  held:=((day-d)::timestamp+interval '9 hours') AT TIME ZONE zone; event:=gen_random_uuid();
  INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
  VALUES(event,cal,'Homeroom','instruction',held,held+interval '5 hours',CASE d WHEN 26 THEN 'cancelled' ELSE 'completed' END);
  INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state)
  VALUES(gen_random_uuid(),event,room,held,held+interval '5 hours','confirmed');
  INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state)
  VALUES(gen_random_uuid(),lesson,'onsite',event,CASE d WHEN 26 THEN 'cancelled' ELSE 'completed' END);
 END LOOP;
 -- The year's days are the ones the daily roster expects, day by day.
 IF EXISTS((SELECT s.enrollment_id,s.school_date FROM becomuna_auth.school_office_enrolled_days(op,day-60,day) s
    EXCEPT SELECT x.enrollment_id,day-n FROM generate_series(0,60) n,becomuna_auth.expected_daily_attendance_rows(op,day-n) x)
   UNION ALL (SELECT x.enrollment_id,day-n FROM generate_series(0,60) n,becomuna_auth.expected_daily_attendance_rows(op,day-n) x
    EXCEPT SELECT s.enrollment_id,s.school_date FROM becomuna_auth.school_office_enrolled_days(op,day-60,day) s))
 THEN RAISE EXCEPTION 'enrolled days differ from the daily roster'; END IF;
 IF has_function_privilege('becomuna_app','becomuna_auth.school_office_enrolled_days(uuid,date,date)','EXECUTE')
 THEN RAISE EXCEPTION 'enrolled days are open to the application'; END IF;

 -- Leaving with exactly half of class left makes it a missed day; a minute
 -- later does not, and neither does leaving early on a school activity.
 SET LOCAL ROLE becomuna_app;
 FOR gone IN SELECT * FROM (VALUES(150,'family',true),(151,'family',false),(60,'school_activity',false)) v(minutes,why,counts) LOOP
  entry:=gen_random_uuid();
  PERFORM becomuna_auth.record_school_office_entry(sid,digest,entry,gen_random_uuid(),en_child,'departure',
   morning+gone.minutes*interval '1 minute',gone.why,false,NULL,pickup,NULL);
  SELECT c.missed_days,c.enrolled_days,c.unmarked_days INTO missed,enrolled,unmarked
   FROM becomuna_auth.school_attendance_concerns(op,100) c WHERE c.enrollment_id=en_child;
  IF gone.counts AND (enrolled,unmarked) IS DISTINCT FROM (25::bigint,4::bigint)
  THEN RAISE EXCEPTION '% enrolled and % unmarked days',enrolled,unmarked; END IF;
  IF missed IS DISTINCT FROM (CASE WHEN gone.counts THEN 2 END) THEN
   RAISE EXCEPTION 'leaving after % minutes for % gives % missed days',gone.minutes,gone.why,missed; END IF;
  PERFORM becomuna_auth.void_school_office_entry(sid,digest,entry,'Next case');
 END LOOP;
 -- Away for the middle of the day and back again: only the hours away count.
 PERFORM becomuna_auth.record_school_office_entry(sid,digest,gen_random_uuid(),gen_random_uuid(),en_child,'departure',
  morning+interval '1 hour','appointment',true,NULL,pickup,NULL);
 PERFORM becomuna_auth.record_school_office_entry(sid,digest,gen_random_uuid(),gen_random_uuid(),en_child,'arrival',
  morning+interval '3 hours','appointment',false,NULL,NULL,NULL);
 IF (becomuna_auth.school_office_student(op,en_child,day)->'classTime'->>'missedMinutes')<>'120'
 THEN RAISE EXCEPTION 'coming back did not end the time away'; END IF;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.my_daily_attendance(op,100,NULL) a
   WHERE a.enrollment_id=en_child AND a.is_current AND a.attendance_date=day AND a.excused)
 THEN RAISE EXCEPTION 'coming back changed why they left'; END IF;
END $scenario$;
ROLLBACK;
