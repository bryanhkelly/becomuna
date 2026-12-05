-- Run only on disposable database after canonical 0046 and student-support-lifecycle.sql.
-- Synthetic fixture asserts command behavior and rolls back all business rows.
DO $scenario$
DECLARE
  op uuid; org uuid; scope_ref uuid;
  pr uuid:=gen_random_uuid(); pv uuid:=gen_random_uuid(); off uuid:=gen_random_uuid(); ov uuid:=gen_random_uuid();
  dep uuid:=gen_random_uuid(); cl uuid:=gen_random_uuid(); en uuid:=gen_random_uuid();
  learner uuid:=gen_random_uuid(); guardian uuid:=gen_random_uuid(); teacher uuid:=gen_random_uuid(); responder uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  facilitator uuid:=gen_random_uuid(); site_a uuid:=gen_random_uuid(); site_b uuid:=gen_random_uuid();
  room_a uuid:=gen_random_uuid(); calendar_key uuid:=gen_random_uuid(); occurrence_id uuid:=gen_random_uuid(); event_key uuid:=gen_random_uuid();
  site_ref uuid:=gen_random_uuid(); other_site_ref uuid:=gen_random_uuid(); facilitator_role uuid; facilitator_assignment uuid:=gen_random_uuid();
  facilitator_report uuid:=gen_random_uuid(); class_enrollment uuid:=gen_random_uuid();
  person uuid; acct uuid; gr uuid; sid uuid; sessions jsonb:='{}';
  v_report uuid:=gen_random_uuid(); parent_report uuid:=gen_random_uuid(); teacher_report uuid:=gen_random_uuid();
  v_case uuid:=gen_random_uuid(); v_access uuid:=gen_random_uuid(); v_event uuid:=gen_random_uuid();
  review_event uuid:=gen_random_uuid(); resolution_event uuid:=gen_random_uuid(); closure_event uuid:=gen_random_uuid();
  referral_key uuid:=gen_random_uuid(); plan_key uuid:=gen_random_uuid(); action_key uuid:=gen_random_uuid();
  accept_key uuid:=gen_random_uuid(); start_key uuid:=gen_random_uuid(); work_key uuid:=gen_random_uuid();
  done_key uuid:=gen_random_uuid(); plan_done_key uuid:=gen_random_uuid(); plan_close_key uuid:=gen_random_uuid();
  ref_done_key uuid:=gen_random_uuid(); ref_close_key uuid:=gen_random_uuid();
  at_time timestamptz:=now()-interval '1 minute';
  teacher_role uuid; responder_role uuid; permission_id uuid;
  read_count integer;
