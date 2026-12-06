-- Resolve session participant workspace scope from the session, not a delivery run.
-- Promoted from candidate SQL; apply only through the numbered migration runner.

-- Source: candidates/instruction-participant-scope.sql
-- A session participant's workspace scope comes from its session, not from
-- a delivery run. Live and onsite sessions have no run, so the run join made
-- their participants unresolvable (HTTP 404) although record_attendance
-- accepts them; sessions with several runs returned duplicate rows.
-- Only the participant branch changes; authorization stays in the commands.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_resource_scope(
  p_kind text, p_resource uuid
) RETURNS TABLE(organization_id uuid,operation_id uuid,site_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT o.operator_id,o.id,location.site_id
 FROM session_delivery_runs r
 JOIN class_sessions s ON s.id=r.session_id
 JOIN classes c ON c.id=s.class_id
 JOIN deployments d ON d.id=c.deployment_id
 JOIN operations o ON o.id=d.operation_id
 LEFT JOIN LATERAL (
  SELECT CASE WHEN count(DISTINCT sp.site_id)=1 THEN min(sp.site_id::text)::uuid END AS site_id
  FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
  WHERE rr.event_id=s.event_id AND rr.state IN ('confirmed','released')
 ) location ON true
 WHERE p_kind='run' AND r.id=p_resource
 UNION ALL
 SELECT o.operator_id,o.id,location.site_id
 FROM session_activity_releases release
 JOIN session_delivery_runs r ON r.id=release.run_id
 JOIN class_sessions s ON s.id=r.session_id
 JOIN classes c ON c.id=s.class_id
 JOIN deployments d ON d.id=c.deployment_id
 JOIN operations o ON o.id=d.operation_id
 LEFT JOIN LATERAL (
  SELECT CASE WHEN count(DISTINCT sp.site_id)=1 THEN min(sp.site_id::text)::uuid END AS site_id
  FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
  WHERE rr.event_id=s.event_id AND rr.state IN ('confirmed','released')
 ) location ON true
 WHERE p_kind='release' AND release.id=p_resource
 UNION ALL
 SELECT o.operator_id,o.id,location.site_id
 FROM session_participants participant
 JOIN class_sessions s ON s.id=participant.session_id
 JOIN classes c ON c.id=s.class_id
 JOIN deployments d ON d.id=c.deployment_id
 JOIN operations o ON o.id=d.operation_id
 LEFT JOIN LATERAL (
  SELECT CASE WHEN count(DISTINCT sp.site_id)=1 THEN min(sp.site_id::text)::uuid END AS site_id
  FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
  WHERE rr.event_id=s.event_id AND rr.state IN ('confirmed','released')
 ) location ON true
 WHERE p_kind='participant' AND participant.id=p_resource
 UNION ALL
 SELECT o.operator_id,o.id,location.site_id
 FROM session_device_connections connection
 JOIN session_delivery_runs r ON r.id=connection.run_id
 JOIN class_sessions s ON s.id=r.session_id
 JOIN classes c ON c.id=s.class_id
 JOIN deployments d ON d.id=c.deployment_id
 JOIN operations o ON o.id=d.operation_id
 LEFT JOIN LATERAL (
  SELECT CASE WHEN count(DISTINCT sp.site_id)=1 THEN min(sp.site_id::text)::uuid END AS site_id
  FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
  WHERE rr.event_id=s.event_id AND rr.state IN ('confirmed','released')
 ) location ON true
 WHERE p_kind='connection' AND connection.id=p_resource
 UNION ALL
 SELECT o.operator_id,b.operation_id,sp.site_id
 FROM supervision_staff ss
 JOIN supervision_blocks b ON b.id=ss.block_id
 JOIN operations o ON o.id=b.operation_id
 JOIN spaces sp ON sp.id=b.space_id
 WHERE p_kind='supervision_staff' AND ss.id=p_resource
 UNION ALL
 SELECT o.operator_id,b.operation_id,sp.site_id
 FROM supervision_blocks b
 JOIN operations o ON o.id=b.operation_id
 JOIN spaces sp ON sp.id=b.space_id
 WHERE (
   p_kind='block' AND b.id=p_resource
   OR p_kind='presence' AND EXISTS(
     SELECT 1 FROM physical_presence pp
     WHERE pp.id=p_resource AND pp.block_id=b.id
   )
 )
 UNION ALL
 SELECT o.operator_id,o.id,location.site_id
 FROM class_sessions s
 JOIN classes c ON c.id=s.class_id
 JOIN deployments d ON d.id=c.deployment_id
 JOIN operations o ON o.id=d.operation_id
 LEFT JOIN LATERAL (
  SELECT CASE WHEN count(DISTINCT sp.site_id)=1 THEN min(sp.site_id::text)::uuid END AS site_id
  FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
  WHERE rr.event_id=s.event_id AND rr.state IN ('confirmed','released')
 ) location ON true
 WHERE p_kind='occurrence' AND s.id=p_resource
$$;
