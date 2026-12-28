-- A manager approves room supervisors on a verified clearance. Fixtures roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('fb000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Room school','active'), (pg_temp.k(2),'Other school','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(4),pg_temp.k(1),'Day program','school','active'), (pg_temp.k(6),pg_temp.k(2),'Other program','school','active');
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES (pg_temp.k(3),'North hall','physical','UTC','active',pg_temp.k(1));
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES (gen_random_uuid(),pg_temp.k(4),pg_temp.k(3),now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,site_id,operation_id,kind) VALUES
  (pg_temp.k(101),pg_temp.k(1),NULL,NULL,'organization'), (pg_temp.k(102),pg_temp.k(2),NULL,NULL,'organization'),
  (pg_temp.k(103),NULL,pg_temp.k(3),NULL,'site'), (pg_temp.k(104),NULL,NULL,pg_temp.k(4),'operation');
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(n), name, 'Fixture', 'active' FROM (VALUES
  (10,'Admin'),(12,'First'),(13,'Second'),(14,'SiteOnly'),(20,'Minor'),(40,'Outsider')) v(n,name);
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date) VALUES (gen_random_uuid(),pg_temp.k(20),pg_temp.k(4),'Minor',current_date - 6000);
SELECT becomuna_auth.staff_role('organization_administrator','organization'), becomuna_auth.staff_role('room_facilitator','operation');
SELECT becomuna_auth.ensure_role_permission(id,'write_presence') FROM roles WHERE code='room_facilitator';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT pg_temp.k(200+n), pg_temp.k(n), r.id, pg_temp.k(scope), now()-interval '1 day'
  FROM (VALUES (10,'organization_administrator',101),(40,'organization_administrator',102),(12,'room_facilitator',104),(13,'room_facilitator',104),(14,'room_facilitator',103),(20,'room_facilitator',104)) v(n,code,scope) JOIN roles r ON r.code=v.code;
CREATE TEMP TABLE signs_in ON COMMIT DROP AS SELECT unnest(ARRAY[10,12,13,40]) AS n;
INSERT INTO accounts(id,status) SELECT pg_temp.k(400+n),'active' FROM signs_in;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) SELECT pg_temp.k(500+n),pg_temp.k(400+n),pg_temp.k(n),'self',now()-interval '1 hour' FROM signs_in;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(600+n),pg_temp.k(400+n),'fixture-rooms-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(500+n),now()-interval '1 minute',now(),'password' FROM signs_in;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(600+n),pg_temp.k(400+n),pg_temp.k(n),pg_temp.k(500+n),'self','self',now()-interval '1 minute' FROM signs_in;
-- Placements 300+n and clearances 700+n.
INSERT INTO staff_assignments(id,operation_id,person_id,role,valid_from) SELECT pg_temp.k(300+n),pg_temp.k(4),pg_temp.k(n),'facilitator',now()-interval '1 day' FROM unnest(ARRAY[10,12,13,14,20]) n;
INSERT INTO professional_qualifications(id,person_id,organization_id,kind,title,issuer,valid_from,valid_to,state,recorded_by,verified_by,verified_at)
  SELECT pg_temp.k(id),pg_temp.k(person),pg_temp.k(org),kind,'Check','Registry',now()-interval '30 days',now()+ends,state,pg_temp.k(10),CASE WHEN state='verified' THEN pg_temp.k(checked_by) END,CASE WHEN state='verified' THEN now()-interval '1 day' END
  FROM (VALUES (712,12,1,'clearance',interval '90 days','verified',10),(713,13,1,'clearance',NULL,'verified',10),(714,14,1,'clearance',NULL,'verified',10),(720,20,1,'clearance',NULL,'verified',10),(710,10,1,'clearance',NULL,'verified',40),
    (750,12,1,'clearance',interval '-1 day','verified',10),(751,12,1,'clearance',NULL,'pending',10),(752,12,1,'clearance',NULL,'verified',12),(753,12,1,'license',NULL,'verified',10),(754,12,2,'clearance',NULL,'verified',40)) v(id,person,org,kind,ends,state,checked_by);
-- A room in use now, and one tomorrow.
INSERT INTO spaces(id,site_id,name,kind,status) VALUES (pg_temp.k(50),pg_temp.k(3),'Oak','classroom','active');
INSERT INTO calendars(id,operation_id,name,timezone) VALUES (pg_temp.k(51),pg_temp.k(4),'Day','UTC');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES (pg_temp.k(52),pg_temp.k(51),'Now','instruction',now()-interval '10 minutes',now()+interval '1 hour','scheduled'),
  (pg_temp.k(53),pg_temp.k(51),'Tomorrow','instruction',now()+interval '1 day',now()+interval '25 hours','scheduled');
