-- Disposable fixture; rolls back all scenario records.
DO $$
DECLARE p uuid; q uuid; o uuid; plan uuid:=gen_random_uuid(); r uuid:=gen_random_uuid();
BEGIN
 SELECT id INTO p FROM persons ORDER BY id LIMIT 1;
 SELECT id INTO q FROM persons WHERE id<>p ORDER BY id LIMIT 1;
 SELECT id INTO o FROM operations LIMIT 1;
 IF q IS NULL OR o IS NULL THEN RAISE EXCEPTION 'missing fixture'; END IF;
 BEGIN
  INSERT INTO support_plans(id,person_id,operation_id,owner_id,state,goals)
  VALUES(plan,p,o,p,'draft','{}');
  BEGIN
   INSERT INTO support_referrals(id,person_id,operation_id,plan_id,referred_by,state,reason)
   VALUES(r,q,o,plan,p,'open','synthetic');
   RAISE EXCEPTION 'foreign subject accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  INSERT INTO support_referrals(id,person_id,operation_id,plan_id,referred_by,state,reason)
  VALUES(r,p,o,NULL,p,'open','synthetic');
  UPDATE support_referrals SET plan_id=plan WHERE id=r;
  IF NOT EXISTS (SELECT 1 FROM support_referrals WHERE id=r AND plan_id=plan) THEN
   RAISE EXCEPTION 'valid attachment missing';
  END IF;
  BEGIN
   UPDATE support_plans SET person_id=q WHERE id=plan;
   RAISE EXCEPTION 'reparent accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  RAISE EXCEPTION 'rollback fixture' USING ERRCODE='P1234';
 EXCEPTION WHEN SQLSTATE 'P1234' THEN NULL; END;
END $$;
