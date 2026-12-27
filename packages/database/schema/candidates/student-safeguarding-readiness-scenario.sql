-- Run only in a disposable database after canonical safeguarding intake and readiness commands.
-- Synthetic fixture asserts command behavior and rolls back all business rows.
DO $scenario$
DECLARE
  op uuid:=gen_random_uuid(); org uuid:=gen_random_uuid(); scope_ref uuid:=gen_random_uuid();
  pr uuid:=gen_random_uuid(); pv uuid:=gen_random_uuid(); off uuid:=gen_random_uuid(); ov uuid:=gen_random_uuid();
  dep uuid:=gen_random_uuid(); cl uuid:=gen_random_uuid(); en uuid:=gen_random_uuid();
  learner uuid:=gen_random_uuid(); guardian uuid:=gen_random_uuid(); teacher uuid:=gen_random_uuid(); responder uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  deputy uuid:=gen_random_uuid(); deputy_assignment uuid:=gen_random_uuid(); capability_key uuid:=gen_random_uuid();
  facilitator uuid:=gen_random_uuid(); site_a uuid:=gen_random_uuid(); site_b uuid:=gen_random_uuid();
  room_a uuid:=gen_random_uuid(); calendar_key uuid:=gen_random_uuid(); occurrence_id uuid:=gen_random_uuid(); event_key uuid:=gen_random_uuid();
  site_ref uuid:=gen_random_uuid(); other_site_ref uuid:=gen_random_uuid(); facilitator_role uuid; facilitator_assignment uuid:=gen_random_uuid();
  facilitator_report uuid:=gen_random_uuid(); class_enrollment uuid:=gen_random_uuid();
  person uuid; acct uuid; gr uuid; sid uuid; sessions jsonb:='{}';
  v_report uuid:=gen_random_uuid(); parent_report uuid:=gen_random_uuid(); teacher_report uuid:=gen_random_uuid();
  v_case uuid:=gen_random_uuid(); v_access uuid:=gen_random_uuid(); v_event uuid:=gen_random_uuid();
  review_event uuid:=gen_random_uuid(); resolution_event uuid:=gen_random_uuid(); closure_event uuid:=gen_random_uuid();
  at_time timestamptz:=now()-interval '1 minute';
  teacher_role uuid; responder_role uuid; permission_id uuid;
  read_count integer;
