-- Unallocated candidate: formal affiliation history and tag assignment evidence.
-- Keep current relationships and entity_tags as the operational authority.
LOCK TABLE public.relationships, public.entity_tags IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE public.relationship_lifecycle_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 relationship_id uuid NOT NULL REFERENCES public.relationships(id),
 source_id uuid NOT NULL REFERENCES public.entity_refs(id),
 target_id uuid NOT NULL REFERENCES public.entity_refs(id),
 type_id uuid NOT NULL REFERENCES public.relationship_types(id),
 proposed_by uuid NOT NULL REFERENCES public.persons(id),
 accepted_by uuid REFERENCES public.persons(id),
 state text NOT NULL CHECK(state IN ('proposed','accepted','rejected','expired','revoked')),
 valid_from timestamptz NOT NULL,
 valid_to timestamptz,
 revision integer NOT NULL CHECK(revision>0),
 event_kind text NOT NULL CHECK(event_kind IN ('baseline','created','changed')),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 actor_context_id uuid REFERENCES public.persons(id),
 UNIQUE(relationship_id,revision),
 CHECK(source_id<>target_id),
 CHECK(state<>'accepted' OR accepted_by IS NOT NULL),
 CHECK((event_kind='changed' AND revision>1) OR (event_kind IN ('baseline','created') AND revision=1))
);
CREATE INDEX relationship_lifecycle_source_time ON public.relationship_lifecycle_events(source_id,recorded_at,id);
CREATE INDEX relationship_lifecycle_target_time ON public.relationship_lifecycle_events(target_id,recorded_at,id);
ALTER TABLE public.relationship_lifecycle_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.relationship_lifecycle_events FROM PUBLIC,becomuna_app,becomuna_api_runtime;
INSERT INTO public.relationship_lifecycle_events(relationship_id,source_id,target_id,type_id,proposed_by,accepted_by,state,valid_from,valid_to,revision,event_kind)
 SELECT id,source_id,target_id,type_id,proposed_by,accepted_by,state,valid_from,valid_to,1,'baseline' FROM public.relationships;
CREATE FUNCTION becomuna_auth.capture_relationship_lifecycle() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $rel$
DECLARE v_revision integer; v_kind text; v_actor uuid;
BEGIN
 IF TG_OP='UPDATE' AND ROW(NEW.source_id,NEW.target_id,NEW.type_id,NEW.proposed_by,NEW.accepted_by,NEW.state,NEW.valid_from,NEW.valid_to) IS NOT DISTINCT FROM ROW(OLD.source_id,OLD.target_id,OLD.type_id,OLD.proposed_by,OLD.accepted_by,OLD.state,OLD.valid_from,OLD.valid_to) THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' THEN v_revision:=1; v_kind:='created';
 ELSE SELECT revision+1 INTO STRICT v_revision FROM public.relationship_lifecycle_events WHERE relationship_id=NEW.id ORDER BY revision DESC LIMIT 1; v_kind:='changed'; END IF;
 SELECT id INTO v_actor FROM public.persons WHERE id=becomuna_auth.actor();
 INSERT INTO public.relationship_lifecycle_events(relationship_id,source_id,target_id,type_id,proposed_by,accepted_by,state,valid_from,valid_to,revision,event_kind,actor_context_id)
 VALUES(NEW.id,NEW.source_id,NEW.target_id,NEW.type_id,NEW.proposed_by,NEW.accepted_by,NEW.state,NEW.valid_from,NEW.valid_to,v_revision,v_kind,v_actor);
 RETURN NEW;
