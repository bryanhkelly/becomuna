-- Run on disposable canonical fixture database after candidate installation.
DO $$
DECLARE p uuid; o uuid; x uuid:=gen_random_uuid();
BEGIN
 SELECT id INTO p FROM public.persons LIMIT 1;
 SELECT id INTO o FROM public.operations LIMIT 1;
 IF p IS NULL OR o IS NULL THEN RAISE EXCEPTION 'missing fixture'; END IF;
 BEGIN
  INSERT INTO public.accommodations(id,person_id,operation_id,details,valid_from,valid_to)
  VALUES(x,p,o,'{}',now(),now()-interval '1 day');
  RAISE EXCEPTION 'invalid interval accepted';
 EXCEPTION WHEN check_violation THEN NULL;
 END;
 BEGIN
  INSERT INTO public.accommodations(id,person_id,operation_id,details,valid_from,valid_to)
  VALUES(x,p,o,'{}',now(),now());
  RAISE EXCEPTION 'zero interval accepted';
 EXCEPTION WHEN check_violation THEN NULL;
 END;
 BEGIN
  INSERT INTO public.accommodations(id,person_id,operation_id,details,valid_from,valid_to)
  VALUES(x,p,o,'{}',now(),NULL);
  UPDATE public.accommodations SET valid_to=valid_from+interval '1 day' WHERE id=x;
  IF NOT EXISTS (SELECT 1 FROM public.accommodations WHERE id=x AND valid_to>valid_from) THEN
   RAISE EXCEPTION 'valid update missing';
  END IF;
  RAISE EXCEPTION 'rollback fixture' USING ERRCODE='P1234';
 EXCEPTION WHEN SQLSTATE 'P1234' THEN NULL;
 END;
END $$;
