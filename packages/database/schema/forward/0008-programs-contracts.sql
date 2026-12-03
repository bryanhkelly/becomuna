-- WS-02 durable replay and catalog/learner track boundary.

-- Durable command receipts use the existing audit record, not a parallel business store.
CREATE FUNCTION becomuna_auth.assert_program_replay(p_id uuid,p_action text,p_request jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE saved audit_events%ROWTYPE;
BEGIN
  SELECT * INTO saved FROM audit_events WHERE id=p_id;
  IF saved.id IS NULL OR saved.action IS DISTINCT FROM p_action
    OR saved.object_type IS DISTINCT FROM 'program_command'
    OR saved.actor_id IS DISTINCT FROM becomuna_auth.actor()
    OR saved.details->'request' IS DISTINCT FROM p_request THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
  END IF;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.assert_program_replay(uuid,text,jsonb) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.record_program_receipt(p_id uuid,p_session uuid,p_action text,p_request jsonb,p_result jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  INSERT INTO audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(p_id,becomuna_auth.actor(),p_action,'program_command',p_id,now(),
    jsonb_build_object('request',p_request,'result',p_result),p_session);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.record_program_receipt(uuid,uuid,text,jsonb,jsonb) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.set_registration_command(
  p_session uuid,p_digest text,p_class uuid,p_window uuid,p_open boolean,p_audience text,p_command uuid
) RETURNS TABLE(window_id uuid,class_id uuid,state text,audience text,offering_status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE cls classes%ROWTYPE; dep deployments%ROWTYPE; v_actor uuid; saved jsonb; request_data jsonb; result_row record;
BEGIN
  SELECT * INTO cls FROM classes WHERE id=p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id=cls.deployment_id;
  IF cls.id IS NULL THEN RAISE EXCEPTION 'registration not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  v_actor:=becomuna_auth.require_operation_actor(p_session,p_digest,dep.operation_id,dep.id,cls.id,'write_enrollment');
  request_data:=jsonb_build_object('classId',p_class,'windowId',p_window,'open',p_open,'audience',p_audience);
  SELECT a.details->'result' INTO saved FROM audit_events a WHERE a.id=p_command;
  IF FOUND THEN
    PERFORM becomuna_auth.assert_program_replay(p_command,'set_registration',request_data);
    RETURN QUERY SELECT (saved->>'windowId')::uuid,p_class,saved->>'state',saved->>'audience',saved->>'offeringStatus';
    RETURN;
  END IF;
  SELECT * INTO result_row FROM becomuna_auth.set_registration(p_session,p_digest,p_class,p_window,p_open,p_audience);
  PERFORM becomuna_auth.record_program_receipt(p_command,p_session,'set_registration',request_data,
    jsonb_build_object('windowId',result_row.window_id,'state',result_row.state,'audience',result_row.audience,'offeringStatus',result_row.offering_status));
  RETURN QUERY SELECT result_row.window_id,result_row.class_id,result_row.state,result_row.audience,result_row.offering_status;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.set_registration_command(uuid,text,uuid,uuid,boolean,text,uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION becomuna_auth.set_registration(uuid,text,uuid,uuid,boolean,text) FROM becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_registration_command(uuid,text,uuid,uuid,boolean,text,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.enroll_class(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_enrollment uuid, p_class_enrollment uuid,
  p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (
  enrollment_id uuid, class_enrollment_id uuid, class_id uuid, person_id uuid, state text,
  credit_mode text, previous_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  op operations%ROWTYPE;
  win registration_windows%ROWTYPE;
  credit_ok boolean;
  price_amount numeric;
  live_enrollment uuid;
  prior_id uuid;
  authz class_repeat_authorizations%ROWTYPE;
  existing class_enrollments%ROWTYPE;
  offer_person uuid;
  offer_deployment uuid;
  offer_decision text;
  offer_state text;
  request_data jsonb;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  request_data := jsonb_build_object('person',p_person,'class',p_class,'enrollment',p_enrollment,'credit',p_credit_mode,'offer',p_offer,'repeat',p_repeat);
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  SELECT * INTO op FROM operations WHERE id = dep.operation_id;
  IF cls.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id,p_person,dep.operation_id,dep.id,cls.id) THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM class_enrollments WHERE id = p_class_enrollment;
  IF FOUND THEN
    IF existing.class_id <> cls.id OR existing.person_id <> p_person OR existing.credit_mode <> p_credit_mode THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    PERFORM becomuna_auth.assert_program_replay(p_class_enrollment,'enroll_class',request_data);
    RETURN QUERY
    SELECT existing.enrollment_id, existing.id, existing.class_id, existing.person_id, existing.state, existing.credit_mode, existing.previous_id;
    RETURN;
  END IF;
  SELECT eligible.prior_enrollment_id INTO prior_id
  FROM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, cls.id, p_credit_mode, p_offer, p_repeat, p_class_enrollment, 'enroll'
  ) AS eligible;
  IF p_offer IS NOT NULL THEN
    UPDATE admission_offers SET state = 'accepted'
    WHERE id = p_offer AND state = 'pending';
  END IF;
  IF p_repeat IS NOT NULL THEN
    SELECT * INTO authz FROM class_repeat_authorizations WHERE id = p_repeat FOR UPDATE;
  END IF;
  live_enrollment := becomuna_auth.ensure_program_enrollment(p_person,dep.id,p_enrollment,p_offer);
  INSERT INTO class_enrollments (
    id, class_id, enrollment_id, person_id, state, credit_mode, starts_at, previous_id, deployment_id, operation_id
  ) VALUES (
    p_class_enrollment, cls.id, live_enrollment, p_person, 'active', p_credit_mode, now(), prior_id, dep.id, dep.operation_id
  );
  IF authz.id IS NOT NULL AND authz.consumed_by_enrollment_id IS NULL THEN
    UPDATE class_repeat_authorizations
    SET consumed_by_enrollment_id = p_class_enrollment
    WHERE id = authz.id;
  END IF;
  PERFORM becomuna_auth.record_program_receipt(p_class_enrollment,p_session,'enroll_class',request_data,'{}'::jsonb);
  RETURN QUERY
  SELECT live_enrollment, p_class_enrollment, cls.id, p_person, 'active'::text, p_credit_mode, prior_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.hold_seat(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_waitlist uuid, p_reservation uuid, p_expires timestamptz,
  p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (reservation_id uuid, waitlist_id uuid, class_id uuid, person_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  win registration_windows%ROWTYPE;
  existing seat_reservations%ROWTYPE;
  request_data jsonb;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  request_data := jsonb_build_object('person',p_person,'class',p_class,'waitlist',p_waitlist,'credit',p_credit_mode,'offer',p_offer,'repeat',p_repeat);
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id,p_person,dep.operation_id,dep.id,cls.id) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM seat_reservations WHERE id = p_reservation;
  IF FOUND THEN
    IF NOT EXISTS (
      SELECT 1 FROM waitlist_entries w
      WHERE w.id = existing.waitlist_id AND w.person_id = p_person AND w.id = p_waitlist
        AND EXISTS (SELECT 1 FROM registration_windows rw WHERE rw.id=w.window_id AND rw.class_id=cls.id)
    ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    PERFORM becomuna_auth.assert_program_replay(p_reservation,'hold_seat',request_data);
    RETURN QUERY SELECT existing.id, existing.waitlist_id, cls.id, p_person, existing.state;
    RETURN;
  END IF;
  PERFORM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, cls.id, p_credit_mode, p_offer, p_repeat, NULL, 'enroll'
  );
  SELECT * INTO win FROM registration_windows
  WHERE class_id = cls.id AND state = 'open' AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
  ORDER BY opens_at DESC LIMIT 1;
  IF win.id IS NULL OR p_expires <= now() THEN
    RAISE EXCEPTION 'reservation is not claimable' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO waitlist_entries (id, window_id, person_id, state, queued_at)
  VALUES (p_waitlist, win.id, p_person, 'offered', now());
  INSERT INTO seat_reservations (id, waitlist_id, expires_at, state)
  VALUES (p_reservation, p_waitlist, p_expires, 'held');
  PERFORM becomuna_auth.record_program_receipt(p_reservation,p_session,'hold_seat',request_data,'{}'::jsonb);
  RETURN QUERY SELECT p_reservation, p_waitlist, cls.id, p_person, 'held'::text;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.join_waitlist(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_waitlist uuid,
  p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (waitlist_id uuid, class_id uuid, person_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  win registration_windows%ROWTYPE;
  existing waitlist_entries%ROWTYPE;
  request_data jsonb;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  request_data := jsonb_build_object('person',p_person,'class',p_class,'credit',p_credit_mode,'offer',p_offer,'repeat',p_repeat);
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id,p_person,dep.operation_id,dep.id,cls.id) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM waitlist_entries WHERE id = p_waitlist;
  IF FOUND THEN
    IF existing.person_id <> p_person OR NOT EXISTS (SELECT 1 FROM registration_windows rw WHERE rw.id=existing.window_id AND rw.class_id=cls.id) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    PERFORM becomuna_auth.assert_program_replay(p_waitlist,'join_waitlist',request_data);
    RETURN QUERY SELECT existing.id, cls.id, p_person, existing.state;
    RETURN;
  END IF;
  PERFORM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, cls.id, p_credit_mode, p_offer, p_repeat, NULL, 'enroll'
  );
  SELECT * INTO win FROM registration_windows
  WHERE class_id = cls.id AND state = 'open' AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
  ORDER BY opens_at DESC LIMIT 1;
  IF win.id IS NULL THEN
    RAISE EXCEPTION 'registration is closed' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO waitlist_entries (id, window_id, person_id, state, queued_at)
  VALUES (p_waitlist, win.id, p_person, 'waiting', now());
  PERFORM becomuna_auth.record_program_receipt(p_waitlist,p_session,'join_waitlist',request_data,'{}'::jsonb);
  RETURN QUERY SELECT p_waitlist, cls.id, p_person, 'waiting'::text;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.claim_reserved_seat(
  p_session uuid, p_digest text, p_reservation uuid, p_person uuid, p_enrollment uuid,
  p_class_enrollment uuid, p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (class_enrollment_id uuid, enrollment_id uuid, reservation_state text, credit_mode text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  hold seat_reservations%ROWTYPE;
  entry waitlist_entries%ROWTYPE;
  win registration_windows%ROWTYPE;
  dep deployments%ROWTYPE;
  live_enrollment uuid;
  claimed uuid;
  prior_id uuid;
  existing class_enrollments%ROWTYPE;
  request_data jsonb;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  request_data := jsonb_build_object('person',p_person,'reservation',p_reservation,'enrollment',p_enrollment,'credit',p_credit_mode,'offer',p_offer,'repeat',p_repeat);
  SELECT * INTO hold FROM seat_reservations WHERE id = p_reservation;
  SELECT * INTO entry FROM waitlist_entries WHERE id = hold.waitlist_id;
  SELECT * INTO win FROM registration_windows WHERE id = entry.window_id;
  SELECT * INTO dep FROM deployments WHERE id = win.deployment_id;
  PERFORM id FROM classes WHERE id=win.class_id FOR UPDATE;
  SELECT * INTO hold FROM seat_reservations WHERE id=p_reservation FOR UPDATE;
  IF hold.id IS NULL OR entry.person_id <> p_person OR win.class_id IS NULL
     OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id,p_person,dep.operation_id,dep.id,win.class_id) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF hold.state='consumed' THEN
    SELECT * INTO existing FROM class_enrollments WHERE id=hold.class_enrollment_id;
    IF existing.id IS DISTINCT FROM p_class_enrollment OR existing.person_id IS DISTINCT FROM p_person
       OR existing.credit_mode IS DISTINCT FROM p_credit_mode THEN
      RAISE EXCEPTION 'reservation already consumed' USING ERRCODE='check_violation';
    END IF;
    PERFORM becomuna_auth.assert_program_replay(p_class_enrollment,'claim_reserved_seat',request_data);
    RETURN QUERY SELECT existing.id,existing.enrollment_id,'consumed'::text,existing.credit_mode;
    RETURN;
  END IF;
  SELECT eligible.prior_enrollment_id INTO prior_id
  FROM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, win.class_id, p_credit_mode, p_offer, p_repeat, p_class_enrollment, 'enroll'
  ) eligible;
  IF p_offer IS NOT NULL THEN
    UPDATE admission_offers SET state = 'accepted' WHERE id = p_offer AND state = 'pending';
  END IF;
  live_enrollment := becomuna_auth.ensure_program_enrollment(p_person,dep.id,p_enrollment,p_offer);
  claimed := claim_class_seat(p_reservation, p_person, live_enrollment, p_class_enrollment, p_credit_mode);
  IF prior_id IS NOT NULL THEN
    UPDATE class_enrollments SET previous_id=prior_id WHERE id=claimed;
  END IF;
  IF p_repeat IS NOT NULL THEN
    UPDATE class_repeat_authorizations
    SET consumed_by_enrollment_id = claimed
    WHERE id = p_repeat AND consumed_by_enrollment_id IS NULL;
  END IF;
  PERFORM becomuna_auth.record_program_receipt(p_class_enrollment,p_session,'claim_reserved_seat',request_data,'{}'::jsonb);
  RETURN QUERY SELECT claimed, live_enrollment, 'consumed'::text, p_credit_mode;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.transfer_class(p_session uuid,p_digest text,p_prior uuid,p_target uuid,p_new uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; prior class_enrollments%ROWTYPE; target classes%ROWTYPE; parent enrollments%ROWTYPE; operator uuid; operation_ref uuid; covered boolean := false;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM c.id FROM classes c WHERE c.id IN (p_target,(SELECT class_id FROM class_enrollments WHERE id=p_prior)) ORDER BY c.id FOR UPDATE;
 SELECT * INTO prior FROM class_enrollments WHERE id=p_prior FOR UPDATE;
 SELECT * INTO target FROM classes WHERE id=p_target;
 IF prior.id IS NULL OR target.id IS NULL OR target.deployment_id<>prior.deployment_id THEN
   RAISE EXCEPTION 'class transfer not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT operator_id INTO operator FROM operations WHERE id = prior.operation_id AND status = 'active';
 IF operator IS NOT NULL THEN
   BEGIN
     operation_ref := becomuna_auth.resolve_scope_ref(operator, 'operation', prior.operation_id);
     covered := becomuna_auth.actor_covers(operation_ref, 'write_enrollment');
   EXCEPTION WHEN insufficient_privilege THEN
     covered := false;
   END;
 END IF;
 IF NOT covered
    AND NOT becomuna_auth.has_role_permission(prior.operation_id, prior.deployment_id, target.id, 'write_enrollment')
    AND NOT becomuna_auth.effective_grant(prior.person_id, prior.operation_id, prior.deployment_id, target.id, 'write_enrollment') THEN
   RAISE EXCEPTION 'class transfer not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF EXISTS(SELECT 1 FROM class_enrollments WHERE id=p_new AND previous_id=prior.id AND class_id=target.id AND person_id=prior.person_id) THEN RETURN p_new; END IF;
 SELECT * INTO parent FROM enrollments WHERE id=prior.enrollment_id FOR SHARE;
 PERFORM becomuna_auth.assert_class_enrollment_eligible(
   actor_id, prior.person_id, target.id, prior.credit_mode, parent.admission_offer_id, NULL, NULL, 'transfer'
 );

 PERFORM id FROM classes WHERE id IN (prior.class_id,target.id) ORDER BY id FOR UPDATE;
 SELECT * INTO target FROM classes WHERE id=p_target;
 SELECT * INTO parent FROM enrollments WHERE id=prior.enrollment_id FOR SHARE;
 IF prior.state<>'active' OR prior.class_id=target.id OR target.state<>'active' OR
  (target.ends_at IS NOT NULL AND target.ends_at<=now()) OR parent.state<>'active' OR
  (parent.ends_at IS NOT NULL AND parent.ends_at<=now()) OR prior.starts_at>=now()
 THEN RAISE EXCEPTION 'class transfer is unavailable' USING ERRCODE='check_violation'; END IF;
 UPDATE class_enrollments SET state='transferred',ends_at=now() WHERE id=prior.id;
 INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,previous_id,deployment_id,operation_id)
 VALUES(p_new,target.id,parent.id,prior.person_id,'active',prior.credit_mode,now(),prior.id,prior.deployment_id,prior.operation_id);
 RETURN p_new;
END $$;

CREATE FUNCTION becomuna_auth.publish_instructional_track(
  p_session uuid,p_digest text,p_class uuid,p_track uuid,p_track_version uuid,
  p_policy uuid,p_track_adoption uuid,p_title text,p_choice boolean,p_switching boolean
) RETURNS TABLE(track_id uuid,track_version_id uuid,track_adoption_id uuid,policy_id uuid,title text,learner_choice_enabled boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; cls classes%ROWTYPE; dep deployments%ROWTYPE; ca course_adoptions%ROWTYPE;
  cv course_versions%ROWTYPE; v_policy instructional_track_policies%ROWTYPE; v_operator uuid;
  existing track_adoptions%ROWTYPE;
BEGIN
  SELECT * INTO cls FROM classes WHERE id=p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id=cls.deployment_id;
  IF cls.id IS NULL THEN RAISE EXCEPTION 'track publication not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  v_actor:=becomuna_auth.require_operation_actor(p_session,p_digest,dep.operation_id,dep.id,cls.id,'write_catalog');
  SELECT a.* INTO ca FROM course_adoptions a JOIN class_curriculum_adoptions c ON c.adoption_id=a.id
    WHERE c.class_id=cls.id AND c.valid_from<=now() AND (c.valid_to IS NULL OR c.valid_to>now())
      AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now()) FOR UPDATE OF a;
  SELECT * INTO cv FROM course_versions WHERE id=ca.course_version_id;
  SELECT operator_id INTO v_operator FROM operations WHERE id=dep.operation_id;
  IF ca.id IS NULL OR btrim(p_title)='' THEN RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE='check_violation'; END IF;
  SELECT ip.* INTO v_policy FROM instructional_track_policies ip
    WHERE ip.course_adoption_id=ca.id AND ip.state='published' AND ip.withdrawn_at IS NULL
      AND ip.valid_from<=now() AND (ip.valid_to IS NULL OR ip.valid_to>now()) ORDER BY ip.revision DESC LIMIT 1;
  SELECT ta.* INTO existing FROM track_adoptions ta WHERE ta.id=p_track_adoption;
  IF FOUND THEN
    IF existing.course_adoption_id IS DISTINCT FROM ca.id OR existing.track_version_id IS DISTINCT FROM p_track_version
      OR NOT EXISTS (SELECT 1 FROM instructional_tracks t JOIN instructional_track_versions v ON v.track_id=t.id
        WHERE t.id=p_track AND v.id=p_track_version AND t.title=p_title AND v.course_version_id=cv.id)
      OR v_policy.id IS NULL OR v_policy.learner_choice_enabled IS DISTINCT FROM p_choice
      OR v_policy.switching_enabled IS DISTINCT FROM p_switching THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT p_track,p_track_version,p_track_adoption,v_policy.id,p_title,p_choice;
    RETURN;
  END IF;
  IF cv.state IS DISTINCT FROM 'published' THEN RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE='check_violation'; END IF;
  IF v_policy.id IS NULL THEN
    INSERT INTO instructional_track_policies(id,course_adoption_id,revision,authoring_enabled,learner_choice_enabled,
      switching_enabled,practice_enabled,delivery_enabled,selection_rules,state,approved_by,published_at,valid_from)
    VALUES(p_policy,ca.id,1,true,p_choice,p_switching,true,true,'{}','published',v_actor,now(),now())
    RETURNING * INTO v_policy;
  ELSIF NOT v_policy.authoring_enabled OR v_policy.learner_choice_enabled IS DISTINCT FROM p_choice
    OR v_policy.switching_enabled IS DISTINCT FROM p_switching THEN
    RAISE EXCEPTION 'track policy is not approved' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO instructional_tracks(id,course_id,presenter_id,producer_id,title)
  VALUES(p_track,cv.course_id,v_actor,v_operator,p_title);
  INSERT INTO instructional_track_versions(id,track_id,course_version_id,revision,state,approved_by,published_at)
  VALUES(p_track_version,p_track,cv.id,1,'published',v_actor,now());
  INSERT INTO track_adoptions(id,track_version_id,course_adoption_id,approved_by,valid_from)
  VALUES(p_track_adoption,p_track_version,ca.id,v_actor,now());
  RETURN QUERY SELECT p_track,p_track_version,p_track_adoption,v_policy.id,p_title,p_choice;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.publish_instructional_track(uuid,text,uuid,uuid,uuid,uuid,uuid,text,boolean,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_instructional_track(uuid,text,uuid,uuid,uuid,uuid,uuid,text,boolean,boolean) TO becomuna_app;

CREATE FUNCTION becomuna_auth.select_instructional_track(
  p_session uuid,p_digest text,p_class_enrollment uuid,p_track_adoption uuid,p_selection uuid
) RETURNS TABLE(selection_id uuid,class_enrollment_id uuid,policy_id uuid,learner_choice boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; ce class_enrollments%ROWTYPE; v_adoption uuid; v_policy instructional_track_policies%ROWTYPE;
  existing learner_track_selections%ROWTYPE;
BEGIN
  v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT * INTO ce FROM class_enrollments WHERE id=p_class_enrollment FOR UPDATE;
  IF ce.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(v_actor,ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id) THEN
    RAISE EXCEPTION 'track selection not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM learner_track_selections WHERE id=p_selection;
  IF FOUND THEN
    IF existing.class_enrollment_id IS DISTINCT FROM ce.id OR existing.track_adoption_id IS DISTINCT FROM p_track_adoption THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id,existing.class_enrollment_id,existing.policy_id,true;
    RETURN;
  END IF;
  IF ce.state<>'active' THEN RAISE EXCEPTION 'track selection not approved' USING ERRCODE='check_violation'; END IF;
  SELECT cca.adoption_id INTO v_adoption FROM class_curriculum_adoptions cca
    WHERE cca.class_id=ce.class_id AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
    ORDER BY cca.valid_from DESC LIMIT 1;
  SELECT ip.* INTO v_policy FROM instructional_track_policies ip
    WHERE ip.course_adoption_id=v_adoption AND ip.state='published' AND ip.withdrawn_at IS NULL
      AND ip.valid_from<=now() AND (ip.valid_to IS NULL OR ip.valid_to>now()) ORDER BY ip.revision DESC LIMIT 1;
  IF v_policy.id IS NULL OR NOT v_policy.learner_choice_enabled OR NOT EXISTS (
    SELECT 1 FROM track_adoptions ta JOIN instructional_track_versions tv ON tv.id=ta.track_version_id
    JOIN course_adoptions ca ON ca.id=ta.course_adoption_id
    WHERE ta.id=p_track_adoption AND ta.course_adoption_id=v_adoption AND tv.course_version_id=ca.course_version_id
      AND tv.state='published' AND tv.approved_by IS NOT NULL AND ta.valid_from<=now()
      AND (ta.valid_to IS NULL OR ta.valid_to>now())
  ) THEN RAISE EXCEPTION 'track selection is not approved' USING ERRCODE='check_violation'; END IF;
  IF EXISTS(SELECT 1 FROM learner_track_selections l WHERE l.class_enrollment_id=ce.id AND l.course_adoption_id=v_adoption AND l.valid_to IS NULL) THEN
    IF NOT v_policy.switching_enabled THEN RAISE EXCEPTION 'track switching is not approved' USING ERRCODE='check_violation'; END IF;
    UPDATE learner_track_selections l SET valid_to=now()
    WHERE l.class_enrollment_id=ce.id AND l.course_adoption_id=v_adoption AND l.valid_to IS NULL;
  END IF;
  INSERT INTO learner_track_selections(id,class_enrollment_id,track_adoption_id,selected_by,valid_from,policy_id,course_adoption_id)
  VALUES(p_selection,ce.id,p_track_adoption,v_actor,now(),v_policy.id,v_adoption);
  RETURN QUERY SELECT p_selection,ce.id,v_policy.id,true;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.select_instructional_track(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION becomuna_auth.choose_track(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text) FROM becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.select_instructional_track(uuid,text,uuid,uuid,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.list_class_instructional_tracks(p_class uuid)
RETURNS TABLE(track_adoption_id uuid,track_version_id uuid,title text,learner_choice_enabled boolean,switching_enabled boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT ta.id,tv.id,t.title,ip.learner_choice_enabled,ip.switching_enabled
 FROM classes c JOIN deployments d ON d.id=c.deployment_id
 JOIN class_curriculum_adoptions cca ON cca.class_id=c.id
 JOIN course_adoptions ca ON ca.id=cca.adoption_id
 JOIN track_adoptions ta ON ta.course_adoption_id=ca.id
 JOIN instructional_track_versions tv ON tv.id=ta.track_version_id AND tv.course_version_id=ca.course_version_id
 JOIN instructional_tracks t ON t.id=tv.track_id
 JOIN instructional_track_policies ip ON ip.course_adoption_id=ca.id
 WHERE c.id=p_class AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
   AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
   AND ta.valid_from<=now() AND (ta.valid_to IS NULL OR ta.valid_to>now())
   AND tv.state='published' AND ip.state='published' AND ip.withdrawn_at IS NULL
   AND ip.valid_from<=now() AND (ip.valid_to IS NULL OR ip.valid_to>now())
   AND (becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_catalog')
     OR EXISTS (SELECT 1 FROM class_enrollments ce WHERE ce.class_id=c.id AND ce.state='active'
       AND becomuna_auth.enrollment_actor_may_represent(becomuna_auth.actor(),ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id)))
 ORDER BY t.title,ta.id;
$$;
REVOKE ALL ON FUNCTION becomuna_auth.list_class_instructional_tracks(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_class_instructional_tracks(uuid) TO becomuna_app;
