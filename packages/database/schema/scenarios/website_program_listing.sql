-- 0323 Website program listing. The published website lists exactly what its
-- previews list, each program's way in is read beside it, a program stays listed
-- after registration closes, and one by invitation, one whose registration never
-- opened and one that is over are never listed. Rolled back.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('f3230000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Listing school','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES (pg_temp.k(2),'Listing','Leader','active');
INSERT INTO sites(id,owner_id,name,kind,timezone,status) VALUES (pg_temp.k(3),pg_temp.k(1),'Main site','physical','UTC','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(4),pg_temp.k(1),'Listing operation','adult_learning','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES (pg_temp.k(5),pg_temp.k(4),pg_temp.k(3),now()-interval '1 day');
INSERT INTO entity_refs(id,site_id,kind) VALUES (pg_temp.k(6),pg_temp.k(3),'site');

-- Each program: its policy, and the state and dates of its class registration.
CREATE TEMP TABLE program_case(n int, title text, policy text, state text, opens timestamptz, closes timestamptz, class_ends timestamptz);
INSERT INTO program_case VALUES
  (10,'Open','open','open',now()-interval '2 days',now()+interval '9 days',NULL),
  (11,'Apply first','admission',NULL,NULL,NULL,NULL),
  (12,'Approval needed','approval',NULL,NULL,NULL,NULL),
  (13,'By invitation','invitation','open',now()-interval '2 days',NULL,NULL),
  (14,'Date passed','open','open',now()-interval '2 days',now()-interval '1 day',NULL),
  (15,'Closed by staff','open','closed',now()-interval '2 days',now(),NULL),
  (16,'Never opened','open','closed',now(),now(),NULL),
  (17,'Opens later','open','open',now()+interval '2 days',NULL,NULL),
  (18,'Class is over','open','open',now()-interval '2 days',NULL,now()-interval '1 hour');
INSERT INTO programs(id,publisher_id,title,status) SELECT pg_temp.k(n*100),pg_temp.k(1),title,'active' FROM program_case;
INSERT INTO program_versions(id,program_id,revision,description,configuration,state,published_at)
  SELECT pg_temp.k(n*100+1),pg_temp.k(n*100),1,title,'{}','published',now() FROM program_case;
INSERT INTO offerings(id,program_id,title,status) SELECT pg_temp.k(n*100+2),pg_temp.k(n*100),title,'available' FROM program_case;
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state,published_at)
  SELECT pg_temp.k(n*100+3),pg_temp.k(n*100+2),pg_temp.k(n*100+1),1,'{}','published',now() FROM program_case;
INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at,ends_at)
  SELECT pg_temp.k(n*100+4),pg_temp.k(4),pg_temp.k(n*100+3),title,'active',now()-interval '1 day',now()+interval '30 days' FROM program_case;
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,ends_at)
  SELECT pg_temp.k(n*100+5),pg_temp.k(n*100+4),title,'active','online_live',class_ends FROM program_case;
INSERT INTO registration_policies(id,deployment_id,revision,policy,chosen_by)
  SELECT pg_temp.k(n*100+6),pg_temp.k(n*100+4),1,policy,pg_temp.k(2) FROM program_case;
INSERT INTO registration_windows(id,deployment_id,class_id,opens_at,closes_at,audience,eligibility,state)
  SELECT pg_temp.k(n*100+7),pg_temp.k(n*100+4),pg_temp.k(n*100+5),opens,closes,'open','{}',state FROM program_case WHERE state IS NOT NULL;

INSERT INTO brands(id,owner_id,name) VALUES (pg_temp.k(20),pg_temp.k(1),'Listing brand');
INSERT INTO brand_versions(id,brand_id,revision,tokens,state) VALUES (pg_temp.k(21),pg_temp.k(20),1,'{}','published');
INSERT INTO websites(id,owner_id,name,status) VALUES (pg_temp.k(22),pg_temp.k(1),'Listing website','active');
INSERT INTO website_bindings(id,website_id,entity_id) VALUES (pg_temp.k(23),pg_temp.k(22),pg_temp.k(6));
INSERT INTO website_revisions(id,website_id,revision,template_version_id,brand_version_id,content,state)
  SELECT pg_temp.k(24),pg_temp.k(22),1,(SELECT id FROM website_template_versions ORDER BY id LIMIT 1),pg_temp.k(21),'{}','published';
