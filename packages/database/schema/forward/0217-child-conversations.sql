-- Guardians read private messages between staff and their child under 18
-- (WS-PRODUCT-COHESION cycle 3, product-owner approved, December 27:
-- PRIVATE-MESSAGES-PROPOSAL.md).
--
-- 1. A conversation started from now on between staff and a learner under 18
--    names that learner. Nobody chooses this, so staff cannot leave it out.
--    Earlier ones began without the notice and stay closed.
-- 2. Both people see that guardians can read it, before they write and in it.
-- 3. A guardian with current authority over the child's learning can read and
--    report, never write or mark read. It ends with the authority, or at 18.
-- 4. Safety alerts are not conversations of this kind and appear nowhere here.

ALTER TABLE public.communication_threads
  ADD COLUMN IF NOT EXISTS guardian_child_id uuid
    CONSTRAINT communication_threads_guardian_child_id_fkey REFERENCES public.persons(id)
    CONSTRAINT communication_thread_guardian_child
      CHECK (guardian_child_id IS NULL OR (thread_kind='private' AND guardian_authority_id IS NULL));
CREATE INDEX IF NOT EXISTS ix_communication_threads_guardian_child_id
  ON public.communication_threads (guardian_child_id);

-- The learner under 18 when the other person is staff. A learner's own
-- guardian is family here, whatever role they also hold.
CREATE FUNCTION becomuna_auth.private_message_shared_child(p_organization uuid, p_first uuid, p_second uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT pair.learner FROM (VALUES (p_first, p_second), (p_second, p_first)) pair(learner, staff)
  WHERE EXISTS (SELECT 1 FROM becomuna_auth.private_message_staff(p_organization, pair.staff))
    AND EXISTS (SELECT 1 FROM becomuna_auth.private_message_learning(p_organization, pair.learner))
    AND NOT becomuna_auth.private_message_adult(p_organization, pair.learner)
    AND NOT EXISTS (SELECT 1 FROM becomuna_auth.private_message_guardians(p_organization, pair.staff, pair.learner))
$$;

-- The child whose guardians can read the conversation now.
CREATE FUNCTION becomuna_auth.private_thread_shared_child(p_thread uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT t.guardian_child_id FROM communication_threads t
  WHERE t.id = p_thread AND t.guardian_child_id IS NOT NULL
    AND NOT becomuna_auth.private_message_adult(becomuna_auth.organization_of_ref(t.scope_id), t.guardian_child_id)
$$;

-- The same authority that lets a guardian write to the child's staff. It does
-- not need the child to be enrolled still: the child can also still read.
CREATE FUNCTION becomuna_auth.guardian_reads_messages(p_guardian uuid, p_child uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM guardian_authorities ga
    WHERE ga.guardian_id = p_guardian AND ga.dependent_id = p_child
      AND ga.revoked_at IS NULL AND ga.valid_from <= now() AND (ga.valid_to IS NULL OR ga.valid_to > now())
      AND (ga.scope->'instruction' = 'true'::jsonb OR ga.scope->'learning' = 'true'::jsonb
        OR ga.scope->'enrollment' = 'true'::jsonb OR ga.scope->'custody' = 'true'::jsonb))
$$;

CREATE FUNCTION becomuna_auth.require_guardian_thread(p_session uuid, p_digest text, p_thread uuid, p_child uuid)
RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_child uuid := becomuna_auth.private_thread_shared_child(p_thread);
BEGIN
  IF v_child IS NULL OR (p_child IS NOT NULL AND p_child <> v_child)
    OR NOT becomuna_auth.guardian_reads_messages(v_actor, v_child) THEN
    RAISE EXCEPTION 'conversation unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN v_child;
END $$;

-- A child's conversations with staff, in every organization: My Family is not
-- tied to the workspace someone has selected.
CREATE FUNCTION becomuna_auth.list_child_private_threads(p_session uuid, p_digest text, p_child uuid, p_limit integer, p_after uuid)
RETURNS TABLE(thread_id uuid, subject text, staff_name text, organization_name text, last_message_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  IF NOT becomuna_auth.guardian_reads_messages(v_actor, p_child) THEN
    RAISE EXCEPTION 'conversations unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY SELECT t.id, t.subject, becomuna_auth.private_message_name(org.id, other.person_id), org.name,
    (SELECT max(m.sent_at) FROM communication_messages m WHERE m.thread_id = t.id AND m.hidden_at IS NULL)
  FROM communication_threads t
  JOIN organizations org ON org.id = becomuna_auth.organization_of_ref(t.scope_id)
  JOIN communication_participants other ON other.thread_id = t.id AND other.person_id <> p_child
  WHERE t.guardian_child_id = p_child AND becomuna_auth.private_thread_shared_child(t.id) IS NOT NULL
    AND (p_after IS NULL OR t.id > p_after)
  ORDER BY t.id LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE FUNCTION becomuna_auth.list_child_private_messages(
  p_session uuid, p_digest text, p_child uuid, p_thread uuid, p_limit integer, p_after uuid
) RETURNS TABLE(message_id uuid, author_name text, body text, sent_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_guardian_thread(p_session, p_digest, p_thread, p_child);
  RETURN QUERY SELECT m.id,
    becomuna_auth.private_message_name(becomuna_auth.organization_of_ref(t.scope_id), m.sender_id), m.body, m.sent_at
  FROM communication_messages m JOIN communication_threads t ON t.id = m.thread_id
  WHERE m.thread_id = p_thread AND m.hidden_at IS NULL AND (p_after IS NULL OR m.id > p_after)
  ORDER BY m.id LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

-- ---------------------------------------------------------------------------
-- Starting one records the child; the lists say so
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.start_private_thread(
  p_session uuid, p_digest text, p_organization uuid, p_recipient uuid, p_thread uuid, p_message uuid,
  p_actor_member uuid, p_peer_member uuid, p_event uuid, p_subject text, p_body text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_private_message_actor(p_session, p_digest, p_organization);
  v_scope uuid; v_prior domain_events%ROWTYPE; v_payload jsonb;
BEGIN
  IF NOT becomuna_auth.private_message_allowed(p_organization, v_actor, p_recipient) THEN
    RAISE EXCEPTION 'recipient unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF char_length(btrim(coalesce(p_subject, ''))) NOT BETWEEN 1 AND 120
    OR char_length(btrim(coalesce(p_body, ''))) NOT BETWEEN 1 AND 4000 THEN
    RAISE EXCEPTION 'invalid correspondence' USING ERRCODE='check_violation';
  END IF;
  v_payload := jsonb_build_object('organizationId', p_organization, 'actorId', v_actor,
    'recipientId', p_recipient, 'messageId', p_message);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_event::text, 0));
  SELECT * INTO v_prior FROM domain_events WHERE id = p_event;
  IF FOUND THEN
    IF v_prior.aggregate_id = p_thread AND v_prior.event_kind = 'private_thread_created' AND v_prior.payload = v_payload
      AND EXISTS (SELECT 1 FROM communication_threads t JOIN communication_messages m ON m.thread_id = t.id
        WHERE t.id = p_thread AND t.subject = btrim(p_subject) AND m.id = p_message AND m.body = btrim(p_body)) THEN
      RETURN p_thread;
    END IF;
    RAISE EXCEPTION 'thread replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  SELECT id INTO v_scope FROM entity_refs WHERE kind = 'organization' AND organization_id = p_organization;
  IF v_scope IS NULL THEN RAISE EXCEPTION 'recipient unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  INSERT INTO communication_threads(id, scope_id, subject, thread_kind, created_by, guardian_child_id)
  VALUES (p_thread, v_scope, btrim(p_subject), 'private', v_actor,
    becomuna_auth.private_message_shared_child(p_organization, v_actor, p_recipient));
  INSERT INTO communication_participants(id, thread_id, person_id)
  VALUES (p_actor_member, p_thread, v_actor), (p_peer_member, p_thread, p_recipient);
  INSERT INTO communication_messages(id, thread_id, sender_id, body, sent_at)
  VALUES (p_message, p_thread, v_actor, btrim(p_body), clock_timestamp());
  INSERT INTO notifications(id, person_id, kind, payload, state)
  VALUES (p_message, p_recipient, 'message', jsonb_build_object(
    'source', 'private_message', 'threadId', p_thread, 'messageId', p_message), 'unread');
  INSERT INTO domain_events(id, event_kind, aggregate_type, aggregate_id, occurred_at, payload)
  VALUES (p_event, 'private_thread_created', 'communication_thread', p_thread, clock_timestamp(), v_payload);
  RETURN p_thread;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.start_private_class_thread(p_session uuid, p_digest text, p_class uuid, p_recipient uuid, p_thread uuid, p_message uuid, p_actor_member uuid, p_peer_member uuid, p_event uuid, p_subject text, p_body text, p_guardian_authority uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE actor_id uuid:=becomuna_auth.class_message_actor(p_session,p_digest,p_class);
 ref_id uuid; prior domain_events%ROWTYPE; payload jsonb;
BEGIN
 PERFORM 1 FROM classes WHERE id=p_class FOR UPDATE;
 IF NOT becomuna_auth.class_message_relationship(p_class,actor_id,p_recipient,p_guardian_authority)
 THEN RAISE EXCEPTION 'recipient unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_thread IS NULL OR p_message IS NULL OR p_actor_member IS NULL OR p_peer_member IS NULL OR p_event IS NULL
 OR p_subject IS NULL OR char_length(btrim(p_subject)) NOT BETWEEN 1 AND 120
 OR p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 4000
 THEN RAISE EXCEPTION 'invalid correspondence' USING ERRCODE='check_violation'; END IF;
 payload:=jsonb_build_object('classId',p_class,'actorId',actor_id,'recipientId',p_recipient,'messageId',p_message,'guardianAuthorityId',p_guardian_authority);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='communication_thread' AND prior.aggregate_id=p_thread
   AND prior.event_kind='private_class_thread_created' AND prior.payload=payload
   AND EXISTS(SELECT 1 FROM communication_threads t JOIN communication_messages m ON m.thread_id=t.id
    WHERE t.id=p_thread AND t.subject=btrim(p_subject) AND m.id=p_message AND m.sender_id=actor_id AND m.body=btrim(p_body))
  THEN PERFORM becomuna_auth.class_message_peer(p_session,p_digest,p_class,p_thread); RETURN p_thread; END IF;
  RAISE EXCEPTION 'thread replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 SELECT er.id INTO ref_id FROM entity_refs er WHERE er.class_id=p_class AND er.kind='class';
 IF ref_id IS NULL THEN
  INSERT INTO entity_refs(id,class_id,kind) VALUES(gen_random_uuid(),p_class,'class')
  ON CONFLICT (class_id) WHERE class_id IS NOT NULL DO NOTHING;
  SELECT er.id INTO ref_id FROM entity_refs er WHERE er.class_id=p_class AND er.kind='class';
 END IF;
 INSERT INTO communication_threads(id,scope_id,subject,thread_kind,created_by,guardian_authority_id,guardian_child_id)
 VALUES(p_thread,ref_id,btrim(p_subject),'private',actor_id,p_guardian_authority,
  CASE WHEN p_guardian_authority IS NULL
   THEN becomuna_auth.private_message_shared_child(becomuna_auth.organization_of_ref(ref_id),actor_id,p_recipient) END);
 INSERT INTO communication_participants(id,thread_id,person_id)
 VALUES(p_actor_member,p_thread,actor_id),(p_peer_member,p_thread,p_recipient);
 INSERT INTO communication_messages(id,thread_id,sender_id,body,sent_at)
 VALUES(p_message,p_thread,actor_id,btrim(p_body),clock_timestamp());
 PERFORM becomuna_auth.record_private_message_notification(p_recipient,p_class,p_thread,p_message);
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'private_class_thread_created','communication_thread',p_thread,clock_timestamp(),payload);
 RETURN p_thread;
END $function$;

DROP FUNCTION becomuna_auth.private_message_contacts(uuid, text, uuid, text, uuid, integer, uuid);
CREATE FUNCTION becomuna_auth.private_message_contacts(
  p_session uuid, p_digest text, p_organization uuid, p_search text, p_person uuid, p_limit integer, p_after uuid
) RETURNS TABLE(person_id uuid, display_name text, relationship text, about text, organization_id uuid, organization_name text,
  guardians_can_read boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid; v_organizations uuid[];
BEGIN
  IF p_organization IS NOT NULL THEN
    v_actor := becomuna_auth.require_private_message_actor(p_session, p_digest, p_organization);
    v_organizations := ARRAY[p_organization];
  ELSE
    -- A learner or guardian without a staff role selects no organization:
    -- the ones where they or their children learn apply.
    v_actor := becomuna_auth.require_command_actor(p_session, p_digest);
    IF nullif(current_setting('becomuna.workspace_organization_id', true), '') IS NOT NULL THEN
      RAISE EXCEPTION 'conversation unavailable' USING ERRCODE='insufficient_privilege';
    END IF;
    SELECT array_agg(DISTINCT o.operator_id) INTO v_organizations
    FROM enrollments e JOIN deployments d ON d.id = e.deployment_id JOIN operations o ON o.id = d.operation_id
    WHERE e.state = 'active' AND (e.person_id = v_actor OR e.person_id IN (
      SELECT ga.dependent_id FROM guardian_authorities ga WHERE ga.guardian_id = v_actor));
  END IF;
  RETURN QUERY
  -- Someone known in two organizations is listed once.
  WITH named AS (
    SELECT DISTINCT ON (peers.peer_id) peers.peer_id,
      becomuna_auth.private_message_name(org.id, peers.peer_id) AS name,
      peers.relationship, peers.about, org.id AS org, org.name AS org_name
    FROM organizations org
    CROSS JOIN LATERAL becomuna_auth.private_message_peers(org.id, v_actor, p_person) peers
    WHERE org.id = ANY(v_organizations) AND org.status = 'active'
      AND NOT becomuna_auth.private_message_blocked(org.id, v_actor, peers.peer_id)
    ORDER BY peers.peer_id, org.name, org.id
  )
  SELECT n.peer_id, n.name, n.relationship, n.about, n.org, n.org_name,
    becomuna_auth.private_message_shared_child(n.org, v_actor, n.peer_id) IS NOT NULL
  FROM named n
  WHERE (nullif(btrim(p_search), '') IS NULL OR position(lower(btrim(p_search)) IN lower(n.name)) > 0)
    AND (p_after IS NULL OR (lower(n.name), n.peer_id) >
      (SELECT lower(prior.name), prior.peer_id FROM named prior WHERE prior.peer_id = p_after))
  ORDER BY lower(n.name), n.peer_id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

DROP FUNCTION becomuna_auth.class_message_contacts(uuid, text, uuid, integer, uuid);
CREATE FUNCTION becomuna_auth.class_message_contacts(p_session uuid, p_digest text, p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(person_id uuid, display_name text, direct_allowed boolean, guardian_contexts jsonb, guardians_can_read boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE actor_id uuid:=becomuna_auth.class_message_actor(p_session,p_digest,p_class);
BEGIN
 RETURN QUERY SELECT p.id,coalesce(prof.display_name,p.given_name||' '||p.family_name),
  direct.allowed,links.contexts,
  direct.allowed AND becomuna_auth.private_message_shared_child(o.operator_id,actor_id,p.id) IS NOT NULL
 FROM persons p JOIN classes c ON c.id=p_class JOIN deployments d ON d.id=c.deployment_id
 JOIN operations o ON o.id=d.operation_id
 LEFT JOIN person_operation_profiles prof ON prof.person_id=p.id AND prof.operation_id=d.operation_id
 CROSS JOIN LATERAL (SELECT becomuna_auth.class_message_relationship(c.id,actor_id,p.id,NULL) AS allowed) direct
 CROSS JOIN LATERAL (
  SELECT coalesce(jsonb_agg(jsonb_build_object('guardianAuthorityId',ga.id,
   'dependentName',coalesce(dp.display_name,child.given_name||' '||child.family_name)) ORDER BY ga.id),'[]'::jsonb) AS contexts
  FROM guardian_authorities ga JOIN persons child ON child.id=ga.dependent_id
  LEFT JOIN person_operation_profiles dp ON dp.person_id=ga.dependent_id AND dp.operation_id=d.operation_id
  WHERE ga.guardian_id IN (actor_id,p.id)
   AND becomuna_auth.class_message_relationship(c.id,actor_id,p.id,ga.id)
 ) links
 WHERE p.id<>actor_id AND p.status='active' AND (direct.allowed OR jsonb_array_length(links.contexts)>0)
 AND (p_after IS NULL OR p.id>p_after)
 ORDER BY p.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $function$;

DROP FUNCTION becomuna_auth.list_my_internal_threads(uuid, text, integer, uuid, uuid);
CREATE FUNCTION becomuna_auth.list_my_internal_threads(p_session uuid, p_digest text, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid, p_run uuid DEFAULT NULL::uuid)
 RETURNS TABLE(thread_id uuid, subject text, thread_kind text, class_id uuid, lesson_id uuid, study_group_id uuid, session_run_id uuid, state text, last_message_at timestamp with time zone, unread_count integer, can_post boolean, can_moderate boolean, guardians_can_read boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 org_id uuid:=nullif(current_setting('becomuna.workspace_organization_id',true),'')::uuid;
 op_ids text:=coalesce(current_setting('becomuna.workspace_operation_ids',true),'');
 org_wide boolean:=coalesce(current_setting('becomuna.workspace_organization_wide',true),'false')='true';
 item record; staff boolean; returned integer:=0;
BEGIN
 -- Prefilter the selected workspace before invoking domain access checks. A
 -- learner or guardian has no workspace: participation alone authorizes them.
 FOR item IN
  SELECT t.*,er.class_id AS scoped_class FROM communication_threads t
  JOIN entity_refs er ON er.id=t.scope_id JOIN classes c ON c.id=er.class_id
  JOIN deployments d ON d.id=c.deployment_id JOIN operations o ON o.id=d.operation_id
  WHERE o.status='active'
   AND (org_id IS NULL OR (o.operator_id=org_id
    AND (org_wide OR o.id::text=ANY(string_to_array(op_ids,',')))))
   AND t.thread_kind IN ('private','class_discussion','lesson_discussion','study_group','session_chat')
   AND (p_run IS NULL OR t.session_run_id=p_run)
   AND (p_after IS NULL OR t.id>p_after)
   AND (t.thread_kind<>'private' OR EXISTS(
    SELECT 1 FROM communication_participants p WHERE p.thread_id=t.id AND p.person_id=actor_id
     AND p.valid_from<=now() AND p.revoked_at IS NULL))
  UNION ALL
  -- Private threads of the organization itself.
  SELECT t.*,NULL::uuid FROM communication_threads t
  JOIN entity_refs er ON er.id=t.scope_id AND er.kind='organization'
  JOIN communication_participants p ON p.thread_id=t.id AND p.person_id=actor_id
   AND p.valid_from<=now() AND p.revoked_at IS NULL
  WHERE t.thread_kind='private' AND p_run IS NULL
   AND (org_id IS NULL OR er.organization_id=org_id)
   AND (p_after IS NULL OR t.id>p_after)
  ORDER BY id
 LOOP
  BEGIN
   staff:=becomuna_auth.internal_thread_access(p_session,p_digest,item.id);
  EXCEPTION WHEN insufficient_privilege THEN CONTINUE;
  END;
  thread_id:=item.id;
  subject:=item.subject;
  thread_kind:=item.thread_kind;
  class_id:=item.scoped_class;
  lesson_id:=item.lesson_id;
  study_group_id:=item.study_group_id;
  session_run_id:=item.session_run_id;
  state:=item.state;
  SELECT max(m.sent_at),count(*) FILTER(WHERE m.sender_id<>actor_id AND m.hidden_at IS NULL
   AND NOT EXISTS(SELECT 1 FROM communication_read_states r WHERE r.message_id=m.id AND r.person_id=actor_id))::integer
  INTO last_message_at,unread_count FROM communication_messages m
  WHERE m.thread_id=item.id AND (staff OR m.hidden_at IS NULL);
  can_post:=item.state='open';
  IF can_post AND item.scoped_class IS NULL THEN
   SELECT v.can_post INTO can_post FROM becomuna_auth.read_private_thread(p_session,p_digest,item.id) v;
  END IF;
  IF can_post AND item.thread_kind='session_chat' THEN
   BEGIN
    PERFORM becomuna_auth.session_chat_access(p_session,p_digest,item.session_run_id,true);
   EXCEPTION WHEN insufficient_privilege OR check_violation THEN can_post:=false;
   END;
  END IF;
  IF can_post AND item.thread_kind='private' AND item.scoped_class IS NOT NULL THEN
   can_post:=NOT becomuna_auth.private_thread_blocked(item.id,actor_id);
  END IF;
  can_moderate:=staff AND item.thread_kind<>'private';
  guardians_can_read:=becomuna_auth.private_thread_shared_child(item.id) IS NOT NULL;
  RETURN NEXT;
  returned:=returned+1;
  EXIT WHEN returned>=greatest(1,least(coalesce(p_limit,50),100));
 END LOOP;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.report_thread_message(
  p_session uuid, p_digest text, p_thread uuid, p_message uuid, p_report uuid, p_reason text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_organization uuid; v_prior communication_message_reports%ROWTYPE;
BEGIN
  -- Someone in the conversation, or a guardian who can read it.
  BEGIN
    PERFORM becomuna_auth.internal_thread_access(p_session, p_digest, p_thread);
  EXCEPTION WHEN insufficient_privilege THEN
    PERFORM becomuna_auth.require_guardian_thread(p_session, p_digest, p_thread, NULL);
  END;
  SELECT becomuna_auth.organization_of_ref(t.scope_id) INTO v_organization
  FROM communication_threads t JOIN communication_messages m ON m.thread_id = t.id
  WHERE t.id = p_thread AND m.id = p_message AND m.sender_id <> v_actor AND m.hidden_at IS NULL;
  SELECT * INTO v_prior FROM communication_message_reports WHERE message_id = p_message AND reporter_id = v_actor;
  IF FOUND THEN RETURN v_prior.id; END IF;
  IF v_organization IS NULL THEN RAISE EXCEPTION 'message unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  IF char_length(btrim(coalesce(p_reason, ''))) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'reason required' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO communication_message_reports(id, organization_id, message_id, reporter_id, reason, reported_at)
  VALUES (p_report, v_organization, p_message, v_actor, btrim(p_reason), clock_timestamp());
  INSERT INTO notifications(id, person_id, kind, payload, state)
  SELECT gen_random_uuid(), r.person_id, 'workflow',
    jsonb_build_object('event', 'message.reported', 'organizationId', v_organization, 'reportId', p_report), 'unread'
  FROM becomuna_auth.message_report_reviewers(v_organization, p_message, v_actor, NULL) r;
  RETURN p_report;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.private_message_shared_child(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.private_thread_shared_child(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.guardian_reads_messages(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.require_guardian_thread(uuid, text, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_child_private_threads(uuid, text, uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_child_private_messages(uuid, text, uuid, uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.private_message_contacts(uuid, text, uuid, text, uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_message_contacts(uuid, text, uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_my_internal_threads(uuid, text, integer, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_child_private_threads(uuid, text, uuid, integer, uuid),
  becomuna_auth.list_child_private_messages(uuid, text, uuid, uuid, integer, uuid),
  becomuna_auth.private_message_contacts(uuid, text, uuid, text, uuid, integer, uuid),
  becomuna_auth.class_message_contacts(uuid, text, uuid, integer, uuid),
  becomuna_auth.list_my_internal_threads(uuid, text, integer, uuid, uuid) TO becomuna_app;
