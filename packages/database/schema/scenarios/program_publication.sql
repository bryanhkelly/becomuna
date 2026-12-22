-- 0172 Program page, review and publication. A configured draft's page stays
-- within its limits and is frozen once the version leaves draft, the review
-- derives obligations with their reasons, a review is current only for the
-- answers it confirmed, and a release records registration and the live page
-- consistently. Only the commands write them. Uses the fixtures of
-- program_configuration.sql (deployment 1500). Rolled back.
\set ON_ERROR_STOP on
BEGIN;

UPDATE program_versions SET state='draft' WHERE id=(
  SELECT ov.program_version_id FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id
  WHERE d.id='00000000-0000-4000-8000-000000001500');
INSERT INTO program_version_settings(program_version_id,organization_id,audience,minor_basis,minor_bands,min_age,created_by,updated_by)
SELECT ov.program_version_id,op.operator_id,'minors','age','{age_8_10}',0,
  '00000000-0000-4000-8000-00000000000c','00000000-0000-4000-8000-00000000000c'
FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id JOIN operations op ON op.id=d.operation_id
WHERE d.id='00000000-0000-4000-8000-000000001500';
CREATE TEMP TABLE publication_target AS
  SELECT ov.program_version_id AS id FROM deployments d JOIN offering_versions ov ON ov.id=d.offering_version_id
  WHERE d.id='00000000-0000-4000-8000-000000001500';

-- Unwritten until the step is saved.
DO $$ BEGIN
 IF (SELECT page_headline IS NOT NULL OR cardinality(page_highlights) > 0 OR reviewed_revision IS NOT NULL
     FROM program_version_settings WHERE program_version_id=(SELECT id FROM publication_target))
 THEN RAISE EXCEPTION 'page or review answered before the steps'; END IF;
END $$;

-- The page: a headline with its summary, short trimmed highlights.
DO $$ BEGIN BEGIN UPDATE program_version_settings SET page_headline='Robots' WHERE program_version_id=(SELECT id FROM publication_target);
  RAISE EXCEPTION 'a headline without a summary accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%page_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET page_headline=' Robots ',page_summary='Build robots.' WHERE program_version_id=(SELECT id FROM publication_target);
  RAISE EXCEPTION 'an untrimmed headline accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%page_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET page_headline='Robots',page_summary='Build robots.',page_highlights='{" padded "}' WHERE program_version_id=(SELECT id FROM publication_target);
  RAISE EXCEPTION 'an untrimmed highlight accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%highlights are invalid%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN UPDATE program_version_settings SET page_headline='Robots',page_summary='Build robots.',page_highlights='{a,b,c,d,e,f,g}' WHERE program_version_id=(SELECT id FROM publication_target);
  RAISE EXCEPTION 'a seventh highlight accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%page_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN INSERT INTO program_version_page_sections(id,program_version_id,heading,body,position)
  VALUES ('00000000-0000-4000-8000-000000003b01',(SELECT id FROM publication_target),'Days','Tuesdays.',9);
  RAISE EXCEPTION 'a ninth section accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%page_sections_position_check%' THEN RAISE; END IF; END; END $$;
DO $$ BEGIN BEGIN INSERT INTO program_version_page_questions(id,program_version_id,question,answer,position)
  VALUES ('00000000-0000-4000-8000-000000003b02',(SELECT id FROM publication_target),'Bring?','',1);
  RAISE EXCEPTION 'an empty answer accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%page_questions_text_check%' THEN RAISE; END IF; END; END $$;
-- A review confirms a revision the settings have reached.
DO $$ BEGIN BEGIN UPDATE program_version_settings SET reviewed_revision=revision+1,reviewed_at=now(),
  reviewed_by='00000000-0000-4000-8000-00000000000c' WHERE program_version_id=(SELECT id FROM publication_target);
  RAISE EXCEPTION 'a review of a future revision accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%review_check%' THEN RAISE; END IF; END; END $$;

-- A written page and the obligations that follow from the answers.
UPDATE program_version_settings SET page_headline='Robots after school',page_summary='Young makers build robots.',
  page_highlights='{"Small teams"}',attendance_style='daily_sign_in_out',learners_per_adult=8,
  admission='application',commitment='full_program',capacity=16,waitlist=true,
  price_model='tuition',price_amount=240,currency='USD',refund_policy='full_before_start',
  funding_sources='{esa}'
