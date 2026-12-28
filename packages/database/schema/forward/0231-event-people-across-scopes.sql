-- 0231-event-people-across-scopes
-- Who is part of an operation, for events, appointments and closures. Until
-- now only a role on the operation itself counted, so a teacher assigned at a
-- site and an administrator of the whole organization could not be found as
-- invitees, invited, made the meeting host or shown a members-only event.
--
-- A current role now counts when its scope is the operation, a deployment or
-- class within it, a site the operation uses, or the organization that runs
-- it. Operation profiles and current class enrollments count as before.
-- Network roles do not: a network reaches across organizations.

CREATE OR REPLACE FUNCTION becomuna_auth.personal_calendar_operation_person(p_operation uuid,p_person uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM public.persons WHERE id=p_person AND status='active') AND (
    EXISTS(SELECT 1 FROM public.person_operation_profiles profile
      WHERE profile.operation_id=p_operation AND profile.person_id=p_person) OR
    EXISTS(SELECT 1 FROM public.role_assignments assignment
      JOIN public.entity_refs scope ON scope.id=assignment.scope_id
      WHERE assignment.person_id=p_person
        AND assignment.revoked_at IS NULL AND assignment.valid_from<=now()
        AND (assignment.valid_to IS NULL OR assignment.valid_to>now())
        AND (
          scope.operation_id=p_operation
          OR (scope.kind='organization' AND EXISTS(SELECT 1 FROM public.operations op
            WHERE op.id=p_operation AND op.operator_id=scope.organization_id))
          OR (scope.kind='site' AND EXISTS(SELECT 1 FROM public.operation_sites link
            WHERE link.operation_id=p_operation AND link.site_id=scope.site_id
              AND link.valid_from<=now() AND (link.valid_to IS NULL OR link.valid_to>now())))
          OR (scope.kind='deployment' AND EXISTS(SELECT 1 FROM public.deployments delivery
            WHERE delivery.id=scope.deployment_id AND delivery.operation_id=p_operation))
          OR (scope.kind='class' AND EXISTS(SELECT 1 FROM public.classes class_row
            JOIN public.deployments delivery ON delivery.id=class_row.deployment_id
            WHERE class_row.id=scope.class_id AND delivery.operation_id=p_operation))
        )) OR
    EXISTS(SELECT 1 FROM public.class_enrollments enrollment
      WHERE enrollment.operation_id=p_operation AND enrollment.person_id=p_person
        AND enrollment.state IN ('active','pending') AND enrollment.starts_at<=now()
        AND (enrollment.ends_at IS NULL OR enrollment.ends_at>now()))
  )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.personal_calendar_operation_person(uuid,uuid) FROM PUBLIC,becomuna_app;
