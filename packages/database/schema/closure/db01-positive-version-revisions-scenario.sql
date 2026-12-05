-- Disposable fixture; writes rolled back.
DO $$
DECLARE org uuid; bp uuid:=gen_random_uuid(); def uuid:=gen_random_uuid(); rev integer;
BEGIN
 SELECT id INTO org FROM public.organizations LIMIT 1;
 IF org IS NULL THEN RAISE EXCEPTION 'missing fixture'; END IF;
 BEGIN
  INSERT INTO public.deployment_blueprints(id,owner_id,code,title) VALUES(bp,org,bp::text,'Synthetic blueprint');
  INSERT INTO public.credential_definitions(id,issuer_id,title) VALUES(def,org,'Synthetic credential');
  FOREACH rev IN ARRAY ARRAY[0,-1] LOOP
   BEGIN
    INSERT INTO public.deployment_blueprint_versions(id,blueprint_id,revision,state,configuration) VALUES(gen_random_uuid(),bp,rev,'draft','{}');
    RAISE EXCEPTION 'invalid blueprint revision accepted';
   EXCEPTION WHEN check_violation THEN NULL; END;
   BEGIN
    INSERT INTO public.credential_versions(id,definition_id,revision,requires_completion,requirements,state) VALUES(gen_random_uuid(),def,rev,true,'{}','draft');
    RAISE EXCEPTION 'invalid credential revision accepted';
   EXCEPTION WHEN check_violation THEN NULL; END;
  END LOOP;
  INSERT INTO public.deployment_blueprint_versions(id,blueprint_id,revision,state,configuration) VALUES(gen_random_uuid(),bp,1,'draft','{}'),(gen_random_uuid(),bp,2,'draft','{}');
  INSERT INTO public.credential_versions(id,definition_id,revision,requires_completion,requirements,state) VALUES(gen_random_uuid(),def,1,true,'{}','draft'),(gen_random_uuid(),def,2,true,'{}','draft');
  IF (SELECT count(*) FROM public.deployment_blueprint_versions WHERE blueprint_id=bp)<>2 OR (SELECT count(*) FROM public.credential_versions WHERE definition_id=def)<>2 THEN RAISE EXCEPTION 'revision readback failed'; END IF;
  RAISE EXCEPTION 'rollback fixture' USING ERRCODE='P1234';
 EXCEPTION WHEN SQLSTATE 'P1234' THEN NULL;
 END;
END $$;
