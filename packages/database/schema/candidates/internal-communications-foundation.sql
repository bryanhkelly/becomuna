-- Proposed forward migration, awaiting serial integration owner allocation.
-- Internal conversations only. Campaigns and transactional notifications
-- remain independent business records. No external provider delivery here.

ALTER TABLE public.communication_threads
 ADD COLUMN IF NOT EXISTS thread_kind text NOT NULL DEFAULT 'legacy',
 ADD COLUMN IF NOT EXISTS state text NOT NULL DEFAULT 'open',
 ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES public.persons(id),
 ADD COLUMN IF NOT EXISTS lesson_id uuid REFERENCES public.lessons(id),
 ADD COLUMN IF NOT EXISTS study_group_id uuid REFERENCES public.study_groups(id),
 ADD COLUMN IF NOT EXISTS guardian_authority_id uuid REFERENCES public.guardian_authorities(id);

DO $constraints$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.communication_threads'::regclass AND conname='communication_thread_kind_allowed') THEN
  ALTER TABLE public.communication_threads ADD CONSTRAINT communication_thread_kind_allowed CHECK (thread_kind IN ('legacy','private','group','class_discussion','lesson_discussion','study_group','session_chat','announcement'));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.communication_threads'::regclass AND conname='communication_thread_state_allowed') THEN
  ALTER TABLE public.communication_threads ADD CONSTRAINT communication_thread_state_allowed CHECK (state IN ('open','locked','closed'));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.communication_threads'::regclass AND conname='communication_thread_lesson_context') THEN
  ALTER TABLE public.communication_threads ADD CONSTRAINT communication_thread_lesson_context CHECK ((thread_kind='lesson_discussion')=(lesson_id IS NOT NULL));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.communication_threads'::regclass AND conname='communication_thread_group_context') THEN
  ALTER TABLE public.communication_threads ADD CONSTRAINT communication_thread_group_context CHECK ((thread_kind='study_group')=(study_group_id IS NOT NULL));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.communication_threads'::regclass AND conname='communication_threads_study_group_id_key') THEN
  ALTER TABLE public.communication_threads ADD CONSTRAINT communication_threads_study_group_id_key UNIQUE(study_group_id);
 END IF;
END
$constraints$;

DO $constraints$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.communication_threads'::regclass AND conname='communication_thread_guardian_context') THEN
  ALTER TABLE public.communication_threads ADD CONSTRAINT communication_thread_guardian_context
   CHECK (guardian_authority_id IS NULL OR thread_kind='private');
 END IF;
END
$constraints$;

COMMENT ON TABLE public.communication_threads IS 'Internal correspondence and collaboration thread';

-- Lesson discussions follow the effective curriculum pin and withdrawal
-- boundary. A retained historical adoption alone grants no current access.
CREATE FUNCTION becomuna_auth.class_discussion_lesson(p_class uuid,p_lesson uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT p_lesson IS NULL OR EXISTS(
 SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id
 JOIN class_curriculum_adoptions cca ON cca.class_id=c.id
 JOIN course_adoptions ca ON ca.id=cca.adoption_id AND ca.operation_id=d.operation_id
 JOIN course_versions cv ON cv.id=ca.course_version_id AND cv.state='published'
 JOIN course_units u ON u.course_version_id=cv.id JOIN lessons l ON l.unit_id=u.id
 WHERE c.id=p_class AND l.id=p_lesson
 AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
 AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
 AND NOT EXISTS(SELECT 1 FROM content_withdrawals w JOIN content_manifests m ON m.id=w.manifest_id
  WHERE m.course_version_id=cv.id AND w.effective_at<=now()))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_discussion_lesson(uuid,uuid) FROM PUBLIC,becomuna_app;

-- Validate typed context against its authoritative owning Class. The
-- reference registry remains shared; a caller cannot pair a group with
-- an unrelated Class or bind a lesson to an organization-wide thread.
CREATE FUNCTION becomuna_auth.validate_internal_thread_context()
RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE scoped_class uuid;
BEGIN
 IF NEW.thread_kind='legacy' THEN RETURN NEW; END IF;
 SELECT er.class_id INTO scoped_class FROM entity_refs er WHERE er.id=NEW.scope_id;
 IF NEW.thread_kind IN ('class_discussion','lesson_discussion','study_group') AND scoped_class IS NULL
 THEN RAISE EXCEPTION 'Class thread requires Class scope' USING ERRCODE='check_violation'; END IF;
 IF NEW.study_group_id IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM study_groups g WHERE g.id=NEW.study_group_id AND g.class_id=scoped_class)
 THEN RAISE EXCEPTION 'study group thread scope mismatch' USING ERRCODE='check_violation'; END IF;
 IF NEW.lesson_id IS NOT NULL AND NOT becomuna_auth.class_discussion_lesson(scoped_class,NEW.lesson_id)
 THEN RAISE EXCEPTION 'lesson thread scope mismatch' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.validate_internal_thread_context() FROM PUBLIC,becomuna_app;
