-- Dates of a class from the plan of its course, then a change and a
-- cancellation of the dates that remain: clock times across the start of
-- daylight saving time, a closed day, several sessions on one day, a room in
-- use, a session that waits for another to leave its time, one notice for each
-- person, and lessons that move along only when asked. HTTP refusals are proven in class-dates.test.ts.
-- Rolled back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
 IF current_database() NOT LIKE 'becomuna_test_%' THEN
  RAISE EXCEPTION 'the class dates scenario requires a disposable test database';
 END IF;
END $guard$;
-- The dates of a class with their place, planned session and activities.
CREATE FUNCTION pg_temp.dates(p_class uuid) RETURNS text LANGUAGE sql AS $$
 SELECT string_agg(to_char(e.starts_at AT TIME ZONE 'America/Los_Angeles','MM-DD HH24:MI')||' '||to_char(e.ends_at-e.starts_at,'HH24:MI')
   ||' '||coalesce(l.place,'-')||' '||e.title||' ['||coalesce((SELECT string_agg(a.title,'+' ORDER BY sa.position)
     FROM session_activities sa JOIN activities a ON a.id=sa.activity_id WHERE sa.session_id=s.id),'')||']'
   ||CASE WHEN EXISTS(SELECT 1 FROM resource_reservations rr WHERE rr.event_id=e.id AND rr.state='confirmed') THEN ' room' ELSE '' END,
   ', ' ORDER BY e.starts_at)
 FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id LEFT JOIN class_session_plans l ON l.session_id=s.id
 WHERE s.class_id=p_class AND s.state<>'cancelled'
