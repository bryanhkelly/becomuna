-- Disposable privacy fixture; run after consent-integrity-scenario.sql.
DO $fixture$
DECLARE r uuid; p uuid;
BEGIN
 r:=becomuna_auth.ensure_role('closure_privacy_guardian','Closure fixture guardian');
 PERFORM becomuna_auth.ensure_role_permission(r,'read_attendance');
 SELECT id INTO STRICT p FROM permissions WHERE code='read_attendance';
 INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES('040b0000-0000-4000-8000-000000000711','00000000-0000-4000-8000-00000000000e',r,'040b0000-0000-4000-8000-000000000401',now()-interval '1 hour');
 INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES('040b0000-0000-4000-8000-000000000712','00000000-0000-4000-8000-00000000000e','00000000-0000-4000-8000-00000000000b','{"attendance":true}','00000000-0000-4000-8000-00000000000c',now()-interval '1 hour');
 INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,purpose,basis,guardian_authority_id,valid_from,valid_to)
 VALUES('040b0000-0000-4000-8000-000000000713','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000e','040b0000-0000-4000-8000-000000000401','040b0000-0000-4000-8000-000000000711',p,'00000000-0000-4000-8000-00000000000c','attendance','guardian_authority','040b0000-0000-4000-8000-000000000712',now()-interval '1 minute',now()+interval '1 hour');
 BEGIN
 INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,purpose,basis,guardian_authority_id,valid_from,valid_to)
 VALUES('040b0000-0000-4000-8000-000000000714','00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-00000000000e','040b0000-0000-4000-8000-000000000401','040b0000-0000-4000-8000-000000000711',p,'00000000-0000-4000-8000-00000000000c','attendance','guardian_authority','040b0000-0000-4000-8000-000000000712',now()-interval '1 minute',now()+interval '1 hour');
 RAISE EXCEPTION 'foreign dependent authority accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'access grant guardian lineage mismatch' THEN RAISE; END IF; END;
 INSERT INTO individual_data_disclosures(id,subject_id,actor_id,recipient_person_id,scope_id,access_grant_id,purpose,data_categories,disclosed_at)
 VALUES('040b0000-0000-4000-8000-000000000715','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000c','00000000-0000-4000-8000-00000000000e','040b0000-0000-4000-8000-000000000401','040b0000-0000-4000-8000-000000000713','attendance','["attendance"]',now());
 BEGIN
 INSERT INTO individual_data_disclosures(id,subject_id,actor_id,recipient_person_id,scope_id,access_grant_id,purpose,data_categories,disclosed_at)
 VALUES('040b0000-0000-4000-8000-000000000716','00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-00000000000c','00000000-0000-4000-8000-00000000000e','040b0000-0000-4000-8000-000000000401','040b0000-0000-4000-8000-000000000713','attendance','["attendance"]',now());
 RAISE EXCEPTION 'foreign disclosure grant accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'disclosure access grant lineage mismatch' THEN RAISE; END IF; END;
 BEGIN
 INSERT INTO individual_data_disclosures(id,subject_id,actor_id,recipient_person_id,scope_id,consent_id,purpose,data_categories,disclosed_at)
 VALUES('040b0000-0000-4000-8000-000000000717','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000c','00000000-0000-4000-8000-00000000000e','040b0000-0000-4000-8000-000000000401','040b0000-0000-4000-8000-000000000707','marketing','["contact"]',now());
 RAISE EXCEPTION 'unrelated disclosure purpose accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'disclosure consent lineage mismatch' THEN RAISE; END IF; END;
 BEGIN UPDATE individual_data_disclosures SET data_categories='[]' WHERE id='040b0000-0000-4000-8000-000000000715'; RAISE EXCEPTION 'disclosure mutable'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'issued evidence is immutable; append a revision' THEN RAISE; END IF; END;
 BEGIN UPDATE guardian_authorities SET scope='{"health":true}' WHERE id='040b0000-0000-4000-8000-000000000712'; RAISE EXCEPTION 'authority scope mutable'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'guardian authority cannot be rewritten or restored; issue a new authority' THEN RAISE; END IF; END;
END $fixture$;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000e',true);
DO $before$
BEGIN
 IF NOT becomuna_auth.effective_grant('00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000009',NULL,'read_attendance') THEN RAISE EXCEPTION 'valid delegated grant denied'; END IF;
END $before$;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',true);
SELECT * FROM becomuna_auth.revoke_guardian_authority('040b0000-0000-4000-8000-000000000335',repeat('b',64),'040b0000-0000-4000-8000-000000000712');
SELECT * FROM becomuna_auth.revoke_guardian_authority('040b0000-0000-4000-8000-000000000335',repeat('b',64),'040b0000-0000-4000-8000-000000000712');
RESET ROLE;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000e',true);
DO $after$
BEGIN
 IF becomuna_auth.effective_grant('00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000009',NULL,'read_attendance') THEN RAISE EXCEPTION 'revoked guardian retained access'; END IF;
 BEGIN UPDATE guardian_authorities SET revoked_at=NULL WHERE id='040b0000-0000-4000-8000-000000000712'; RAISE EXCEPTION 'revoked authority restored'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'guardian authority cannot be rewritten or restored; issue a new authority' THEN RAISE; END IF; END;
 IF NOT EXISTS(SELECT 1 FROM individual_data_disclosures WHERE id='040b0000-0000-4000-8000-000000000715') THEN RAISE EXCEPTION 'historical disclosure lost'; END IF;
END $after$;
