-- Study Groups stage 5: learner proposals and group settings.
-- Candidate only; requires stages 1-4. Proposals are not groups or enrollment.
-- Staff approval creates a native class group and issues an invitation through
-- the already-existing group membership command; no implicit child consent.

ALTER TABLE public.study_groups ADD COLUMN description text NOT NULL DEFAULT '';
ALTER TABLE public.study_groups ADD COLUMN group_kind text NOT NULL DEFAULT 'study_circle'
 CHECK (group_kind IN ('study_circle','exam_preparation','tutoring','project_team','peer_learning'));
ALTER TABLE public.study_groups ADD COLUMN settings_revision integer NOT NULL DEFAULT 1
 CHECK (settings_revision>=1);

CREATE TABLE public.study_group_creation_requests (
 id uuid PRIMARY KEY,
 created_at timestamptz NOT NULL DEFAULT now(),
 class_id uuid NOT NULL REFERENCES public.classes(id),
 requester_enrollment_id uuid NOT NULL,
 title text NOT NULL CHECK(char_length(btrim(title)) BETWEEN 1 AND 160),
 description text NOT NULL CHECK(char_length(description)<=4000),
 group_kind text NOT NULL CHECK(group_kind IN ('study_circle','exam_preparation','tutoring','project_team','peer_learning')),
 capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 200),
 state text NOT NULL CHECK(state IN ('requested','approved','rejected','withdrawn')),
 group_id uuid UNIQUE,
 decided_by uuid REFERENCES public.persons(id),
 decided_at timestamptz,
 decision_reason text,
 CONSTRAINT study_group_request_enrollment_class FOREIGN KEY(requester_enrollment_id,class_id)
  REFERENCES public.class_enrollments(id,class_id),
 CONSTRAINT study_group_request_group_class FOREIGN KEY(group_id,class_id)
  REFERENCES public.study_groups(id,class_id),
 CONSTRAINT study_group_request_decision CHECK (
  (state='requested' AND group_id IS NULL AND decided_by IS NULL AND decided_at IS NULL AND decision_reason IS NULL)
  OR (state='approved' AND group_id IS NOT NULL AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND decision_reason IS NOT NULL)
  OR (state IN ('rejected','withdrawn') AND group_id IS NULL AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND decision_reason IS NOT NULL)
 )
);
CREATE UNIQUE INDEX study_group_request_one_pending ON public.study_group_creation_requests(requester_enrollment_id)
 WHERE state='requested';
CREATE INDEX ix_study_group_creation_requests_class_id ON public.study_group_creation_requests(class_id);
REVOKE ALL ON public.study_group_creation_requests FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.request_study_group_creation(
 p_session uuid,p_digest text,p_class uuid,p_enrollment uuid,p_request uuid,p_event uuid,
 p_title text,p_description text,p_kind text,p_capacity integer
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 prior domain_events%ROWTYPE; payload jsonb; clean_title text:=btrim(p_title);
BEGIN
 PERFORM becomuna_auth.study_group_class_context(p_session,p_digest,p_class,false);
 PERFORM becomuna_auth.require_active_study_enrollment(p_session,p_digest,p_enrollment);
 IF NOT EXISTS(SELECT 1 FROM class_enrollments WHERE id=p_enrollment AND class_id=p_class AND person_id=actor_id)
 THEN RAISE EXCEPTION 'request enrollment unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_request IS NULL OR p_event IS NULL OR clean_title IS NULL OR char_length(clean_title) NOT BETWEEN 1 AND 160
 OR p_description IS NULL OR char_length(p_description)>4000 OR p_kind IS NULL
 OR p_kind NOT IN ('study_circle','exam_preparation','tutoring','project_team','peer_learning')
 OR p_capacity IS NULL OR p_capacity NOT BETWEEN 1 AND 200
 THEN RAISE EXCEPTION 'invalid study group proposal' USING ERRCODE='check_violation'; END IF;
 PERFORM 1 FROM class_enrollments WHERE id=p_enrollment FOR UPDATE;
 payload:=jsonb_build_object('actorId',actor_id,'classId',p_class,'enrollmentId',p_enrollment,
  'title',clean_title,'description',p_description,'groupKind',p_kind,'capacity',p_capacity);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='study_group_creation_request' AND prior.aggregate_id=p_request
   AND prior.event_kind='study_group_creation_requested' AND prior.payload=payload
   AND EXISTS(SELECT 1 FROM study_group_creation_requests WHERE id=p_request AND requester_enrollment_id=p_enrollment)
  THEN RETURN p_request; END IF;
  RAISE EXCEPTION 'study group proposal replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO study_group_creation_requests(id,class_id,requester_enrollment_id,title,description,group_kind,capacity,state)
 VALUES(p_request,p_class,p_enrollment,clean_title,p_description,p_kind,p_capacity,'requested');
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'study_group_creation_requested','study_group_creation_request',p_request,clock_timestamp(),payload);
 RETURN p_request;
