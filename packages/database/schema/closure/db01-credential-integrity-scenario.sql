-- Disposable synthetic fixture; scenario writes rolled back.
DO $$
DECLARE p uuid; org uuid; outcome uuid; def uuid:=gen_random_uuid(); ver uuid:=gen_random_uuid(); iss uuid:=gen_random_uuid();
BEGIN
 SELECT ce.person_id,o.id INTO p,outcome FROM public.class_outcomes o JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id LIMIT 1;
 SELECT id INTO org FROM public.organizations LIMIT 1;
 IF p IS NULL OR org IS NULL THEN RAISE EXCEPTION 'missing fixture'; END IF;
 BEGIN
  INSERT INTO public.credential_definitions(id,issuer_id,title) VALUES(def,org,'Synthetic credential');
  INSERT INTO public.credential_versions(id,definition_id,revision,requires_completion,requirements,state) VALUES(ver,def,1,true,'{}','published');
  INSERT INTO public.credential_issuances(id,credential_version_id,person_id,issued_by,issued_at,snapshot,issuer_id,verification_code) VALUES(iss,ver,p,p,now(),'{}',org,iss::text);
  INSERT INTO public.credential_outcome_evidence(id,issuance_id,outcome_id) VALUES(gen_random_uuid(),iss,outcome);
  BEGIN
   INSERT INTO public.credential_outcome_evidence(id,issuance_id,outcome_id) VALUES(gen_random_uuid(),iss,outcome);
   RAISE EXCEPTION 'duplicate evidence accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
   UPDATE public.credential_issuances SET revoked_at=issued_at-interval '1 day',revoked_by=p,revocation_reason='synthetic' WHERE id=iss;
   RAISE EXCEPTION 'pre-issuance revocation accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE public.credential_issuances SET revoked_at=issued_at+interval '1 day',revoked_by=p,revocation_reason='synthetic' WHERE id=iss;
  IF (SELECT count(*) FROM public.credential_outcome_evidence WHERE issuance_id=iss)<>1 OR NOT EXISTS (SELECT 1 FROM public.credential_issuances WHERE id=iss AND revoked_at>issued_at) THEN RAISE EXCEPTION 'readback failed'; END IF;
  RAISE EXCEPTION 'rollback fixture' USING ERRCODE='P1234';
 EXCEPTION WHEN SQLSTATE 'P1234' THEN NULL; END;
END $$;
