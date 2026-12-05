-- Candidate acceptance; install professional-profile-publication.sql on a disposable database first.
-- Roll back all fixture data. No production or shared-environment execution.
BEGIN;
DO $$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'professional profile acceptance requires disposable database';
  END IF;
END $$;

INSERT INTO public.organizations(id,name,status) VALUES
 ('f9100000-0000-4000-8000-000000000001','Profile fixture','active'),
 ('f9100000-0000-4000-8000-000000000002','Other fixture','active');
INSERT INTO public.persons(id,given_name,family_name,status) VALUES
 ('f9100000-0000-4000-8000-000000000003','Fixture','Teacher','active');
INSERT INTO public.sites(id,name,kind,timezone,status,owner_id) VALUES
 ('f9100000-0000-4000-8000-000000000004','Fixture site','virtual','UTC','active','f9100000-0000-4000-8000-000000000001'),
 ('f9100000-0000-4000-8000-000000000005','Other site','virtual','UTC','active','f9100000-0000-4000-8000-000000000002');
INSERT INTO public.entity_refs(id,site_id,kind) VALUES
 ('f9100000-0000-4000-8000-000000000006','f9100000-0000-4000-8000-000000000004','site'),
 ('f9100000-0000-4000-8000-000000000007','f9100000-0000-4000-8000-000000000005','site');
INSERT INTO public.websites(id,owner_id,name,status) VALUES
 ('f9100000-0000-4000-8000-000000000008','f9100000-0000-4000-8000-000000000001','Fixture site','active'),
 ('f9100000-0000-4000-8000-000000000009','f9100000-0000-4000-8000-000000000002','Other site','active');
INSERT INTO public.website_bindings(id,website_id,entity_id) VALUES
 ('f9100000-0000-4000-8000-000000000010','f9100000-0000-4000-8000-000000000008','f9100000-0000-4000-8000-000000000006'),
 ('f9100000-0000-4000-8000-000000000011','f9100000-0000-4000-8000-000000000009','f9100000-0000-4000-8000-000000000007');
INSERT INTO public.accounts(id,status) VALUES ('f9100000-0000-4000-8000-000000000020','active');
INSERT INTO public.account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES
 ('f9100000-0000-4000-8000-000000000021','f9100000-0000-4000-8000-000000000020','f9100000-0000-4000-8000-000000000003','self',now()-interval '1 hour');
INSERT INTO public.auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method) VALUES
 ('f9100000-0000-4000-8000-000000000022','f9100000-0000-4000-8000-000000000020',repeat('a',64),now()+interval '1 hour','f9100000-0000-4000-8000-000000000003','f9100000-0000-4000-8000-000000000021',now()-interval '1 hour',now(),'password');
INSERT INTO public.auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from) VALUES
 ('f9100000-0000-4000-8000-000000000023','f9100000-0000-4000-8000-000000000022','f9100000-0000-4000-8000-000000000020','f9100000-0000-4000-8000-000000000003','f9100000-0000-4000-8000-000000000021','self','self',now()-interval '1 hour');

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f9100000-0000-4000-8000-000000000003',true);
DO $$
DECLARE session_id uuid := 'f9100000-0000-4000-8000-000000000022';
        v1 uuid := 'f9100000-0000-4000-8000-000000000012';
        result record;