END $$;

CREATE FUNCTION becomuna_auth.decide_study_group_creation(
 p_session uuid,p_digest text,p_class uuid,p_request uuid,p_event uuid,p_action text,p_reason text,
 p_group uuid,p_create_event uuid,p_member uuid,p_invite_event uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 staff boolean; req study_group_creation_requests%ROWTYPE; prior domain_events%ROWTYPE; payload jsonb;
BEGIN
 IF p_event IS NULL OR p_action IS NULL OR p_action NOT IN ('approve','reject','withdraw')
 OR btrim(coalesce(p_reason,''))='' OR char_length(p_reason)>1000
 OR (p_action='approve' AND (p_group IS NULL OR p_create_event IS NULL OR p_member IS NULL OR p_invite_event IS NULL))
 OR (p_action<>'approve' AND (p_group IS NOT NULL OR p_create_event IS NOT NULL OR p_member IS NOT NULL OR p_invite_event IS NOT NULL))
 THEN RAISE EXCEPTION 'invalid proposal decision' USING ERRCODE='check_violation'; END IF;
 staff:=becomuna_auth.study_group_class_context(p_session,p_digest,p_class,p_action<>'withdraw');
 SELECT * INTO req FROM study_group_creation_requests WHERE id=p_request AND class_id=p_class FOR UPDATE;
 IF req.id IS NULL OR (p_action<>'withdraw' AND NOT staff)
 OR (p_action='withdraw' AND NOT EXISTS(SELECT 1 FROM class_enrollments ce
  WHERE ce.id=req.requester_enrollment_id AND ce.person_id=actor_id))
 THEN RAISE EXCEPTION 'proposal unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 payload:=jsonb_build_object('actorId',actor_id,'classId',p_class,'action',p_action,'reason',btrim(p_reason),
  'groupId',p_group,'createEventId',p_create_event,'memberId',p_member,'inviteEventId',p_invite_event);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='study_group_creation_request' AND prior.aggregate_id=p_request
   AND prior.event_kind='study_group_creation_'||p_action AND prior.payload=payload THEN RETURN p_request; END IF;
  RAISE EXCEPTION 'proposal decision replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF req.state<>'requested' THEN RAISE EXCEPTION 'proposal already decided' USING ERRCODE='check_violation'; END IF;
 IF p_action='approve' THEN
  PERFORM becomuna_auth.create_class_study_group(p_session,p_digest,p_class,p_group,p_create_event,req.title);
  UPDATE study_groups SET description=req.description,group_kind=req.group_kind,capacity=req.capacity WHERE id=p_group;
  PERFORM becomuna_auth.study_group_membership_action(p_session,p_digest,p_class,p_group,req.requester_enrollment_id,p_member,p_invite_event,'invite');
 END IF;
 UPDATE study_group_creation_requests SET state=CASE p_action WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' ELSE 'withdrawn' END,
  group_id=p_group,decided_by=actor_id,decided_at=clock_timestamp(),decision_reason=btrim(p_reason) WHERE id=req.id;
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'study_group_creation_'||p_action,'study_group_creation_request',p_request,clock_timestamp(),payload);
 RETURN p_request;
END $$;

