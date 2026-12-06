-- Canonical internal communications: one messaging engine for private
-- correspondence, class and lesson discussions, Study Group threads,
-- session chat and the internal inbox.
-- Promoted from candidate SQL; apply only through the numbered migration runner.

-- Source: candidates/internal-communications-foundation.sql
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

-- Source: candidates/contextual-messaging.sql
-- Candidate: relationship-authorized private Class correspondence.
-- Reuses the canonical communication tables. Not allocated or deployed.
-- Existing unmanaged threads are not implicitly promoted to this protocol.

-- Use the current native Class, deployment, effective enrollment, and scoped
-- staff authority. Contacts are not a directory. A guardian conversation
-- is pinned to the exact purpose-bound authority, not merely a person pair.
CREATE FUNCTION becomuna_auth.class_message_active(p_class uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id
  JOIN operations o ON o.id=d.operation_id WHERE c.id=p_class AND c.state='active'
  AND d.state='active' AND o.status='active'
  AND (c.starts_at IS NULL OR c.starts_at<=now()) AND (c.ends_at IS NULL OR c.ends_at>now())
  AND (d.starts_at IS NULL OR d.starts_at<=now()) AND (d.ends_at IS NULL OR d.ends_at>now()))
$$;

CREATE FUNCTION becomuna_auth.class_message_learner(p_class uuid,p_person uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM class_enrollments ce JOIN enrollments e ON e.id=ce.enrollment_id
  JOIN persons p ON p.id=ce.person_id AND p.status='active'
  WHERE ce.class_id=p_class AND ce.person_id=p_person AND ce.state='active'
  AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
  AND e.state='active' AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now()))
$$;

CREATE FUNCTION becomuna_auth.class_message_staff(p_class uuid,p_person uuid,p_kind text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id
  JOIN role_assignments ra ON ra.person_id=p_person
  JOIN roles r ON r.id=ra.role_id JOIN role_permissions rp ON rp.role_id=r.id
  JOIN permissions perm ON perm.id=rp.permission_id
  JOIN persons p ON p.id=ra.person_id AND p.status='active'
  JOIN entity_refs er ON er.id=ra.scope_id
  WHERE c.id=p_class AND ra.revoked_at IS NULL AND ra.valid_from<=now()
  AND (ra.valid_to IS NULL OR ra.valid_to>now())
  AND (becomuna_auth.scope_matches(ra.scope_id,d.operation_id,d.id,c.id)
   OR (er.kind='site' AND EXISTS(SELECT 1 FROM deployment_sites ds
     JOIN operation_sites os ON os.site_id=ds.site_id AND os.operation_id=d.operation_id
     JOIN sites si ON si.id=ds.site_id AND si.status='active'
     WHERE ds.deployment_id=d.id AND ds.site_id=er.site_id
     AND os.valid_from<=now() AND (os.valid_to IS NULL OR os.valid_to>now()))
    -- With multiple sites, an operation-wide Class is not a site-local roster.
    AND (SELECT count(*) FROM deployment_sites ds WHERE ds.deployment_id=d.id)=1))
  AND ((p_kind='teacher' AND perm.code IN ('manage_delivery','read_learner')
   AND EXISTS(SELECT 1 FROM class_staff_assignments s WHERE s.class_id=c.id AND s.person_id=p_person
    AND s.role IN ('teacher','instructor') AND s.valid_from<=now()
    AND (s.valid_to IS NULL OR s.valid_to>now())))
   OR (p_kind='registrar' AND r.code='registrar' AND perm.code='write_enrollment')))
$$;

CREATE FUNCTION becomuna_auth.class_message_guardian_link(p_class uuid,p_authority uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM guardian_authorities ga
  JOIN persons guardian ON guardian.id=ga.guardian_id AND guardian.status='active'
  WHERE ga.id=p_authority AND ga.revoked_at IS NULL AND ga.valid_from<=now()
  AND (ga.valid_to IS NULL OR ga.valid_to>now())
  AND (ga.scope->'instruction'='true'::jsonb OR ga.scope->'learning'='true'::jsonb
   OR ga.scope->'enrollment'='true'::jsonb OR ga.scope->'custody'='true'::jsonb)
  AND becomuna_auth.class_message_learner(p_class,ga.dependent_id))
$$;

