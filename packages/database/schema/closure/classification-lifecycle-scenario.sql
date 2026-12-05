-- Disposable fixture, run after core and enrollment lifecycle scenario.
INSERT INTO entity_refs(id,kind,organization_id) VALUES
 ('040b0000-0000-4000-8000-000000000201','organization','040b0000-0000-4000-8000-000000000001'),
 ('040b0000-0000-4000-8000-000000000202','organization','00000000-0000-4000-8000-000000000002');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
 VALUES('040b0000-0000-4000-8000-000000000203','00000000-0000-4000-8000-00000000000b',becomuna_auth.staff_role('organization_administrator','organization'),'040b0000-0000-4000-8000-000000000201',now()-interval '1 hour');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
SELECT * FROM becomuna_auth.propose_affiliation('040b0000-0000-4000-8000-000000000103',repeat('a',64),'040b0000-0000-4000-8000-000000000204','affiliated_with','040b0000-0000-4000-8000-000000000001','organization','00000000-0000-4000-8000-000000000002');
DO $deny$
BEGIN
 BEGIN PERFORM becomuna_auth.accept_affiliation('040b0000-0000-4000-8000-000000000103',repeat('a',64),'040b0000-0000-4000-8000-000000000204');
 RAISE EXCEPTION 'source-only actor could accept'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM 1 FROM public.relationship_lifecycle_events; RAISE EXCEPTION 'raw relationship history exposed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM 1 FROM public.tag_assignment_events; RAISE EXCEPTION 'raw tag history exposed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $deny$;
SELECT * FROM becomuna_auth.establish_tag('040b0000-0000-4000-8000-000000000103',repeat('a',64),'040b0000-0000-4000-8000-000000000205','040b0000-0000-4000-8000-000000000001','Closure classification');
SELECT * FROM becomuna_auth.assign_tag('040b0000-0000-4000-8000-000000000103',repeat('a',64),'040b0000-0000-4000-8000-000000000206','040b0000-0000-4000-8000-000000000001','040b0000-0000-4000-8000-000000000205','organization','040b0000-0000-4000-8000-000000000001');
SELECT * FROM becomuna_auth.assign_tag('040b0000-0000-4000-8000-000000000103',repeat('a',64),'040b0000-0000-4000-8000-000000000206','040b0000-0000-4000-8000-000000000001','040b0000-0000-4000-8000-000000000205','organization','040b0000-0000-4000-8000-000000000001');
RESET ROLE;
DO $pre$
BEGIN
 IF (SELECT count(*) FROM relationship_lifecycle_events WHERE relationship_id='040b0000-0000-4000-8000-000000000204')<>1 THEN RAISE EXCEPTION 'denied acceptance changed history'; END IF;
 IF (SELECT count(*) FROM tag_assignment_events WHERE assignment_id='040b0000-0000-4000-8000-000000000206' AND event_kind='assigned')<>1 THEN RAISE EXCEPTION 'tag replay duplicated history'; END IF;
 IF (SELECT count(*) FROM role_assignments WHERE id::text LIKE '040b0000-%')<>1 THEN RAISE EXCEPTION 'classification altered privileges'; END IF;
END $pre$;
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
 VALUES('040b0000-0000-4000-8000-000000000207','00000000-0000-4000-8000-00000000000b',becomuna_auth.staff_role('organization_administrator','organization'),'040b0000-0000-4000-8000-000000000202',now()-interval '1 hour');
SET LOCAL ROLE becomuna_app;
SELECT * FROM becomuna_auth.accept_affiliation('040b0000-0000-4000-8000-000000000103',repeat('a',64),'040b0000-0000-4000-8000-000000000204');
SELECT * FROM becomuna_auth.accept_affiliation('040b0000-0000-4000-8000-000000000103',repeat('a',64),'040b0000-0000-4000-8000-000000000204');
SELECT * FROM becomuna_auth.revoke_affiliation('040b0000-0000-4000-8000-000000000103',repeat('a',64),'040b0000-0000-4000-8000-000000000204');
SELECT * FROM becomuna_auth.revoke_affiliation('040b0000-0000-4000-8000-000000000103',repeat('a',64),'040b0000-0000-4000-8000-000000000204');
RESET ROLE;
DO $verify$
BEGIN
 IF (SELECT array_agg(state ORDER BY revision) FROM relationship_lifecycle_events WHERE relationship_id='040b0000-0000-4000-8000-000000000204') IS DISTINCT FROM ARRAY['proposed','accepted','revoked'] THEN RAISE EXCEPTION 'affiliation chronology missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM relationship_lifecycle_events WHERE relationship_id='040b0000-0000-4000-8000-000000000204' AND revision=3 AND valid_to IS NOT NULL) THEN RAISE EXCEPTION 'revocation boundary missing'; END IF;
 BEGIN UPDATE tag_assignment_events SET event_kind='removed' WHERE assignment_id='040b0000-0000-4000-8000-000000000206'; RAISE EXCEPTION 'mutable history'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF has_table_privilege('becomuna_api_runtime','public.relationship_lifecycle_events','SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('becomuna_api_runtime','public.tag_assignment_events','SELECT,INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'runtime evidence exposed'; END IF;
END $verify$;
