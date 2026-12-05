-- Phase 04B unallocated candidate: observed location evidence, not attendance.
-- No backfill from mutable room/device assignments. Pre-install location unknown.
LOCK TABLE public.physical_presence, public.session_device_connections, public.session_delivery_runs IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE public.instruction_location_evidence (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 evidence_kind text NOT NULL CHECK(evidence_kind IN ('room_arrival','room_departure','registered_device_connection','facilitator_check_in_at_run_start')),
 physical_presence_id uuid REFERENCES public.physical_presence(id),
 connection_id uuid REFERENCES public.session_device_connections(id),
 run_id uuid REFERENCES public.session_delivery_runs(id),
 duty_event_id uuid REFERENCES public.supervision_duty_events(id),
 participant_id uuid REFERENCES public.session_participants(id),
 enrollment_id uuid REFERENCES public.enrollments(id),
 person_id uuid NOT NULL REFERENCES public.persons(id),
 operation_id uuid NOT NULL REFERENCES public.operations(id),
 operator_id uuid NOT NULL REFERENCES public.organizations(id),
 site_id uuid NOT NULL REFERENCES public.sites(id),
 site_owner_id uuid NOT NULL REFERENCES public.organizations(id),
 space_id uuid REFERENCES public.spaces(id),
 block_id uuid REFERENCES public.supervision_blocks(id),
 registered_device_id uuid REFERENCES public.site_device_registrations(id),
 device_policy_id uuid REFERENCES public.site_device_policies(id),
 occurred_at timestamptz NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(
 (evidence_kind IN ('room_arrival','room_departure') AND physical_presence_id IS NOT NULL AND enrollment_id IS NOT NULL AND block_id IS NOT NULL AND space_id IS NOT NULL AND connection_id IS NULL AND run_id IS NULL AND duty_event_id IS NULL AND participant_id IS NULL AND registered_device_id IS NULL AND device_policy_id IS NULL)
 OR (evidence_kind='registered_device_connection' AND physical_presence_id IS NULL AND connection_id IS NOT NULL AND run_id IS NOT NULL AND participant_id IS NOT NULL AND enrollment_id IS NOT NULL AND registered_device_id IS NOT NULL AND device_policy_id IS NOT NULL AND duty_event_id IS NULL AND block_id IS NULL AND space_id IS NULL)
 OR (evidence_kind='facilitator_check_in_at_run_start' AND physical_presence_id IS NULL AND connection_id IS NULL AND run_id IS NOT NULL AND duty_event_id IS NOT NULL AND block_id IS NOT NULL AND space_id IS NOT NULL AND participant_id IS NULL AND enrollment_id IS NULL AND registered_device_id IS NULL AND device_policy_id IS NULL)
 )
);
CREATE UNIQUE INDEX instruction_location_room_event ON public.instruction_location_evidence(physical_presence_id,evidence_kind) WHERE physical_presence_id IS NOT NULL;
CREATE UNIQUE INDEX instruction_location_connection ON public.instruction_location_evidence(connection_id) WHERE connection_id IS NOT NULL;
CREATE UNIQUE INDEX instruction_location_facilitator ON public.instruction_location_evidence(run_id,block_id) WHERE duty_event_id IS NOT NULL;
CREATE INDEX instruction_location_site_time ON public.instruction_location_evidence(site_id,occurred_at,id);
CREATE INDEX instruction_location_operator_time ON public.instruction_location_evidence(operator_id,occurred_at,id);
ALTER TABLE public.instruction_location_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.instruction_location_evidence FROM PUBLIC,becomuna_app,becomuna_api_runtime;
CREATE FUNCTION becomuna_auth.capture_room_location() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $room$
DECLARE v_kind text; v_at timestamptz; v_pin public.instruction_location_evidence%ROWTYPE;
BEGIN
 IF TG_OP='INSERT' THEN v_kind:='room_arrival'; v_at:=NEW.arrived_at;
 ELSIF OLD.departed_at IS NULL AND NEW.departed_at IS NOT NULL THEN v_kind:='room_departure'; v_at:=NEW.departed_at;
 ELSE RETURN NEW; END IF;
 IF v_kind='room_departure' THEN
  -- Use arrival pin, not current room/site ownership. Unknown prior arrival remains unknown.
  SELECT * INTO v_pin FROM public.instruction_location_evidence WHERE physical_presence_id=NEW.id AND evidence_kind='room_arrival';
  IF NOT FOUND THEN RETURN NEW; END IF;
  INSERT INTO public.instruction_location_evidence(evidence_kind,physical_presence_id,enrollment_id,person_id,operation_id,operator_id,site_id,site_owner_id,space_id,block_id,occurred_at)
  VALUES(v_kind,NEW.id,v_pin.enrollment_id,v_pin.person_id,v_pin.operation_id,v_pin.operator_id,v_pin.site_id,v_pin.site_owner_id,v_pin.space_id,v_pin.block_id,v_at);
 ELSE
  INSERT INTO public.instruction_location_evidence(evidence_kind,physical_presence_id,enrollment_id,person_id,operation_id,operator_id,site_id,site_owner_id,space_id,block_id,occurred_at)
  SELECT v_kind,NEW.id,NEW.enrollment_id,NEW.person_id,b.operation_id,o.operator_id,s.id,s.owner_id,sp.id,b.id,v_at
  FROM public.supervision_blocks b JOIN public.spaces sp ON sp.id=b.space_id JOIN public.sites s ON s.id=sp.site_id
  JOIN public.operations o ON o.id=b.operation_id JOIN public.enrollments e ON e.id=NEW.enrollment_id
  JOIN public.deployments d ON d.id=e.deployment_id AND d.operation_id=b.operation_id
  WHERE b.id=NEW.block_id AND s.kind='physical' AND sp.kind<>'virtual'
    AND EXISTS(SELECT 1 FROM public.operation_sites os WHERE os.operation_id=b.operation_id AND os.site_id=s.id AND os.valid_from<=v_at AND (os.valid_to IS NULL OR os.valid_to>v_at));
 END IF;
 RETURN NEW;
