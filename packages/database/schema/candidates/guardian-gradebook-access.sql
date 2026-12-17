-- Candidate for migration 0099 (WS-COMMUNICATIONS). Not applied anywhere.
--
-- Product decision (owner, 2026-12-17): current guardian authority whose
-- scope includes gradebook is enough for a guardian to read a learner's
-- released grades. Until now the family gradebook read required a separate
-- read_gradebook individual access grant with basis guardian_authority, and
-- no command creates one, so guardians could not read grades at all.
--
-- The guardian rule is the one the report card and credential family reads
-- use (can_guardian_read_achievement): current authority over the learner for
-- the purpose, and a current guardian role in scope for the operation. The
-- shared effective_grant rule is unchanged, so staff and consent-based access
-- and existing individual grants keep working exactly as before.

CREATE FUNCTION becomuna_auth.can_guardian_read_gradebook(
  p_subject uuid,p_operation uuid
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT coalesce(
    p_subject IS NOT NULL AND p_operation IS NOT NULL
    AND p_subject<>becomuna_auth.actor()
    AND becomuna_auth.actor() IN (
      SELECT becomuna_auth.notification_guardians(p_subject,p_operation,'gradebook')
    ),false)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.can_guardian_read_gradebook(uuid,uuid) FROM PUBLIC,becomuna_app;
-- Only the restricted gradebook projection calls this helper.

-- Same signature, columns, ordering and paging as 0011. Only the access
-- predicate gains the guardian authority branch.
CREATE OR REPLACE FUNCTION becomuna_auth.authorized_class_gradebook(
 p_learner uuid,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
)
RETURNS TABLE(
 evaluation_id uuid,item_id uuid,title text,max_points numeric,revision_id uuid,
 points numeric,level text,feedback text,released_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT e.id,i.id,i.title,i.max_points,v.id,v.points,v.level,v.feedback,v.released_at
 FROM evaluations e JOIN gradebook_items i ON i.id=e.item_id
 JOIN class_enrollments ce ON ce.id=e.class_enrollment_id
 JOIN LATERAL(
  SELECT x.* FROM evaluation_revisions x
  WHERE x.evaluation_id=e.id AND x.released_at<=now()
  ORDER BY x.revision DESC LIMIT 1
 ) v ON true
 WHERE ce.person_id=p_learner AND ce.class_id=p_class
  AND (p_learner=becomuna_auth.actor()
   OR becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_gradebook')
   OR becomuna_auth.can_guardian_read_gradebook(ce.person_id,ce.operation_id))
  AND (p_after IS NULL OR e.id>p_after)
 ORDER BY e.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),100)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.authorized_class_gradebook(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.authorized_class_gradebook(uuid,uuid,integer,uuid) TO becomuna_app;