BEGIN
  BEGIN
    SELECT o.id,o.operator_id INTO STRICT op,org FROM operations o WHERE o.status='active' ORDER BY o.id LIMIT 1;
    SELECT e.id INTO STRICT scope_ref FROM entity_refs e WHERE e.operation_id=op AND e.kind='operation' LIMIT 1;
    FOR person IN SELECT unnest(ARRAY[learner,guardian,teacher,responder,outsider,facilitator]) LOOP
      acct:=gen_random_uuid(); gr:=gen_random_uuid(); sid:=gen_random_uuid();
      INSERT INTO persons(id,given_name,family_name,status) VALUES(person,'Synthetic','Care fixture','active');
      INSERT INTO accounts(id,status) VALUES(acct,'active');
      INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES(gr,acct,person,'self',now()-interval '1 hour');
      INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
        VALUES(sid,acct,'synthetic-care-'||person::text,now()+interval '1 hour',person,gr,now()-interval '1 minute',now(),'password');
      INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
        VALUES(gen_random_uuid(),sid,acct,person,gr,'self','self',now()-interval '1 minute');
      sessions:=sessions||jsonb_build_object(person::text,sid);
    END LOOP;
    INSERT INTO programs(id,publisher_id,title,status) VALUES(pr,org,'Synthetic care program','active');
    INSERT INTO program_versions(id,program_id,revision,description,configuration,state,published_at) VALUES(pv,pr,1,'Synthetic','{}','published',at_time);
    INSERT INTO offerings(id,program_id,title,status) VALUES(off,pr,'Synthetic offering','available');
    INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state,published_at) VALUES(ov,off,pv,1,'{}','published',at_time);
    INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at) VALUES(dep,op,ov,'Synthetic deployment','active',at_time);
    INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id) VALUES(gen_random_uuid(),op,org,'program',at_time,'approved',dep);
    INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at) VALUES(cl,dep,'Synthetic care class','active','online_live',at_time);
    INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES(en,learner,dep,'active',at_time);
    INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
      VALUES(class_enrollment,cl,en,learner,'active','noncredit',at_time,dep,op);
    INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
      VALUES(gen_random_uuid(),guardian,learner,'{"support":true}',responder,at_time);
    SELECT id INTO STRICT teacher_role FROM roles WHERE code='teacher';
    SELECT id INTO STRICT responder_role FROM roles WHERE code='registrar';
    SELECT id INTO STRICT permission_id FROM permissions WHERE code='write_safeguarding';
    INSERT INTO role_permissions(id,role_id,permission_id) VALUES(gen_random_uuid(),responder_role,permission_id) ON CONFLICT DO NOTHING;
    INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
      VALUES(gen_random_uuid(),teacher,teacher_role,scope_ref,at_time),(gen_random_uuid(),responder,responder_role,scope_ref,at_time);
    INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES(gen_random_uuid(),cl,teacher,'teacher',at_time);

    INSERT INTO sites(id,name,kind,timezone,status,owner_id)
      VALUES(site_a,'Synthetic care site A','physical','UTC','active',org),
            (site_b,'Synthetic care site B','physical','UTC','active',org);
    INSERT INTO operation_sites(id,operation_id,site_id,valid_from)
      VALUES(gen_random_uuid(),op,site_a,at_time),(gen_random_uuid(),op,site_b,at_time);
    INSERT INTO entity_refs(id,site_id,kind) VALUES(site_ref,site_a,'site'),(other_site_ref,site_b,'site');
    INSERT INTO spaces(id,site_id,name,kind,status) VALUES(room_a,site_a,'Synthetic care room','classroom','active');
    INSERT INTO calendars(id,operation_id,name,timezone) VALUES(calendar_key,op,'Synthetic care calendar','UTC');
    INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
      VALUES(event_key,calendar_key,'Synthetic care occurrence','instruction',at_time,now()+interval '1 hour','scheduled');
    INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state)
      VALUES(occurrence_id,cl,'online_live',event_key,'scheduled');
    INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state)
      VALUES(gen_random_uuid(),event_key,room_a,at_time,now()+interval '1 hour','confirmed');
    INSERT INTO session_staff(id,session_id,person_id,role) VALUES(gen_random_uuid(),occurrence_id,facilitator,'facilitator');
    INSERT INTO session_participants(id,session_id,class_enrollment_id) VALUES(gen_random_uuid(),occurrence_id,class_enrollment);
    SELECT id INTO STRICT facilitator_role FROM roles WHERE code='room_facilitator';
    INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
      VALUES(facilitator_assignment,facilitator,facilitator_role,site_ref,at_time);

    INSERT INTO role_permissions(id,role_id,permission_id)
      SELECT gen_random_uuid(),responder_role,p.id FROM permissions p WHERE p.code='write_student_support'
      ON CONFLICT DO NOTHING;
    PERFORM set_config('becomuna.workspace_organization_id',org::text,true);
    PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
    PERFORM set_config('becomuna.workspace_organization_wide','false',true);
    PERFORM set_config('becomuna.actor_person_id',teacher::text,true);
    PERFORM becomuna_auth.submit_support_referral((sessions->>teacher::text)::uuid,'synthetic-care-'||teacher,referral_key,op,learner,cl,'Synthetic academic concern');
    PERFORM becomuna_auth.submit_support_referral((sessions->>teacher::text)::uuid,'synthetic-care-'||teacher,referral_key,op,learner,cl,'Synthetic academic concern');
    BEGIN
      PERFORM becomuna_auth.submit_support_referral((sessions->>teacher::text)::uuid,'synthetic-care-'||teacher,referral_key,op,learner,cl,'Changed concern');
      RAISE EXCEPTION 'changed referral accepted';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    BEGIN
      PERFORM becomuna_auth.my_support_referrals((sessions->>teacher::text)::uuid,'synthetic-care-'||teacher,op,50,NULL);
      RAISE EXCEPTION 'reporter opened confidential coordinator queue';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('becomuna.actor_person_id',outsider::text,true);
    BEGIN
      PERFORM becomuna_auth.submit_support_referral((sessions->>outsider::text)::uuid,'synthetic-care-'||outsider,gen_random_uuid(),op,learner,cl,'Unauthorized concern');
      RAISE EXCEPTION 'unassigned reporter accepted';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('becomuna.actor_person_id',responder::text,true);
    IF NOT EXISTS(SELECT 1 FROM becomuna_auth.my_support_referrals((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,50,NULL) r WHERE r.referral_id=referral_key AND r.state='open') THEN RAISE EXCEPTION 'referral not visible'; END IF;
    PERFORM becomuna_auth.advance_support_referral((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,referral_key,accept_key,'open','accepted',NULL);
    PERFORM becomuna_auth.advance_support_referral((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,referral_key,accept_key,'open','accepted',NULL);
    BEGIN
      PERFORM becomuna_auth.advance_support_referral((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,referral_key,accept_key,'open','declined',NULL);
      RAISE EXCEPTION 'changed acceptance accepted';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    PERFORM becomuna_auth.create_support_plan((sessions->>responder::text)::uuid,'synthetic-care-'||responder,plan_key,op,learner,'{"goal":"Synthetic learning target"}');
    PERFORM becomuna_auth.advance_support_referral((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,referral_key,start_key,'accepted','in_progress',plan_key);
    PERFORM becomuna_auth.create_support_action((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,plan_key,action_key,'Synthetic targeted instruction',at_time+interval '1 day');
    PERFORM becomuna_auth.create_support_action((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,plan_key,action_key,'Synthetic targeted instruction',at_time+interval '1 day');
    BEGIN
      PERFORM becomuna_auth.advance_support_plan((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,plan_key,gen_random_uuid(),'active','completed');
      RAISE EXCEPTION 'incomplete plan completed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      PERFORM becomuna_auth.advance_support_referral((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,referral_key,gen_random_uuid(),'in_progress','completed',NULL);
      RAISE EXCEPTION 'incomplete referral completed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    PERFORM becomuna_auth.advance_support_action((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,plan_key,action_key,work_key,'pending','in_progress');
    PERFORM becomuna_auth.advance_support_action((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,plan_key,action_key,done_key,'in_progress','completed');
    BEGIN
      PERFORM becomuna_auth.advance_support_action((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,plan_key,action_key,gen_random_uuid(),'in_progress','completed');
      RAISE EXCEPTION 'stale action accepted';
    EXCEPTION WHEN serialization_failure THEN NULL; END;
    PERFORM becomuna_auth.advance_support_plan((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,plan_key,plan_done_key,'active','completed');
    PERFORM becomuna_auth.advance_support_referral((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,referral_key,ref_done_key,'in_progress','completed',NULL);
    PERFORM becomuna_auth.advance_support_plan((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,plan_key,plan_close_key,'completed','closed');
    PERFORM becomuna_auth.advance_support_referral((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,referral_key,ref_close_key,'completed','closed',NULL);
    IF NOT EXISTS(SELECT 1 FROM support_referrals r JOIN support_plans p ON p.id=r.plan_id JOIN support_actions a ON a.plan_id=p.id
      WHERE r.id=referral_key AND r.assigned_to=responder AND r.state='closed' AND p.state='closed'
      AND p.person_id=r.person_id AND p.operation_id=r.operation_id AND a.id=action_key AND a.state='completed')
    THEN RAISE EXCEPTION 'support lifecycle persistence missing'; END IF;
    IF NOT EXISTS(SELECT 1 FROM becomuna_auth.my_support_actions((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,plan_key,50,NULL) a WHERE a.action_id=action_key AND a.state='completed')
    THEN RAISE EXCEPTION 'action readback missing'; END IF;
    IF (SELECT count(*) FROM audit_events e WHERE e.object_id IN (referral_key,plan_key,action_key))<>10
      OR EXISTS(SELECT 1 FROM audit_events e WHERE e.object_id IN (referral_key,plan_key,action_key) AND e.details::text LIKE '%Synthetic%')
    THEN RAISE EXCEPTION 'support audit receipt mismatch or narrative leaked'; END IF;
    UPDATE role_assignments SET revoked_at=now() WHERE person_id=responder;
    BEGIN
      PERFORM becomuna_auth.my_support_actions((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,plan_key,50,NULL);
      RAISE EXCEPTION 'revoked coordinator access accepted';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    RAISE EXCEPTION 'rollback successful support fixture' USING ERRCODE='P7392';
  EXCEPTION WHEN SQLSTATE 'P7392' THEN NULL; END;
END $scenario$;
