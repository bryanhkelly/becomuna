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
