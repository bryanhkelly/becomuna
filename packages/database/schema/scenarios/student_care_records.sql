-- Student care records with several students: who is out of compliance, what
-- each permission opens, medication rules and what the desk is told. Callers
-- and replays are proven over HTTP in student-care-records.test.ts. Rolled back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
 IF current_database() NOT LIKE 'becomuna_test_%' THEN
  RAISE EXCEPTION 'the student care scenario requires a disposable test database';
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
 op uuid:='00000000-0000-4000-8000-000000000004'; org uuid:='00000000-0000-4000-8000-000000000001';
 dep uuid:=gen_random_uuid(); nurse uuid:=gen_random_uuid(); dean uuid:=gen_random_uuid(); desk uuid:=gen_random_uuid(); mum uuid:=gen_random_uuid();
 kids uuid[]:=ARRAY[gen_random_uuid(),gen_random_uuid(),gen_random_uuid()]; ens uuid[]:=ARRAY[gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 grades text[]:=ARRAY['K','7',NULL]; y uuid:=gen_random_uuid(); rec uuid; scope_ref uuid; perm_key uuid; role_key uuid; w record; n integer;
 s_nurse uuid; s_dean uuid; s_mum uuid; d_nurse text:='records-'||nurse; d_dean text:='records-'||dean; d_mum text:='records-'||mum;
 zone text:=becomuna_auth.school_office_timezone('00000000-0000-4000-8000-000000000004'); today date:=(now() AT TIME ZONE zone)::date;
 mmr uuid; tdap uuid; med uuid:=gen_random_uuid(); dose uuid:=gen_random_uuid(); one uuid:=gen_random_uuid(); two uuid:=gen_random_uuid();
 alert uuid:=gen_random_uuid(); got jsonb;
BEGIN
 INSERT INTO entity_refs(id,kind,operation_id) SELECT gen_random_uuid(),'operation',op
  WHERE NOT EXISTS(SELECT 1 FROM entity_refs WHERE kind='operation' AND operation_id=op);
 SELECT id INTO STRICT scope_ref FROM entity_refs WHERE kind='operation' AND operation_id=op ORDER BY id LIMIT 1;
 INSERT INTO persons(id,given_name,family_name,status) VALUES (nurse,'Synthetic','Nurse','active'),(dean,'Synthetic','Dean','active'),
  (desk,'Synthetic','Desk','active'),(mum,'Synthetic','Mum','active');
 INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at)
 VALUES(dep,op,'00000000-0000-4000-8000-000000000008','Care fixture','active',now()-interval '300 days');
 INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id)
 VALUES(gen_random_uuid(),op,org,'program',now()-interval '300 days','approved',dep);
 INSERT INTO academic_years(id,operation_id,name,starts_on,ends_on,state) VALUES (y,op,'Care year',today-100,today+100,'active');
 FOR n IN 1..3 LOOP
  INSERT INTO persons(id,given_name,family_name,status) VALUES(kids[n],'Kid'||n,'Carefixture','active');
  INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES(ens[n],kids[n],dep,'active',now()-interval '90 days');
  IF grades[n] IS NOT NULL THEN
   rec:=gen_random_uuid();
   INSERT INTO academic_student_records(id,person_id,institution_id,student_number,status)
   SELECT rec,kids[n],o.operator_id,'CARE-'||n,'active' FROM operations o WHERE o.id=op;
   INSERT INTO academic_placements(id,student_record_id,enrollment_id,year_id,grade_level,valid_from)
   VALUES(gen_random_uuid(),rec,ens[n],y,grades[n],now()-interval '80 days');
  END IF;
 END LOOP;
 INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES
  (gen_random_uuid(),mum,kids[1],'{"health":true}',nurse,now()-interval '1 day'),(gen_random_uuid(),dean,kids[3],'{"health":true}',nurse,now()-interval '1 day');
 FOR w IN SELECT * FROM (VALUES (nurse,ARRAY['read_student_health','write_student_health']),(dean,ARRAY['read_student_support','write_student_support']),
   (desk,ARRAY['read_attendance','write_attendance'])) v(who,perms) LOOP
  role_key:=gen_random_uuid(); INSERT INTO roles(id,code,name) VALUES(role_key,'care_'||role_key,'Care');
  FOR n IN 1..cardinality(w.perms) LOOP
   INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),w.perms[n]) ON CONFLICT(code) DO NOTHING;
   SELECT id INTO STRICT perm_key FROM permissions WHERE code=w.perms[n];
   INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),role_key,perm_key);
  END LOOP;
  INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES(gen_random_uuid(),w.who,role_key,scope_ref,now()-interval '1 hour');
 END LOOP;
 s_nurse:=pg_temp.sign_in(nurse,org,op); s_dean:=pg_temp.sign_in(dean,org,op); s_mum:=pg_temp.sign_in(mum,org,op);

 -- Immunizations: MMR for everyone, Tdap from grade 7. An unknown grade is
 -- held to both.
 PERFORM pg_temp.act_as(nurse,org,op); SET LOCAL ROLE becomuna_app;
 BEGIN PERFORM 1 FROM public.health_alerts; RAISE EXCEPTION 'health alerts are readable directly';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 mmr:=becomuna_auth.save_immunization_requirement(s_nurse,d_nurse,op,'MMR carefixture',1,NULL,NULL);
 IF becomuna_auth.save_immunization_requirement(s_nurse,d_nurse,op,' mmr  Carefixture',2,NULL,NULL)<>mmr THEN RAISE EXCEPTION 'a changed requirement became a second one'; END IF;
 tdap:=becomuna_auth.save_immunization_requirement(s_nurse,d_nurse,op,'Tdap carefixture',1,7,12);
 IF (SELECT array_agg((x->>'givenName')||(x->>'missing') ORDER BY x->>'givenName') FROM jsonb_array_elements(becomuna_auth.student_health_list(op,'missing','carefixture',50,0)->'items') x)
  <>ARRAY['Kid11','Kid22','Kid32'] THEN RAISE EXCEPTION 'the missing list is wrong'; END IF;
 PERFORM becomuna_auth.record_immunization(s_nurse,d_nurse,gen_random_uuid(),op,kids[1],mmr,ARRAY[today-900,today-400],NULL,NULL,NULL);
 PERFORM becomuna_auth.record_immunization(s_nurse,d_nurse,gen_random_uuid(),op,kids[2],mmr,ARRAY[today-900],NULL,NULL,today+30);
 PERFORM becomuna_auth.record_immunization(s_nurse,d_nurse,gen_random_uuid(),op,kids[2],tdap,NULL,'medical',today,NULL);
 PERFORM becomuna_auth.record_immunization(s_nurse,d_nurse,gen_random_uuid(),op,kids[3],mmr,ARRAY[today-900],NULL,NULL,today);
 got:=becomuna_auth.student_health_list(op,'all','carefixture',50,0);
 IF (SELECT array_agg((x->>'givenName')||':'||(x->>'missing')||':'||(x->>'due') ORDER BY x->>'givenName') FROM jsonb_array_elements(got->'items') x)
  <>ARRAY['Kid1:0:0','Kid2:0:1','Kid3:1:1'] THEN RAISE EXCEPTION 'compliance is wrong: %',got; END IF;
 -- A due date or an exemption stops counting the day after it ends.
 RESET ROLE;
 UPDATE health_compliance_records SET due_on=today-1 WHERE person_id=kids[2] AND due_on IS NOT NULL;
 UPDATE health_compliance_records SET expires_on=today-1 WHERE person_id=kids[2] AND expires_on IS NOT NULL;
 SET LOCAL ROLE becomuna_app;
 IF (becomuna_auth.student_health_list(op,'missing','kid2 carefixture',50,0)->'items'->0->>'missing')<>'2' THEN RAISE EXCEPTION 'an expired answer still counts'; END IF;
 -- Correcting an answer replaces it; the earlier one is kept.
 PERFORM becomuna_auth.record_immunization(s_nurse,d_nurse,gen_random_uuid(),op,kids[1],mmr,ARRAY[today-900],NULL,NULL,NULL);
 IF (becomuna_auth.student_health(op,kids[1])->'immunizations'->0->>'status')<>'missing' THEN RAISE EXCEPTION 'the corrected answer is not used'; END IF;
 PERFORM becomuna_auth.retire_immunization_requirement(s_nurse,d_nurse,op,tdap);
 IF jsonb_array_length(becomuna_auth.student_health(op,kids[2])->'immunizations')<>1 THEN RAISE EXCEPTION 'a retired requirement still counts'; END IF;

 -- Medication: a permission, its dates, the time between doses, a correction.
 BEGIN PERFORM becomuna_auth.permit_medication(s_nurse,d_nurse,med,op,kids[1],'Inhaler','2 puffs','When wheezing',NULL,dean,NULL,today,today+30,4);
  RAISE EXCEPTION 'someone else''s guardian gave permission';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'medication needs a guardian permission' THEN RAISE; END IF; END;
 PERFORM becomuna_auth.permit_medication(s_nurse,d_nurse,med,op,kids[1],'Inhaler','2 puffs','When wheezing','Dr Lee',mum,NULL,today-1,today+30,4);
 PERFORM becomuna_auth.record_medication_dose(s_nurse,d_nurse,dose,med,now()-interval '1 hour','given',NULL);
 FOR w IN SELECT * FROM (VALUES ('medication dose is too soon',now(),'given'),('medication dose is too soon',now()-interval '3 hours','given'),
   ('medication dose is not valid',now(),'refused'),('medication dose is not valid',now()+interval '1 hour','given'),
   ('medication permission does not cover this time',now()-interval '3 days','given')) v(message,at,outcome) LOOP
  BEGIN PERFORM becomuna_auth.record_medication_dose(s_nurse,d_nurse,gen_random_uuid(),med,w.at,w.outcome,NULL); RAISE EXCEPTION 'accepted: %',w.message;
  EXCEPTION WHEN check_violation THEN IF SQLERRM<>w.message THEN RAISE; END IF; END;
 END LOOP;
 PERFORM becomuna_auth.remove_medication_dose(s_nurse,d_nurse,dose,'Wrong student');
 PERFORM becomuna_auth.record_medication_dose(s_nurse,d_nurse,gen_random_uuid(),med,now(),'given',NULL);
 IF jsonb_array_length(becomuna_auth.student_health(op,kids[1])->'medications'->0->'doses')<>1 THEN RAISE EXCEPTION 'a removed dose still shows'; END IF;
 PERFORM becomuna_auth.end_medication(s_nurse,d_nurse,med);
 IF (becomuna_auth.student_health(op,kids[1])->'medications'->0->>'state')<>'stopped' THEN RAISE EXCEPTION 'the medication is still current'; END IF;

 -- The desk is told only what it was meant to see.
 PERFORM becomuna_auth.add_health_alert(s_nurse,d_nurse,alert,op,kids[1],'allergy','Peanuts','Use the EpiPen and call 911',true,true);
 PERFORM becomuna_auth.add_health_alert(s_nurse,d_nurse,gen_random_uuid(),op,kids[1],'condition','Private condition',NULL,false,false);
 PERFORM pg_temp.act_as(desk,org,op);
 IF (SELECT array_agg(x->>'name') FROM jsonb_array_elements(becomuna_auth.school_office_student(op,ens[1],NULL)->'healthAlerts') x)<>ARRAY['Peanuts']
 THEN RAISE EXCEPTION 'the desk sees the wrong alerts'; END IF;
 BEGIN PERFORM becomuna_auth.student_health(op,kids[1]); RAISE EXCEPTION 'the desk opened a health record'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM becomuna_auth.behavior_incidents(op,'all',NULL,50,0); RAISE EXCEPTION 'the desk opened behavior'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM pg_temp.act_as(mum,org,op);
 IF jsonb_array_length(becomuna_auth.my_student_health(s_mum,d_mum,kids[1])->0->'alerts')<>2 THEN RAISE EXCEPTION 'a guardian misses an alert'; END IF;
 BEGIN PERFORM becomuna_auth.my_student_health(s_mum,d_mum,kids[2]); RAISE EXCEPTION 'read another child'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;

 -- Behavior: an action before finishing, nothing after, and never one's own child.
 PERFORM pg_temp.act_as(dean,org,op);
 BEGIN PERFORM becomuna_auth.student_health(op,kids[1]); RAISE EXCEPTION 'support staff opened a health record'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM becomuna_auth.record_behavior_incident(s_dean,d_dean,gen_random_uuid(),op,kids[3],now(),'fighting',NULL,'Pushed');
  RAISE EXCEPTION 'recorded their own child'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'behavior record is about your own child' THEN RAISE; END IF; END;
 PERFORM becomuna_auth.record_behavior_incident(s_dean,d_dean,one,op,kids[2],now()-interval '2 hours','fighting','Gym','Pushed another student');
 PERFORM becomuna_auth.record_behavior_incident(s_dean,d_dean,two,op,kids[2],now()-interval '1 hour','disruption',NULL,'Wrong student');
 BEGIN PERFORM becomuna_auth.finish_behavior_incident(s_dean,d_dean,one,'resolved',NULL); RAISE EXCEPTION 'finished without an action';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'behavior incident needs an action' THEN RAISE; END IF; END;
 PERFORM becomuna_auth.add_incident_entry(s_dean,d_dean,gen_random_uuid(),one,'action','detention',today,NULL,NULL,NULL,NULL,NULL);
 PERFORM becomuna_auth.add_incident_entry(s_dean,d_dean,gen_random_uuid(),one,'contact',NULL,NULL,NULL,'Synthetic Mum','phone','reached','Will talk at home');
 BEGIN PERFORM becomuna_auth.add_incident_entry(s_dean,d_dean,gen_random_uuid(),one,'action','flogging',NULL,NULL,NULL,NULL,NULL,NULL); RAISE EXCEPTION 'accepted an unknown action';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'behavior entry is not valid' THEN RAISE; END IF; END;
 PERFORM becomuna_auth.finish_behavior_incident(s_dean,d_dean,two,'closed','Wrong student');
 PERFORM becomuna_auth.finish_behavior_incident(s_dean,d_dean,one,'resolved',NULL);
 BEGIN PERFORM becomuna_auth.add_incident_entry(s_dean,d_dean,gen_random_uuid(),one,'action','warning',NULL,NULL,NULL,NULL,NULL,NULL); RAISE EXCEPTION 'changed a finished incident';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'behavior incident is finished' THEN RAISE; END IF; END;
 got:=becomuna_auth.behavior_incidents(op,'all','carefixture',50,0);
 IF (got->>'total')<>'1' OR (got->'items'->0->>'familyReached')<>'true' OR (got->'items'->0->>'lastAction')<>'detention' THEN RAISE EXCEPTION 'the behavior list is wrong: %',got; END IF;
 RESET ROLE;
END $scenario$;
ROLLBACK;
