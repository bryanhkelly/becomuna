-- Unallocated attendance operations. Do not allocate a migration number
-- until the serial integration owner reconciles all active candidates.
-- A scheduled day is a projection of canonical occurrences, not a new fact.
CREATE FUNCTION becomuna_auth.expected_daily_attendance_rows(
 p_operation uuid,p_date date
) RETURNS TABLE(
 enrollment_id uuid,learner_id uuid,given_name text,family_name text,
 deployment_id uuid,deployment_name text,site_ids uuid[],occurrence_ids uuid[],
 attendance_id uuid,attendance_state text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH physical_locations AS (
   SELECT rr.event_id,min(s.id::text)::uuid AS site_id
   FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
   JOIN sites s ON s.id=sp.site_id
   WHERE rr.state IN ('confirmed','released')
     AND s.kind='physical' AND sp.kind<>'virtual'
   GROUP BY rr.event_id
   HAVING count(DISTINCT s.id)=1
 ), scheduled AS (
   SELECT e.id AS en,loc.site_id,cs.id AS occurrence
   FROM class_sessions cs
   JOIN calendar_events ev ON ev.id=cs.event_id
   JOIN calendars cal ON cal.id=ev.calendar_id
   JOIN physical_locations loc ON loc.event_id=ev.id
   JOIN sites site ON site.id=loc.site_id
   JOIN classes c ON c.id=cs.class_id
   JOIN class_enrollments ce ON ce.class_id=c.id
   JOIN enrollments e ON e.id=ce.enrollment_id AND e.person_id=ce.person_id
   JOIN deployments d ON d.id=e.deployment_id AND c.deployment_id=d.id
   JOIN operations o ON o.id=d.operation_id
   WHERE d.operation_id=p_operation AND cal.operation_id=p_operation
     AND ev.kind='instruction' AND ev.state IN ('scheduled','completed')
     AND cs.state IN ('scheduled','in_progress','completed')
     AND cs.delivery_mode IN ('onsite','facilitated')
     AND c.state IN ('active','completed')
     AND e.state IN ('active','completed','transferred','withdrawn')
     AND ce.state IN ('active','completed','transferred','withdrawn')
     AND (e.state='active' OR e.ends_at IS NOT NULL)
     AND (ce.state='active' OR ce.ends_at IS NOT NULL)
     AND ce.starts_at<ev.ends_at AND (ce.ends_at IS NULL OR ce.ends_at>ev.starts_at)
     AND e.starts_at<ev.ends_at AND (e.ends_at IS NULL OR e.ends_at>ev.starts_at)
     AND (ev.starts_at AT TIME ZONE site.timezone)::date=p_date
     AND EXISTS(SELECT 1 FROM operation_sites os WHERE os.operation_id=p_operation
       AND os.site_id=site.id AND os.valid_from<=ev.starts_at
       AND (os.valid_to IS NULL OR os.valid_to>ev.starts_at))
     AND EXISTS(SELECT 1 FROM deployment_sites ds WHERE ds.deployment_id=d.id AND ds.site_id=site.id)
     AND (o.kind<>'school' OR EXISTS(
       SELECT 1 FROM academic_placements ap
       JOIN academic_years ay ON ay.id=ap.year_id
       JOIN academic_student_records sr ON sr.id=ap.student_record_id
       WHERE ap.enrollment_id=e.id AND sr.person_id=e.person_id
         AND sr.institution_id=o.operator_id AND ay.operation_id=o.id
         AND p_date BETWEEN ay.starts_on AND ay.ends_on
         AND (ap.valid_from IS NULL OR ap.valid_from<ev.ends_at)
         AND (ap.valid_to IS NULL OR ap.valid_to>ev.starts_at)
     ))
     AND becomuna_auth.require_workspace_operation(p_operation)=p_operation
     AND becomuna_auth.has_role_permission(p_operation,d.id,NULL,'read_attendance')
 ), days AS (
   SELECT en,array_agg(DISTINCT site_id ORDER BY site_id) AS sites,
     array_agg(DISTINCT occurrence ORDER BY occurrence) AS occurrences
   FROM scheduled GROUP BY en
 )
 SELECT e.id,e.person_id,p.given_name,p.family_name,d.id,d.name,days.sites,days.occurrences,
   a.id,a.state
 FROM days JOIN enrollments e ON e.id=days.en
 JOIN persons p ON p.id=e.person_id JOIN deployments d ON d.id=e.deployment_id
 LEFT JOIN daily_attendance a ON a.enrollment_id=e.id AND a.attendance_date=p_date AND a.is_current
 ORDER BY e.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.expected_daily_attendance_rows(uuid,date) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.expected_daily_attendance(
 p_operation uuid,p_date date,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(
 enrollment_id uuid,learner_id uuid,given_name text,family_name text,
 deployment_id uuid,deployment_name text,site_ids uuid[],occurrence_ids uuid[],
 attendance_id uuid,attendance_state text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT r.* FROM becomuna_auth.expected_daily_attendance_rows(p_operation,p_date) r
 WHERE p_after IS NULL OR r.enrollment_id>p_after
 ORDER BY r.enrollment_id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

-- Record a selected batch atomically through the same single-day command.
-- No implicit marking: every row is an explicit decision with its own evidence.
-- A domain event retains a compact payload fingerprint for exact batch replay.
CREATE FUNCTION becomuna_auth.record_daily_attendance_batch(
 p_session uuid,p_digest text,p_operation uuid,p_date date,p_batch uuid,p_entries jsonb
) RETURNS uuid[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
 v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 row_data jsonb; normalized jsonb; old domain_events%ROWTYPE;
 fingerprint text; result_ids uuid[]:=ARRAY[]::uuid[]; entry_ids uuid[];
 en_key uuid; revision_key uuid; prior_key uuid; presence_keys uuid[];
BEGIN
 PERFORM becomuna_auth.require_workspace_operation(p_operation);
 IF p_batch IS NULL OR p_date IS NULL OR jsonb_typeof(p_entries) IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'invalid attendance batch' USING ERRCODE='check_violation'; END IF;
 IF jsonb_array_length(p_entries) NOT BETWEEN 1 AND 50
 THEN RAISE EXCEPTION 'attendance batch must contain 1-50 explicit rows' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_entries) x
   WHERE jsonb_typeof(x)<>'object' OR x->>'enrollmentId' IS NULL OR x->>'attendanceId' IS NULL
     OR x->>'state' IS NULL OR jsonb_typeof(x->'presenceIds') IS DISTINCT FROM 'array'
     OR EXISTS(SELECT 1 FROM jsonb_object_keys(x) k WHERE k NOT IN ('enrollmentId','attendanceId','state','priorAttendanceId','presenceIds')))
 THEN RAISE EXCEPTION 'invalid attendance batch row' USING ERRCODE='check_violation'; END IF;
 IF (SELECT count(DISTINCT (x->>'enrollmentId')::uuid) FROM jsonb_array_elements(p_entries) x)<>jsonb_array_length(p_entries)
   OR (SELECT count(DISTINCT (x->>'attendanceId')::uuid) FROM jsonb_array_elements(p_entries) x)<>jsonb_array_length(p_entries)
 THEN RAISE EXCEPTION 'duplicate attendance batch row' USING ERRCODE='check_violation'; END IF;
 SELECT jsonb_agg(jsonb_build_object(
   'enrollmentId',(x->>'enrollmentId')::uuid,'attendanceId',(x->>'attendanceId')::uuid,
   'state',x->>'state','priorAttendanceId',(x->>'priorAttendanceId')::uuid,
   'presenceIds',coalesce((SELECT jsonb_agg(v::uuid ORDER BY v::uuid) FROM jsonb_array_elements_text(x->'presenceIds') v),'[]'::jsonb)
 ) ORDER BY (x->>'enrollmentId')::uuid) INTO normalized FROM jsonb_array_elements(p_entries) x;
 fingerprint:=encode(sha256(convert_to(jsonb_build_object('actor',v_actor,
   'operation',p_operation,'date',p_date,'entries',normalized)::text,'UTF8')),'hex');
 PERFORM pg_advisory_xact_lock(hashtextextended('attendance-batch:'||p_batch::text,0));
 SELECT * INTO old FROM domain_events WHERE id=p_batch;
 IF FOUND AND (old.event_kind<>'attendance.batch_recorded' OR old.payload->>'fingerprint' IS DISTINCT FROM fingerprint)
 THEN RAISE EXCEPTION 'attendance batch replay conflict' USING ERRCODE='unique_violation'; END IF;
 -- Acquire revision locks first (same namespace/order as the single command),
 -- then day locks in enrollment order to avoid overlapping batch deadlocks.
 SELECT array_agg((x->>'attendanceId')::uuid ORDER BY (x->>'attendanceId')::uuid)
   INTO entry_ids FROM jsonb_array_elements(normalized) x;
 FOREACH revision_key IN ARRAY entry_ids LOOP
   PERFORM pg_advisory_xact_lock(hashtextextended('attendance-id:'||revision_key::text,0));
 END LOOP;
 FOR row_data IN SELECT x FROM jsonb_array_elements(normalized) x LOOP
   en_key:=(row_data->>'enrollmentId')::uuid;
   PERFORM pg_advisory_xact_lock(hashtextextended('attendance-day:'||en_key::text||':'||p_date::text,0));
 END LOOP;
 FOR row_data IN SELECT x FROM jsonb_array_elements(normalized) x LOOP
   en_key:=(row_data->>'enrollmentId')::uuid; revision_key:=(row_data->>'attendanceId')::uuid;
   prior_key:=(row_data->>'priorAttendanceId')::uuid;
   IF NOT EXISTS(SELECT 1 FROM enrollments e JOIN deployments d ON d.id=e.deployment_id
     WHERE e.id=en_key AND d.operation_id=p_operation)
   THEN RAISE EXCEPTION 'attendance enrollment outside batch operation' USING ERRCODE='insufficient_privilege'; END IF;
   SELECT coalesce(array_agg(v::uuid),ARRAY[]::uuid[]) INTO presence_keys
     FROM jsonb_array_elements_text(row_data->'presenceIds') v;
   result_ids:=array_append(result_ids,becomuna_auth.record_daily_attendance_decision(
     p_session,p_digest,revision_key,en_key,p_date,row_data->>'state',prior_key,presence_keys));
 END LOOP;
 IF old.id IS NULL THEN
   INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
   VALUES(p_batch,'attendance.batch_recorded','daily_attendance_batch',p_batch,clock_timestamp(),
     jsonb_build_object('fingerprint',fingerprint,'operationId',p_operation,'date',p_date,'count',cardinality(result_ids)));
 END IF;
 RETURN result_ids;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.expected_daily_attendance(uuid,date,integer,uuid),
 becomuna_auth.record_daily_attendance_batch(uuid,text,uuid,date,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.expected_daily_attendance(uuid,date,integer,uuid),
 becomuna_auth.record_daily_attendance_batch(uuid,text,uuid,date,uuid,jsonb) TO becomuna_app;

-- Aggregate the same uncapped, authorized learner-day rows used by the roster.
-- Counts are not formal district attendance rates, and unmarked is not absent.
CREATE FUNCTION becomuna_auth.attendance_period_summary(p_operation uuid,p_from date,p_to date)
RETURNS TABLE(attendance_date date,expected bigint,marked bigint,unmarked bigint,
 present bigint,late bigint,partial bigint,absent bigint,excused bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>30 OR p_to>current_date
 THEN RAISE EXCEPTION 'select at most 31 historical/current days' USING ERRCODE='check_violation'; END IF;
 PERFORM becomuna_auth.require_workspace_operation(p_operation);
 IF NOT becomuna_auth.has_role_permission(p_operation,NULL,NULL,'read_attendance')
 THEN RAISE EXCEPTION 'operation-wide attendance reporting requires explicit authority' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN QUERY SELECT p_from+g.n,count(r.enrollment_id),count(r.attendance_id),
  count(r.enrollment_id) FILTER(WHERE r.attendance_id IS NULL),
  count(*) FILTER(WHERE r.attendance_state='present'),count(*) FILTER(WHERE r.attendance_state='late'),
  count(*) FILTER(WHERE r.attendance_state='partial'),count(*) FILTER(WHERE r.attendance_state='absent'),
  count(*) FILTER(WHERE r.attendance_state='excused')
 FROM generate_series(0,p_to-p_from) g(n)
 LEFT JOIN LATERAL becomuna_auth.expected_daily_attendance_rows(p_operation,p_from+g.n) r ON true
 GROUP BY g.n ORDER BY g.n;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.attendance_period_summary(uuid,date,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.attendance_period_summary(uuid,date,date) TO becomuna_app;