BEGIN
  SELECT * INTO result FROM becomuna_auth.save_my_professional_profile(
    session_id, repeat('a',64), v1, NULL, 'Fixture Teacher','Instructor','Approved biography',ARRAY['Leadership']);
  IF result.id IS DISTINCT FROM v1 OR result.revision IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'self-service profile creation failed';
  END IF;
  SELECT * INTO result FROM becomuna_auth.save_my_professional_profile(
    session_id, repeat('a',64), v1, NULL, 'Fixture Teacher','Instructor','Approved biography',ARRAY['Leadership']);
  IF result.revision IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'profile replay failed'; END IF;
  BEGIN
    PERFORM becomuna_auth.save_my_professional_profile(
      session_id, repeat('a',64), v1, NULL, 'Fixture Teacher','Instructor','Changed replay',ARRAY['Leadership']);
    RAISE EXCEPTION 'changed replay succeeded';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.save_my_professional_profile(
      session_id, repeat('a',64),'f9100000-0000-4000-8000-000000000099',NULL,
      'Fixture Teacher','Instructor','Stale write',ARRAY['Leadership']);
    RAISE EXCEPTION 'stale write succeeded';
  EXCEPTION WHEN serialization_failure THEN NULL;
  END;
  SELECT * INTO result FROM becomuna_auth.my_professional_profile(session_id,repeat('a',64));
  IF result.id IS DISTINCT FROM v1 OR result.biography IS DISTINCT FROM 'Approved biography' THEN
    RAISE EXCEPTION 'self profile readback failed';
  END IF;
END $$;
RESET ROLE;
-- An unrelated website-story consent must not authorize professional publication.
INSERT INTO public.consent_scopes(id,controller_id,scope_id,purpose,policy_version) VALUES
 ('f9100000-0000-4000-8000-000000000014','f9100000-0000-4000-8000-000000000001','f9100000-0000-4000-8000-000000000006','website_publication','v1');
INSERT INTO public.consents(id,subject_id,actor_id,purpose,policy_revision,decision,recorded_at,consent_scope_id)
VALUES ('f9100000-0000-4000-8000-000000000018','f9100000-0000-4000-8000-000000000003','f9100000-0000-4000-8000-000000000003','website_publication','v1','granted',clock_timestamp(),'f9100000-0000-4000-8000-000000000014');
DO $$
BEGIN
  IF becomuna_auth.professional_profile_consent_projection(
     'f9100000-0000-4000-8000-000000000008',
     '{"profileVersionId":"f9100000-0000-4000-8000-000000000012","consentId":"f9100000-0000-4000-8000-000000000018","role":"faculty"}'
  ) IS NOT NULL THEN RAISE EXCEPTION 'unrelated site consent authorized professional publication'; END IF;
END $$;
SET LOCAL ROLE becomuna_app;
DO $$
DECLARE session_id uuid := 'f9100000-0000-4000-8000-000000000022';
        website uuid := 'f9100000-0000-4000-8000-000000000008';
        version_id uuid := 'f9100000-0000-4000-8000-000000000012';
        consent_id uuid := 'f9100000-0000-4000-8000-000000000015';
BEGIN
  BEGIN
    PERFORM becomuna_auth.grant_my_professional_profile_publication(
      session_id,repeat('a',64),website,version_id,consent_id,NULL,false);
    RAISE EXCEPTION 'publication without explicit acceptance succeeded';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF becomuna_auth.grant_my_professional_profile_publication(
      session_id,repeat('a',64),website,version_id,consent_id,NULL,true) IS DISTINCT FROM consent_id
     OR becomuna_auth.grant_my_professional_profile_publication(
      session_id,repeat('a',64),website,version_id,consent_id,NULL,true) IS DISTINCT FROM consent_id THEN
    RAISE EXCEPTION 'publication grant or replay failed';
  END IF;
  BEGIN
    PERFORM becomuna_auth.grant_my_professional_profile_publication(
      session_id,repeat('a',64),website,version_id,
      'f9100000-0000-4000-8000-000000000019',NULL,true);
    RAISE EXCEPTION 'stale consent replacement succeeded';
  EXCEPTION WHEN serialization_failure THEN NULL;
  END;
END $$;
SELECT * FROM becomuna_auth.save_my_professional_profile(
  'f9100000-0000-4000-8000-000000000022',repeat('a',64),
  'f9100000-0000-4000-8000-000000000013','f9100000-0000-4000-8000-000000000012',
  'Fixture Teacher','Updated title','New biography',ARRAY['Leadership']);