INSERT INTO supervision_blocks(id,operation_id,event_id,space_id) VALUES (pg_temp.k(54),pg_temp.k(4),pg_temp.k(52),pg_temp.k(50)),(pg_temp.k(55),pg_temp.k(4),pg_temp.k(53),pg_temp.k(50));
CREATE FUNCTION pg_temp.refused(p_sql text, p_state text, p_why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> p_state THEN RAISE EXCEPTION '%: expected %, got % %', p_why, p_state, SQLSTATE, SQLERRM; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'allowed: %', p_why;
END $$;
CREATE FUNCTION pg_temp.act(n integer) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('becomuna.actor_person_id', pg_temp.k(n)::text, true) $$;
CREATE FUNCTION pg_temp.approves(p_from integer, p_id integer, p_who integer, p_clearance integer, p_until timestamptz DEFAULT now()+interval '300 days') RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN becomuna_auth.approve_room_supervisor(pg_temp.k(600+p_from),'fixture-rooms-'||p_from,pg_temp.k(1),pg_temp.k(4),pg_temp.k(300+p_who),pg_temp.k(p_id),pg_temp.k(p_clearance),p_until);
END $$;
CREATE FUNCTION pg_temp.withdraws(p_from integer, p_who integer, p_reason text DEFAULT 'Moved on') RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN becomuna_auth.withdraw_room_supervisor(pg_temp.k(600+p_from),'fixture-rooms-'||p_from,pg_temp.k(1),pg_temp.k(4),pg_temp.k(300+p_who),p_reason);
END $$;
CREATE FUNCTION pg_temp.shows(p_from integer, p_who integer) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN (SELECT string_agg(concat_ws(':',approved,blocker,jsonb_array_length(clearances)),',')
    FROM becomuna_auth.person_room_supervision(pg_temp.k(600+p_from),'fixture-rooms-'||p_from,pg_temp.k(1),pg_temp.k(p_who)));
END $$;
CREATE FUNCTION pg_temp.expect(p_got text, p_want text, p_why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_got IS DISTINCT FROM p_want THEN RAISE EXCEPTION '%: % rather than %', p_why, p_got, p_want; END IF;
END $$;
CREATE FUNCTION pg_temp.assigns(p_id integer, p_block integer, p_who integer, p_role text) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(10);
  RETURN becomuna_auth.instruction_assign_supervision_staff(pg_temp.k(610),'fixture-rooms-10',pg_temp.k(p_block),pg_temp.k(300+p_who),pg_temp.k(p_who),pg_temp.k(p_id),p_role);
END $$;
CREATE FUNCTION pg_temp.on_duty(p_who integer, p_id integer) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_who);
  RETURN becomuna_auth.instruction_record_supervision_duty(pg_temp.k(600+p_who),'fixture-rooms-'||p_who,pg_temp.k(p_id),gen_random_uuid(),gen_random_uuid(),'check_in');
END $$;
-- Approvals below are given now, for a room that is already open.
CREATE FUNCTION pg_temp.approved_earlier() RETURNS void LANGUAGE sql SECURITY DEFINER AS
  $$ UPDATE staffing_eligibility_decisions SET evaluated_at = now()-interval '1 hour' WHERE is_current AND decision='eligible' $$;
SET LOCAL ROLE becomuna_app;

-- 1. What each person is missing, to the manager. Nothing shows to others.
SELECT pg_temp.expect(pg_temp.shows(10,12),'f:1','ready'), pg_temp.expect(pg_temp.shows(10,10),'f:self:1','oneself'),
  pg_temp.expect(pg_temp.shows(10,20),'f:minor:1','a minor'), pg_temp.expect(pg_temp.shows(10,14),'f:role:1','a role at one site only');
SELECT pg_temp.expect(pg_temp.shows(n,12),NULL,'seen by '||n) FROM unnest(ARRAY[12,13,40]) n;

-- 2. Only a manager approves, never themself, a minor or someone without the
-- role, and only on a clearance that is current and verified by someone else.
SELECT pg_temp.refused(format('SELECT pg_temp.approves(%s,800,12,712)',n),'42501','approved by '||n) FROM unnest(ARRAY[12,13,40]) n;
SELECT pg_temp.refused(format('SELECT pg_temp.approves(10,800,%s,%s)',n,700+n),'23514','approved '||n) FROM unnest(ARRAY[10,14,20]) n;
SELECT pg_temp.refused(format('SELECT pg_temp.approves(10,800,12,%s)',c),'23514','on clearance '||c) FROM unnest(ARRAY[713,750,751,752,753,754]) c;
SELECT pg_temp.refused('SELECT pg_temp.approves(10,800,12,712,now()-interval ''1 day'')','23514','an end in the past');
SELECT pg_temp.refused('SELECT pg_temp.approves(10,800,12,712,NULL)','23514','no end');
SELECT pg_temp.refused('SELECT pg_temp.assigns(900,55,12,''primary'')','42501','assigned before approval');
SELECT pg_temp.approves(10,801,12,712), pg_temp.approves(10,801,12,712), pg_temp.approves(10,802,13,713);
SELECT pg_temp.refused('SELECT pg_temp.approves(10,801,13,713)','23505','a changed repeat');
SELECT pg_temp.expect(pg_temp.shows(10,12),'t:1','approved');
RESET ROLE;
SELECT pg_temp.expect((SELECT (valid_to = now()+interval '90 days')::text FROM staffing_eligibility_decisions WHERE id=pg_temp.k(801)),'true','ends with the clearance');
SELECT pg_temp.expect((SELECT count(*)::text FROM audit_events WHERE action='room_supervision_approved' AND object_id=pg_temp.k(312)),'1','recorded once');
SELECT pg_temp.approved_earlier();
SET LOCAL ROLE becomuna_app;

-- 3. The backup takes over the room without being a manager.
SELECT pg_temp.assigns(901,54,12,'primary'), pg_temp.assigns(902,54,13,'backup'), pg_temp.assigns(903,55,12,'primary'), pg_temp.assigns(904,55,13,'backup');
SELECT pg_temp.on_duty(12,901), pg_temp.act(13);
CREATE FUNCTION pg_temp.takes_over(p_who integer) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_who);
  RETURN becomuna_auth.accept_room_handoff(pg_temp.k(600+p_who),'fixture-rooms-'||p_who,pg_temp.k(54),pg_temp.k(901),pg_temp.k(902),pg_temp.k(905),pg_temp.k(906),pg_temp.k(907),'Shift change');
