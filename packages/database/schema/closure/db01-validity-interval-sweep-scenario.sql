-- Catalog and expression regression; does not establish business authorization.
DO $$
DECLARE t text; expr text; typ text; a text; b text; accepted boolean; expected boolean; checked integer:=0;
BEGIN
 FOREACH t IN ARRAY ARRAY['household_memberships','person_relationships','site_organizations','operation_sites','operation_authorities','relationships','role_assignments','authority_grants','content_licenses','course_adoptions','presentation_approvals','distribution_agreements','class_curriculum_adoptions','class_staff_assignments','class_grading_policies','academic_placements','professional_qualifications','staff_assignments','pickup_authorizations','custody_holds','medication_authorizations','media_releases','operating_authorizations','revenue_share_agreements','funding_awards','geographic_relationships','attribution_rules'] LOOP
  SELECT pg_get_expr(c.conbin,c.conrelid) INTO STRICT expr FROM pg_constraint c WHERE c.conrelid=format('public.%I',t)::regclass AND c.conname=t||'_positive_validity' AND c.convalidated;
  SELECT format_type(atttypid,atttypmod) INTO STRICT typ FROM pg_attribute WHERE attrelid=format('public.%I',t)::regclass AND attname='valid_from';
  FOR a,b,expected IN SELECT * FROM (VALUES ('2026-01-02'::text,'2026-01-01'::text,false),('2026-01-01','2026-01-01',false),('2026-01-01','2026-01-02',true),('2026-01-01',NULL,true),(NULL,'2026-01-02',true),(NULL,NULL,true)) v LOOP
   EXECUTE format('SELECT (%s) FROM (SELECT $1::%s AS valid_from,$2::%s AS valid_to) s',expr,typ,typ) INTO accepted USING a,b;
   IF accepted IS DISTINCT FROM expected THEN RAISE EXCEPTION 'unexpected interval result: % % %',t,a,b; END IF;
   checked:=checked+1;
  END LOOP;
 END LOOP;
 IF checked<>162 THEN RAISE EXCEPTION 'incomplete test'; END IF;
END $$;