$$;
DO $scenario$
DECLARE
 org uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); site uuid:=gen_random_uuid(); room uuid:=gen_random_uuid(); tiny uuid:=gen_random_uuid();
 cal uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); teacher uuid:=gen_random_uuid(); learner uuid:=gen_random_uuid();
 dep uuid:=gen_random_uuid(); role_key uuid:=gen_random_uuid(); perm_key uuid; scope_ref uuid:=gen_random_uuid();
 acct uuid:=gen_random_uuid(); self_grant uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); digest text:='class-dates-'||staff::text;
 cls uuid:=gen_random_uuid(); offering uuid; file uuid:=gen_random_uuid(); imp uuid:=gen_random_uuid(); evenings uuid:=gen_random_uuid(); course uuid:=gen_random_uuid();
 version uuid:=gen_random_uuid(); unit uuid:=gen_random_uuid(); lesson uuid[]:=ARRAY[gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 adoption uuid:=gen_random_uuid(); enrolled uuid:=gen_random_uuid(); other_event uuid:=gen_random_uuid(); second_seat uuid:=gen_random_uuid();
 pattern uuid:=gen_random_uuid(); z text:='America/Los_Angeles'; slots jsonb; asked jsonb; moves jsonb; found text; n integer; first_id uuid; row record;
BEGIN
 INSERT INTO organizations(id,name,status,settings_timezone) VALUES(org,'Synthetic Dates School','active',z);
 INSERT INTO operations(id,operator_id,name,kind,status) VALUES(op,org,'Synthetic program','community_learning','active');
 INSERT INTO persons(id,given_name,family_name,status) VALUES
  (staff,'Synthetic','Scheduler','active'),(teacher,'Tess','Teacher','active'),(learner,'Lee','Learner','active'),(second_seat,'Sam','Second','active');
 INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES(site,'West','physical',z,'active',org);
 INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES(gen_random_uuid(),op,site,now()-interval '9 days');
 INSERT INTO spaces(id,site_id,name,capacity,kind,status) VALUES(room,site,'Room 1',20,'classroom','active'),(tiny,site,'Closet',1,'classroom','active');
 INSERT INTO calendars(id,operation_id,name,timezone) VALUES(cal,op,'Program calendar',z);
 SELECT id INTO STRICT offering FROM offering_versions ORDER BY id LIMIT 1;
 INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at) VALUES(dep,op,offering,'Program','active',now()-interval '9 days');
 INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at) VALUES
  (cls,dep,'Air quality','active','blended',now()-interval '1 day','2032-06-01');
 INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES(gen_random_uuid(),cls,teacher,'teacher',now()-interval '1 day');
 INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES
  (enrolled,learner,dep,'active',now()-interval '1 day'),(second_seat,second_seat,dep,'active',now()-interval '1 day');
 INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES
  (gen_random_uuid(),cls,enrolled,learner,'active','noncredit',now()-interval '1 day',dep,op),
  (gen_random_uuid(),cls,second_seat,second_seat,'active','noncredit',now()-interval '1 day',dep,op);
 -- Closed on Thursday, March 11.
 INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
 VALUES(op,cal,'Staff day','other','2032-03-11'::timestamp AT TIME ZONE z,'2032-03-12'::timestamp AT TIME ZONE z,'scheduled'),
  (other_event,cal,'Rehearsal','other','2032-03-16 18:30'::timestamp AT TIME ZONE z,'2032-03-16 19:30'::timestamp AT TIME ZONE z,'scheduled');
 INSERT INTO operation_closures(id,operation_id,event_id,name,kind,starts_on,ends_on,declared_by,cancelled_sessions)
 VALUES(op,op,op,'Staff day','staff_day','2032-03-11','2032-03-11',staff,0);
 INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state)
 SELECT gen_random_uuid(),e.id,room,e.starts_at,e.ends_at,'confirmed' FROM calendar_events e WHERE e.id=other_event;

 -- A course of three lessons whose plan has four sessions; the last has none.
 INSERT INTO courses(id,publisher_id,title) VALUES(course,org,'Air quality');
 INSERT INTO course_versions(id,course_id,revision,title,state) VALUES(version,course,1,'Air quality','draft');
 INSERT INTO course_units(id,course_version_id,title,position) VALUES(unit,version,'One',1);
 FOR n IN 1..3 LOOP
  INSERT INTO lessons(id,unit_id,title,position) VALUES(lesson[n],unit,'Lesson '||n,n);
  INSERT INTO activities(id,lesson_id,title,kind,position,configuration) VALUES
   (gen_random_uuid(),lesson[n],'L'||n||'b','discussion',2,'{}'),(gen_random_uuid(),lesson[n],'L'||n||'a','reading',1,'{}');
 END LOOP;
 INSERT INTO course_delivery_plans(id,course_version_id,key,position,mode) VALUES
  (gen_random_uuid(),version,'alone',1,'self_paced'),(evenings,version,'evenings',2,'blended');
 WITH planned AS (INSERT INTO course_plan_sessions(delivery_plan_id,key,position,title,minutes) VALUES
  (evenings,'s1',1,'Air and health',90),(evenings,'s2',2,'The index',90),(evenings,'s3',3,'Smoke days',60),(evenings,'s4',4,'Sharing',60)
  RETURNING id,key)
 INSERT INTO course_plan_session_lessons(session_id,lesson_id,position)
 SELECT p.id,lesson[l.nth],l.place FROM planned p
 JOIN (VALUES('s1',1,1),('s2',2,1),('s3',3,1),('s3',2,2)) l(key,nth,place) USING(key);
 UPDATE course_versions SET state='published' WHERE id=version;
 INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES(file,org,'synthetic/plan','application/json','plan','approved');
 INSERT INTO curriculum_imports(id,owner_id,source_asset_id,format,source_system,digest,state,report)
 VALUES(imp,org,file,'curriculum-plan/v1','synthetic','plan','imported','{}');
 INSERT INTO curriculum_external_refs(id,import_id,external_key,course_version_id) VALUES(gen_random_uuid(),imp,'courses/course',version);
 INSERT INTO curriculum_external_refs(id,import_id,external_key,lesson_id)
 SELECT gen_random_uuid(),imp,'courses/course/units/one/lessons/l'||k,lesson[k] FROM generate_series(1,3) k;
 INSERT INTO course_adoptions(id,operation_id,course_version_id,approved_by,valid_from) VALUES(adoption,op,version,staff,now()-interval '1 day');
 INSERT INTO class_curriculum_adoptions(id,class_id,adoption_id,valid_from) VALUES(gen_random_uuid(),cls,adoption,now()-interval '1 day');

 INSERT INTO entity_refs(id,kind,operation_id) VALUES(scope_ref,'operation',op);
 INSERT INTO roles(id,code,name) VALUES(role_key,'class_dates_'||role_key,'Scheduler');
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
 -- Tuesdays in the room at six, Thursdays online at five.
 slots:='[{"weekday":4,"startTime":"17:00","place":"online"},{"weekday":2,"startTime":"18:00","place":"in_person"}]';

 -- ---------------------------------------------------------------------
 -- Set up
 -- ---------------------------------------------------------------------
 SET LOCAL ROLE becomuna_app;
 -- The closed Thursday and the Tuesday the room is taken get no session, the
 -- planned sessions go on after them, and the list stops when all have a date.
 SELECT string_agg(to_char(d.occurs_at,'MM-DD')||' '||to_char(d.starts_at AT TIME ZONE 'UTC','HH24:MI')||'-'||to_char(d.ends_at AT TIME ZONE 'UTC','HH24:MI')
   ||' '||d.place||' '||coalesce(d.problem,CASE WHEN d.chosen THEN d.item->>'title' ELSE 'left out: '||(d.clashes->0->>'title') END),', ' ORDER BY d.occurs_at) INTO found
 FROM becomuna_auth.class_dates_check(cls,slots,'2032-03-09',NULL,NULL,z,'{}','{}','evenings',NULL,room) d;
 IF found IS DISTINCT FROM '03-09 02:00-03:30 in_person Air and health, 03-11 01:00-02:30 online left out: Staff day, 03-16 01:00-02:30 in_person room_taken, 03-18 00:00-01:30 online The index, 03-23 01:00-02:00 in_person Smoke days, 03-25 00:00-01:00 online Sharing' THEN
  RAISE EXCEPTION 'the dates read %',found; END IF;
 -- Two people do not fit in a room for one, and need none online.
 SELECT string_agg(DISTINCT coalesce(d.problem,d.place),',') INTO found
 FROM becomuna_auth.class_dates_check(cls,slots,'2032-03-23','2032-03-25',NULL,z,'{}','{}','evenings',NULL,tiny) d;
 IF found IS DISTINCT FROM 'online,room_too_small' THEN RAISE EXCEPTION 'a room that is too small reads %',found; END IF;
 -- What holds the room: its times, and no title for a booking that is no class.
 SELECT string_agg(k->>'kind'||' '||coalesce(k->>'title','-')||' '||to_char((k->>'starts_at')::timestamptz AT TIME ZONE z,'HH24:MI'),',') INTO found
 FROM becomuna_auth.class_dates_check(cls,slots,'2032-03-16','2032-03-16',NULL,z,'{}','{}','evenings',NULL,room) d, jsonb_array_elements(d.clashes) k;
 IF found IS DISTINCT FROM 'room - 18:30' THEN RAISE EXCEPTION 'the room is held by %',found; END IF;
 -- Several sessions on one day follow the plan. One that begins before the
 -- planned 90 minutes are over gets none.
 SELECT string_agg(to_char(d.occurs_at,'DD HH24:MI')||' '||coalesce(d.problem,d.item->>'title'),', ' ORDER BY d.occurs_at) INTO found
 FROM becomuna_auth.class_dates_check(cls,'[{"weekday":2,"startTime":"09:00"},{"weekday":2,"startTime":"10:00"},{"weekday":2,"startTime":"13:00"}]',
  '2032-03-23',NULL,3,z,'{}','{}','evenings',NULL,NULL) d;
 IF found IS DISTINCT FROM '23 09:00 Air and health, 23 10:00 already_scheduled, 23 13:00 The index, 30 09:00 Smoke days' THEN RAISE EXCEPTION 'one day reads %',found; END IF;
 BEGIN
  PERFORM becomuna_auth.class_dates_check(cls,'[{"weekday":2,"startTime":"09:00","endTime":"10:30"},{"weekday":2,"startTime":"10:00","endTime":"11:00"}]',
   '2032-03-23',NULL,3,z,'{}','{}',NULL,NULL,NULL);
  RAISE EXCEPTION 'times that overlap were planned';
 EXCEPTION WHEN check_violation THEN NULL; END;
 -- Without a plan: a number of sessions, and a time to end is needed.
 SELECT count(*) INTO n FROM becomuna_auth.class_dates_check(cls,'[{"weekday":3,"startTime":"09:00","endTime":"10:00"}]','2032-03-10',NULL,5,z,'{}','{}',NULL,NULL,NULL);
 IF n<>5 THEN RAISE EXCEPTION 'five sessions read %',n; END IF;
 BEGIN
  PERFORM becomuna_auth.class_dates_check(cls,slots,'2032-03-10',NULL,5,z,'{}','{}',NULL,NULL,NULL);
  RAISE EXCEPTION 'a session without an end was planned';
 EXCEPTION WHEN check_violation THEN NULL; END;

 -- Another planned session than the one on screen, one date too many, and a
 -- closed day nobody accepted: nothing is made.
 asked:='[{"date":"2032-03-09","startTime":"18:00","plannedSession":1},{"date":"2032-03-18","startTime":"17:00","plannedSession":2},{"date":"2032-03-23","startTime":"18:00","plannedSession":3}]';
 BEGIN
  PERFORM becomuna_auth.create_class_dates(sid,digest,pattern,cls,cal,NULL,slots,'[{"date":"2032-03-09","startTime":"18:00","plannedSession":2}]',z,'evenings',room,org,op,NULL);
  RAISE EXCEPTION 'something else than shown was created';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.create_class_dates(sid,digest,pattern,cls,cal,NULL,slots,asked||'[{"date":"2032-03-25","startTime":"17:00","plannedSession":4},{"date":"2032-03-30","startTime":"18:00","plannedSession":5}]',z,'evenings',room,org,op,NULL);
  RAISE EXCEPTION 'more dates than planned sessions were created';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.create_class_dates(sid,digest,pattern,cls,cal,NULL,slots,'[{"date":"2032-03-11","startTime":"17:00","plannedSession":1}]',z,'evenings',room,org,op,NULL);
  RAISE EXCEPTION 'a closed day was created unasked';
 EXCEPTION WHEN exclusion_violation THEN NULL; END;
 IF EXISTS(SELECT 1 FROM becomuna_auth.class_session_schedule(cls)) THEN RAISE EXCEPTION 'part of a request was created'; END IF;

 SELECT c.session_count INTO n FROM becomuna_auth.create_class_dates(sid,digest,pattern,cls,cal,NULL,slots,asked,z,'evenings',room,org,op,NULL) c;
 IF n<>3 OR NOT (SELECT c.repeated FROM becomuna_auth.create_class_dates(sid,digest,pattern,cls,cal,NULL,slots,asked,z,'evenings',room,org,op,NULL) c) THEN
  RAISE EXCEPTION 'created % and not once',n; END IF;
 BEGIN
  PERFORM becomuna_auth.create_class_dates(sid,digest,pattern,cls,cal,'Other',slots,asked,z,'evenings',room,org,op,NULL);
  RAISE EXCEPTION 'one id made two requests';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 RESET ROLE;
 found:=pg_temp.dates(cls);
 IF found IS DISTINCT FROM '03-09 18:00 01:30 in_person Air and health [L1a+L1b] room, 03-18 17:00 01:30 online The index [L2a+L2b], 03-23 18:00 01:00 in_person Smoke days [L2a+L2b+L3a+L3b] room' THEN
  RAISE EXCEPTION 'the sessions read %',found; END IF;
 IF (becomuna_auth.class_date_setup(cls)#>>'{plans,0,sessions,3,startsAt}') IS NOT NULL OR (becomuna_auth.class_date_setup(cls)#>>'{plans,0,sessions,0,startsAt}') IS NULL
  OR jsonb_array_length(becomuna_auth.class_date_setup(cls)->'upcoming')<>3 THEN
  RAISE EXCEPTION 'the setup reads %',becomuna_auth.class_date_setup(cls); END IF;

 -- ---------------------------------------------------------------------
 -- Change the rest
 -- ---------------------------------------------------------------------
 -- All three move one place on, so each new time is the old time of the next.
 SET LOCAL ROLE becomuna_app;
 SELECT string_agg(to_char(d.occurs_at,'MM-DD')||' '||coalesce(d.problem,CASE WHEN d.chosen THEN d.item->>'title' ELSE '-' END),', ' ORDER BY d.occurs_at),
  jsonb_agg(jsonb_build_object('sessionId',d.item->>'sessionId','date',d.occurs_at::date,'startTime',d.occurs_at::time,'expectedStart',d.item->>'startsAt','expectedEnd',d.item->>'endsAt')) FILTER (WHERE d.chosen)
 INTO found,moves FROM becomuna_auth.class_dates_check(cls,slots,'2032-03-16',NULL,NULL,z,'{}','{}',NULL,
  ARRAY(SELECT s.session_id FROM becomuna_auth.class_session_schedule(cls) s),NULL) d;
 IF found IS DISTINCT FROM '03-16 room_taken, 03-18 Air and health, 03-23 The index, 03-25 Smoke days' THEN RAISE EXCEPTION 'the change reads %',found; END IF;
 SELECT c.changed INTO n FROM becomuna_auth.change_class_dates(sid,digest,cls,moves,slots,z,org,op,NULL) c;
 IF n<>3 THEN RAISE EXCEPTION '% sessions changed',n; END IF;
 IF (SELECT c.changed FROM becomuna_auth.change_class_dates(sid,digest,cls,moves,slots,z,org,op,NULL) c)<>0 THEN RAISE EXCEPTION 'a repeat changed something'; END IF;
 RESET ROLE;
 -- Lessons went with their sessions. Online sessions gave their room back.
 found:=pg_temp.dates(cls);
 IF found IS DISTINCT FROM '03-18 17:00 01:30 online Air and health [L1a+L1b], 03-23 18:00 01:30 in_person The index [L2a+L2b], 03-25 17:00 01:00 online Smoke days [L2a+L2b+L3a+L3b]' THEN
  RAISE EXCEPTION 'the moved sessions read %',found; END IF;
 SELECT string_agg(x.payload->>'change'||' '||coalesce(x.payload->>'sessions','1'),',') INTO found FROM notifications x WHERE x.person_id=learner AND x.payload->>'classId'=cls::text;
 IF found IS DISTINCT FROM 'rescheduled 3' THEN RAISE EXCEPTION 'the learner was told %',found; END IF;

 -- ---------------------------------------------------------------------
 -- Cancel, and lessons along
 -- ---------------------------------------------------------------------
 SELECT s.id INTO first_id FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id WHERE s.class_id=cls ORDER BY e.starts_at LIMIT 1;
 UPDATE calendar_events SET title='Guest speaker' WHERE id=(SELECT s.event_id FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id WHERE s.class_id=cls ORDER BY e.starts_at DESC LIMIT 1);
 SET LOCAL ROLE becomuna_app;
 SELECT string_agg(o.title||' '||coalesce(to_char(o.starts_at AT TIME ZONE z,'MM-DD'),'no date')||CASE WHEN o.moves THEN ' moves' ELSE '' END,', ' ORDER BY o.session_number) INTO found
 FROM becomuna_auth.class_lesson_order_check(cls,ARRAY[first_id]) o;
 IF found IS DISTINCT FROM 'Air and health 03-23 moves, The index 03-25 moves, Smoke days no date, Sharing no date' THEN RAISE EXCEPTION 'the lessons would read %',found; END IF;
 SELECT jsonb_build_array(jsonb_build_object('sessionId',s.session_id,'expectedStart',s.scheduled_start,'expectedEnd',s.scheduled_end)) INTO asked
 FROM becomuna_auth.class_session_schedule(cls) s WHERE s.session_id=first_id;
 SELECT * INTO row FROM becomuna_auth.cancel_class_dates(sid,digest,cls,asked,false,org,op);
 IF (row.cancelled,row.lessons_moved,row.without_date) IS DISTINCT FROM (1,0,2) THEN RAISE EXCEPTION 'cancelling answered %',row; END IF;
 RESET ROLE;
 -- Not asked: the other sessions keep their lessons.
 found:=pg_temp.dates(cls);
 IF found IS DISTINCT FROM '03-23 18:00 01:30 in_person The index [L2a+L2b], 03-25 17:00 01:00 online Guest speaker [L2a+L2b+L3a+L3b]' THEN RAISE EXCEPTION 'after cancelling: %',found; END IF;
 SET LOCAL ROLE becomuna_app;
 SELECT * INTO row FROM becomuna_auth.cancel_class_dates(sid,digest,cls,'[]',true,org,op);
 IF (row.cancelled,row.lessons_moved,row.without_date) IS DISTINCT FROM (0,2,2) THEN RAISE EXCEPTION 'moving lessons answered %',row; END IF;
 RESET ROLE;
 found:=pg_temp.dates(cls);
 IF found IS DISTINCT FROM '03-23 18:00 01:30 in_person Air and health [L1a+L1b], 03-25 17:00 01:00 online Guest speaker [L2a+L2b]' THEN RAISE EXCEPTION 'the lessons read %',found; END IF;
 IF (SELECT count(*) FROM notifications x WHERE x.person_id=learner AND x.payload->>'change'='cancelled')<>1 THEN RAISE EXCEPTION 'the cancellation was not told once'; END IF;
 -- What has no date can be given one, and only that.
 SET LOCAL ROLE becomuna_app;
 SELECT string_agg(d.item->>'title',', ' ORDER BY d.occurs_at) INTO found
 FROM becomuna_auth.class_dates_check(cls,slots,'2032-03-30',NULL,NULL,z,'{}','{}','evenings',NULL,NULL) d;
 IF found IS DISTINCT FROM 'Smoke days, Sharing' THEN RAISE EXCEPTION 'without a date: %',found; END IF;

 -- Two on one day, made together.
 SELECT c.session_count INTO n FROM becomuna_auth.create_class_dates(sid,digest,gen_random_uuid(),cls,cal,'Studio',
  '[{"weekday":3,"startTime":"09:00","endTime":"10:00"},{"weekday":3,"startTime":"10:00","endTime":"11:00"}]',
  '[{"date":"2032-04-07","startTime":"09:00"},{"date":"2032-04-07","startTime":"10:00"},{"date":"2032-04-14","startTime":"10:00"}]',z,NULL,NULL,org,op,NULL) c;
 IF n<>3 THEN RAISE EXCEPTION 'two on one day made %',n; END IF;
 -- A session that began is never touched, whatever is asked.
 RESET ROLE;
 UPDATE class_sessions SET state='in_progress',actual_start=now() WHERE class_id=cls AND state='scheduled' AND id=(moves->1->>'sessionId')::uuid;
 SET LOCAL ROLE becomuna_app;
 BEGIN
  PERFORM becomuna_auth.change_class_dates(sid,digest,cls,moves,slots,z,org,op,NULL);
  RAISE EXCEPTION 'a session that began was moved';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.cancel_class_dates(sid,digest,cls,jsonb_build_array(moves->1),true,org,op);
  RAISE EXCEPTION 'a session that began was cancelled';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  PERFORM 1 FROM class_session_plans;
  RAISE EXCEPTION 'session plans are readable directly';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- Someone who may not schedule the class.
 PERFORM set_config('becomuna.actor_person_id',learner::text,true);
 IF becomuna_auth.class_date_setup(cls) IS NOT NULL THEN RAISE EXCEPTION 'a learner reads the setup'; END IF;
 BEGIN
  PERFORM becomuna_auth.class_lesson_order_check(cls,'{}');
  RAISE EXCEPTION 'a learner reads the lesson order';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF (SELECT string_agg(p.place,',' ORDER BY p.place) FROM becomuna_auth.class_session_places(cls) p) IS DISTINCT FROM 'in_person,online,online' THEN
  RAISE EXCEPTION 'a learner does not read where class is'; END IF;
 RESET ROLE;
END $scenario$;
ROLLBACK;