RESET ROLE;

DO $$
DECLARE website uuid := 'f9100000-0000-4000-8000-000000000008';
        other_website uuid := 'f9100000-0000-4000-8000-000000000009';
        selection jsonb := '{"profileVersionId":"f9100000-0000-4000-8000-000000000012","consentId":"f9100000-0000-4000-8000-000000000015","role":"faculty"}';
        content jsonb; published jsonb;
BEGIN
  content := jsonb_build_object('identity','Fixture','featuredProfileSelections',jsonb_build_array(selection));
  published := becomuna_auth.ws06_disclosable_website_content(website,content);
  IF published->'featuredPeople'->0->>'title' IS DISTINCT FROM 'Instructor'
     OR published ? 'featuredProfileSelections'
     OR published->'featuredPeople'->0 ? 'consentId'
     OR published->'featuredPeople'->0 ? 'personId' THEN
    RAISE EXCEPTION 'pinned public projection failed';
  END IF;
  IF becomuna_auth.ws06_disclosable_website_content(other_website,content) ? 'featuredPeople' THEN
    RAISE EXCEPTION 'foreign publication scope leaked';
  END IF;
  IF becomuna_auth.professional_profile_website_projection(website,
     selection || '{"profileVersionId":"f9100000-0000-4000-8000-000000000013"}') IS NOT NULL THEN
    RAISE EXCEPTION 'newer profile was disclosed with earlier consent';
  END IF;
  IF becomuna_auth.professional_profile_website_projection(website,selection || '{"birthDate":"2000-01-01"}') IS NOT NULL
     OR becomuna_auth.professional_profile_website_projection(website,selection - 'consentId') IS NOT NULL
     OR becomuna_auth.professional_profile_website_projection(website,'null') IS NOT NULL THEN
    RAISE EXCEPTION 'malformed selection was disclosed';
  END IF;
  IF becomuna_auth.ws06_disclosable_website_content(website,'{"featuredPeople":[{"displayName":"injected"}]}') ? 'featuredPeople' THEN
    RAISE EXCEPTION 'untrusted direct projection was disclosed';
  END IF;
  IF has_table_privilege('becomuna_app','public.professional_profile_versions','SELECT')
     OR has_table_privilege('becomuna_app','public.professional_profile_versions','INSERT')
     OR has_table_privilege('becomuna_app','public.professional_profile_publication_releases','SELECT')
     OR has_function_privilege('becomuna_app','becomuna_auth.release_my_professional_profile(uuid,text,uuid,uuid,uuid)','EXECUTE')
     OR has_function_privilege('becomuna_app','becomuna_auth.professional_profile_website_projection(uuid,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'private profile storage or resolver accessible directly';
  END IF;
END $$;

-- Withdrawal must be an authenticated command, not a direct update.
SET LOCAL ROLE becomuna_app;
SELECT becomuna_auth.revoke_my_professional_profile_publication(
  'f9100000-0000-4000-8000-000000000022',repeat('a',64),
  'f9100000-0000-4000-8000-000000000015','f9100000-0000-4000-8000-000000000016');
SELECT becomuna_auth.revoke_my_professional_profile_publication(
  'f9100000-0000-4000-8000-000000000022',repeat('a',64),
  'f9100000-0000-4000-8000-000000000015','f9100000-0000-4000-8000-000000000016');
RESET ROLE;
DO $$
BEGIN
  IF becomuna_auth.ws06_disclosable_website_content(
    'f9100000-0000-4000-8000-000000000008',
    '{"featuredProfileSelections":[{"profileVersionId":"f9100000-0000-4000-8000-000000000012","consentId":"f9100000-0000-4000-8000-000000000015","role":"faculty"}]}'
  ) ? 'featuredPeople' THEN
    RAISE EXCEPTION 'revoked profile remained visible';
  END IF;
END $$;
ROLLBACK;
