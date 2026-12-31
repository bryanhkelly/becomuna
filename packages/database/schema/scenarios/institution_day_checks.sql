-- Ages, review dates and weeks at the edge of an institution's day. One school
-- is twelve hours behind UTC and one fourteen ahead, so at any hour at least
-- one of them has another date than the server. Rolled back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
 IF current_database() NOT LIKE 'becomuna_test_%' THEN
  RAISE EXCEPTION 'the institution day scenario requires a disposable test database';
 END IF;
END $guard$;
DO $scenario$
DECLARE
 zone text; org uuid; op uuid; site uuid; ahead_site uuid; dep uuid; cls uuid; prog uuid; ver uuid; off uuid; offv uuid;
 today date; staff uuid; person uuid; acct uuid; self_grant uuid; sid uuid; digest text; role_key uuid; scope_ref uuid; ce uuid;
 step integer; adult boolean; found text; weeks jsonb; monday date; perm text;
BEGIN
 FOREACH zone IN ARRAY ARRAY['Etc/GMT+12','Etc/GMT-14'] LOOP
  org:=gen_random_uuid(); op:=gen_random_uuid(); site:=gen_random_uuid(); staff:=gen_random_uuid(); acct:=gen_random_uuid();
  self_grant:=gen_random_uuid(); sid:=gen_random_uuid(); role_key:=gen_random_uuid(); scope_ref:=gen_random_uuid();
  digest:='institution-day-'||staff::text; today:=(now() AT TIME ZONE zone)::date;
  INSERT INTO organizations(id,name,status,settings_timezone) VALUES(org,'Synthetic day '||zone,'active','America/Los_Angeles');
  INSERT INTO operations(id,operator_id,name,kind,status) VALUES(op,org,'Synthetic program','community_learning','active');
  INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES(site,'Site','physical',zone,'active',org);
  INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES(gen_random_uuid(),op,site,now()-interval '9 days');
  INSERT INTO persons(id,given_name,family_name,status) VALUES(staff,'Synthetic','Manager','active');
  INSERT INTO entity_refs(id,kind,organization_id) VALUES(scope_ref,'organization',org);
  INSERT INTO entity_refs(id,kind,operation_id) VALUES(gen_random_uuid(),'operation',op);
  INSERT INTO roles(id,code,name) VALUES(role_key,'institution_day_'||role_key,'Manager');
  FOREACH perm IN ARRAY ARRAY['manage_organization','write_catalog','read_directory','read_learner','write_enrollment'] LOOP
   INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),perm) ON CONFLICT(code) DO NOTHING;
   INSERT INTO role_permissions(id,role_id,permission_id) SELECT gen_random_uuid(),role_key,p.id FROM permissions p WHERE p.code=perm;
  END LOOP;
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
  PERFORM set_config('becomuna.workspace_organization_wide','true',true);

  -- Eighteen today at the school is an adult; eighteen tomorrow is not.
  FOR step IN 0..1 LOOP
   adult:=step=0; person:=gen_random_uuid();
   INSERT INTO persons(id,given_name,family_name,status) VALUES(person,'Synthetic','Learner','active');
   INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date)
   VALUES(gen_random_uuid(),person,op,'Learner',(today-interval '18 years')::date+step);
   IF becomuna_auth.contact_sharing_adult(person,op)<>adult OR becomuna_auth.study_group_adult(person,op)<>adult
    OR becomuna_auth.private_message_adult(org,person)<>adult OR becomuna_auth.buys_materials_alone(org,person)<>adult
    OR (becomuna_auth.privileged_role_adult_eligibility(person,org)='adult')<>adult
    OR (becomuna_auth.room_supervision_blocker(staff,org,op,person)='minor')=adult
    OR becomuna_auth.credential_recipient_minor(person)=adult THEN
    RAISE EXCEPTION '% days before a birthday in % reads wrong',step,zone; END IF;
  END LOOP;

  -- A review is dated today at the school at the latest.
  PERFORM becomuna_auth.set_official_records(sid,digest,org,op,gen_random_uuid(),true,'Dr Lee','Counsel',today);
  BEGIN
   PERFORM becomuna_auth.set_official_records(sid,digest,org,op,gen_random_uuid(),true,'Dr Lee','Counsel',today+1);
   RAISE EXCEPTION 'a review from tomorrow was kept in %',zone;
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF becomuna_auth.organization_local_date(org)<>(now() AT TIME ZONE 'America/Los_Angeles')::date THEN RAISE EXCEPTION 'the organization''s day is wrong'; END IF;

  -- The organization's week begins on its own Monday.
  monday:=date_trunc('week',now() AT TIME ZONE 'America/Los_Angeles')::date;
  prog:=gen_random_uuid(); off:=gen_random_uuid(); offv:=gen_random_uuid(); ver:=gen_random_uuid(); dep:=gen_random_uuid(); cls:=gen_random_uuid();
  INSERT INTO programs(id,publisher_id,title,status) VALUES(prog,org,'Weeks','active');
  INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES(ver,prog,1,'Weeks','{}','published');
  INSERT INTO offerings(id,program_id,title,status) VALUES(off,prog,'Weeks','available');
  INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES(offv,off,ver,1,'{}','published');
  INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at) VALUES(dep,op,offv,'Weeks','active',now()-interval '30 days');
  INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at) VALUES(cls,dep,'Weeks','active','online_live',now()-interval '30 days',now()+interval '30 days');
  FOR step IN 0..1 LOOP
   person:=gen_random_uuid(); ce:=gen_random_uuid();
   INSERT INTO persons(id,given_name,family_name,status) VALUES(person,'Synthetic','Enrolled','active');
   INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES(ce,person,dep,'active',now()-interval '20 days');
   INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id,created_at)
   VALUES(ce,cls,ce,person,'active','noncredit',now()-interval '20 days',dep,op,(monday::timestamp AT TIME ZONE 'America/Los_Angeles')-step*interval '1 second');
   adult:=step=0;
   INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date)
   VALUES(gen_random_uuid(),person,op,'Enrolled',(today-interval '18 years')::date+step);
   INSERT INTO study_groups(id,class_id,title,state) VALUES(ce,cls,'Group '||step,'active');
   IF becomuna_auth.emergency_contact_family(person,op,person)<>adult OR becomuna_auth.study_group_participation_allowed(ce,ce)<>adult
    OR (SELECT d.adult FROM becomuna_auth.organization_person_details(org,person) d)<>adult THEN
    RAISE EXCEPTION '% days before a birthday in % reads wrong for a learner',step,zone; END IF;
  END LOOP;
  weeks:=becomuna_auth.get_organization_program(sid,digest,org,prog)#>'{measures,weeklyEnrollments}';
  SELECT string_agg((w->>'weekStart')::timestamptz AT TIME ZONE 'UTC'||'='||(w->>'count'),',' ORDER BY w->>'weekStart') INTO found
  FROM jsonb_array_elements(weeks) w WHERE (w->>'count')::integer>0;
  IF jsonb_array_length(weeks)<>8 OR found<>(monday-7)::timestamp||'=1,'||monday::timestamp||'=1' THEN
   RAISE EXCEPTION 'the weeks in % read %',zone,found; END IF;
 END LOOP;

 -- A program with sites in both places: the birthday has to begin at each,
 -- and a review can be dated by the first to begin the day.
 ahead_site:=site; site:=gen_random_uuid();
 INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES(site,'Behind','physical','Etc/GMT+12','active',org);
 INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES(gen_random_uuid(),op,site,now()-interval '1 day');
 IF becomuna_auth.operation_earliest_date(op)<>(now() AT TIME ZONE 'Etc/GMT+12')::date
  OR becomuna_auth.operation_latest_date(op)<>(now() AT TIME ZONE 'Etc/GMT-14')::date THEN RAISE EXCEPTION 'two sites agree on the wrong day'; END IF;

 -- Without an institution a birthday counts once it has begun everywhere.
 today:=(now() AT TIME ZONE 'Etc/GMT+12')::date;
 IF becomuna_auth.last_place_date()<>today THEN RAISE EXCEPTION 'the last place reads %',becomuna_auth.last_place_date(); END IF;
 INSERT INTO declared_birth_dates(person_id,birth_date) VALUES(staff,(today-interval '18 years')::date);
 IF becomuna_auth.declared_minor(staff) THEN RAISE EXCEPTION 'eighteen everywhere is still a minor'; END IF;
 UPDATE declared_birth_dates SET birth_date=birth_date+1 WHERE person_id=staff;
 IF NOT becomuna_auth.declared_minor(staff) THEN RAISE EXCEPTION 'an adult before the birthday is over the line'; END IF;
 DELETE FROM declared_birth_dates WHERE person_id=staff;
 BEGIN
  PERFORM becomuna_auth.set_my_birth_date(sid,digest,(today-interval '18 years')::date+1);
  RAISE EXCEPTION 'a birth date was an adult''s one day early';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM becomuna_auth.set_my_birth_date(sid,digest,(today-interval '18 years')::date);
 -- Seventeen until tomorrow: sign-up needs a guardian, and does not from then.
 BEGIN
  PERFORM becomuna_auth.request_account_signup(gen_random_uuid(),'day-a@example.test','Synthetic','Learner','personal',repeat('a',64),(today-interval '18 years')::date+1,NULL);
  RAISE EXCEPTION 'a minor signed up alone';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM becomuna_auth.request_account_signup(gen_random_uuid(),'day-b@example.test','Synthetic','Learner','personal',repeat('b',64),(today-interval '18 years')::date,NULL);
 -- Twelve until tomorrow: a parent asks for the account.
 BEGIN
  PERFORM becomuna_auth.request_account_signup(gen_random_uuid(),'day-c@example.test','Synthetic','Learner','personal',repeat('c',64),(today-interval '13 years')::date+1,'day-parent@example.test');
  RAISE EXCEPTION 'a child under 13 signed up';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM becomuna_auth.request_child_account(gen_random_uuid(),'Robin',(today-interval '13 years')::date+1,'day-parent@example.test');
 -- A parent adds a child until the day the child is eighteen everywhere.
 BEGIN
  PERFORM becomuna_auth.declare_child(sid,digest,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'Ada','Grown',(today-interval '18 years')::date,'parent');
  RAISE EXCEPTION 'an adult was added as a child';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM becomuna_auth.declare_child(sid,digest,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'Ada','Nearly',(today-interval '18 years')::date+1,'parent');
END $scenario$;
ROLLBACK;