CREATE FUNCTION becomuna_auth.list_study_group_creation_requests(
 p_session uuid,p_digest text,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(request_id uuid,enrollment_id uuid,title text,description text,group_kind text,capacity integer,state text,group_id uuid,decision_reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE staff boolean;
BEGIN
 staff:=becomuna_auth.study_group_class_context(p_session,p_digest,p_class,false);
 RETURN QUERY SELECT req.id,req.requester_enrollment_id,req.title,req.description,req.group_kind,req.capacity,req.state,req.group_id,req.decision_reason
 FROM study_group_creation_requests req JOIN class_enrollments ce ON ce.id=req.requester_enrollment_id
 WHERE req.class_id=p_class AND (staff OR ce.person_id=becomuna_auth.actor())
 AND (p_after IS NULL OR req.id>p_after)
 ORDER BY req.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

CREATE FUNCTION becomuna_auth.update_study_group_settings(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_event uuid,p_expected_revision integer,
 p_title text,p_description text,p_kind text,p_capacity integer
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 g study_groups%ROWTYPE; prior domain_events%ROWTYPE; payload jsonb;
BEGIN
 PERFORM becomuna_auth.study_group_class_context(p_session,p_digest,p_class,true);
 SELECT * INTO g FROM study_groups WHERE id=p_group AND class_id=p_class FOR UPDATE;
 IF g.id IS NULL THEN RAISE EXCEPTION 'group unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_event IS NULL OR p_expected_revision IS NULL OR p_expected_revision<1
 OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 160
 OR p_description IS NULL OR char_length(p_description)>4000 OR p_kind IS NULL
 OR p_kind NOT IN ('study_circle','exam_preparation','tutoring','project_team','peer_learning')
 OR p_capacity IS NULL OR p_capacity NOT BETWEEN 1 AND 200
 THEN RAISE EXCEPTION 'invalid group settings' USING ERRCODE='check_violation'; END IF;
 payload:=jsonb_build_object('actorId',actor_id,'classId',p_class,'expectedRevision',p_expected_revision,
  'title',btrim(p_title),'description',p_description,'groupKind',p_kind,'capacity',p_capacity);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='study_group' AND prior.aggregate_id=p_group AND prior.event_kind='study_group_settings_changed'
   AND prior.payload=payload THEN RETURN p_group; END IF;
  RAISE EXCEPTION 'group settings replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF g.settings_revision<>p_expected_revision THEN RAISE EXCEPTION 'group settings revision conflict' USING ERRCODE='serialization_failure'; END IF;
 IF g.state<>'active' OR p_capacity<(SELECT count(*) FROM study_group_members m WHERE m.group_id=g.id AND m.state='active')
 THEN RAISE EXCEPTION 'closed group or capacity below retained memberships' USING ERRCODE='check_violation'; END IF;
 UPDATE study_groups SET title=btrim(p_title),description=p_description,group_kind=p_kind,capacity=p_capacity,
  settings_revision=g.settings_revision+1 WHERE id=g.id;
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'study_group_settings_changed','study_group',p_group,clock_timestamp(),payload);
 RETURN p_group;
END $$;

CREATE FUNCTION becomuna_auth.get_study_group_detail(
 p_session uuid,p_digest text,p_class uuid,p_group uuid
) RETURNS TABLE(group_id uuid,class_id uuid,title text,description text,group_kind text,capacity integer,state text,
 settings_revision integer,active_members integer,can_manage boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE staff boolean;
BEGIN
 staff:=becomuna_auth.study_group_access(p_session,p_digest,p_class,p_group,false,false);
 RETURN QUERY SELECT g.id,g.class_id,g.title,g.description,g.group_kind,g.capacity,g.state,g.settings_revision,
  (SELECT count(*)::integer FROM study_group_members m WHERE m.group_id=g.id AND m.state='active'),staff
 FROM study_groups g WHERE g.id=p_group AND g.class_id=p_class;
END $$;

CREATE FUNCTION becomuna_auth.list_study_group_calendars(
 p_session uuid,p_digest text,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(calendar_id uuid,name text,timezone text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.study_group_class_context(p_session,p_digest,p_class,true);
 RETURN QUERY SELECT cal.id,cal.name,cal.timezone FROM calendars cal
 JOIN deployments d ON d.operation_id=cal.operation_id JOIN classes c ON c.deployment_id=d.id
 WHERE c.id=p_class AND (p_after IS NULL OR cal.id>p_after)
 ORDER BY cal.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

REVOKE ALL ON FUNCTION
 becomuna_auth.request_study_group_creation(uuid,text,uuid,uuid,uuid,uuid,text,text,text,integer),
 becomuna_auth.decide_study_group_creation(uuid,text,uuid,uuid,uuid,text,text,uuid,uuid,uuid,uuid),
 becomuna_auth.list_study_group_creation_requests(uuid,text,uuid,integer,uuid),
 becomuna_auth.update_study_group_settings(uuid,text,uuid,uuid,uuid,integer,text,text,text,integer),
 becomuna_auth.get_study_group_detail(uuid,text,uuid,uuid),
 becomuna_auth.list_study_group_calendars(uuid,text,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
 becomuna_auth.request_study_group_creation(uuid,text,uuid,uuid,uuid,uuid,text,text,text,integer),
 becomuna_auth.decide_study_group_creation(uuid,text,uuid,uuid,uuid,text,text,uuid,uuid,uuid,uuid),
 becomuna_auth.list_study_group_creation_requests(uuid,text,uuid,integer,uuid),
 becomuna_auth.update_study_group_settings(uuid,text,uuid,uuid,uuid,integer,text,text,text,integer),
 becomuna_auth.get_study_group_detail(uuid,text,uuid,uuid),
 becomuna_auth.list_study_group_calendars(uuid,text,uuid,integer,uuid) TO becomuna_app;

-- A specific request is read through the same class/actor boundary as its
-- collection. Staff use this read to derive the canonical membership identity.
CREATE FUNCTION becomuna_auth.get_study_group_creation_request(
 p_session uuid,p_digest text,p_class uuid,p_request uuid
) RETURNS TABLE(request_id uuid,enrollment_id uuid,state text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE staff boolean;
BEGIN
 staff:=becomuna_auth.study_group_class_context(p_session,p_digest,p_class,false);
 RETURN QUERY SELECT req.id,req.requester_enrollment_id,req.state
 FROM study_group_creation_requests req JOIN class_enrollments ce ON ce.id=req.requester_enrollment_id
 WHERE req.id=p_request AND req.class_id=p_class AND (staff OR ce.person_id=becomuna_auth.actor());
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.get_study_group_creation_request(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.get_study_group_creation_request(uuid,text,uuid,uuid) TO becomuna_app;
