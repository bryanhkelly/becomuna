-- Marketplace records for the disposable browser database, applied after the
-- standard synthetic layers: curriculum Harbor may offer, one listing proposed
-- to Harbor, one offer Harbor may buy, and an accepted partner of each.
BEGIN;
DO $seed$
DECLARE
  harbor uuid:='10000000-0000-4000-8000-000000000013';
  northstar uuid:='10000000-0000-4000-8000-000000000018';
  northbridge uuid:='10000000-0000-4000-8000-000000000016';
  leader uuid:='10000000-0000-4000-8000-000000001007';
  item record; course uuid; cv uuid; program uuid; pv uuid; offering uuid; ov uuid; price uuid;
  partner_type uuid;
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'marketplace browser seed requires a disposable database';
  END IF;
  SELECT id INTO partner_type FROM relationship_types WHERE source_kind='organization' AND target_kind='organization' ORDER BY code LIMIT 1;
  IF partner_type IS NULL THEN
    partner_type:=gen_random_uuid();
    INSERT INTO relationship_types(id,code,source_kind,target_kind) VALUES(partner_type,'browser_distribution','organization','organization');
  END IF;
  INSERT INTO relationships(id,source_id,target_id,type_id,state,proposed_by,accepted_by,valid_from)
  SELECT gen_random_uuid(),s.id,t.id,partner_type,'accepted',leader,leader,now()-interval '1 day'
  FROM entity_refs s, entity_refs t
  WHERE s.kind='organization' AND t.kind='organization'
    AND s.organization_id=harbor AND t.organization_id=northbridge;
  INSERT INTO currencies(id,code,minor_units) VALUES(gen_random_uuid(),'USD',2) ON CONFLICT DO NOTHING;
  FOR item IN SELECT * FROM (VALUES
      ('Harbor marine science',harbor,NULL::uuid,NULL::text),
      ('Northstar algebra',northstar,harbor,'draft'),
      ('Northstar geometry',northstar,northbridge,'active')
    ) AS v(title,supplier,distributor,state)
  LOOP
    course:=gen_random_uuid(); cv:=gen_random_uuid(); program:=gen_random_uuid(); pv:=gen_random_uuid();
    offering:=gen_random_uuid(); ov:=gen_random_uuid(); price:=gen_random_uuid();
    INSERT INTO courses(id,publisher_id,title) VALUES(course,item.supplier,item.title);
    INSERT INTO course_versions(id,course_id,revision,title,state) VALUES(cv,course,1,item.title,'draft');
    INSERT INTO content_manifests(id,course_version_id,digest,approved_by,published_at)
      VALUES(gen_random_uuid(),cv,md5(cv::text)||md5(cv::text),leader,now()-interval '1 hour');
    INSERT INTO publication_review_decisions(id,course_version_id,reviewer_id,decision,claim_key,decided_at)
      VALUES(gen_random_uuid(),cv,leader,'approved','curriculum',now()-interval '1 hour');
    UPDATE course_versions SET state='published',published_at=now()-interval '1 hour' WHERE id=cv;
    INSERT INTO programs(id,publisher_id,title,status) VALUES(program,item.supplier,item.title||' for schools','active');
    INSERT INTO program_versions(id,program_id,revision,description,configuration,state,published_at)
      VALUES(pv,program,1,'Curriculum license.','{}','draft',NULL);
    UPDATE program_versions SET state='published',published_at=now() WHERE id=pv;
    INSERT INTO offerings(id,program_id,title,status) VALUES(offering,program,item.title||' license','available');
    INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state)
      VALUES(ov,offering,pv,1,'{}','draft');
    INSERT INTO offering_courses(id,offering_version_id,course_version_id,required,position)
      VALUES(gen_random_uuid(),ov,cv,true,1);
    UPDATE offering_versions SET state='published',published_at=now() WHERE id=ov;
    INSERT INTO prices(id,offering_version_id,amount,currency,valid_from)
      VALUES(price,ov,0,'USD',now()-interval '1 hour');
    IF item.distributor IS NOT NULL THEN
      INSERT INTO distribution_agreements(id,offering_version_id,distributor_id,valid_from,terms,state,
        curriculum_proposed_by,curriculum_accepted_by,curriculum_accepted_at)
      VALUES(gen_random_uuid(),ov,item.distributor,now()-interval '1 hour',jsonb_build_object(
        'kind','curriculum_distribution_v1','offeringVersionId',ov,'courseVersionId',cv,
        'supplierId',item.supplier,'distributorId',item.distributor,'usage','organization_instruction',
        'audience','all_active_organizations','licenseValidTo',NULL,'priceId',price,'unitAmount',0::numeric(18,6),
        'currency','USD','revenueShareAgreementId',NULL,'supplierShareBps',NULL),item.state,leader,
        CASE WHEN item.state='active' THEN leader END,CASE WHEN item.state='active' THEN now() END);
    END IF;
  END LOOP;
  -- One file Harbor gives its families in Discover, where its school runs.
  IF NOT EXISTS (SELECT 1 FROM operations WHERE id='10000000-0000-4000-8000-000000003001') THEN RETURN; END IF;
  program:=gen_random_uuid(); pv:=gen_random_uuid(); offering:=gen_random_uuid(); ov:=gen_random_uuid(); cv:=gen_random_uuid();
  INSERT INTO programs(id,publisher_id,title,status) VALUES(program,harbor,'Fractions practice pack','active');
  INSERT INTO program_versions(id,program_id,revision,description,configuration,state)
    VALUES(pv,program,1,'Forty practice pages with answers, for grades 4 and 5.','{}','draft');
  UPDATE program_versions SET state='published',published_at=now() WHERE id=pv;
  INSERT INTO offerings(id,program_id,title,status) VALUES(offering,program,'Fractions practice pack','available');
  INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES(ov,offering,pv,1,'{}','draft');
  UPDATE offering_versions SET state='published',published_at=now() WHERE id=ov;
  INSERT INTO prices(id,offering_version_id,amount,currency,valid_from) VALUES(gen_random_uuid(),ov,0,'USD',now()-interval '1 hour');
  INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state)
    VALUES(cv,harbor,'fixture-materials/fractions','application/pdf',md5('fractions')||md5('fractions'),'restricted');
  INSERT INTO material_listings(id,offering_version_id,operation_id,asset_id,file_name,created_by)
    VALUES(gen_random_uuid(),ov,'10000000-0000-4000-8000-000000003001',cv,'fractions-practice.pdf',leader);
  -- Two tutoring sessions Harbor sells, and a teacher who may give them.
  program:=gen_random_uuid(); pv:=gen_random_uuid(); offering:=gen_random_uuid(); ov:=gen_random_uuid();
  INSERT INTO programs(id,publisher_id,title,status) VALUES(program,harbor,'Fractions tutoring','active');
  INSERT INTO program_versions(id,program_id,revision,description,configuration,state)
    VALUES(pv,program,1,'One to one help with fractions, for grades 4 and 5.','{}','draft');
  UPDATE program_versions SET state='published',published_at=now() WHERE id=pv;
  INSERT INTO offerings(id,program_id,title,status) VALUES(offering,program,'Fractions tutoring','available');
  INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES(ov,offering,pv,1,'{}','draft');
  UPDATE offering_versions SET state='published',published_at=now() WHERE id=ov;
  INSERT INTO prices(id,offering_version_id,amount,currency,valid_from) VALUES(gen_random_uuid(),ov,0,'USD',now()-interval '1 hour');
  INSERT INTO tutoring_packages(id,offering_version_id,operation_id,session_count,session_minutes,created_by)
    VALUES(gen_random_uuid(),ov,'10000000-0000-4000-8000-000000003001',2,45,leader);
  INSERT INTO professional_qualifications(id,person_id,organization_id,kind,title,issuer,valid_from,state,recorded_by,verified_by,verified_at)
  SELECT gen_random_uuid(),'10000000-0000-4000-8000-000000001003',harbor,kind,title,'State',now()-interval '1 day','verified',leader,leader,now()
  FROM (VALUES('certification','Mathematics teaching'),('clearance','Background check')) q(kind,title);
  INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
  SELECT gen_random_uuid(),g.guardian_id,g.dependent_id,'{"purchase":true}',g.verified_by,now()-interval '1 hour'
  FROM guardian_authorities g WHERE g.dependent_id='10000011-0000-4000-8000-000000000020';
END $seed$;
COMMIT;
