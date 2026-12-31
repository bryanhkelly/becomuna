-- 0286-finish-launch-and-retire-room: two actions whose results the model
-- already had but nothing could produce.
-- 1. The people who run a site's launch finish it, once the site's launch
--    approval is in force and no task is left. A finished launch takes no more
--    changes, and its answers stay readable.
-- 2. An organization retires a room it no longer uses, once no booking that is
--    still ahead holds it. Past bookings and records keep the room.
-- 3. A booking can't be made or moved to a time ahead in a retired room.
-- Existing tables; adds functions and one trigger, and changes no rows.

CREATE FUNCTION becomuna_auth.ws06_finish_launch(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_launch uuid
) RETURNS TABLE(id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE target uuid; workflow public.launch_workflows%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  target:=becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  SELECT * INTO workflow FROM public.launch_workflows w WHERE w.id=p_launch
    AND w.owner_id=p_organization AND w.operation_id=p_operation AND w.site_id=p_site FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'launch not found' USING ERRCODE='42501'; END IF;
  IF workflow.state<>'completed' THEN
    IF workflow.state NOT IN ('draft','in_progress') THEN
      RAISE EXCEPTION 'launch is closed' USING ERRCODE='23514';
    END IF;
    IF NOT coalesce((becomuna_auth.site_launch_approval_json(p_site)->>'inForce')::boolean,false) THEN
      RAISE EXCEPTION 'launch approval is not in force' USING ERRCODE='23514';
    END IF;
    IF EXISTS (SELECT 1 FROM public.work_tasks t
      WHERE t.launch_id=p_launch AND t.state NOT IN ('completed','cancelled')) THEN
      RAISE EXCEPTION 'launch tasks are not finished' USING ERRCODE='23514';
    END IF;
    PERFORM becomuna_auth.ws06_record_event(p_session,target,'launch.completed','launch_workflow',p_launch,
      jsonb_build_object('previousState',workflow.state,'state','completed'));
    UPDATE public.launch_workflows w SET state='completed' WHERE w.id=p_launch;
  END IF;
  RETURN QUERY SELECT p_launch,'completed'::text;
END $$;

-- The site's latest finished launch, so its answers can still be opened.
CREATE FUNCTION becomuna_auth.launch_find_completed(
  p_organization uuid, p_operation uuid, p_site uuid
) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  RETURN (SELECT w.id FROM public.launch_workflows w WHERE w.owner_id=p_organization
    AND w.operation_id=p_operation AND w.site_id=p_site AND w.state='completed'
    ORDER BY w.created_at DESC,w.id DESC LIMIT 1);
END $$;

-- Booking a room locks its row first, so a booking made at the same moment
-- either stops the room from being retired or finds it retired.
CREATE FUNCTION becomuna_auth.retire_space(
  p_session uuid, p_digest text, p_organization uuid, p_space uuid
) RETURNS TABLE(id uuid, site_id uuid, name text, kind text, status text, capacity integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE room public.spaces%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  SELECT sp.* INTO room FROM public.spaces sp JOIN public.sites s ON s.id=sp.site_id
    WHERE sp.id=p_space AND s.owner_id=p_organization FOR UPDATE OF sp;
  IF NOT FOUND THEN RAISE EXCEPTION 'room not found' USING ERRCODE='42501'; END IF;
  IF room.status<>'retired' THEN
    IF EXISTS (SELECT 1 FROM public.resource_reservations r
      WHERE r.space_id=p_space AND r.state IN ('held','confirmed') AND r.ends_at>now()) THEN
      RAISE EXCEPTION 'room still has bookings ahead' USING ERRCODE='23514';
    END IF;
    PERFORM becomuna_auth.ws06_record_event(p_session,
      (SELECT e.id FROM public.entity_refs e WHERE e.kind='site' AND e.site_id=room.site_id),
      'space.retired','space',p_space,
      jsonb_build_object('previousStatus',room.status,'status','retired'));
    UPDATE public.spaces sp SET status='retired' WHERE sp.id=p_space;
  END IF;
  RETURN QUERY SELECT room.id,room.site_id,room.name,room.kind,'retired'::text,room.capacity;
END $$;

-- A session that was never held keeps its past booking, and moving the session
-- to a new time moves the booking with it. Every booking command locks the room
-- first, so this reads the status the room has now.
CREATE FUNCTION becomuna_auth.keep_retired_room_free() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.state IN ('held','confirmed') AND NEW.ends_at>now()
    AND EXISTS (SELECT 1 FROM public.spaces sp WHERE sp.id=NEW.space_id AND sp.status='retired') THEN
    RAISE EXCEPTION 'room is retired' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER resource_reservations_retired_room BEFORE INSERT OR UPDATE ON public.resource_reservations
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.keep_retired_room_free();

REVOKE ALL ON FUNCTION becomuna_auth.keep_retired_room_free() FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_finish_launch(uuid,text,uuid,uuid,uuid,uuid),
  becomuna_auth.launch_find_completed(uuid,uuid,uuid),
  becomuna_auth.retire_space(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_finish_launch(uuid,text,uuid,uuid,uuid,uuid),
  becomuna_auth.launch_find_completed(uuid,uuid,uuid),
  becomuna_auth.retire_space(uuid,text,uuid,uuid) TO becomuna_app;