CREATE FUNCTION becomuna_auth.class_message_relationship(
 p_class uuid,p_first uuid,p_second uuid,p_guardian_authority uuid DEFAULT NULL
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT p_first IS NOT NULL AND p_second IS NOT NULL AND p_first<>p_second
 AND becomuna_auth.class_message_active(p_class)
 AND CASE WHEN p_guardian_authority IS NULL THEN
  ((becomuna_auth.class_message_learner(p_class,p_first)
    AND (becomuna_auth.class_message_staff(p_class,p_second,'teacher')
     OR becomuna_auth.class_message_staff(p_class,p_second,'registrar')))
   OR (becomuna_auth.class_message_learner(p_class,p_second)
    AND (becomuna_auth.class_message_staff(p_class,p_first,'teacher')
     OR becomuna_auth.class_message_staff(p_class,p_first,'registrar')))
   OR (becomuna_auth.class_message_staff(p_class,p_first,'registrar')
    AND becomuna_auth.class_message_staff(p_class,p_second,'teacher'))
   OR (becomuna_auth.class_message_staff(p_class,p_second,'registrar')
    AND becomuna_auth.class_message_staff(p_class,p_first,'teacher')))
 ELSE EXISTS(SELECT 1 FROM guardian_authorities ga
  CROSS JOIN LATERAL (SELECT CASE WHEN ga.guardian_id=p_first THEN p_second ELSE p_first END AS peer) other
  WHERE ga.id=p_guardian_authority AND ga.guardian_id IN (p_first,p_second)
  AND becomuna_auth.class_message_guardian_link(p_class,ga.id)
  AND ((other.peer=ga.dependent_id AND (ga.scope->'custody'='true'::jsonb
     OR ga.scope->'instruction'='true'::jsonb OR ga.scope->'learning'='true'::jsonb
     OR ga.scope->'enrollment'='true'::jsonb))
   OR ((ga.scope->'instruction'='true'::jsonb OR ga.scope->'learning'='true'::jsonb)
     AND becomuna_auth.class_message_staff(p_class,other.peer,'teacher'))
   OR (ga.scope->'enrollment'='true'::jsonb
     AND becomuna_auth.class_message_staff(p_class,other.peer,'registrar'))))
 END
$$;
REVOKE ALL ON FUNCTION
 becomuna_auth.class_message_active(uuid),
 becomuna_auth.class_message_learner(uuid,uuid),
 becomuna_auth.class_message_staff(uuid,uuid,text),
 becomuna_auth.class_message_guardian_link(uuid,uuid),
 becomuna_auth.class_message_relationship(uuid,uuid,uuid,uuid)
 FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.class_message_actor(p_session uuid,p_digest text,p_class uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest); op uuid;
BEGIN
 IF NOT becomuna_auth.class_message_active(p_class)
 THEN RAISE EXCEPTION 'class correspondence unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF nullif(current_setting('becomuna.workspace_organization_id',true),'') IS NULL
 THEN RAISE EXCEPTION 'communication workspace required' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT d.operation_id INTO op FROM classes c JOIN deployments d ON d.id=c.deployment_id WHERE c.id=p_class;
 PERFORM becomuna_auth.require_workspace_operation(op);
 IF NOT (becomuna_auth.class_message_staff(p_class,actor_id,'teacher')
  OR becomuna_auth.class_message_staff(p_class,actor_id,'registrar')
  OR becomuna_auth.class_message_learner(p_class,actor_id)
  OR EXISTS(SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=actor_id
    AND becomuna_auth.class_message_guardian_link(p_class,ga.id)))
 THEN RAISE EXCEPTION 'class correspondence unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN actor_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.class_message_actor(uuid,text,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.class_message_contacts(
 p_session uuid,p_digest text,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(person_id uuid,display_name text,direct_allowed boolean,guardian_contexts jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_message_actor(p_session,p_digest,p_class);
BEGIN
 RETURN QUERY SELECT p.id,coalesce(prof.display_name,p.given_name||' '||p.family_name),
  direct.allowed,links.contexts
 FROM persons p JOIN classes c ON c.id=p_class JOIN deployments d ON d.id=c.deployment_id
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
END $$;

-- Restrict access to an explicitly created private thread with exactly two
-- participants. Membership alone never survives loss of the Class relationship.
CREATE FUNCTION becomuna_auth.class_message_peer(
 p_session uuid,p_digest text,p_class uuid,p_thread uuid
) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_message_actor(p_session,p_digest,p_class);
 peer_id uuid; authority_id uuid;
BEGIN
 SELECT cp.person_id,t.guardian_authority_id INTO peer_id,authority_id
 FROM communication_threads t JOIN entity_refs er ON er.id=t.scope_id AND er.class_id=p_class
 JOIN communication_participants cp ON cp.thread_id=t.id AND cp.person_id<>actor_id AND cp.revoked_at IS NULL AND cp.valid_from<=now()
 WHERE t.id=p_thread AND t.thread_kind='private' AND t.state='open'
 AND EXISTS(SELECT 1 FROM communication_participants own WHERE own.thread_id=t.id AND own.person_id=actor_id AND own.revoked_at IS NULL AND own.valid_from<=now())
 AND (SELECT count(*) FROM communication_participants member WHERE member.thread_id=t.id)=2
 AND EXISTS(SELECT 1 FROM domain_events de WHERE de.aggregate_type='communication_thread'
  AND de.aggregate_id=t.id AND de.event_kind='private_class_thread_created');
 IF peer_id IS NULL OR NOT becomuna_auth.class_message_relationship(p_class,actor_id,peer_id,authority_id)
 THEN RAISE EXCEPTION 'private correspondence unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN peer_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.class_message_peer(uuid,text,uuid,uuid) FROM PUBLIC,becomuna_app;

-- In-app notifications are independent of explicit message read receipts.
-- Never copy message body, subject, sender name or sensitive context into the feed.
CREATE FUNCTION becomuna_auth.record_private_message_notification(
 p_recipient uuid,p_class uuid,p_thread uuid,p_message uuid
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 INSERT INTO notifications(id,person_id,kind,payload,state)
 VALUES(p_message,p_recipient,'message',jsonb_build_object(
  'source','private_class_message','classId',p_class,'threadId',p_thread,'messageId',p_message),'unread');
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.record_private_message_notification(uuid,uuid,uuid,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.start_private_class_thread(
 p_session uuid,p_digest text,p_class uuid,p_recipient uuid,p_thread uuid,p_message uuid,
 p_actor_member uuid,p_peer_member uuid,p_event uuid,p_subject text,p_body text,
 p_guardian_authority uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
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
 INSERT INTO communication_threads(id,scope_id,subject,thread_kind,created_by,guardian_authority_id)
 VALUES(p_thread,ref_id,btrim(p_subject),'private',actor_id,p_guardian_authority);
 INSERT INTO communication_participants(id,thread_id,person_id)
 VALUES(p_actor_member,p_thread,actor_id),(p_peer_member,p_thread,p_recipient);
 INSERT INTO communication_messages(id,thread_id,sender_id,body,sent_at)
 VALUES(p_message,p_thread,actor_id,btrim(p_body),clock_timestamp());
 PERFORM becomuna_auth.record_private_message_notification(p_recipient,p_class,p_thread,p_message);
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'private_class_thread_created','communication_thread',p_thread,clock_timestamp(),payload);
 RETURN p_thread;
END $$;

CREATE FUNCTION becomuna_auth.reply_private_class_thread(
 p_session uuid,p_digest text,p_class uuid,p_thread uuid,p_message uuid,p_event uuid,p_body text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_message_actor(p_session,p_digest,p_class);
 prior domain_events%ROWTYPE; payload jsonb; peer_id uuid;
BEGIN
 PERFORM 1 FROM communication_threads WHERE id=p_thread FOR UPDATE;
 peer_id:=becomuna_auth.class_message_peer(p_session,p_digest,p_class,p_thread);
 IF p_message IS NULL OR p_event IS NULL OR p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 4000
 THEN RAISE EXCEPTION 'invalid message' USING ERRCODE='check_violation'; END IF;
 payload:=jsonb_build_object('classId',p_class,'actorId',actor_id,'threadId',p_thread);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='communication_message' AND prior.aggregate_id=p_message
   AND prior.event_kind='private_class_message_sent' AND prior.payload=payload
   AND EXISTS(SELECT 1 FROM communication_messages m WHERE m.id=p_message AND m.thread_id=p_thread
    AND m.sender_id=actor_id AND m.body=btrim(p_body)) THEN RETURN p_message; END IF;
  RAISE EXCEPTION 'message replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO communication_messages(id,thread_id,sender_id,body,sent_at)
 VALUES(p_message,p_thread,actor_id,btrim(p_body),clock_timestamp());
 PERFORM becomuna_auth.record_private_message_notification(peer_id,p_class,p_thread,p_message);
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'private_class_message_sent','communication_message',p_message,clock_timestamp(),payload);
 RETURN p_message;
END $$;

CREATE FUNCTION becomuna_auth.list_private_class_threads(
 p_session uuid,p_digest text,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(thread_id uuid,subject text,peer_id uuid,last_message_at timestamptz,unread_count integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_message_actor(p_session,p_digest,p_class);
BEGIN
 RETURN QUERY SELECT t.id,t.subject,cp.person_id,
  (SELECT max(m.sent_at) FROM communication_messages m WHERE m.thread_id=t.id),
  (SELECT count(*)::integer FROM communication_messages m
   WHERE m.thread_id=t.id AND m.sender_id<>actor_id AND m.hidden_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM communication_read_states rs WHERE rs.message_id=m.id AND rs.person_id=actor_id))
 FROM communication_threads t JOIN entity_refs er ON er.id=t.scope_id AND er.class_id=p_class
 JOIN communication_participants cp ON cp.thread_id=t.id AND cp.person_id<>actor_id AND cp.revoked_at IS NULL AND cp.valid_from<=now()
 WHERE t.thread_kind='private' AND t.state='open' AND EXISTS(SELECT 1 FROM communication_participants own WHERE own.thread_id=t.id AND own.person_id=actor_id AND own.revoked_at IS NULL AND own.valid_from<=now())
 AND (SELECT count(*) FROM communication_participants member WHERE member.thread_id=t.id)=2
 AND EXISTS(SELECT 1 FROM domain_events de WHERE de.aggregate_type='communication_thread'
  AND de.aggregate_id=t.id AND de.event_kind='private_class_thread_created')
 AND becomuna_auth.class_message_relationship(p_class,actor_id,cp.person_id,t.guardian_authority_id)
 AND (p_after IS NULL OR t.id>p_after)
 ORDER BY t.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

CREATE FUNCTION becomuna_auth.list_private_class_messages(
 p_session uuid,p_digest text,p_class uuid,p_thread uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(message_id uuid,sender_id uuid,is_own boolean,body text,sent_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.class_message_peer(p_session,p_digest,p_class,p_thread);
 RETURN QUERY SELECT m.id,m.sender_id,m.sender_id=becomuna_auth.actor(),m.body,m.sent_at
 FROM communication_messages m WHERE m.thread_id=p_thread AND (p_after IS NULL OR m.id>p_after)
 ORDER BY m.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

REVOKE ALL ON FUNCTION
 becomuna_auth.class_message_contacts(uuid,text,uuid,integer,uuid),
 becomuna_auth.start_private_class_thread(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,uuid),
 becomuna_auth.reply_private_class_thread(uuid,text,uuid,uuid,uuid,uuid,text),
 becomuna_auth.list_private_class_threads(uuid,text,uuid,integer,uuid),
 becomuna_auth.list_private_class_messages(uuid,text,uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
 becomuna_auth.class_message_contacts(uuid,text,uuid,integer,uuid),
 becomuna_auth.start_private_class_thread(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,uuid),
 becomuna_auth.reply_private_class_thread(uuid,text,uuid,uuid,uuid,uuid,text),
 becomuna_auth.list_private_class_threads(uuid,text,uuid,integer,uuid),
 becomuna_auth.list_private_class_messages(uuid,text,uuid,uuid,integer,uuid) TO becomuna_app;

-- Acknowledge only messages returned to this recipient, not unseen future replies.
CREATE FUNCTION becomuna_auth.mark_private_class_message_read(
 p_session uuid,p_digest text,p_class uuid,p_thread uuid,p_message uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_message_actor(p_session,p_digest,p_class);
BEGIN
 PERFORM becomuna_auth.class_message_peer(p_session,p_digest,p_class,p_thread);
 IF NOT EXISTS(SELECT 1 FROM communication_messages m WHERE m.id=p_message
  AND m.thread_id=p_thread AND m.sender_id<>actor_id)
 THEN RAISE EXCEPTION 'message unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.record_internal_message_read(p_message,actor_id);
 RETURN p_message;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.mark_private_class_message_read(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.mark_private_class_message_read(uuid,text,uuid,uuid,uuid) TO becomuna_app;

-- Source: candidates/class-discussions.sql
-- Candidate: Class-wide and lesson discussions use the shared communication
-- records; only explicitly marked discussion threads have dynamic Class access.
-- Private correspondence never becomes a Class-wide discussion.

CREATE FUNCTION becomuna_auth.class_discussion_teacher(p_class uuid,p_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id
 JOIN class_staff_assignments s ON s.class_id=c.id
 WHERE c.id=p_class AND s.person_id=p_actor AND s.role IN ('teacher','instructor')
 AND s.valid_from<=now() AND (s.valid_to IS NULL OR s.valid_to>now())
 AND coalesce(becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'manage_delivery'),false))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_discussion_teacher(uuid,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.class_discussion_actor(p_session uuid,p_digest text,p_class uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_message_actor(p_session,p_digest,p_class);
BEGIN
 IF NOT becomuna_auth.class_discussion_teacher(p_class,actor_id) AND NOT EXISTS(
  SELECT 1 FROM class_enrollments ce JOIN enrollments e ON e.id=ce.enrollment_id
  WHERE ce.class_id=p_class AND ce.person_id=actor_id AND ce.state='active'
   AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
   AND e.state='active' AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
 ) THEN RAISE EXCEPTION 'class discussion unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF NOT EXISTS(SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id WHERE c.id=p_class
  AND c.state='active' AND d.state='active'
  AND (c.starts_at IS NULL OR c.starts_at<=now()) AND (c.ends_at IS NULL OR c.ends_at>now())
  AND (d.starts_at IS NULL OR d.starts_at<=now()) AND (d.ends_at IS NULL OR d.ends_at>now()))
 THEN RAISE EXCEPTION 'class discussion unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN actor_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.class_discussion_actor(uuid,text,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.class_discussion_context(
 p_session uuid,p_digest text,p_class uuid,p_thread uuid
) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_discussion_actor(p_session,p_digest,p_class);
BEGIN
 IF NOT EXISTS(SELECT 1 FROM communication_threads t
 JOIN entity_refs er ON er.id=t.scope_id AND er.class_id=p_class
 JOIN domain_events de ON de.aggregate_id=t.id AND de.aggregate_type='communication_thread'
 AND de.event_kind='class_discussion_created'
 WHERE t.id=p_thread AND t.thread_kind IN ('class_discussion','lesson_discussion') AND t.state<>'closed'
 AND becomuna_auth.class_discussion_lesson(p_class,t.lesson_id))
 THEN RAISE EXCEPTION 'class discussion unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN becomuna_auth.class_discussion_teacher(p_class,actor_id);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.class_discussion_context(uuid,text,uuid,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.class_discussion_locked(p_thread uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT coalesce((SELECT t.state='locked' FROM communication_threads t WHERE t.id=p_thread),false)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_discussion_locked(uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.create_class_discussion(
 p_session uuid,p_digest text,p_class uuid,p_lesson uuid,p_thread uuid,p_prompt uuid,p_event uuid,
 p_subject text,p_body text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_discussion_actor(p_session,p_digest,p_class);
 ref_id uuid; prior domain_events%ROWTYPE; payload jsonb;
BEGIN
 PERFORM 1 FROM classes WHERE id=p_class FOR UPDATE;
 IF NOT becomuna_auth.class_discussion_teacher(p_class,actor_id)
 OR NOT becomuna_auth.class_discussion_lesson(p_class,p_lesson)
 THEN RAISE EXCEPTION 'discussion authoring unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_thread IS NULL OR p_prompt IS NULL OR p_event IS NULL OR p_subject IS NULL OR p_body IS NULL
 OR char_length(btrim(p_subject)) NOT BETWEEN 3 AND 160 OR char_length(btrim(p_body)) NOT BETWEEN 3 AND 5000
 THEN RAISE EXCEPTION 'invalid discussion prompt' USING ERRCODE='check_violation'; END IF;
 payload:=jsonb_build_object('classId',p_class,'actorId',actor_id,'lessonId',p_lesson,'promptId',p_prompt);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='communication_thread' AND prior.aggregate_id=p_thread
   AND prior.event_kind='class_discussion_created' AND prior.payload=payload
   AND EXISTS(SELECT 1 FROM communication_threads t JOIN communication_messages m ON m.thread_id=t.id
   WHERE t.id=p_thread AND t.subject=btrim(p_subject) AND m.id=p_prompt AND m.sender_id=actor_id AND m.body=btrim(p_body))
  THEN RETURN p_thread; END IF;
  RAISE EXCEPTION 'discussion replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 SELECT er.id INTO ref_id FROM entity_refs er WHERE er.kind='class' AND er.class_id=p_class;
 IF ref_id IS NULL THEN
  INSERT INTO entity_refs(id,class_id,kind) VALUES(gen_random_uuid(),p_class,'class') RETURNING id INTO ref_id;
 END IF;
 INSERT INTO communication_threads(id,scope_id,subject,thread_kind,created_by,lesson_id)
 VALUES(p_thread,ref_id,btrim(p_subject),CASE WHEN p_lesson IS NULL THEN 'class_discussion' ELSE 'lesson_discussion' END,actor_id,p_lesson);
 INSERT INTO communication_messages(id,thread_id,sender_id,body,sent_at) VALUES(p_prompt,p_thread,actor_id,btrim(p_body),clock_timestamp());
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'class_discussion_created','communication_thread',p_thread,clock_timestamp(),payload);
 RETURN p_thread;
END $$;

CREATE FUNCTION becomuna_auth.post_class_discussion(
 p_session uuid,p_digest text,p_class uuid,p_thread uuid,p_message uuid,p_event uuid,p_body text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_discussion_actor(p_session,p_digest,p_class);
 prior domain_events%ROWTYPE; payload jsonb;
BEGIN
 PERFORM 1 FROM communication_threads WHERE id=p_thread FOR UPDATE;
 PERFORM becomuna_auth.class_discussion_context(p_session,p_digest,p_class,p_thread);
 IF p_message IS NULL OR p_event IS NULL OR p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 4000
 THEN RAISE EXCEPTION 'invalid discussion reply' USING ERRCODE='check_violation'; END IF;
 payload:=jsonb_build_object('classId',p_class,'actorId',actor_id,'threadId',p_thread);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='communication_message' AND prior.aggregate_id=p_message
   AND prior.event_kind='class_discussion_message_sent' AND prior.payload=payload
   AND EXISTS(SELECT 1 FROM communication_messages m WHERE m.id=p_message AND m.thread_id=p_thread
   AND m.sender_id=actor_id AND m.body=btrim(p_body)) THEN RETURN p_message; END IF;
  RAISE EXCEPTION 'discussion reply replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF becomuna_auth.class_discussion_locked(p_thread)
 THEN RAISE EXCEPTION 'discussion locked' USING ERRCODE='check_violation'; END IF;
 INSERT INTO communication_messages(id,thread_id,sender_id,body,sent_at)
 VALUES(p_message,p_thread,actor_id,btrim(p_body),clock_timestamp());
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'class_discussion_message_sent','communication_message',p_message,clock_timestamp(),payload);
 RETURN p_message;
END $$;

CREATE FUNCTION becomuna_auth.set_class_discussion_lock(
 p_session uuid,p_digest text,p_class uuid,p_thread uuid,p_event uuid,p_expected_head uuid,p_locked boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_discussion_actor(p_session,p_digest,p_class);
 prior domain_events%ROWTYPE; payload jsonb; head uuid;
BEGIN
 PERFORM 1 FROM communication_threads WHERE id=p_thread FOR UPDATE;
 IF NOT becomuna_auth.class_discussion_context(p_session,p_digest,p_class,p_thread)
 THEN RAISE EXCEPTION 'discussion moderation unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_event IS NULL OR p_expected_head IS NULL OR p_locked IS NULL
 THEN RAISE EXCEPTION 'invalid lock command' USING ERRCODE='check_violation'; END IF;
 payload:=jsonb_build_object('classId',p_class,'actorId',actor_id,'expectedHead',p_expected_head,'locked',p_locked);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='communication_thread' AND prior.aggregate_id=p_thread
   AND prior.event_kind='class_discussion_lock_changed' AND prior.payload=payload THEN RETURN p_thread; END IF;
  RAISE EXCEPTION 'lock replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 SELECT de.id INTO head FROM domain_events de WHERE de.aggregate_type='communication_thread'
 AND de.aggregate_id=p_thread AND de.event_kind IN ('class_discussion_created','class_discussion_lock_changed')
 ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1;
 IF head IS DISTINCT FROM p_expected_head THEN RAISE EXCEPTION 'discussion revision conflict' USING ERRCODE='serialization_failure'; END IF;
 UPDATE communication_threads SET state=CASE WHEN p_locked THEN 'locked' ELSE 'open' END WHERE id=p_thread;
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'class_discussion_lock_changed','communication_thread',p_thread,clock_timestamp(),payload);
 RETURN p_thread;
END $$;

CREATE FUNCTION becomuna_auth.hide_class_discussion_message(
 p_session uuid,p_digest text,p_class uuid,p_thread uuid,p_message uuid,p_event uuid,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_discussion_actor(p_session,p_digest,p_class);
 prior domain_events%ROWTYPE; payload jsonb;
BEGIN
 PERFORM 1 FROM communication_threads WHERE id=p_thread FOR UPDATE;
 IF NOT becomuna_auth.class_discussion_context(p_session,p_digest,p_class,p_thread)
 THEN RAISE EXCEPTION 'discussion moderation unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF NOT EXISTS(SELECT 1 FROM communication_messages m WHERE m.id=p_message AND m.thread_id=p_thread)
 THEN RAISE EXCEPTION 'discussion message unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_event IS NULL OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 1000
 THEN RAISE EXCEPTION 'moderation reason required' USING ERRCODE='check_violation'; END IF;
 payload:=jsonb_build_object('classId',p_class,'actorId',actor_id,'threadId',p_thread,'reason',btrim(p_reason));
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='communication_message' AND prior.aggregate_id=p_message
   AND prior.event_kind='class_discussion_message_hidden' AND prior.payload=payload THEN RETURN p_message; END IF;
  RAISE EXCEPTION 'moderation replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(SELECT 1 FROM domain_events de WHERE de.aggregate_type='communication_message'
 AND de.aggregate_id=p_message AND de.event_kind='class_discussion_message_hidden')
 THEN RAISE EXCEPTION 'message already hidden' USING ERRCODE='check_violation'; END IF;
 UPDATE communication_messages SET hidden_at=clock_timestamp(),hidden_by=actor_id,hidden_reason=btrim(p_reason) WHERE id=p_message;
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'class_discussion_message_hidden','communication_message',p_message,clock_timestamp(),payload);
 RETURN p_message;
END $$;

CREATE FUNCTION becomuna_auth.list_class_discussions(
 p_session uuid,p_digest text,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(thread_id uuid,subject text,lesson_id uuid,locked boolean,head_event_id uuid,can_manage boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.class_discussion_actor(p_session,p_digest,p_class);
BEGIN
 RETURN QUERY SELECT t.id,t.subject,t.lesson_id,becomuna_auth.class_discussion_locked(t.id),
 (SELECT ev.id FROM domain_events ev WHERE ev.aggregate_type='communication_thread' AND ev.aggregate_id=t.id
 AND ev.event_kind IN ('class_discussion_created','class_discussion_lock_changed')
 ORDER BY ev.occurred_at DESC,ev.id DESC LIMIT 1),becomuna_auth.class_discussion_teacher(p_class,actor_id)
 FROM communication_threads t JOIN entity_refs er ON er.id=t.scope_id AND er.class_id=p_class
 JOIN domain_events de ON de.aggregate_type='communication_thread' AND de.aggregate_id=t.id AND de.event_kind='class_discussion_created'
 WHERE t.thread_kind IN ('class_discussion','lesson_discussion') AND t.state<>'closed' AND becomuna_auth.class_discussion_lesson(p_class,t.lesson_id)
 AND (p_after IS NULL OR t.id>p_after)
 ORDER BY t.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

CREATE FUNCTION becomuna_auth.list_class_discussion_messages(
 p_session uuid,p_digest text,p_class uuid,p_thread uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(message_id uuid,sender_name text,is_own boolean,body text,sent_at timestamptz,hidden boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE staff boolean:=becomuna_auth.class_discussion_context(p_session,p_digest,p_class,p_thread);
BEGIN
 RETURN QUERY SELECT m.id,coalesce(prof.display_name,p.given_name||' '||p.family_name),
 m.sender_id=becomuna_auth.actor(),m.body,m.sent_at,m.hidden_at IS NOT NULL
 FROM communication_messages m JOIN persons p ON p.id=m.sender_id
 JOIN classes c ON c.id=p_class JOIN deployments d ON d.id=c.deployment_id
 LEFT JOIN person_operation_profiles prof ON prof.person_id=m.sender_id AND prof.operation_id=d.operation_id
 WHERE m.thread_id=p_thread AND (staff OR m.hidden_at IS NULL) AND (p_after IS NULL OR m.id>p_after)
 ORDER BY m.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

REVOKE ALL ON FUNCTION
 becomuna_auth.create_class_discussion(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text),
 becomuna_auth.post_class_discussion(uuid,text,uuid,uuid,uuid,uuid,text),
 becomuna_auth.set_class_discussion_lock(uuid,text,uuid,uuid,uuid,uuid,boolean),
 becomuna_auth.hide_class_discussion_message(uuid,text,uuid,uuid,uuid,uuid,text),
 becomuna_auth.list_class_discussions(uuid,text,uuid,integer,uuid),
 becomuna_auth.list_class_discussion_messages(uuid,text,uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
 becomuna_auth.create_class_discussion(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text),
 becomuna_auth.post_class_discussion(uuid,text,uuid,uuid,uuid,uuid,text),
 becomuna_auth.set_class_discussion_lock(uuid,text,uuid,uuid,uuid,uuid,boolean),
 becomuna_auth.hide_class_discussion_message(uuid,text,uuid,uuid,uuid,uuid,text),
 becomuna_auth.list_class_discussions(uuid,text,uuid,integer,uuid),
 becomuna_auth.list_class_discussion_messages(uuid,text,uuid,uuid,integer,uuid) TO becomuna_app;

-- Source: candidates/session-chat.sql
-- Live classroom chat is an internal conversation, not a second messaging system.
-- A delivery run owns its audience and lifecycle. Chat does not establish
-- attendance, room presence, device authorization or verified learning time.
ALTER TABLE public.communication_threads
 ADD COLUMN IF NOT EXISTS session_run_id uuid REFERENCES public.session_delivery_runs(id);

DO $constraints$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.communication_threads'::regclass AND conname='communication_threads_session_run_id_key') THEN
  ALTER TABLE public.communication_threads ADD CONSTRAINT communication_threads_session_run_id_key UNIQUE(session_run_id);
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.communication_threads'::regclass AND conname='communication_thread_session_context') THEN
  ALTER TABLE public.communication_threads ADD CONSTRAINT communication_thread_session_context CHECK ((thread_kind='session_chat')=(session_run_id IS NOT NULL));
 END IF;
END
$constraints$;

CREATE FUNCTION becomuna_auth.validate_session_chat_scope()
RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF NEW.thread_kind='session_chat' AND NOT EXISTS(
  SELECT 1 FROM session_delivery_runs r JOIN class_sessions s ON s.id=r.session_id
  JOIN entity_refs er ON er.class_id=s.class_id AND er.kind='class'
  WHERE r.id=NEW.session_run_id AND er.id=NEW.scope_id
 ) THEN RAISE EXCEPTION 'session conversation scope mismatch' USING ERRCODE='check_violation'; END IF;
 IF TG_OP='UPDATE' AND OLD.thread_kind='session_chat' AND
  (NEW.thread_kind,NEW.session_run_id,NEW.scope_id) IS DISTINCT FROM
  (OLD.thread_kind,OLD.session_run_id,OLD.scope_id)
 THEN RAISE EXCEPTION 'session conversation context is immutable' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.validate_session_chat_scope() FROM PUBLIC,becomuna_app;
CREATE TRIGGER communication_session_context_guard
 BEFORE INSERT OR UPDATE OF thread_kind,session_run_id,scope_id ON public.communication_threads
 FOR EACH ROW EXECUTE FUNCTION becomuna_auth.validate_session_chat_scope();

-- Called only by the owner-domain trigger/backfill. The run is already
-- locked by the delivery lifecycle command. Preserve a single thread per run.
CREATE FUNCTION becomuna_auth.sync_session_chat_thread(p_run uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE r session_delivery_runs%ROWTYPE; scoped_class uuid; ref_id uuid;
BEGIN
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run;
 IF r.id IS NULL THEN RETURN; END IF;
 IF r.state='running' THEN
  SELECT s.class_id INTO scoped_class FROM class_sessions s WHERE s.id=r.session_id;
  INSERT INTO entity_refs(id,class_id,kind) VALUES(gen_random_uuid(),scoped_class,'class')
  ON CONFLICT (class_id) WHERE class_id IS NOT NULL DO NOTHING;
  SELECT er.id INTO ref_id FROM entity_refs er WHERE er.class_id=scoped_class AND er.kind='class';
  INSERT INTO communication_threads(id,scope_id,subject,thread_kind,state,created_by,session_run_id)
  VALUES(gen_random_uuid(),ref_id,'Live classroom chat','session_chat','open',r.facilitator_id,r.id)
  ON CONFLICT(session_run_id) DO NOTHING;
 ELSIF r.state IN ('ended','cancelled') THEN
  UPDATE communication_threads SET state='closed' WHERE session_run_id=r.id AND thread_kind='session_chat';
 END IF;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.sync_session_chat_thread(uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.session_chat_lifecycle()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.sync_session_chat_thread(NEW.id);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.session_chat_lifecycle() FROM PUBLIC,becomuna_app;
CREATE TRIGGER communication_session_run_lifecycle
 AFTER INSERT OR UPDATE OF state ON public.session_delivery_runs
 FOR EACH ROW EXECUTE FUNCTION becomuna_auth.session_chat_lifecycle();
DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT id FROM session_delivery_runs WHERE state='running' ORDER BY id FOR UPDATE LOOP
  PERFORM becomuna_auth.sync_session_chat_thread(r.id);
 END LOOP;
END $$;

-- Return whether the caller is current session staff. A roster alone is not
-- sufficient for learners: they must have joined this exact delivery run.
-- During the run, writes additionally require a currently open connection.
CREATE FUNCTION becomuna_auth.session_chat_access(
 p_session uuid,p_digest text,p_run uuid,p_write boolean DEFAULT false
) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 r session_delivery_runs%ROWTYPE; s class_sessions%ROWTYPE; c classes%ROWTYPE;
 d deployments%ROWTYPE; staff boolean;
BEGIN
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run;
 SELECT * INTO s FROM class_sessions WHERE id=r.session_id;
 SELECT * INTO c FROM classes WHERE id=s.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF r.id IS NULL OR r.state NOT IN ('running','ended') OR d.id IS NULL
  OR NOT EXISTS(SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.status='active')
  OR nullif(current_setting('becomuna.workspace_organization_id',true),'') IS NULL
 THEN RAISE EXCEPTION 'session conversation unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_workspace_operation(d.operation_id);
 staff:=coalesce(becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'manage_delivery'),false)
  AND EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id AND ss.person_id=actor_id
   AND ss.role IN ('teacher','instructor','facilitator'));
 IF NOT staff AND NOT EXISTS(
  SELECT 1 FROM session_participants sp JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
  JOIN enrollments e ON e.id=ce.enrollment_id
  JOIN session_device_connections dc ON dc.participant_id=sp.id AND dc.run_id=r.id
  WHERE sp.session_id=s.id AND ce.class_id=c.id AND ce.person_id=actor_id
   AND ce.state='active' AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
   AND e.state='active' AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
   AND (NOT p_write OR dc.disconnected_at IS NULL)
 ) THEN RAISE EXCEPTION 'session conversation unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_write AND (r.state<>'running' OR s.state<>'in_progress'
  OR NOT becomuna_auth.class_message_active(c.id))
 THEN RAISE EXCEPTION 'session conversation is closed' USING ERRCODE='check_violation'; END IF;
 RETURN staff;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.session_chat_access(uuid,text,uuid,boolean) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.post_session_chat_message(
 p_session uuid,p_digest text,p_thread uuid,p_message uuid,p_event uuid,p_body text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 t communication_threads%ROWTYPE; prior domain_events%ROWTYPE; payload jsonb;
BEGIN
 SELECT * INTO t FROM communication_threads WHERE id=p_thread AND thread_kind='session_chat';
 PERFORM 1 FROM session_delivery_runs WHERE id=t.session_run_id FOR UPDATE;
 SELECT * INTO t FROM communication_threads WHERE id=p_thread AND thread_kind='session_chat' FOR UPDATE;
 PERFORM becomuna_auth.session_chat_access(p_session,p_digest,t.session_run_id,false);
 IF p_message IS NULL OR p_event IS NULL OR p_body IS NULL OR char_length(btrim(p_body)) NOT BETWEEN 1 AND 4000
 THEN RAISE EXCEPTION 'invalid session chat message' USING ERRCODE='check_violation'; END IF;
 payload:=jsonb_build_object('actorId',actor_id,'threadId',t.id,'runId',t.session_run_id);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='communication_message' AND prior.aggregate_id=p_message
   AND prior.event_kind='session_chat_message_sent' AND prior.payload=payload
   AND EXISTS(SELECT 1 FROM communication_messages m WHERE m.id=p_message AND m.thread_id=t.id
    AND m.sender_id=actor_id AND m.body=btrim(p_body)) THEN RETURN p_message; END IF;
  RAISE EXCEPTION 'session chat replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 PERFORM becomuna_auth.session_chat_access(p_session,p_digest,t.session_run_id,true);
 IF t.state<>'open' THEN RAISE EXCEPTION 'session conversation is closed' USING ERRCODE='check_violation'; END IF;
 INSERT INTO communication_messages(id,thread_id,sender_id,body,sent_at)
 VALUES(p_message,t.id,actor_id,btrim(p_body),clock_timestamp());
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'session_chat_message_sent','communication_message',p_message,clock_timestamp(),payload);
 RETURN p_message;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.post_session_chat_message(uuid,text,uuid,uuid,uuid,text) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.hide_session_chat_message(
 p_session uuid,p_digest text,p_thread uuid,p_message uuid,p_event uuid,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 t communication_threads%ROWTYPE; m communication_messages%ROWTYPE;
 prior domain_events%ROWTYPE; payload jsonb;
BEGIN
 SELECT * INTO t FROM communication_threads WHERE id=p_thread AND thread_kind='session_chat';
 PERFORM 1 FROM session_delivery_runs WHERE id=t.session_run_id FOR UPDATE;
 SELECT * INTO t FROM communication_threads WHERE id=p_thread AND thread_kind='session_chat' FOR UPDATE;
 IF NOT becomuna_auth.session_chat_access(p_session,p_digest,t.session_run_id,false)
 THEN RAISE EXCEPTION 'session moderation unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_event IS NULL OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 1000
 THEN RAISE EXCEPTION 'moderation reason required' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO m FROM communication_messages WHERE id=p_message AND thread_id=t.id FOR UPDATE;
 IF m.id IS NULL THEN RAISE EXCEPTION 'message unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 payload:=jsonb_build_object('actorId',actor_id,'threadId',t.id,'runId',t.session_run_id,'reason',btrim(p_reason));
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='communication_message' AND prior.aggregate_id=p_message
   AND prior.event_kind='session_chat_message_hidden' AND prior.payload=payload THEN RETURN p_message; END IF;
  RAISE EXCEPTION 'moderation replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF m.hidden_at IS NOT NULL THEN RAISE EXCEPTION 'message already hidden' USING ERRCODE='check_violation'; END IF;
 UPDATE communication_messages SET hidden_at=clock_timestamp(),hidden_by=actor_id,hidden_reason=btrim(p_reason)
 WHERE id=m.id;
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'session_chat_message_hidden','communication_message',p_message,clock_timestamp(),payload);
 RETURN p_message;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.hide_session_chat_message(uuid,text,uuid,uuid,uuid,text) FROM PUBLIC,becomuna_app;

-- Source: candidates/internal-inbox.sql
-- Unified read/acknowledgment surface for supported internal conversation kinds.
-- Owning domains keep authority over participants and permissions. No
-- campaign recipient, notification delivery, or external address can grant
-- access to a conversation.

CREATE FUNCTION becomuna_auth.internal_thread_access(
 p_session uuid,p_digest text,p_thread uuid
) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE t communication_threads%ROWTYPE; scoped_class uuid; scoped_operation uuid;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 IF nullif(current_setting('becomuna.workspace_organization_id',true),'') IS NULL
 THEN RAISE EXCEPTION 'communication workspace required' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO t FROM communication_threads WHERE id=p_thread;
 SELECT er.class_id,d.operation_id INTO scoped_class,scoped_operation
 FROM entity_refs er JOIN classes c ON c.id=er.class_id
 JOIN deployments d ON d.id=c.deployment_id WHERE er.id=t.scope_id;
 IF scoped_class IS NULL OR t.id IS NULL
 THEN RAISE EXCEPTION 'conversation unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_workspace_operation(scoped_operation);
 CASE t.thread_kind
 WHEN 'private' THEN
  PERFORM becomuna_auth.class_message_peer(p_session,p_digest,scoped_class,t.id);
  RETURN false;
 WHEN 'class_discussion' THEN
  RETURN becomuna_auth.class_discussion_context(p_session,p_digest,scoped_class,t.id);
 WHEN 'lesson_discussion' THEN
  RETURN becomuna_auth.class_discussion_context(p_session,p_digest,scoped_class,t.id);
 WHEN 'study_group' THEN
  RETURN becomuna_auth.study_group_access(p_session,p_digest,scoped_class,t.study_group_id,false,false);
 WHEN 'session_chat' THEN
  RETURN becomuna_auth.session_chat_access(p_session,p_digest,t.session_run_id,false);
 ELSE
  RAISE EXCEPTION 'conversation unavailable' USING ERRCODE='insufficient_privilege';
 END CASE;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.internal_thread_access(uuid,text,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.list_my_internal_threads(
 p_session uuid,p_digest text,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL,p_run uuid DEFAULT NULL
) RETURNS TABLE(thread_id uuid,subject text,thread_kind text,class_id uuid,lesson_id uuid,
 study_group_id uuid,session_run_id uuid,state text,last_message_at timestamptz,unread_count integer,
 can_post boolean,can_moderate boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 org_id uuid:=nullif(current_setting('becomuna.workspace_organization_id',true),'')::uuid;
 op_ids text:=coalesce(current_setting('becomuna.workspace_operation_ids',true),'');
 org_wide boolean:=coalesce(current_setting('becomuna.workspace_organization_wide',true),'false')='true';
 item record; staff boolean; returned integer:=0;
BEGIN
 IF org_id IS NULL THEN RAISE EXCEPTION 'communication workspace required' USING ERRCODE='insufficient_privilege'; END IF;
 -- Prefilter the selected workspace before invoking domain access checks.
 FOR item IN
  SELECT t.*,er.class_id AS scoped_class FROM communication_threads t
  JOIN entity_refs er ON er.id=t.scope_id JOIN classes c ON c.id=er.class_id
  JOIN deployments d ON d.id=c.deployment_id JOIN operations o ON o.id=d.operation_id
  WHERE o.operator_id=org_id AND o.status='active'
   AND (org_wide OR o.id::text=ANY(string_to_array(op_ids,',')))
   AND t.thread_kind IN ('private','class_discussion','lesson_discussion','study_group','session_chat')
   AND (p_run IS NULL OR t.session_run_id=p_run)
   AND (p_after IS NULL OR t.id>p_after)
   AND (t.thread_kind<>'private' OR EXISTS(
    SELECT 1 FROM communication_participants p WHERE p.thread_id=t.id AND p.person_id=actor_id
     AND p.valid_from<=now() AND p.revoked_at IS NULL))
  ORDER BY t.id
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
  IF can_post AND item.thread_kind='session_chat' THEN
   BEGIN
    PERFORM becomuna_auth.session_chat_access(p_session,p_digest,item.session_run_id,true);
   EXCEPTION WHEN insufficient_privilege OR check_violation THEN can_post:=false;
   END;
  END IF;
  can_moderate:=staff AND item.thread_kind<>'private';
  RETURN NEXT;
  returned:=returned+1;
  EXIT WHEN returned>=greatest(1,least(coalesce(p_limit,50),100));
 END LOOP;
END $$;

CREATE FUNCTION becomuna_auth.list_internal_thread_messages(
 p_session uuid,p_digest text,p_thread uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(message_id uuid,author_name text,is_own boolean,body text,sent_at timestamptz,
 hidden boolean,unread boolean,reply_to_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 staff boolean:=becomuna_auth.internal_thread_access(p_session,p_digest,p_thread);
BEGIN
 RETURN QUERY SELECT m.id,coalesce(profile.display_name,'Participant'),
  m.sender_id=actor_id,m.body,m.sent_at,m.hidden_at IS NOT NULL,
  m.sender_id<>actor_id AND m.hidden_at IS NULL AND NOT EXISTS(
   SELECT 1 FROM communication_read_states r WHERE r.message_id=m.id AND r.person_id=actor_id),
  CASE WHEN parent.hidden_at IS NULL OR staff THEN m.reply_to_id ELSE NULL END
 FROM communication_messages m
 JOIN communication_threads t ON t.id=m.thread_id JOIN entity_refs er ON er.id=t.scope_id
 JOIN classes c ON c.id=er.class_id JOIN deployments d ON d.id=c.deployment_id
 LEFT JOIN person_operation_profiles profile ON profile.person_id=m.sender_id AND profile.operation_id=d.operation_id
 LEFT JOIN communication_messages parent ON parent.id=m.reply_to_id AND parent.thread_id=m.thread_id
 WHERE m.thread_id=p_thread AND (staff OR m.hidden_at IS NULL)
  AND (p_after IS NULL OR m.id>p_after)
 ORDER BY m.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

CREATE FUNCTION becomuna_auth.mark_internal_message_read(
 p_session uuid,p_digest text,p_thread uuid,p_message uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
BEGIN
 PERFORM becomuna_auth.internal_thread_access(p_session,p_digest,p_thread);
 IF NOT EXISTS(SELECT 1 FROM communication_messages m WHERE m.id=p_message
  AND m.thread_id=p_thread AND m.sender_id<>actor_id AND m.hidden_at IS NULL)
 THEN RAISE EXCEPTION 'message unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.record_internal_message_read(p_message,actor_id);
 RETURN p_message;
END $$;

REVOKE ALL ON FUNCTION
 becomuna_auth.list_my_internal_threads(uuid,text,integer,uuid,uuid),
 becomuna_auth.list_internal_thread_messages(uuid,text,uuid,integer,uuid),
 becomuna_auth.mark_internal_message_read(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
 becomuna_auth.list_my_internal_threads(uuid,text,integer,uuid,uuid),
 becomuna_auth.list_internal_thread_messages(uuid,text,uuid,integer,uuid),
 becomuna_auth.mark_internal_message_read(uuid,text,uuid,uuid) TO becomuna_app;

-- Route generic writes through the owning domain's restricted command. The
-- conversation type and scope are read from persistence, never client input.
CREATE FUNCTION becomuna_auth.post_internal_thread_message(
 p_session uuid,p_digest text,p_thread uuid,p_message uuid,p_event uuid,p_body text,p_reply uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE t communication_threads%ROWTYPE; scoped_class uuid; prior communication_messages%ROWTYPE;
 result_id uuid;
BEGIN
 PERFORM becomuna_auth.internal_thread_access(p_session,p_digest,p_thread);
 SELECT * INTO t FROM communication_threads WHERE id=p_thread;
 -- Match the owning domain's lock order. Group commands serialize on the
 -- group; private and Class discussion commands serialize on their thread.
 IF t.thread_kind='study_group' THEN
  PERFORM 1 FROM study_groups WHERE id=t.study_group_id FOR UPDATE;
 ELSIF t.thread_kind='session_chat' THEN
  PERFORM 1 FROM session_delivery_runs WHERE id=t.session_run_id FOR UPDATE;
 END IF;
 SELECT * INTO t FROM communication_threads WHERE id=p_thread FOR UPDATE;
 PERFORM becomuna_auth.internal_thread_access(p_session,p_digest,p_thread);
 SELECT er.class_id INTO scoped_class FROM entity_refs er WHERE er.id=t.scope_id;
 SELECT * INTO prior FROM communication_messages m WHERE m.id=p_message;
 IF prior.id IS NOT NULL AND (prior.thread_id<>p_thread OR prior.reply_to_id IS DISTINCT FROM p_reply)
 THEN RAISE EXCEPTION 'message reply replay mismatch' USING ERRCODE='unique_violation'; END IF;
 IF prior.id IS NULL AND p_reply IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM communication_messages m WHERE m.id=p_reply AND m.thread_id=p_thread AND m.hidden_at IS NULL
 )
 THEN RAISE EXCEPTION 'reply target unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 CASE t.thread_kind
 WHEN 'private' THEN
  result_id:=becomuna_auth.reply_private_class_thread(p_session,p_digest,scoped_class,t.id,p_message,p_event,p_body);
 WHEN 'class_discussion','lesson_discussion' THEN
  result_id:=becomuna_auth.post_class_discussion(p_session,p_digest,scoped_class,t.id,p_message,p_event,p_body);
 WHEN 'study_group' THEN
  result_id:=becomuna_auth.create_study_group_post(p_session,p_digest,scoped_class,t.study_group_id,p_message,p_event,p_body);
 WHEN 'session_chat' THEN
  result_id:=becomuna_auth.post_session_chat_message(p_session,p_digest,t.id,p_message,p_event,p_body);
 ELSE
  RAISE EXCEPTION 'conversation unavailable' USING ERRCODE='insufficient_privilege';
 END CASE;
 IF prior.id IS NULL AND p_reply IS NOT NULL THEN
  UPDATE communication_messages SET reply_to_id=p_reply WHERE id=result_id AND thread_id=p_thread;
 END IF;
 RETURN result_id;
END $$;

CREATE FUNCTION becomuna_auth.hide_internal_thread_message(
 p_session uuid,p_digest text,p_thread uuid,p_message uuid,p_event uuid,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE t communication_threads%ROWTYPE; scoped_class uuid;
BEGIN
 IF NOT becomuna_auth.internal_thread_access(p_session,p_digest,p_thread)
 THEN RAISE EXCEPTION 'moderation unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO t FROM communication_threads WHERE id=p_thread;
 SELECT er.class_id INTO scoped_class FROM entity_refs er WHERE er.id=t.scope_id;
 CASE t.thread_kind
 WHEN 'class_discussion','lesson_discussion' THEN
  RETURN becomuna_auth.hide_class_discussion_message(p_session,p_digest,scoped_class,p_thread,p_message,p_event,p_reason);
 WHEN 'study_group' THEN
  RETURN becomuna_auth.hide_study_group_post(p_session,p_digest,scoped_class,t.study_group_id,p_message,p_event,p_reason);
 WHEN 'session_chat' THEN
  RETURN becomuna_auth.hide_session_chat_message(p_session,p_digest,t.id,p_message,p_event,p_reason);
 ELSE
  RAISE EXCEPTION 'moderation unavailable' USING ERRCODE='insufficient_privilege';
 END CASE;
END $$;

REVOKE ALL ON FUNCTION
 becomuna_auth.post_internal_thread_message(uuid,text,uuid,uuid,uuid,text,uuid),
 becomuna_auth.hide_internal_thread_message(uuid,text,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
 becomuna_auth.post_internal_thread_message(uuid,text,uuid,uuid,uuid,text,uuid),
 becomuna_auth.hide_internal_thread_message(uuid,text,uuid,uuid,uuid,text) TO becomuna_app;