CREATE TRIGGER communication_thread_context_guard
 BEFORE INSERT OR UPDATE OF thread_kind,scope_id,lesson_id,study_group_id
 ON public.communication_threads FOR EACH ROW
 EXECUTE FUNCTION becomuna_auth.validate_internal_thread_context();

ALTER TABLE public.communication_participants
 ADD COLUMN IF NOT EXISTS valid_from timestamptz NOT NULL DEFAULT now(),
 ADD COLUMN IF NOT EXISTS revoked_at timestamptz;

DO $constraints$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.communication_participants'::regclass AND conname='communication_participant_validity') THEN
  ALTER TABLE public.communication_participants ADD CONSTRAINT communication_participant_validity CHECK (revoked_at IS NULL OR revoked_at>=valid_from);
 END IF;
END
$constraints$;

ALTER TABLE public.communication_messages
 ADD COLUMN IF NOT EXISTS reply_to_id uuid,
 ADD COLUMN IF NOT EXISTS hidden_at timestamptz,
 ADD COLUMN IF NOT EXISTS hidden_by uuid REFERENCES public.persons(id),
 ADD COLUMN IF NOT EXISTS hidden_reason text;

DO $constraints$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.communication_messages'::regclass AND conname='communication_messages_thread_id_id_key') THEN
  ALTER TABLE public.communication_messages ADD CONSTRAINT communication_messages_thread_id_id_key UNIQUE(thread_id,id);
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.communication_messages'::regclass AND conname='communication_message_reply_scope') THEN
  ALTER TABLE public.communication_messages ADD CONSTRAINT communication_message_reply_scope FOREIGN KEY(thread_id,reply_to_id) REFERENCES public.communication_messages(thread_id,id);
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.communication_messages'::regclass AND conname='communication_message_not_self_reply') THEN
  ALTER TABLE public.communication_messages ADD CONSTRAINT communication_message_not_self_reply CHECK (reply_to_id IS NULL OR reply_to_id<>id);
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.communication_messages'::regclass AND conname='communication_message_moderation_complete') THEN
  ALTER TABLE public.communication_messages ADD CONSTRAINT communication_message_moderation_complete CHECK ((hidden_at IS NULL AND hidden_by IS NULL AND hidden_reason IS NULL) OR (hidden_at IS NOT NULL AND hidden_by IS NOT NULL AND nullif(btrim(hidden_reason),'') IS NOT NULL));
 END IF;
END
$constraints$;

CREATE TABLE IF NOT EXISTS public.communication_read_states (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 created_at timestamptz NOT NULL DEFAULT now(),
 message_id uuid NOT NULL REFERENCES public.communication_messages(id),
 person_id uuid NOT NULL REFERENCES public.persons(id),
 read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(message_id,person_id)
);
CREATE INDEX IF NOT EXISTS ix_communication_read_states_person_id ON public.communication_read_states(person_id);
CREATE INDEX IF NOT EXISTS ix_communication_messages_thread_time ON public.communication_messages(thread_id,sent_at,id);
COMMENT ON TABLE public.communication_read_states IS 'Independent per-person internal message read acknowledgment';
REVOKE ALL ON public.communication_read_states FROM PUBLIC,becomuna_app;