END $room$;
CREATE FUNCTION becomuna_auth.capture_registered_device_location() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $device$
BEGIN
 -- Registration is device association only, not verified physical presence.
 INSERT INTO public.instruction_location_evidence(evidence_kind,connection_id,run_id,participant_id,enrollment_id,person_id,operation_id,operator_id,site_id,site_owner_id,registered_device_id,device_policy_id,occurred_at)
 SELECT 'registered_device_connection',NEW.id,NEW.run_id,NEW.participant_id,ce.enrollment_id,ce.person_id,ce.operation_id,o.operator_id,s.id,s.owner_id,dev.id,pol.id,NEW.connected_at
 FROM public.session_participants p JOIN public.class_enrollments ce ON ce.id=p.class_enrollment_id
 JOIN public.session_delivery_runs r ON r.id=NEW.run_id AND r.session_id=p.session_id
 JOIN public.operations o ON o.id=ce.operation_id
 JOIN public.site_device_registrations dev ON dev.id=NEW.registered_device_id
 JOIN public.site_device_policies pol ON pol.id=NEW.device_policy_id AND pol.site_id=dev.site_id
 JOIN public.sites s ON s.id=dev.site_id
 WHERE p.id=NEW.participant_id AND pol.valid_from<=NEW.connected_at AND (pol.valid_to IS NULL OR pol.valid_to>NEW.connected_at)
 AND EXISTS(SELECT 1 FROM public.operation_sites os WHERE os.operation_id=ce.operation_id AND os.site_id=s.id AND os.valid_from<=NEW.connected_at AND (os.valid_to IS NULL OR os.valid_to>NEW.connected_at));
 RETURN NEW;
END $device$;
CREATE FUNCTION becomuna_auth.capture_run_facilitator_location() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $run$
BEGIN
 IF NEW.state<>'running' OR NEW.started_at IS NULL THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND OLD.state='running' THEN RETURN NEW; END IF;
 INSERT INTO public.instruction_location_evidence(evidence_kind,run_id,duty_event_id,person_id,operation_id,operator_id,site_id,site_owner_id,space_id,block_id,occurred_at)
 SELECT 'facilitator_check_in_at_run_start',NEW.id,de.id,NEW.facilitator_id,o.id,o.operator_id,s.id,s.owner_id,sp.id,b.id,NEW.started_at
 FROM public.class_sessions cs JOIN public.classes c ON c.id=cs.class_id JOIN public.deployments d ON d.id=c.deployment_id
 JOIN public.operations o ON o.id=d.operation_id
 JOIN public.supervision_blocks b ON b.event_id=cs.event_id AND b.operation_id=o.id
 JOIN public.spaces sp ON sp.id=b.space_id JOIN public.sites s ON s.id=sp.site_id
 JOIN public.supervision_staff ss ON ss.block_id=b.id AND ss.person_id=NEW.facilitator_id AND ss.role='primary'
 JOIN public.staff_assignments sa ON sa.id=ss.staff_assignment_id AND sa.person_id=ss.person_id AND sa.operation_id=o.id
 JOIN LATERAL (SELECT x.id,x.kind FROM public.supervision_duty_events x WHERE x.supervision_staff_id=ss.id AND x.occurred_at<=NEW.started_at ORDER BY x.occurred_at DESC,x.id DESC LIMIT 1) de ON de.kind='check_in'
 WHERE cs.id=NEW.session_id AND s.kind='physical' AND sp.kind<>'virtual'
 AND ss.assigned_at<=NEW.started_at AND (ss.released_at IS NULL OR ss.released_at>NEW.started_at)
 AND sa.valid_from<=NEW.started_at AND (sa.valid_to IS NULL OR sa.valid_to>NEW.started_at)
 AND EXISTS(SELECT 1 FROM public.operation_sites os WHERE os.operation_id=o.id AND os.site_id=s.id AND os.valid_from<=NEW.started_at AND (os.valid_to IS NULL OR os.valid_to>NEW.started_at));
 RETURN NEW;
END $run$;
CREATE FUNCTION becomuna_auth.protect_instruction_location() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $protect$
BEGIN RAISE EXCEPTION 'instruction location evidence is append only' USING ERRCODE='check_violation'; END $protect$;
REVOKE ALL ON FUNCTION becomuna_auth.capture_room_location(),becomuna_auth.capture_registered_device_location(),becomuna_auth.capture_run_facilitator_location(),becomuna_auth.protect_instruction_location() FROM PUBLIC,becomuna_app,becomuna_api_runtime;
CREATE TRIGGER physical_presence_capture_location AFTER INSERT OR UPDATE OF departed_at ON public.physical_presence FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_room_location();
CREATE TRIGGER session_device_capture_location AFTER INSERT ON public.session_device_connections FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_registered_device_location();
CREATE TRIGGER session_run_capture_facilitator_location AFTER INSERT OR UPDATE OF state ON public.session_delivery_runs FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_run_facilitator_location();
CREATE TRIGGER instruction_location_immutable BEFORE UPDATE OR DELETE ON public.instruction_location_evidence FOR EACH ROW EXECUTE FUNCTION becomuna_auth.protect_instruction_location();
