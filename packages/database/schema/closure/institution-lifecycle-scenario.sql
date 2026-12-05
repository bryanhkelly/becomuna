-- Requires the three pre-install fixture rows described in 04B evidence.
DO $scenario$
DECLARE org uuid:='040b0000-0000-4000-8000-000000000001';
 op uuid:='040b0000-0000-4000-8000-000000000002';
 site uuid:='040b0000-0000-4000-8000-000000000003';
 second_site uuid:='040b0000-0000-4000-8000-000000000004';
BEGIN
 IF (SELECT count(*) FROM institution_lifecycle_events WHERE owner_id=org AND event_kind='baseline' AND revision=1 AND prior_status IS NULL AND recorded_at>'2020-01-01')<>3 THEN
   RAISE EXCEPTION 'baseline is missing or incorrectly backdated';
 END IF;
 UPDATE organizations SET status='suspended' WHERE id=org;
 UPDATE operations SET status='suspended' WHERE id=op;
 UPDATE sites SET status='suspended' WHERE id=site;
 UPDATE sites SET status='suspended' WHERE id=site;
 UPDATE sites SET status='active' WHERE id=site;
 IF (SELECT count(*) FROM institution_lifecycle_events WHERE owner_id=org AND event_kind='transition')<>4 THEN RAISE EXCEPTION 'transition count'; END IF;
 IF NOT EXISTS(SELECT 1 FROM institution_lifecycle_events WHERE site_id=site AND revision=3 AND prior_status='suspended' AND status='active') THEN RAISE EXCEPTION 'site history chain'; END IF;
 INSERT INTO sites(id,owner_id,name,kind,timezone,status) VALUES(second_site,org,'New synthetic site','physical','UTC','draft');
 IF NOT EXISTS(SELECT 1 FROM institution_lifecycle_events WHERE site_id=second_site AND event_kind='created' AND revision=1 AND status='draft') THEN RAISE EXCEPTION 'new source history'; END IF;
 BEGIN
   UPDATE institution_lifecycle_events SET status='active' WHERE site_id=second_site;
   RAISE EXCEPTION 'mutable history';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
   UPDATE sites SET status='closed' WHERE id=site;
   RAISE EXCEPTION 'rollback fixture' USING ERRCODE='P0002';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 IF (SELECT count(*) FROM institution_lifecycle_events WHERE site_id=site)<>3 OR (SELECT status FROM sites WHERE id=site)<>'active' THEN RAISE EXCEPTION 'atomic rollback failed'; END IF;
 IF has_table_privilege('becomuna_app','public.institution_lifecycle_events','SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('becomuna_api_runtime','public.institution_lifecycle_events','SELECT,INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'application has raw history access'; END IF;
END $scenario$;