-- Read state is per message and actual person, independent of channel alerts.
-- Call only after the owning domain has authorized this exact message.
CREATE FUNCTION becomuna_auth.record_internal_message_read(p_message uuid,p_person uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
 INSERT INTO communication_read_states(message_id,person_id)
 VALUES(p_message,p_person) ON CONFLICT(message_id,person_id) DO NOTHING
$$;
REVOKE ALL ON FUNCTION becomuna_auth.record_internal_message_read(uuid,uuid) FROM PUBLIC,becomuna_app;


-- The source domain still owns access, including current consent, membership
-- and revocation. This helper is not exposed to the runtime role.
CREATE FUNCTION becomuna_auth.study_group_communication_thread(p_group uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE g study_groups%ROWTYPE; ref_id uuid; result_id uuid;
BEGIN
 SELECT * INTO g FROM study_groups WHERE id=p_group FOR UPDATE;
 IF g.id IS NULL THEN RAISE EXCEPTION 'study group unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT t.id INTO result_id FROM communication_threads t WHERE t.study_group_id=g.id;
 IF result_id IS NOT NULL THEN RETURN result_id; END IF;
 SELECT er.id INTO ref_id FROM entity_refs er WHERE er.class_id=g.class_id AND er.kind='class';
 IF ref_id IS NULL THEN
  INSERT INTO entity_refs(id,class_id,kind) VALUES(gen_random_uuid(),g.class_id,'class')
  ON CONFLICT (class_id) WHERE class_id IS NOT NULL DO NOTHING;
  SELECT er.id INTO ref_id FROM entity_refs er WHERE er.class_id=g.class_id AND er.kind='class';
 END IF;
 INSERT INTO communication_threads(id,scope_id,subject,thread_kind,state,study_group_id)
 VALUES(gen_random_uuid(),ref_id,g.title,'study_group',CASE WHEN g.state='closed' THEN 'closed' ELSE 'open' END,g.id)
 RETURNING id INTO result_id;
 RETURN result_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.study_group_communication_thread(uuid) FROM PUBLIC,becomuna_app;

-- A new group has a conversation immediately, even before the first post.
-- No participant snapshot is created; the group owns current membership.
CREATE FUNCTION becomuna_auth.create_study_group_communication_thread()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.study_group_communication_thread(NEW.id);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.create_study_group_communication_thread() FROM PUBLIC,becomuna_app;
CREATE TRIGGER study_group_communication_thread_create
 AFTER INSERT ON public.study_groups FOR EACH ROW
 EXECUTE FUNCTION becomuna_auth.create_study_group_communication_thread();

-- Membership remains dynamic in the Study Groups domain. A retained thread
-- follows its group's lifecycle and display name without a separate workflow.
CREATE FUNCTION becomuna_auth.sync_study_group_communication_thread()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 UPDATE communication_threads t SET subject=NEW.title,
 state=CASE WHEN NEW.state='closed' THEN 'closed' ELSE 'open' END
 WHERE t.thread_kind='study_group' AND t.study_group_id=NEW.id;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.sync_study_group_communication_thread() FROM PUBLIC,becomuna_app;
CREATE TRIGGER study_group_communication_thread_sync
 AFTER UPDATE OF title,state ON public.study_groups FOR EACH ROW
 WHEN (OLD.title IS DISTINCT FROM NEW.title OR OLD.state IS DISTINCT FROM NEW.state)
 EXECUTE FUNCTION becomuna_auth.sync_study_group_communication_thread();

-- Preserve stable post identities, timestamps, author and moderation history.
-- Existing legacy rows remain read-only evidence until all consumers migrate.
-- Idempotent and owner-only: the migration runs it once; acceptance reruns it
-- after seeding legacy history so the upgrade path stays exercised.
CREATE FUNCTION becomuna_auth.backfill_study_group_messages()
RETURNS integer LANGUAGE plpgsql SET search_path=public,pg_temp AS $backfill$
DECLARE g record; thread_id uuid; copied integer:=0; batch integer;
BEGIN
 FOR g IN SELECT id AS group_id FROM study_groups ORDER BY id LOOP
  thread_id:=becomuna_auth.study_group_communication_thread(g.group_id);
  INSERT INTO communication_messages(id,created_at,thread_id,sender_id,body,sent_at,hidden_at,hidden_by,hidden_reason)
  SELECT p.id,p.created_at,thread_id,p.author_id,p.body,p.created_at,p.hidden_at,p.hidden_by,p.hidden_reason
  FROM study_group_posts p WHERE p.group_id=g.group_id
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS batch=ROW_COUNT;
  copied:=copied+batch;
 END LOOP;
 RETURN copied;
END
$backfill$;
REVOKE ALL ON FUNCTION becomuna_auth.backfill_study_group_messages() FROM PUBLIC,becomuna_app;
SELECT becomuna_auth.backfill_study_group_messages();

-- Preserve the existing Study Groups API contract while switching the source
-- of truth. There is no dual-write or second messaging engine.
CREATE OR REPLACE FUNCTION becomuna_auth.list_study_group_posts(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(post_id uuid,author_name text,is_own boolean,body text,created_at timestamptz,hidden boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE staff boolean;
BEGIN
 staff:=becomuna_auth.study_group_access(p_session,p_digest,p_class,p_group,false,false);
 RETURN QUERY SELECT m.id,coalesce(profile.display_name,'Group participant'),m.sender_id=becomuna_auth.actor(),
  m.body,m.sent_at,m.hidden_at IS NOT NULL
 FROM communication_messages m JOIN communication_threads t ON t.id=m.thread_id AND t.thread_kind='study_group'
 JOIN study_groups g ON g.id=t.study_group_id AND g.class_id=p_class
 JOIN classes c ON c.id=g.class_id JOIN deployments d ON d.id=c.deployment_id
 LEFT JOIN person_operation_profiles profile ON profile.person_id=m.sender_id AND profile.operation_id=d.operation_id
 WHERE g.id=p_group AND (staff OR m.hidden_at IS NULL)
  AND (p_after IS NULL OR m.id>p_after)
 ORDER BY m.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.create_study_group_post(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_post uuid,p_event uuid,p_body text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 thread_id uuid; existing communication_messages%ROWTYPE; prior domain_events%ROWTYPE; clean_body text:=btrim(p_body);
BEGIN
 PERFORM 1 FROM study_groups WHERE id=p_group AND class_id=p_class FOR UPDATE;
 PERFORM becomuna_auth.study_group_access(p_session,p_digest,p_class,p_group,false,true);
 IF p_post IS NULL OR p_event IS NULL OR clean_body IS NULL OR char_length(clean_body) NOT BETWEEN 1 AND 4000
 THEN RAISE EXCEPTION 'invalid study group post' USING ERRCODE='check_violation'; END IF;
 thread_id:=becomuna_auth.study_group_communication_thread(p_group);
 SELECT * INTO existing FROM communication_messages m WHERE m.id=p_post;
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL OR existing.id IS NOT NULL THEN
  IF existing.thread_id=thread_id AND existing.sender_id=actor_id AND existing.body=clean_body
   AND prior.aggregate_type='study_group_post' AND prior.aggregate_id=p_post AND prior.event_kind='study_group_post_created'
   AND prior.payload=jsonb_build_object('actorId',actor_id,'classId',p_class,'groupId',p_group)
  THEN RETURN p_post; END IF;
  RAISE EXCEPTION 'post replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO communication_messages(id,thread_id,sender_id,body,sent_at)
 VALUES(p_post,thread_id,actor_id,clean_body,clock_timestamp());
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'study_group_post_created','study_group_post',p_post,clock_timestamp(),
 jsonb_build_object('actorId',actor_id,'classId',p_class,'groupId',p_group));
 RETURN p_post;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.hide_study_group_post(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_post uuid,p_event uuid,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 existing communication_messages%ROWTYPE; prior domain_events%ROWTYPE; payload jsonb;
BEGIN
 PERFORM 1 FROM study_groups WHERE id=p_group AND class_id=p_class FOR UPDATE;
 PERFORM becomuna_auth.study_group_access(p_session,p_digest,p_class,p_group,true,false);
 SELECT m.* INTO existing FROM communication_messages m
 JOIN communication_threads t ON t.id=m.thread_id AND t.study_group_id=p_group AND t.thread_kind='study_group'
 WHERE m.id=p_post FOR UPDATE OF m;
 IF existing.id IS NULL THEN RAISE EXCEPTION 'post unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_event IS NULL OR btrim(coalesce(p_reason,''))='' OR char_length(p_reason)>1000
 THEN RAISE EXCEPTION 'moderation reason required' USING ERRCODE='check_violation'; END IF;
 payload:=jsonb_build_object('actorId',actor_id,'classId',p_class,'groupId',p_group,'reason',btrim(p_reason));
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='study_group_post' AND prior.aggregate_id=p_post
   AND prior.event_kind='study_group_post_hidden' AND prior.payload=payload THEN RETURN p_post; END IF;
  RAISE EXCEPTION 'moderation replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF existing.hidden_at IS NOT NULL THEN RAISE EXCEPTION 'post already hidden' USING ERRCODE='check_violation'; END IF;
 UPDATE communication_messages SET hidden_at=clock_timestamp(),hidden_by=actor_id,hidden_reason=btrim(p_reason) WHERE id=p_post;
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'study_group_post_hidden','study_group_post',p_post,clock_timestamp(),payload);
 RETURN p_post;
END $$;
