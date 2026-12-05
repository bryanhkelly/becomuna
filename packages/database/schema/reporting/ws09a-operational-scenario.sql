-- Apply after canonical core, sessions and session_completion scenarios in a fresh test database.
DO $scenario$
DECLARE
 own constant uuid:='00000000-0000-4000-8000-000000000001';
 scope constant uuid:='00000000-0000-4000-8000-0000000000a4';
 mv uuid; cap uuid;
BEGIN
 SELECT v.id INTO STRICT mv FROM public.metric_versions v JOIN public.metric_definitions m ON m.id=v.metric_id WHERE m.code='attested_attendance' AND v.revision=1;
 cap:=becomuna_reporting.capture_metric(own,scope,mv,'2026-06-01','2026-07-01');
 IF NOT EXISTS(SELECT 1 FROM public.metric_observations o JOIN public.metric_observation_sources p ON p.observation_id=o.id WHERE o.id=cap AND o.value=1 AND o.capture_fact_count=1 AND p.session_attendance_id='00000000-0000-4000-8000-000000001007' AND p.fact_projection->>'supersedes_id'='00000000-0000-4000-8000-000000000096') THEN RAISE EXCEPTION 'current attendance correction lineage mismatch'; END IF;
 SELECT v.id INTO STRICT mv FROM public.metric_versions v JOIN public.metric_definitions m ON m.id=v.metric_id WHERE m.code='verified_minutes' AND v.revision=1;
 cap:=becomuna_reporting.capture_metric(own,scope,mv,'2026-06-01','2026-07-01');
 IF NOT EXISTS(SELECT 1 FROM public.metric_observations o JOIN public.metric_observation_sources p ON p.observation_id=o.id WHERE o.id=cap AND o.value=55 AND p.verified_learning_time_id='00000000-0000-4000-8000-000000001008') THEN RAISE EXCEPTION 'verified time mismatch'; END IF;
 RAISE NOTICE 'operational attendance revision and verified learning time passed';
END
$scenario$;