BEGIN
  BEGIN
    INSERT INTO organizations(id,name,status) VALUES(org,'Synthetic safeguarding readiness organization','active');
    INSERT INTO operations(id,operator_id,name,kind,status) VALUES(op,org,'Synthetic safeguarding readiness operation','community_learning','active');
    INSERT INTO entity_refs(id,operation_id,kind) VALUES(scope_ref,op,'operation');
    FOR person IN SELECT unnest(ARRAY[learner,guardian,teacher,responder,outsider,facilitator,deputy]) LOOP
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
    -- Direct fixture assignment bypasses role provisioning; grant its canonical room permission.
    PERFORM becomuna_auth.ensure_role_permission(facilitator_role,'facilitate_room');
    INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
      VALUES(facilitator_assignment,facilitator,facilitator_role,site_ref,at_time);

    PERFORM set_config('becomuna.actor_person_id',learner::text,true);
    PERFORM set_config('becomuna.workspace_organization_id',org::text,true);
    PERFORM set_config('becomuna.workspace_operation_ids',op::text,true);
    PERFORM set_config('becomuna.workspace_organization_wide','false',true);
    -- An unapproved intake is unavailable even to an enrolled learner.
    BEGIN
      PERFORM becomuna_auth.submit_safeguarding_observation((sessions->>learner::text)::uuid,'synthetic-care-'||learner,v_report,op,learner,'self',NULL,NULL,at_time,'bullying','disclosed','Synthetic observation','Contacted designated staff');
      RAISE EXCEPTION 'unapproved intake accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO operation_capabilities(id,operation_id,capability_id,capability_code,enabled)
      SELECT capability_key,op,c.id,c.code,true FROM capabilities c WHERE c.code='safeguarding_intake';
    BEGIN
      PERFORM becomuna_auth.submit_safeguarding_observation((sessions->>learner::text)::uuid,'synthetic-care-'||learner,v_report,op,learner,'self',NULL,NULL,at_time,'bullying','disclosed','Synthetic observation','Contacted designated staff');
      RAISE EXCEPTION 'uncovered intake accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
      VALUES(deputy_assignment,deputy,responder_role,scope_ref,at_time);
    IF becomuna_auth.submit_safeguarding_observation((sessions->>learner::text)::uuid,'synthetic-care-'||learner,v_report,op,learner,'self',NULL,NULL,at_time,'bullying','disclosed','Synthetic observation','Contacted designated staff')<>v_report
    THEN RAISE EXCEPTION 'self receipt mismatch'; END IF;
    PERFORM becomuna_auth.submit_safeguarding_observation((sessions->>learner::text)::uuid,'synthetic-care-'||learner,v_report,op,learner,'self',NULL,NULL,at_time,'bullying','disclosed','Synthetic observation','Contacted designated staff');
    BEGIN
      PERFORM becomuna_auth.submit_safeguarding_observation((sessions->>learner::text)::uuid,'synthetic-care-'||learner,v_report,op,learner,'self',NULL,NULL,at_time,'bullying','disclosed','Changed observation','Contacted designated staff');
      RAISE EXCEPTION 'changed replay accepted';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    -- The two reviewers are told once, with nothing from the report.
    IF (SELECT array_agg(n.person_id ORDER BY n.person_id) FROM notifications n WHERE n.payload->>'reportId'=v_report::text)
      IS DISTINCT FROM (SELECT array_agg(p ORDER BY p) FROM unnest(ARRAY[responder,deputy]) p)
    THEN RAISE EXCEPTION 'report notice audience mismatch'; END IF;
    IF EXISTS(SELECT 1 FROM notifications n WHERE n.payload->>'reportId'=v_report::text
      AND (n.kind<>'safety' OR n.state<>'unread'
        OR n.payload<>jsonb_build_object('source','safeguarding_report','reportId',v_report,'operationId',op)
        OR becomuna_auth.notification_class(n.kind,n.payload)<>'emergency'))
    THEN RAISE EXCEPTION 'report notice content mismatch'; END IF;
    -- A reviewer who reports, or is reported on, is not told.
    IF EXISTS(SELECT 1 FROM becomuna_auth.safeguarding_report_reviewers(op,responder,deputy))
    THEN RAISE EXCEPTION 'reporter or subject would be told'; END IF;
    UPDATE operation_capabilities SET enabled=false WHERE id=capability_key;
    PERFORM becomuna_auth.submit_safeguarding_observation((sessions->>learner::text)::uuid,'synthetic-care-'||learner,v_report,op,learner,'self',NULL,NULL,at_time,'bullying','disclosed','Synthetic observation','Contacted designated staff');
    BEGIN
      PERFORM becomuna_auth.submit_safeguarding_observation((sessions->>learner::text)::uuid,'synthetic-care-'||learner,gen_random_uuid(),op,learner,'self',NULL,NULL,at_time,'bullying','disclosed','Synthetic observation','Contacted designated staff');
      RAISE EXCEPTION 'disabled intake accepted a new report';
    EXCEPTION WHEN check_violation THEN NULL; END;
    UPDATE operation_capabilities SET enabled=true WHERE id=capability_key;
    UPDATE role_assignments SET revoked_at=now() WHERE id=deputy_assignment;
    BEGIN
      PERFORM becomuna_auth.submit_safeguarding_observation((sessions->>learner::text)::uuid,'synthetic-care-'||learner,gen_random_uuid(),op,learner,'self',NULL,NULL,at_time,'bullying','disclosed','Synthetic observation','Contacted designated staff');
      RAISE EXCEPTION 'revoked coverage accepted a new report';
    EXCEPTION WHEN check_violation THEN NULL; END;
    UPDATE role_assignments SET revoked_at=NULL WHERE id=deputy_assignment;
    SELECT count(*) INTO read_count FROM becomuna_auth.my_safeguarding_receipt((sessions->>learner::text)::uuid,'synthetic-care-'||learner,v_report);
    IF read_count<>1 THEN RAISE EXCEPTION 'own receipt missing'; END IF;
    BEGIN
      PERFORM becomuna_auth.safeguarding_intake_queue((sessions->>learner::text)::uuid,'synthetic-care-'||learner,op,50,NULL);
      RAISE EXCEPTION 'learner accessed triage queue';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('becomuna.actor_person_id',outsider::text,true);
    SELECT count(*) INTO read_count FROM becomuna_auth.my_safeguarding_receipt((sessions->>outsider::text)::uuid,'synthetic-care-'||outsider,v_report);
    IF read_count<>0 THEN RAISE EXCEPTION 'unrelated receipt leaked'; END IF;
    BEGIN
      PERFORM becomuna_auth.submit_safeguarding_observation((sessions->>outsider::text)::uuid,'synthetic-care-'||outsider,gen_random_uuid(),op,learner,'self',NULL,NULL,at_time,'bullying','reported','Synthetic','No action');
      RAISE EXCEPTION 'unrelated subject accepted';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('becomuna.actor_person_id',guardian::text,true);
    PERFORM becomuna_auth.submit_safeguarding_observation((sessions->>guardian::text)::uuid,'synthetic-care-'||guardian,parent_report,op,learner,'guardian',NULL,NULL,at_time,'bullying','reported','Synthetic guardian concern','Contacted staff');
    UPDATE guardian_authorities SET revoked_at=now() WHERE guardian_id=guardian AND dependent_id=learner;
    BEGIN
      PERFORM becomuna_auth.submit_safeguarding_observation((sessions->>guardian::text)::uuid,'synthetic-care-'||guardian,gen_random_uuid(),op,learner,'guardian',NULL,NULL,at_time,'bullying','reported','Synthetic','No action');
      RAISE EXCEPTION 'revoked guardian accepted';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('becomuna.actor_person_id',teacher::text,true);
    PERFORM becomuna_auth.submit_safeguarding_observation((sessions->>teacher::text)::uuid,'synthetic-care-'||teacher,teacher_report,op,learner,'class',cl,NULL,at_time,'bullying','observed','Synthetic teacher concern','Separated learners');
    PERFORM set_config('becomuna.actor_person_id',facilitator::text,true);
    PERFORM becomuna_auth.submit_safeguarding_observation((sessions->>facilitator::text)::uuid,'synthetic-care-'||facilitator,facilitator_report,op,learner,'session',occurrence_id,site_a,at_time,'bullying','observed','Synthetic room concern','Contacted staff');
    BEGIN
      PERFORM becomuna_auth.submit_safeguarding_observation((sessions->>facilitator::text)::uuid,'synthetic-care-'||facilitator,gen_random_uuid(),op,learner,'session',occurrence_id,site_b,at_time,'bullying','observed','Synthetic','No action');
      RAISE EXCEPTION 'wrong site accepted';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    UPDATE role_assignments SET scope_id=other_site_ref WHERE id=facilitator_assignment;
    BEGIN
      PERFORM becomuna_auth.submit_safeguarding_observation((sessions->>facilitator::text)::uuid,'synthetic-care-'||facilitator,gen_random_uuid(),op,learner,'session',occurrence_id,NULL,at_time,'bullying','observed','Synthetic','No action');
      RAISE EXCEPTION 'other site role accepted';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    IF NOT EXISTS(SELECT 1 FROM safeguarding_reports sr WHERE sr.id=facilitator_report AND sr.report->>'siteId'=site_a::text) THEN RAISE EXCEPTION 'site not derived'; END IF;
    IF EXISTS(SELECT 1 FROM safeguarding_case_access a WHERE a.person_id IN (learner,guardian,teacher,facilitator)) THEN RAISE EXCEPTION 'reporter acquired case access'; END IF;
    PERFORM set_config('becomuna.actor_person_id',responder::text,true);
    SELECT count(*) INTO read_count FROM becomuna_auth.safeguarding_intake_queue((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,50,NULL) q WHERE q.report_id IN (v_report,parent_report,teacher_report,facilitator_report);
    IF read_count<>4 THEN RAISE EXCEPTION 'triage queue missing reports'; END IF;
    UPDATE class_enrollments SET state='withdrawn',ends_at=now() WHERE id=class_enrollment;
    UPDATE enrollments SET state='withdrawn',ends_at=now() WHERE id=en;
    PERFORM becomuna_auth.triage_safeguarding_observation((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,v_report,v_case,v_access,v_event,'Synthetic review');
    PERFORM becomuna_auth.triage_safeguarding_observation((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,v_report,v_case,v_access,v_event,'Synthetic review');
    IF EXISTS(SELECT 1 FROM notifications n WHERE n.payload->>'reportId'=v_report::text AND n.state<>'archived')
      OR NOT EXISTS(SELECT 1 FROM notifications n WHERE n.payload->>'reportId'=teacher_report::text AND n.state='unread')
    THEN RAISE EXCEPTION 'triage did not archive only its own notice'; END IF;
    IF NOT EXISTS(SELECT 1 FROM safeguarding_reports r JOIN safeguarding_cases c ON c.id=r.case_id JOIN safeguarding_events e ON e.case_id=c.id WHERE r.id=v_report AND c.id=v_case AND c.case_owner_id=responder AND c.state='triaged' AND e.id=v_event) THEN RAISE EXCEPTION 'triage linkage missing'; END IF;
    IF EXISTS(SELECT 1 FROM safeguarding_case_access a WHERE a.case_id=v_case AND a.person_id<>responder) THEN RAISE EXCEPTION 'case access leaked'; END IF;
    SELECT count(*) INTO read_count FROM becomuna_auth.safeguarding_case_intake((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,v_case,50,NULL) x WHERE x.report_id=v_report;
    IF read_count<>1 THEN RAISE EXCEPTION 'linked intake inaccessible to assigned case owner'; END IF;
    PERFORM set_config('becomuna.actor_person_id',learner::text,true);
    BEGIN
      PERFORM becomuna_auth.safeguarding_case_intake((sessions->>learner::text)::uuid,'synthetic-care-'||learner,op,v_case,50,NULL);
      RAISE EXCEPTION 'reporter case intake access accepted';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('becomuna.actor_person_id',responder::text,true);
    BEGIN
      PERFORM becomuna_auth.advance_safeguarding_case((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,v_case,gen_random_uuid(),'triaged','closed','Skip review');
      RAISE EXCEPTION 'invalid transition accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    PERFORM becomuna_auth.advance_safeguarding_case((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,v_case,review_event,'triaged','investigating','Synthetic review begun');
    PERFORM becomuna_auth.advance_safeguarding_case((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,v_case,review_event,'triaged','investigating','Synthetic review begun');
    BEGIN
      PERFORM becomuna_auth.advance_safeguarding_case((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,v_case,review_event,'triaged','investigating','Changed reason');
      RAISE EXCEPTION 'changed transition replay accepted';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    BEGIN
      PERFORM becomuna_auth.advance_safeguarding_case((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,v_case,gen_random_uuid(),'triaged','investigating','Stale command');
      RAISE EXCEPTION 'stale transition accepted';
    EXCEPTION WHEN serialization_failure THEN NULL; END;
    PERFORM becomuna_auth.advance_safeguarding_case((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,v_case,resolution_event,'investigating','resolved','Synthetic protective follow-up recorded');
    PERFORM becomuna_auth.advance_safeguarding_case((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,v_case,closure_event,'resolved','closed','Synthetic closure rationale');
    IF NOT EXISTS(SELECT 1 FROM safeguarding_cases c WHERE c.id=v_case AND c.state='closed') OR
      (SELECT count(*) FROM safeguarding_events e WHERE e.case_id=v_case AND e.id IN (review_event,resolution_event,closure_event))<>3
      THEN RAISE EXCEPTION 'case lifecycle evidence missing'; END IF;
    IF NOT EXISTS(SELECT 1 FROM becomuna_auth.my_restricted_student_records(op,learner) r WHERE r.record_id=v_case) THEN RAISE EXCEPTION 'legacy owner read missing'; END IF;
    UPDATE safeguarding_case_access SET revoked_at=now() WHERE id=v_access;
    IF EXISTS(SELECT 1 FROM becomuna_auth.my_restricted_student_records(op,learner) r WHERE r.record_id=v_case) THEN RAISE EXCEPTION 'legacy revoked owner read leaked'; END IF;
    BEGIN
      PERFORM becomuna_auth.triage_safeguarding_observation((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,v_report,v_case,v_access,v_event,'Synthetic review');
      RAISE EXCEPTION 'revoked triage replay accepted';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    BEGIN
      PERFORM becomuna_auth.safeguarding_case_intake((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,v_case,50,NULL);
      RAISE EXCEPTION 'revoked case access accepted';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      PERFORM becomuna_auth.advance_safeguarding_case((sessions->>responder::text)::uuid,'synthetic-care-'||responder,op,v_case,closure_event,'resolved','closed','Synthetic closure rationale');
      RAISE EXCEPTION 'revoked owner replay accepted';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    RAISE EXCEPTION 'rollback successful fixture' USING ERRCODE='P7392';
  EXCEPTION WHEN SQLSTATE 'P7392' THEN NULL; END;
END $scenario$;
