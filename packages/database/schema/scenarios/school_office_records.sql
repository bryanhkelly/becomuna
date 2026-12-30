-- Emergency contacts, households with siblings, and the desk's note on a class,
-- under the application role. The denied readers, replays and the batch command
-- are proven over HTTP in school-office-records.test.ts. Rolled back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
 IF current_database() NOT LIKE 'becomuna_test_%' THEN
  RAISE EXCEPTION 'the school office records scenario requires a disposable test database';
 END IF;
END $guard$;
CREATE FUNCTION pg_temp.sign_in(p_person uuid,p_org uuid,p_op uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE acct uuid:=gen_random_uuid(); grant_id uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
BEGIN
 INSERT INTO accounts(id,status) VALUES(acct,'active');
 INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
 VALUES(grant_id,acct,p_person,'self',now()-interval '1 hour');
 INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
 VALUES(sid,acct,'records-'||p_person,now()+interval '1 hour',p_person,grant_id,now()-interval '1 minute',now(),'password');
 INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
 VALUES(gen_random_uuid(),sid,acct,p_person,grant_id,'self','self',now()-interval '1 minute');
 RETURN sid;
END $$;
CREATE FUNCTION pg_temp.act_as(p_person uuid,p_org uuid,p_op uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM set_config('becomuna.actor_person_id',p_person::text,true);
 PERFORM set_config('becomuna.workspace_organization_id',p_org::text,true);
 PERFORM set_config('becomuna.workspace_operation_ids',p_op::text,true);
 PERFORM set_config('becomuna.workspace_organization_wide','false',true);
END $$;
DO $scenario$
DECLARE
 op uuid:='00000000-0000-4000-8000-000000000004';
 org uuid:='00000000-0000-4000-8000-000000000001';
 site uuid:='00000000-0000-4000-8000-000000000003';
 dep uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); mum uuid:=gen_random_uuid(); dad uuid:=gen_random_uuid();
 ada uuid:=gen_random_uuid(); ben uuid:=gen_random_uuid(); cara uuid:=gen_random_uuid();
 en_ada uuid:=gen_random_uuid(); en_ben uuid:=gen_random_uuid(); en_cara uuid:=gen_random_uuid();
 cal uuid:=gen_random_uuid(); room uuid:=gen_random_uuid(); event uuid; lesson uuid:=gen_random_uuid(); who uuid;
 scope_ref uuid; role_key uuid:=gen_random_uuid(); perm text; perm_key uuid;
 s_staff uuid; s_mum uuid; s_dad uuid; d_staff text:='records-'||staff; d_mum text:='records-'||mum; d_dad text:='records-'||dad;
 zone text:=becomuna_auth.school_office_timezone('00000000-0000-4000-8000-000000000004');
 day date:=(now() AT TIME ZONE zone)::date-1;
 nine timestamptz:=(day::timestamp+interval '9 hours') AT TIME ZONE zone;
 aunt uuid:=gen_random_uuid(); neighbor uuid:=gen_random_uuid(); school_added uuid:=gen_random_uuid(); aunt_ben uuid:=gen_random_uuid();
 home uuid:=gen_random_uuid(); entry uuid:=gen_random_uuid(); card jsonb; note jsonb; gone record; n integer;
BEGIN
 INSERT INTO entity_refs(id,kind,operation_id) SELECT gen_random_uuid(),'operation',op
  WHERE NOT EXISTS(SELECT 1 FROM entity_refs WHERE kind='operation' AND operation_id=op);
 SELECT id INTO STRICT scope_ref FROM entity_refs WHERE kind='operation' AND operation_id=op ORDER BY id LIMIT 1;
 INSERT INTO persons(id,given_name,family_name,status) VALUES (staff,'Synthetic','Office','active'),(mum,'Synthetic','Mum','active'),
  (dad,'Synthetic','Dad','active'),(ada,'Ada','Synthetic','active'),(ben,'Ben','Synthetic','active'),(cara,'Cara','Synthetic','active');
 INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at)
 VALUES(dep,op,'00000000-0000-4000-8000-000000000008','School records fixture','active',nine-interval '60 days');
 INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id)
 VALUES(gen_random_uuid(),op,org,'program',nine-interval '60 days','approved',dep);
 INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES(gen_random_uuid(),dep,site);
 INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES (en_ada,ada,dep,'active',nine-interval '50 days'),
  (en_ben,ben,dep,'active',nine-interval '50 days'),(en_cara,cara,dep,'active',nine-interval '50 days');
 -- Mum may say who collects both children; Dad may only see to enrollment.
 INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES
  (gen_random_uuid(),mum,ada,'{"attendance":true,"custody":true}',staff,nine-interval '50 days'),
  (gen_random_uuid(),mum,ben,'{"attendance":true,"custody":true}',staff,nine-interval '50 days'),
  (gen_random_uuid(),dad,ada,'{"enrollment":true}',staff,nine-interval '50 days');
 INSERT INTO calendars(id,operation_id,name,timezone) VALUES(cal,op,'School records',zone);
 INSERT INTO spaces(id,site_id,name,kind,status,capacity) VALUES(room,site,'Records scenario room','classroom','active',20);
 INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES(lesson,dep,'Records class','active','onsite',20);
 FOREACH who IN ARRAY ARRAY[en_ada,en_ben,en_cara] LOOP
  INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
  SELECT gen_random_uuid(),lesson,e.id,e.person_id,'active','noncredit',nine-interval '50 days',dep,op FROM enrollments e WHERE e.id=who;
 END LOOP;
 event:=gen_random_uuid();
 INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES(event,cal,'Class','instruction',nine,nine+interval '5 hours','completed');
 INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state) VALUES(gen_random_uuid(),event,room,nine,nine+interval '5 hours','confirmed');
 INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES(gen_random_uuid(),lesson,'onsite',event,'completed');
 INSERT INTO roles(id,code,name) VALUES(role_key,'school_records_'||role_key,'School records');
 FOREACH perm IN ARRAY ARRAY['read_attendance','write_attendance','write_enrollment'] LOOP
  INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),perm) ON CONFLICT(code) DO NOTHING;
  SELECT id INTO STRICT perm_key FROM permissions WHERE code=perm;
  INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),role_key,perm_key);
 END LOOP;
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES(gen_random_uuid(),staff,role_key,scope_ref,now()-interval '1 hour');
 s_staff:=pg_temp.sign_in(staff,org,op); s_mum:=pg_temp.sign_in(mum,org,op); s_dad:=pg_temp.sign_in(dad,org,op);

 -- A guardian names a contact who may also collect; the pickup record is the
 -- same one pickup already uses.
 PERFORM pg_temp.act_as(mum,org,op); SET LOCAL ROLE becomuna_app;
 PERFORM becomuna_auth.add_emergency_contact(s_mum,d_mum,aunt,op,ada,true,'Nia','Aunt','Aunt','555 010 0001',NULL,true,gen_random_uuid(),gen_random_uuid());
 PERFORM becomuna_auth.add_emergency_contact(s_mum,d_mum,neighbor,op,ada,true,'Joe','Neighbor','Neighbor','555 010 0002','555 010 0003',false,NULL,NULL);
 PERFORM becomuna_auth.add_emergency_contact(s_mum,d_mum,aunt_ben,op,ben,true,'Nia','Aunt','Aunt','555 010 0001',NULL,true,gen_random_uuid(),gen_random_uuid());
 IF jsonb_array_length(becomuna_auth.my_pickup_collectors(s_mum,d_mum,ada)->'items')<>1 THEN RAISE EXCEPTION 'the contact who may collect is not a collector'; END IF;
 BEGIN
  PERFORM becomuna_auth.add_emergency_contact(s_mum,d_mum,gen_random_uuid(),op,cara,true,'Nia','Aunt','Aunt','555 010 0001',NULL,false,NULL,NULL);
  RAISE EXCEPTION 'a stranger added a contact to a student';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM becomuna_auth.add_emergency_contact(s_mum,d_mum,gen_random_uuid(),op,ada,true,'No','Phone','Aunt','call me',NULL,false,NULL,NULL);
  RAISE EXCEPTION 'words were accepted as a phone number';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'emergency contact phone is invalid' THEN RAISE; END IF; END;
 BEGIN
  PERFORM 1 FROM public.emergency_contacts;
  RAISE EXCEPTION 'emergency contacts are readable directly';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM 1 FROM public.households;
  RAISE EXCEPTION 'households are readable directly';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;

 -- Dad may add someone to call, but cannot say they may collect, and sees only
 -- that the school holds two others.
 RESET ROLE; PERFORM pg_temp.act_as(dad,org,op); SET LOCAL ROLE becomuna_app;
 BEGIN
  PERFORM becomuna_auth.add_emergency_contact(s_dad,d_dad,gen_random_uuid(),op,ada,true,'Pat','Friend','Friend','555 010 0009',NULL,true,gen_random_uuid(),gen_random_uuid());
  RAISE EXCEPTION 'a guardian without custody named a collector';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 card:=becomuna_auth.my_emergency_contacts(s_dad,d_dad,ada)->0;
 IF card->>'others'<>'2' OR card->'items'<>'[]'::jsonb OR (card->>'mayName')::boolean THEN RAISE EXCEPTION 'Dad sees %',card; END IF;
 BEGIN
  PERFORM becomuna_auth.end_emergency_contact(s_dad,d_dad,aunt,true);
  RAISE EXCEPTION 'a guardian ended a contact someone else added';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;

 -- The school adds one who can never collect, and puts it first.
 RESET ROLE; PERFORM pg_temp.act_as(staff,org,op); SET LOCAL ROLE becomuna_app;
 BEGIN
  PERFORM becomuna_auth.add_emergency_contact(s_staff,d_staff,gen_random_uuid(),op,ada,false,'Sam','Coach','Coach','555 010 0004',NULL,true,gen_random_uuid(),gen_random_uuid());
  RAISE EXCEPTION 'the school named a collector';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'only a guardian names a collector' THEN RAISE; END IF; END;
 PERFORM becomuna_auth.add_emergency_contact(s_staff,d_staff,school_added,op,ada,false,'Sam','Coach','Coach','555 010 0004',NULL,false,NULL,NULL);
 PERFORM becomuna_auth.order_emergency_contacts(s_staff,d_staff,op,ada,false,ARRAY[school_added,aunt,neighbor]);
 BEGIN
  PERFORM becomuna_auth.order_emergency_contacts(s_staff,d_staff,op,ada,false,ARRAY[aunt,neighbor]);
  RAISE EXCEPTION 'an order that leaves someone out was accepted';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'emergency contacts have changed' THEN RAISE; END IF; END;

 -- Mum swaps her own two; the school's contact keeps its place.
 RESET ROLE; PERFORM pg_temp.act_as(mum,org,op); SET LOCAL ROLE becomuna_app;
 PERFORM becomuna_auth.order_emergency_contacts(s_mum,d_mum,op,ada,true,ARRAY[neighbor,aunt]);
 RESET ROLE; PERFORM pg_temp.act_as(staff,org,op); SET LOCAL ROLE becomuna_app;
 card:=becomuna_auth.school_office_student(op,en_ada,day);
 IF (SELECT string_agg(c->>'givenName'||(c->>'mayCollect'),',' ORDER BY i) FROM jsonb_array_elements(card->'emergencyContacts') WITH ORDINALITY x(c,i))
   <>'Samfalse,Joefalse,Niatrue' THEN RAISE EXCEPTION 'the desk calls %',card->'emergencyContacts'; END IF;
 -- A call can name the contact, by one list or the other but not both.
 PERFORM becomuna_auth.record_absence_contact(s_staff,d_staff,gen_random_uuid(),en_ada,day,NULL,'phone','reached',NULL,neighbor);
 IF becomuna_auth.school_office_student(op,en_ada,day)->'contacts'->0->>'emergencyContactName'<>'Joe Neighbor' THEN RAISE EXCEPTION 'the call does not say who answered'; END IF;
 FOR n IN 1..2 LOOP
  BEGIN
   PERFORM becomuna_auth.record_absence_contact(s_staff,d_staff,gen_random_uuid(),en_ada,day,CASE n WHEN 1 THEN mum END,'phone','reached',NULL,CASE n WHEN 1 THEN neighbor ELSE aunt_ben END);
   RAISE EXCEPTION 'absence contact % was accepted',n;
  EXCEPTION WHEN check_violation THEN IF SQLERRM<>'absence contact is invalid' THEN RAISE; END IF; END;
 END LOOP;

 -- Siblings by guardian; the aunt was named for both, as two pickup records
 -- for one person.
 IF (SELECT array_agg(s->>'enrollmentId') FROM jsonb_array_elements(card->'siblings') s) IS DISTINCT FROM ARRAY[en_ben::text]
 THEN RAISE EXCEPTION 'siblings are %',card->'siblings'; END IF;
 IF jsonb_array_length(card->'siblings'->0->'release')<>1 THEN RAISE EXCEPTION 'one aunt is two people: %',card->'siblings'; END IF;
 -- A household adds Cara, who shares no guardian.
 BEGIN
  PERFORM becomuna_auth.save_household(s_staff,d_staff,home,op,'Synthetic home','1 Main St','555 010 0100',ARRAY[cara,mum]);
  RAISE EXCEPTION 'an unrelated adult joined a household';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'household member is not in this program' THEN RAISE; END IF; END;
 PERFORM becomuna_auth.save_household(s_staff,d_staff,home,op,'Synthetic home','1 Main St','555 010 0100',ARRAY[ada,cara,mum]);
 card:=becomuna_auth.school_office_student(op,en_cara,day);
 IF card->'households'->0->>'address'<>'1 Main St' OR jsonb_array_length(card->'households'->0->'members')<>3
   OR card->'siblings'->0->>'enrollmentId'<>en_ada::text OR card->'siblings'->0->'release'<>'[]'::jsonb
 THEN RAISE EXCEPTION 'the household reads %',card; END IF;
 IF (SELECT count(*) FROM becomuna_auth.household_candidates(op,ada,NULL) c WHERE c.is_member)<>3
   OR NOT EXISTS(SELECT 1 FROM becomuna_auth.household_candidates(op,ada,NULL) c WHERE c.person_id=ben AND NOT c.is_member)
   OR NOT EXISTS(SELECT 1 FROM becomuna_auth.household_candidates(op,cara,'ben syn') c WHERE c.person_id=ben)
 THEN RAISE EXCEPTION 'the registrar cannot find the family'; END IF;
 -- Moving out keeps the history and ends the link.
 PERFORM becomuna_auth.save_household(s_staff,d_staff,home,op,'Synthetic home','2 Main St',NULL,ARRAY[ada,mum]);
 IF becomuna_auth.school_office_student(op,en_cara,day)->'siblings'<>'[]'::jsonb THEN RAISE EXCEPTION 'someone who moved out is still a sibling'; END IF;

 -- What the desk tells the teacher: in at ten, out from eleven to one.
 PERFORM becomuna_auth.record_school_office_entry(s_staff,d_staff,gen_random_uuid(),gen_random_uuid(),en_ada,'arrival',nine+interval '1 hour','transport',false,NULL,NULL,NULL);
 PERFORM becomuna_auth.record_school_office_entry(s_staff,d_staff,entry,gen_random_uuid(),en_ada,'departure',nine+interval '2 hours','appointment',true,NULL,
  (becomuna_auth.school_office_student(op,en_ada,day)->'collectors'->0->>'authorizationId')::uuid,NULL);
 PERFORM becomuna_auth.record_school_office_entry(s_staff,d_staff,gen_random_uuid(),gen_random_uuid(),en_ada,'arrival',nine+interval '4 hours','appointment',true,NULL,NULL,NULL);
 IF has_function_privilege('becomuna_app','becomuna_auth.school_office_class_note(uuid,date,timestamptz,timestamptz)','EXECUTE')
 THEN RAISE EXCEPTION 'the class note is open to the application'; END IF;
 RESET ROLE;
 FOR gone IN SELECT * FROM (VALUES
  (0,60,'arrival','absent'),(30,90,'arrival','late'),(0,90,'arrival','late'),(60,120,NULL,NULL),
  (90,150,'departure','partial'),(120,240,'departure','excused'),(150,200,'departure','excused'),(200,270,'departure','late'),
  (240,300,NULL,NULL)) v(from_minute,to_minute,kind,suggested) LOOP
  note:=becomuna_auth.school_office_class_note(en_ada,day,nine+gone.from_minute*interval '1 minute',nine+gone.to_minute*interval '1 minute');
  IF note->>'kind' IS DISTINCT FROM gone.kind OR note->>'suggested' IS DISTINCT FROM gone.suggested
  THEN RAISE EXCEPTION 'a class from % to % reads %',gone.from_minute,gone.to_minute,note; END IF;
 END LOOP;
 IF becomuna_auth.school_office_class_note(en_ben,day,nine,nine+interval '1 hour') IS NOT NULL THEN RAISE EXCEPTION 'a note about a student the desk never saw'; END IF;

 -- Ending a contact ends the pickup Mum asked for; the past call still names them.
 PERFORM pg_temp.act_as(mum,org,op); SET LOCAL ROLE becomuna_app;
 PERFORM becomuna_auth.end_emergency_contact(s_mum,d_mum,aunt,true);
 PERFORM becomuna_auth.end_emergency_contact(s_mum,d_mum,neighbor,true);
 IF becomuna_auth.my_pickup_collectors(s_mum,d_mum,ada)->'items'<>'[]'::jsonb THEN RAISE EXCEPTION 'a removed contact may still collect'; END IF;
 RESET ROLE; PERFORM pg_temp.act_as(staff,org,op); SET LOCAL ROLE becomuna_app;
 card:=becomuna_auth.school_office_student(op,en_ada,day);
 IF jsonb_array_length(card->'emergencyContacts')<>1 OR card->'contacts'->0->>'emergencyContactName'<>'Joe Neighbor'
 THEN RAISE EXCEPTION 'after removal the desk reads %',card; END IF;
END $scenario$;
ROLLBACK;