END $rel$;
REVOKE ALL ON FUNCTION becomuna_auth.capture_relationship_lifecycle() FROM PUBLIC,becomuna_app,becomuna_api_runtime;
CREATE TRIGGER relationships_capture_lifecycle AFTER INSERT OR UPDATE ON public.relationships FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_relationship_lifecycle();
-- Assignment id is deliberately not an FK: remove_tag physically removes the assignment.
-- Tag and entity references are retained; retention/erasure policy is a merge gate.
CREATE TABLE public.tag_assignment_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 assignment_id uuid NOT NULL,
 entity_id uuid NOT NULL REFERENCES public.entity_refs(id),
 tag_id uuid NOT NULL REFERENCES public.tags(id),
 owner_id uuid NOT NULL REFERENCES public.organizations(id),
 revision integer NOT NULL CHECK(revision>0),
 event_kind text NOT NULL CHECK(event_kind IN ('baseline','assigned','removed')),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 actor_context_id uuid REFERENCES public.persons(id),
 UNIQUE(assignment_id,revision),
 CHECK(event_kind<>'baseline' OR revision=1),
 CHECK(event_kind<>'removed' OR revision>1)
);
CREATE INDEX tag_assignment_events_entity_time ON public.tag_assignment_events(entity_id,recorded_at,id);
CREATE INDEX tag_assignment_events_owner_tag_time ON public.tag_assignment_events(owner_id,tag_id,recorded_at,id);
ALTER TABLE public.tag_assignment_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tag_assignment_events FROM PUBLIC,becomuna_app,becomuna_api_runtime;
INSERT INTO public.tag_assignment_events(assignment_id,entity_id,tag_id,owner_id,revision,event_kind)
 SELECT a.id,a.entity_id,a.tag_id,t.owner_id,1,'baseline' FROM public.entity_tags a JOIN public.tags t ON t.id=a.tag_id;
CREATE FUNCTION becomuna_auth.capture_tag_assignment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $tag$
DECLARE v_assignment uuid; v_entity uuid; v_tag uuid; v_owner uuid; v_revision integer; v_prior text; v_actor uuid; v_kind text;
BEGIN
 IF TG_OP='UPDATE' THEN
   IF ROW(NEW.id,NEW.entity_id,NEW.tag_id) IS DISTINCT FROM ROW(OLD.id,OLD.entity_id,OLD.tag_id) THEN
     RAISE EXCEPTION 'tag assignment identity is immutable; use canonical remove and assign commands' USING ERRCODE='check_violation';
   END IF;
   RETURN NEW;
 END IF;
 IF TG_OP='DELETE' THEN v_assignment:=OLD.id; v_entity:=OLD.entity_id; v_tag:=OLD.tag_id; v_kind:='removed';
 ELSE v_assignment:=NEW.id; v_entity:=NEW.entity_id; v_tag:=NEW.tag_id; v_kind:='assigned'; END IF;
 SELECT t.owner_id INTO STRICT v_owner FROM public.tags t WHERE t.id=v_tag;
 SELECT revision,event_kind INTO v_revision,v_prior FROM public.tag_assignment_events WHERE assignment_id=v_assignment ORDER BY revision DESC LIMIT 1;
 IF (v_kind='removed' AND (v_prior IS NULL OR v_prior='removed')) OR (v_kind='assigned' AND v_prior IS NOT NULL AND v_prior<>'removed') THEN
   RAISE EXCEPTION 'tag assignment history conflict' USING ERRCODE='check_violation';
 END IF;
 SELECT id INTO v_actor FROM public.persons WHERE id=becomuna_auth.actor();
 INSERT INTO public.tag_assignment_events(assignment_id,entity_id,tag_id,owner_id,revision,event_kind,actor_context_id)
 VALUES(v_assignment,v_entity,v_tag,v_owner,coalesce(v_revision,0)+1,v_kind,v_actor);
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $tag$;
REVOKE ALL ON FUNCTION becomuna_auth.capture_tag_assignment() FROM PUBLIC,becomuna_app,becomuna_api_runtime;
CREATE TRIGGER entity_tags_capture_assignment AFTER INSERT OR UPDATE OR DELETE ON public.entity_tags FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_tag_assignment();
CREATE FUNCTION becomuna_auth.protect_classification_evidence() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $protect$
BEGIN RAISE EXCEPTION 'classification evidence is append only' USING ERRCODE='check_violation'; END $protect$;
REVOKE ALL ON FUNCTION becomuna_auth.protect_classification_evidence() FROM PUBLIC,becomuna_app,becomuna_api_runtime;
CREATE TRIGGER relationship_lifecycle_immutable BEFORE UPDATE OR DELETE ON public.relationship_lifecycle_events FOR EACH ROW EXECUTE FUNCTION becomuna_auth.protect_classification_evidence();
CREATE TRIGGER tag_assignment_events_immutable BEFORE UPDATE OR DELETE ON public.tag_assignment_events FOR EACH ROW EXECUTE FUNCTION becomuna_auth.protect_classification_evidence();