INSERT INTO website_domains(id,website_id,hostname,state) VALUES (pg_temp.k(25),pg_temp.k(22),'listing.example.test','active');

DO $$
DECLARE published text[]; previewed text[]; steps text[];
BEGIN
  IF EXISTS (SELECT 1 FROM becomuna_auth.public_website_offerings('listing.example.test',48)) THEN
    RAISE EXCEPTION 'an unpublished website listed programs';
  END IF;
  INSERT INTO website_publications(id,website_revision_id,published_by,published_at,website_id)
    VALUES (pg_temp.k(26),pg_temp.k(24),pg_temp.k(2),now(),pg_temp.k(22));
  -- Publishing holds the address until launch approval; this site has it.
  UPDATE website_domains SET state='active' WHERE id=pg_temp.k(25);
  SELECT array_agg(title ORDER BY at) INTO published
    FROM becomuna_auth.public_website_offerings('LISTING.example.test',48) WITH ORDINALITY x(a,title,b,c,d,e,f,g,at);
  -- What a visitor can act on today comes first.
  IF published IS DISTINCT FROM ARRAY['Apply first','Approval needed','Open','Closed by staff','Date passed','Opens later'] THEN
    RAISE EXCEPTION 'the published website listed %', published;
  END IF;
  SELECT array_agg(title ORDER BY at) INTO previewed
    FROM becomuna_auth.website_open_offerings(pg_temp.k(1),NULL,pg_temp.k(3),48) WITH ORDINALITY x(a,title,b,c,d,e,f,g,at);
  IF previewed IS DISTINCT FROM published THEN
    RAISE EXCEPTION 'the preview listed % and the website %', previewed, published;
  END IF;
  -- Every listed program has a way in, or the reason there is none today.
  SELECT array_agg(s.step ORDER BY w.title) INTO steps
    FROM becomuna_auth.public_website_offerings('listing.example.test',48) w
    LEFT JOIN becomuna_auth.public_program_steps(ARRAY(SELECT deployment_id FROM becomuna_auth.public_website_offerings('listing.example.test',48))) s
      USING (deployment_id);
  IF steps IS DISTINCT FROM ARRAY['apply','ask_for_place','closed','closed','register','wait_until_open'] THEN
    RAISE EXCEPTION 'the ways in were %', steps;
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.public_website_offerings('listing.example.test',3)) <> 3 THEN
    RAISE EXCEPTION 'the limit was ignored';
  END IF;
  -- The button leads to the program's page, whose registration is off.
  IF becomuna_auth.public_deployment_program(pg_temp.k(1504)) IS NOT NULL THEN
    RAISE EXCEPTION 'a program without a live page had one';
  END IF;
  INSERT INTO program_version_releases(program_version_id,organization_id,offering_id,offering_version_id,published_at,published_by,page_live,page_changed_at,page_changed_by)
    VALUES (pg_temp.k(1501),pg_temp.k(1),pg_temp.k(1502),pg_temp.k(1503),now(),pg_temp.k(2),true,now(),pg_temp.k(2));
  IF becomuna_auth.public_deployment_program(pg_temp.k(1504)) IS DISTINCT FROM pg_temp.k(1500) THEN
    RAISE EXCEPTION 'a closed program lost its page';
  END IF;
  -- Cancelling the class takes a closed program away.
  UPDATE classes SET state='cancelled' WHERE id=pg_temp.k(1505);
  IF EXISTS (SELECT 1 FROM becomuna_auth.public_website_offerings('listing.example.test',48) WHERE title='Closed by staff') THEN
    RAISE EXCEPTION 'a cancelled class kept its program listed';
  END IF;
  -- Withdrawing the website ends the listing.
  UPDATE website_publications SET withdrawn_at=now() WHERE id=pg_temp.k(26);
  IF EXISTS (SELECT 1 FROM becomuna_auth.public_website_offerings('listing.example.test',48)) THEN
    RAISE EXCEPTION 'a withdrawn website listed programs';
  END IF;
END $$;

-- The helper that decides what staff closed is not an application function.
SET LOCAL ROLE becomuna_app;
DO $$
BEGIN
  PERFORM becomuna_auth.registration_was_open('closed',now(),now());
  RAISE EXCEPTION 'the application role called a private helper';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;

ROLLBACK;
\echo 'website program listing passed (rolled back)'
