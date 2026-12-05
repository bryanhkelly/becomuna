-- Disposable synthetic fixture; all scenario writes rolled back.
DO $$
DECLARE o uuid; other_o uuid:=gen_random_uuid(); org uuid; ev uuid:=gen_random_uuid(); other_ev uuid:=gen_random_uuid(); cal uuid:=gen_random_uuid(); other_cal uuid:=gen_random_uuid(); enr uuid; dep uuid; trip uuid:=gen_random_uuid(); foreign_trip uuid:=gen_random_uuid(); participant uuid:=gen_random_uuid();
BEGIN
 SELECT e.id,e.deployment_id,d.operation_id INTO enr,dep,o FROM public.enrollments e JOIN public.deployments d ON d.id=e.deployment_id LIMIT 1;
 SELECT operator_id INTO org FROM public.operations WHERE id=o;
 IF enr IS NULL THEN RAISE EXCEPTION 'missing fixture'; END IF;
 BEGIN
  INSERT INTO public.operations(id,operator_id,name,kind,status) VALUES(other_o,org,'Synthetic DB01 trip','school','active');
  INSERT INTO public.calendars(id,operation_id,name,timezone) VALUES(cal,o,'Synthetic trip calendar','UTC'),(other_cal,other_o,'Synthetic foreign trip calendar','UTC');
  INSERT INTO public.calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES(ev,cal,'Synthetic trip','field_trip',now(),now()+interval '1 hour','scheduled'),(other_ev,other_cal,'Synthetic foreign trip','field_trip',now(),now()+interval '1 hour','scheduled');
  INSERT INTO public.field_trips(id,operation_id,event_id,destination,state) VALUES(trip,o,ev,'Synthetic destination','planned'),(foreign_trip,other_o,other_ev,'Synthetic foreign destination','planned');
  BEGIN
   INSERT INTO public.field_trip_participants(id,trip_id,enrollment_id,state) VALUES(participant,foreign_trip,enr,'invited');
   RAISE EXCEPTION 'foreign operation accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  INSERT INTO public.field_trip_participants(id,trip_id,enrollment_id,state) VALUES(participant,trip,enr,'invited');
  IF NOT EXISTS (SELECT 1 FROM public.field_trip_participants WHERE id=participant AND deployment_id=dep AND operation_id=o) THEN RAISE EXCEPTION 'scope pins missing'; END IF;
  BEGIN
   UPDATE public.field_trips SET operation_id=other_o WHERE id=trip;
   RAISE EXCEPTION 'trip reparent accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
   UPDATE public.deployments SET operation_id=other_o WHERE id=dep;
   RAISE EXCEPTION 'deployment reparent accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  RAISE EXCEPTION 'rollback fixture' USING ERRCODE='P1234';
 EXCEPTION WHEN SQLSTATE 'P1234' THEN NULL; END;
END $$;