END $$;
SELECT pg_temp.refused('SELECT pg_temp.takes_over(13)','23514','before checking in');
SELECT pg_temp.on_duty(13,902);
SELECT pg_temp.refused(format('SELECT pg_temp.takes_over(%s)',n),'42501','taken over by '||n) FROM unnest(ARRAY[10,12]) n;
SELECT pg_temp.takes_over(13);

-- 4. Withdrawing needs a manager and a reason. The room they are in stays
-- theirs; tomorrow's is freed, and they cannot be assigned again.
SELECT pg_temp.refused('SELECT pg_temp.withdraws(12,13)','42501','withdrawn by staff');
SELECT pg_temp.refused('SELECT pg_temp.withdraws(10,13,'' '')','23514','no reason');
SELECT pg_temp.expect(pg_temp.withdraws(10,13)::text,'true','still on duty'), pg_temp.expect(pg_temp.withdraws(10,12)::text,'false','not on duty');
SELECT pg_temp.expect(pg_temp.shows(10,13),'f:1','withdrawn');
SELECT pg_temp.refused('SELECT pg_temp.assigns(908,55,13,''primary'')','42501','assigned after withdrawal');
RESET ROLE;
SELECT pg_temp.expect((SELECT string_agg(right(id::text,3),',' ORDER BY id) FROM supervision_staff WHERE released_at IS NULL AND operation_id=pg_temp.k(4)),'905','rooms still held');
SELECT pg_temp.expect((SELECT count(*)::text FROM staffing_eligibility_decisions WHERE staff_assignment_id=pg_temp.k(313) AND is_current AND decision='eligible'),'0','no approval left');
SET LOCAL ROLE becomuna_app;

-- 5. Revoking a clearance ends the approval that rests on it.
SELECT pg_temp.approves(10,803,12,712);
SELECT pg_temp.expect(pg_temp.shows(10,12),'t:1','approved again');
SELECT becomuna_auth.decide_professional_qualification(pg_temp.k(610),'fixture-rooms-10',pg_temp.k(1),pg_temp.k(712),'revoke','Withdrawn by the registry');
SELECT pg_temp.expect(pg_temp.shows(10,12),'f:clearance:0','clearance revoked');

-- The app reaches none of this directly.
SELECT pg_temp.refused('SELECT 1 FROM staffing_eligibility_decisions','42501','reading decisions');
SELECT pg_temp.refused('SELECT becomuna_auth.end_room_supervision(pg_temp.k(10),pg_temp.k(312))','42501','ending directly');
SELECT pg_temp.refused('SELECT becomuna_auth.supervises_learner(pg_temp.k(54),pg_temp.k(1))','42501','the learner check');
ROLLBACK;