WHERE program_version_id=(SELECT id FROM publication_target);
INSERT INTO program_version_page_sections(id,program_version_id,heading,body,position)
VALUES ('00000000-0000-4000-8000-000000003b03',(SELECT id FROM publication_target),'What they do','Build and test robots.',1);
DO $$ DECLARE review jsonb := becomuna_auth.program_review_json((SELECT id FROM publication_target));
  ids text[]; BEGIN
 SELECT array_agg(o->>'id') INTO ids FROM jsonb_array_elements(review->'organization' || review->'families' || review->'acknowledgements') o;
 IF NOT ids @> ARRAY['staff_screening','sign_in_out','staffing_ratio','funding_esa','birth_date','guardian_contact',
                     'authorized_pickup','application','guardian_consent','refund_terms','waitlist']
  OR EXISTS (SELECT 1 FROM jsonb_array_elements(review->'organization' || review->'families' || review->'acknowledgements') o
             WHERE o->>'reason' NOT LIKE 'Because %')
  OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(review->'claims') c WHERE c->>'id' = 'funding_esa')
  OR review->>'current' IS NOT NULL
 THEN RAISE EXCEPTION 'the review does not derive the obligations: %', review; END IF;
 IF jsonb_array_length(becomuna_auth.program_settings_json((SELECT id FROM publication_target))->'page'->'sections') <> 1
 THEN RAISE EXCEPTION 'the settings read does not show the page'; END IF;
END $$;

-- Once the version leaves draft its page is frozen.
UPDATE program_versions SET state='published',published_at=coalesce(published_at,now()) WHERE id=(SELECT id FROM publication_target);
DO $$ BEGIN BEGIN DELETE FROM program_version_page_sections WHERE id='00000000-0000-4000-8000-000000003b03';
  RAISE EXCEPTION 'published page section removed'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%frozen once the version leaves draft%' THEN RAISE; END IF; END; END $$;

-- A release opens registration and puts the page live only with who and when.
DO $$ BEGIN BEGIN INSERT INTO program_version_releases(program_version_id,organization_id,offering_id,offering_version_id,
    published_at,published_by,registration_open)
  SELECT s.program_version_id,s.organization_id,ov.offering_id,ov.id,now(),'00000000-0000-4000-8000-00000000000c',true
  FROM program_version_settings s JOIN offering_versions ov ON ov.program_version_id=s.program_version_id
  WHERE s.program_version_id=(SELECT id FROM publication_target) LIMIT 1;
  RAISE EXCEPTION 'open registration without who and when accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%releases_registration_check%' THEN RAISE; END IF; END; END $$;

-- Only the commands write them; the application role reads nothing directly.
DO $$ BEGIN
 IF has_table_privilege('becomuna_app','program_version_page_sections','SELECT')
  OR has_table_privilege('becomuna_app','program_version_page_questions','INSERT')
  OR has_table_privilege('becomuna_app','program_version_releases','SELECT')
  OR has_function_privilege('becomuna_app','becomuna_auth.program_review_json(uuid)','EXECUTE')
  OR has_function_privilege('becomuna_app','becomuna_auth.lock_program_release_for_change(uuid,uuid,integer)','EXECUTE')
  OR NOT has_function_privilege('becomuna_app','becomuna_auth.set_program_page(uuid,text,uuid,uuid,integer,jsonb,uuid)','EXECUTE')
  OR NOT has_function_privilege('becomuna_app','becomuna_auth.confirm_program_review(uuid,text,uuid,uuid,integer,uuid,uuid)','EXECUTE')
  OR NOT has_function_privilege('becomuna_app','becomuna_auth.publish_configured_program(uuid,text,uuid,uuid,integer,uuid)','EXECUTE')
  OR NOT has_function_privilege('becomuna_app','becomuna_auth.set_program_registration(uuid,text,uuid,uuid,integer,boolean,uuid)','EXECUTE')
  OR NOT has_function_privilege('becomuna_app','becomuna_auth.set_program_page_live(uuid,text,uuid,uuid,integer,boolean,uuid)','EXECUTE')
  OR NOT has_function_privilege('becomuna_app','becomuna_auth.public_program_page(uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'program page, review and publication privileges are wrong'; END IF;
END $$;
-- A program whose page is not live has no public page. The program id is
-- looked up first: the application role reads neither table.
SELECT set_config('becomuna_test.publication_program', program_id::text, true)
FROM program_versions WHERE id=(SELECT id FROM publication_target);
SET ROLE becomuna_app;
DO $$ BEGIN
 IF becomuna_auth.public_program_page(current_setting('becomuna_test.publication_program')::uuid) IS NOT NULL
 THEN RAISE EXCEPTION 'a page that is not live is public'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
\echo 'program page, review and publication passed (rolled back)'
