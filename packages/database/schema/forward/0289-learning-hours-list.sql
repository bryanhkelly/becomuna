-- 0289-learning-hours-list: the learning hours page without a lookup for every
-- session. The page finds the sessions this person may confirm once, then reads
-- hours from the newest session until the page is full.
-- learning_hours_sessions keeps its signature, order, paging and results. No
-- rows change.

CREATE OR REPLACE FUNCTION becomuna_auth.learning_hours_sessions(p_operation uuid, p_site uuid, p_waiting boolean, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(occurrence_id uuid, class_title text, starts_at timestamp with time zone, ends_at timestamp with time zone, site_name text, attended integer, waiting integer, confirmed_minutes integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  selected uuid:=nullif(current_setting('becomuna.workspace_organization_id',true),'')::uuid;
  candidates uuid[]; batch uuid[]; first integer:=1; size integer:=200;
  remaining integer:=greatest(1,least(coalesce(p_limit,50),100)); added integer;
BEGIN
  IF p_operation IS NOT NULL THEN PERFORM becomuna_auth.require_workspace_operation(p_operation); END IF;
  -- Every session this person may confirm, newest first.
  SELECT array_agg(l.session_id ORDER BY l.starts_at DESC,l.session_id DESC) INTO candidates
  FROM becomuna_auth.confirmable_learning_sessions(CASE WHEN p_operation IS NOT NULL THEN ARRAY[p_operation] END) l
  WHERE (selected IS NULL OR EXISTS (SELECT 1 FROM operations o WHERE o.id=l.operation_id AND o.operator_id=selected)
      OR EXISTS (SELECT 1 FROM sites own WHERE own.id=l.site_id AND own.owner_id=selected))
    AND (p_site IS NULL OR l.site_id=p_site)
    AND (p_after IS NULL OR (l.starts_at,l.session_id)<(SELECT e.starts_at,x.id FROM class_sessions x JOIN calendar_events e ON e.id=x.event_id WHERE x.id=p_after));
  -- Then their hours, from the newest until the page is full: a few sessions,
  -- then more, then all that are left. Only the limit asked for cuts the page.
  WHILE remaining>0 AND first<=coalesce(cardinality(candidates),0) LOOP
    batch:=candidates[first:first+size-1];
    RETURN QUERY
    SELECT found.id,found.title,found.starts_at,found.ends_at,s.name,found.attended,found.waiting,found.minutes
    FROM (
      SELECT cs.id,c.title,ev.starts_at,ev.ends_at,n.attended,n.waiting,n.minutes
      FROM becomuna_auth.learning_time_counts(batch) n JOIN class_sessions cs ON cs.id=n.session_id
      JOIN classes c ON c.id=cs.class_id JOIN calendar_events ev ON ev.id=cs.event_id
      WHERE CASE WHEN p_waiting THEN n.waiting>0 ELSE n.waiting=0 AND n.decided>0 END
      ORDER BY ev.starts_at DESC,cs.id DESC LIMIT remaining
    ) found LEFT JOIN sites s ON s.id=becomuna_auth.session_learning_site(found.id)
    ORDER BY found.starts_at DESC,found.id DESC;
    GET DIAGNOSTICS added=ROW_COUNT;
    remaining:=remaining-added; first:=first+size; size:=CASE size WHEN 200 THEN 2000 ELSE cardinality(candidates) END;
  END LOOP;
END $function$;
