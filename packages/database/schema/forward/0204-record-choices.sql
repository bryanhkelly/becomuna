-- 0204: records offered by name instead of typed references.
--
-- Commands existed without a read of the records they name, so forms asked for
-- a UUID. This migration only adds reads. list_record_choices returns one kind
-- of record for one organization, in pages. Each kind keeps the permission of
-- the command that uses it, and nothing outside the selected workspace is
-- returned. my_open_assessments lists what a learner may start in a class.
--
-- Not listed, by the owner's decision or because a rule stands in the way:
-- another organization's records (partners, a sponsor's open opportunities, a
-- publisher's curriculum) and survey answers.

-- The rule require_operation_actor applies, as a test rather than an exception.
CREATE FUNCTION becomuna_auth.actor_works_in_operation(
  p_operation uuid, p_deployment uuid, p_class uuid, p_permission text
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM operations operation
    WHERE operation.id = p_operation AND operation.status = 'active'
      AND (
        nullif(current_setting('becomuna.workspace_organization_id', true), '') IS NULL
        OR (
          operation.operator_id::text = current_setting('becomuna.workspace_organization_id', true)
          AND (
            current_setting('becomuna.workspace_organization_wide', true) = 'true'
            OR operation.id::text = ANY (string_to_array(
              coalesce(current_setting('becomuna.workspace_operation_ids', true), ''), ','))
          )
        )
      )
      AND (
        becomuna_auth.has_role_permission(p_operation, p_deployment, p_class, p_permission)
        OR becomuna_auth.actor_has_organization_permission(operation.operator_id, p_permission)
        OR EXISTS (
          SELECT 1 FROM entity_refs ref
          WHERE ref.kind = 'operation' AND ref.operation_id = operation.id
            AND becomuna_auth.actor_covers(ref.id, p_permission)
        )
      )
  )
$$;

-- The rule require_finance_actor applies to an issuer or sponsor.
CREATE FUNCTION becomuna_auth.actor_handles_finance(p_organization uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT becomuna_auth.actor_has_organization_permission(p_organization, 'write_finance')
    OR EXISTS (
      SELECT 1 FROM operations operation
      WHERE operation.operator_id = p_organization
        AND becomuna_auth.has_role_permission(operation.id, NULL, NULL, 'write_finance')
    )
$$;

-- The rule require_learning_staff applies to a class.
CREATE FUNCTION becomuna_auth.actor_teaches_class(p_class uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM classes c
    JOIN deployments d ON d.id = c.deployment_id
    JOIN class_staff_assignments staff ON staff.class_id = c.id
    WHERE c.id = p_class
      AND staff.person_id = becomuna_auth.actor()
      AND staff.role IN ('teacher', 'instructor', 'grader')
      AND staff.valid_from <= now() AND (staff.valid_to IS NULL OR staff.valid_to > now())
      AND becomuna_auth.has_role_permission(d.operation_id, d.id, c.id, 'write_gradebook')
  )
$$;

-- Who runs the organization's side of selling curriculum.
CREATE FUNCTION becomuna_auth.actor_sells_curriculum(p_organization uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization')
$$;

CREATE FUNCTION becomuna_auth.record_choice_person(p_person uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT coalesce(p.preferred_name, p.given_name) || ' ' || p.family_name
  FROM persons p WHERE p.id = p_person
$$;

-- related_id is the record a choice belongs to, such as the class of an
-- assessment or the person of a held seat. p_related keeps only its choices.
-- reference carries a second value a command needs, such as a document digest.
CREATE FUNCTION becomuna_auth.list_record_choices(
  p_organization uuid,
  p_kind text,
  p_related uuid DEFAULT NULL,
  p_search text DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE (
  id uuid,
  label text,
  detail text,
  state text,
  related_id uuid,
  reference text,
  occurs_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  selected text := nullif(current_setting('becomuna.workspace_organization_id', true), '');
  allowed boolean;
  manages boolean := becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization');
  authors boolean := becomuna_auth.actor_has_organization_permission(p_organization, 'write_catalog');
BEGIN
  IF becomuna_auth.actor() IS NULL
    OR (selected IS NOT NULL AND selected IS DISTINCT FROM p_organization::text)
    OR NOT EXISTS (SELECT 1 FROM organizations o WHERE o.id = p_organization) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Kinds a whole-organization role uses are refused; the others return only
  -- the rows of operations and classes where the actor works.
  allowed := CASE
    WHEN p_kind = 'network' THEN becomuna_auth.actor_has_any_directory(p_organization)
    WHEN p_kind IN ('tag_assignment', 'survey_version', 'survey_question', 'survey_campaign',
      'sender', 'recruitment_list', 'participation_policy') THEN manages
    WHEN p_kind IN ('curriculum_file', 'distribution_grant') THEN
      becomuna_auth.actor_sells_curriculum(p_organization)
    WHEN p_kind IN ('funding_opportunity', 'funding_application', 'funding_allocation',
      'funding_claim', 'direct_license') THEN becomuna_auth.actor_handles_finance(p_organization)
    WHEN p_kind IN ('item_bank', 'item_version') THEN authors
    WHEN p_kind = 'coverage_proposal' THEN
      becomuna_auth.actor_has_organization_permission(p_organization, 'reporting_coverage_review')
    WHEN p_kind = 'coverage_attestation' THEN
      becomuna_auth.actor_has_organization_permission(p_organization, 'reporting_coverage_prepare')
    WHEN p_kind = 'metric_observation' THEN
      becomuna_auth.actor_has_organization_permission(p_organization, 'reporting_capture')
      OR becomuna_auth.actor_has_organization_permission(p_organization, 'reporting_prepare')
      OR becomuna_auth.actor_has_organization_permission(p_organization, 'reporting_review')
    WHEN p_kind IN ('admission_offer', 'class_calendar', 'class_placement', 'class_room', 'class_session',
      'registered_file') THEN true
    WHEN p_kind IN ('cohort', 'seat_hold', 'repeat_authorization', 'prior_class_enrollment',
      'program_enrollment', 'class_grade', 'official_grade', 'graduation_requirement',
      'graduation_decision', 'assessment_version', 'assessment_administration',
      'assessment_result', 'document_version', 'brand_version', 'course_version',
      'competency_version') THEN true
  END;
  IF allowed IS NULL THEN
    RAISE EXCEPTION 'record kind is not listed' USING ERRCODE = 'check_violation';
  ELSIF NOT allowed THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  WITH choice(id, label, detail, state, related_id, reference, occurs_at) AS (
    SELECT network.id, network.name, NULL::text, network.status, NULL::uuid, NULL::text, network.created_at
    FROM networks network
    JOIN entity_refs ref ON ref.network_id = network.id AND ref.kind = 'network'
    WHERE p_kind = 'network' AND network.owner_id = p_organization
      AND becomuna_auth.actor_reads_scope(ref.id)

    UNION ALL
    SELECT assigned.id, tag.label,
      coalesce(org.name, site.name, operation.name, network.name, program.title,
        offering.title, deployment.name, class.title, initiative.title),
      NULL, tag.id, ref.kind, assigned.created_at
    FROM entity_tags assigned
    JOIN tags tag ON tag.id = assigned.tag_id
    JOIN entity_refs ref ON ref.id = assigned.entity_id
    LEFT JOIN organizations org ON ref.kind = 'organization' AND org.id = ref.organization_id
    LEFT JOIN sites site ON ref.kind = 'site' AND site.id = ref.site_id
    LEFT JOIN operations operation ON ref.kind = 'operation' AND operation.id = ref.operation_id
    LEFT JOIN networks network ON ref.kind = 'network' AND network.id = ref.network_id
    LEFT JOIN programs program ON ref.kind = 'program' AND program.id = ref.program_id
    LEFT JOIN offerings offering ON ref.kind = 'offering' AND offering.id = ref.offering_id
    LEFT JOIN deployments deployment ON ref.kind = 'deployment' AND deployment.id = ref.deployment_id
    LEFT JOIN classes class ON ref.kind = 'class' AND class.id = ref.class_id
    LEFT JOIN initiatives initiative ON ref.kind = 'initiative' AND initiative.id = ref.initiative_id
    WHERE p_kind = 'tag_assignment' AND tag.owner_id = p_organization
      AND becomuna_auth.organization_of_ref(ref.id) = p_organization

    UNION ALL
    SELECT version.id, survey.title, 'Version ' || version.revision, version.state,
      survey.id, version.locale, version.created_at
    FROM survey_versions version JOIN survey_definitions survey ON survey.id = version.survey_id
    WHERE p_kind = 'survey_version' AND survey.owner_id = p_organization

    UNION ALL
    SELECT question.id, question.prompt, question.kind, NULL, version.id,
      question.position::text, question.created_at
    FROM survey_questions question
    JOIN survey_versions version ON version.id = question.version_id
    JOIN survey_definitions survey ON survey.id = version.survey_id
    WHERE p_kind = 'survey_question' AND survey.owner_id = p_organization

    UNION ALL
    SELECT campaign.id, survey.title, campaign.mode, campaign.state, version.id, NULL, campaign.starts_at
    FROM survey_campaigns campaign
    JOIN survey_versions version ON version.id = campaign.version_id
    JOIN survey_definitions survey ON survey.id = version.survey_id
    WHERE p_kind = 'survey_campaign' AND campaign.owner_id = p_organization

    UNION ALL
    SELECT sender.id, sender.address, sender.channel, NULL, NULL, NULL, sender.verified_at
    FROM sender_identities sender
    WHERE p_kind = 'sender' AND sender.organization_id = p_organization
      AND sender.verified_at IS NOT NULL

    UNION ALL
    SELECT list.id, list.name, NULL, NULL, NULL, NULL, list.created_at
    FROM campaign_lists list
    WHERE p_kind = 'recruitment_list' AND list.owner_id = p_organization

    UNION ALL
    SELECT opportunity.id, opportunity.title, opportunity.reference, opportunity.state,
      opportunity.program_id, NULL, opportunity.created_at
    FROM funding_opportunities opportunity
    JOIN funding_programs program ON program.id = opportunity.program_id
    WHERE p_kind = 'funding_opportunity' AND program.sponsor_id = p_organization

    UNION ALL
    SELECT application.id, applicant.name,
      opportunity.title || ' · ' || application.amount || ' ' || application.currency,
      application.state, opportunity.id, NULL, application.submitted_at
    FROM funding_applications application
    JOIN funding_opportunities opportunity ON opportunity.id = application.opportunity_id
    JOIN funding_programs program ON program.id = opportunity.program_id
    JOIN organizations applicant ON applicant.id = application.applicant_id
    WHERE p_kind = 'funding_application' AND program.sponsor_id = p_organization

    UNION ALL
    SELECT allocation.id, recipient.name,
      deployment.name || ' · ' || allocation.amount || ' ' || award.currency,
      award.state, award.id, NULL, allocation.created_at
    FROM funding_allocations allocation
    JOIN funding_awards award ON award.id = allocation.award_id
    JOIN funding_programs program ON program.id = award.program_id
    JOIN organizations recipient ON recipient.id = award.recipient_id
    JOIN deployments deployment ON deployment.id = allocation.deployment_id
    WHERE p_kind = 'funding_allocation' AND program.sponsor_id = p_organization

    UNION ALL
    SELECT claim.id, recipient.name,
      deployment.name || ' · ' || claim.amount || ' ' || award.currency,
      claim.state, claim.allocation_id, NULL, claim.submitted_at
    FROM funding_claims claim
    JOIN funding_awards award ON award.id = claim.award_id
    JOIN funding_programs program ON program.id = award.program_id
    JOIN organizations recipient ON recipient.id = award.recipient_id
    JOIN deployments deployment ON deployment.id = claim.deployment_id
    WHERE p_kind = 'funding_claim' AND program.sponsor_id = p_organization

    UNION ALL
    SELECT license.id, course.title, 'Version ' || version.revision, license.status,
      version.id, NULL, license.valid_to
    FROM content_licenses license
    JOIN course_versions version ON version.id = license.course_version_id
    JOIN courses course ON course.id = version.course_id
    WHERE p_kind = 'direct_license' AND license.licensee_id = p_organization
      AND NOT license.terms ? 'orderLineId'

    UNION ALL
    SELECT cohort.id, cohort.title, cohort.code || ' · ' || deployment.name, cohort.state,
      deployment.id, NULL, cohort.starts_on::timestamptz
    FROM cohorts cohort
    JOIN deployments deployment ON deployment.id = cohort.deployment_id
    JOIN operations operation ON operation.id = deployment.operation_id
    WHERE p_kind = 'cohort' AND operation.operator_id = p_organization
      AND becomuna_auth.actor_works_in_operation(operation.id, deployment.id, NULL, 'write_enrollment')

    UNION ALL
    SELECT hold.id, becomuna_auth.record_choice_person(entry.person_id), class.title,
      CASE WHEN hold.expires_at <= now() THEN 'expired' ELSE hold.state END,
      entry.person_id, NULL, hold.expires_at
    FROM seat_reservations hold
    JOIN waitlist_entries entry ON entry.id = hold.waitlist_id
    JOIN registration_windows registration ON registration.id = entry.window_id
    JOIN classes class ON class.id = registration.class_id
    JOIN deployments deployment ON deployment.id = registration.deployment_id
    JOIN operations operation ON operation.id = deployment.operation_id
    WHERE p_kind = 'seat_hold' AND hold.state = 'held' AND operation.operator_id = p_organization
      AND becomuna_auth.actor_works_in_operation(operation.id, deployment.id, class.id, 'write_enrollment')

    UNION ALL
    SELECT repeat.id, becomuna_auth.record_choice_person(repeat.person_id), class.title, NULL,
      repeat.person_id, NULL, repeat.expires_at
    FROM class_repeat_authorizations repeat
    JOIN class_enrollments prior ON prior.id = repeat.prior_enrollment_id
    JOIN classes class ON class.id = prior.class_id
    JOIN operations operation ON operation.id = prior.operation_id
    WHERE p_kind = 'repeat_authorization' AND operation.operator_id = p_organization
      AND repeat.consumed_by_enrollment_id IS NULL AND repeat.revoked_at IS NULL
      AND (repeat.expires_at IS NULL OR repeat.expires_at > now())
      AND becomuna_auth.actor_works_in_operation(
        prior.operation_id, prior.deployment_id, prior.class_id, 'write_enrollment')

    UNION ALL
    SELECT prior.id, becomuna_auth.record_choice_person(prior.person_id), class.title, prior.state,
      prior.person_id, NULL, prior.ends_at
    FROM class_enrollments prior
    JOIN classes class ON class.id = prior.class_id
    JOIN operations operation ON operation.id = prior.operation_id
    WHERE p_kind = 'prior_class_enrollment' AND operation.operator_id = p_organization
      AND prior.state NOT IN ('pending', 'active')
      AND becomuna_auth.actor_works_in_operation(
        prior.operation_id, prior.deployment_id, prior.class_id, 'write_enrollment')

    UNION ALL
    SELECT enrollment.id, becomuna_auth.record_choice_person(enrollment.person_id), deployment.name,
      enrollment.state, enrollment.person_id, deployment.id::text, enrollment.starts_at
    FROM enrollments enrollment
    JOIN deployments deployment ON deployment.id = enrollment.deployment_id
    JOIN operations operation ON operation.id = deployment.operation_id
    WHERE p_kind = 'program_enrollment' AND operation.operator_id = p_organization
      AND enrollment.state = 'active'
      AND becomuna_auth.actor_works_in_operation(operation.id, deployment.id, NULL, 'write_enrollment')

    UNION ALL
    -- Placements whose credentials or gradebook a manager may share with staff.
    SELECT placement.id, becomuna_auth.record_choice_person(placement.person_id), class.title,
      placement.state, operation.id, class.id::text, placement.starts_at
    FROM class_enrollments placement
    JOIN classes class ON class.id = placement.class_id
    JOIN operations operation ON operation.id = placement.operation_id
    WHERE p_kind = 'class_placement' AND operation.operator_id = p_organization
      AND placement.state IN ('active', 'completed')
      AND becomuna_auth.actor_works_in_operation(operation.id, NULL, NULL, 'manage_organization')

    UNION ALL
    SELECT calendar.id, calendar.name, calendar.timezone, NULL, class.id, NULL, NULL
    FROM calendars calendar
    JOIN operations operation ON operation.id = calendar.operation_id
    JOIN deployments deployment ON deployment.operation_id = operation.id
    JOIN classes class ON class.deployment_id = deployment.id
    WHERE p_kind = 'class_calendar' AND operation.operator_id = p_organization
      AND class.id = p_related
      AND becomuna_auth.actor_works_in_operation(operation.id, deployment.id, class.id, 'write_catalog')

    UNION ALL
    -- Sessions that may still be moved, cancelled or given a room. The
    -- reference is the end, so a command can name the times it was shown.
    SELECT session.id, event.title, NULL, NULL, class.id,
      to_char(event.ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), event.starts_at
    FROM class_sessions session
    JOIN calendar_events event ON event.id = session.event_id
    JOIN classes class ON class.id = session.class_id
    JOIN deployments deployment ON deployment.id = class.deployment_id
    JOIN operations operation ON operation.id = deployment.operation_id
    WHERE p_kind = 'class_session' AND operation.operator_id = p_organization
      AND session.state = 'scheduled' AND event.state = 'scheduled' AND event.ends_at > now()
      AND becomuna_auth.actor_works_in_operation(operation.id, deployment.id, class.id, 'write_catalog')

    UNION ALL
    -- Rooms a session of the class may be held in.
    SELECT space.id, space.name, site.name || coalesce(' · ' || space.capacity || ' places', ''),
      NULL, class.id, NULL, NULL
    FROM spaces space
    JOIN sites site ON site.id = space.site_id
    JOIN operation_sites placed ON placed.site_id = site.id AND placed.valid_from <= now()
      AND (placed.valid_to IS NULL OR placed.valid_to > now())
    JOIN operations operation ON operation.id = placed.operation_id
    JOIN deployments deployment ON deployment.operation_id = operation.id
    JOIN classes class ON class.deployment_id = deployment.id
    WHERE p_kind = 'class_room' AND operation.operator_id = p_organization
      AND class.id = p_related AND space.status = 'active'
      AND becomuna_auth.actor_works_in_operation(operation.id, deployment.id, class.id, 'write_catalog')

    UNION ALL
    SELECT offer.id, becomuna_auth.record_choice_person(application.person_id), deployment.name,
      offer.state, application.person_id, NULL, offer.expires_at
    FROM admission_offers offer
    JOIN admission_decisions decision ON decision.id = offer.decision_id
    JOIN applications application ON application.id = decision.application_id
    JOIN deployments deployment ON deployment.id = application.deployment_id
    JOIN operations operation ON operation.id = deployment.operation_id
    WHERE p_kind = 'admission_offer' AND operation.operator_id = p_organization
      AND offer.state IN ('pending', 'accepted') AND (offer.expires_at IS NULL OR offer.expires_at > now())
      AND becomuna_auth.actor_works_in_operation(operation.id, deployment.id, NULL, 'write_enrollment')

    UNION ALL
    SELECT policy.id, policy.policy_version, class.title, NULL, class.id, NULL, policy.created_at
    FROM consent_scopes policy
    JOIN entity_refs ref ON ref.id = policy.scope_id AND ref.kind = 'class'
    JOIN classes class ON class.id = ref.class_id
    WHERE p_kind = 'participation_policy' AND policy.controller_id = p_organization
      AND policy.purpose = 'study_group_participation'
      AND (policy.recipient_id IS NULL OR policy.recipient_id = p_organization)

    UNION ALL
    -- Released grades a registrar has not made official yet.
    SELECT outcome.id, becomuna_auth.record_choice_person(enrollment.person_id), class.title, NULL,
      student.id, NULL, outcome.decided_at
    FROM class_outcomes outcome
    JOIN class_enrollments enrollment ON enrollment.id = outcome.class_enrollment_id
    JOIN classes class ON class.id = enrollment.class_id
    JOIN operations operation ON operation.id = enrollment.operation_id
    JOIN academic_student_records student ON student.person_id = enrollment.person_id
      AND student.institution_id = operation.operator_id
    WHERE p_kind = 'class_grade' AND operation.operator_id = p_organization
      AND outcome.kind = 'grade' AND outcome.is_current AND enrollment.credit_mode = 'credit'
      AND EXISTS (SELECT 1 FROM operation_capabilities capability
        WHERE capability.operation_id = operation.id AND capability.enabled
          AND capability.capability_code = 'institutional_academic_record')
      AND NOT EXISTS (SELECT 1 FROM official_academic_grades grade WHERE grade.outcome_id = outcome.id)
      AND becomuna_auth.actor_works_in_operation(
        enrollment.operation_id, enrollment.deployment_id, enrollment.class_id, 'issue_academic_record')

    UNION ALL
    SELECT grade.id, becomuna_auth.record_choice_person(student.person_id), class.title, NULL,
      student.id, NULL, grade.finalized_at
    FROM official_academic_grades grade
    JOIN academic_student_records student ON student.id = grade.student_record_id
    JOIN class_enrollments enrollment ON enrollment.id = grade.class_enrollment_id
    JOIN classes class ON class.id = enrollment.class_id
    JOIN operations operation ON operation.id = grade.operation_id
    WHERE p_kind = 'official_grade' AND operation.operator_id = p_organization AND grade.is_current
      AND becomuna_auth.actor_works_in_operation(grade.operation_id, NULL, NULL, 'issue_academic_record')

    UNION ALL
    SELECT requirement.id, operation.name, 'Version ' || requirement.revision, requirement.state,
      operation.id, NULL, requirement.created_at
    FROM graduation_requirements requirement
    JOIN operations operation ON operation.id = requirement.operation_id
    WHERE p_kind = 'graduation_requirement' AND operation.operator_id = p_organization
      AND requirement.state = 'published'
      AND (becomuna_auth.actor_works_in_operation(operation.id, NULL, NULL, 'read_academic_record')
        OR becomuna_auth.actor_works_in_operation(operation.id, NULL, NULL, 'issue_academic_record'))

    UNION ALL
    SELECT decision.id, becomuna_auth.record_choice_person(student.person_id), operation.name,
      decision.decision, student.id, NULL, decision.decided_at
    FROM graduation_decisions decision
    JOIN academic_student_records student ON student.id = decision.student_record_id
    JOIN graduation_requirements requirement ON requirement.id = decision.requirement_id
    JOIN operations operation ON operation.id = requirement.operation_id
    WHERE p_kind = 'graduation_decision' AND operation.operator_id = p_organization
      AND decision.is_current
      AND becomuna_auth.actor_works_in_operation(operation.id, NULL, NULL, 'issue_academic_record')

    UNION ALL
    -- Files registered in Create curriculum that have no rights yet.
    SELECT asset.id, 'File registered', asset.mime_type, NULL, NULL, NULL, asset.created_at
    FROM assets asset
    WHERE p_kind = 'registered_file' AND asset.owner_id = p_organization
      AND asset.rights_state = 'restricted'
      AND NOT EXISTS (SELECT 1 FROM asset_rights_grants own WHERE own.asset_id = asset.id)
      AND NOT EXISTS (SELECT 1 FROM credential_artifact_uploads x WHERE x.upload_id = asset.id)
      AND NOT EXISTS (SELECT 1 FROM file_upload_intents upload WHERE upload.activated_asset_id = asset.id
        AND (upload.recipient_id IS NOT NULL OR upload.assignment_revision_id IS NOT NULL))
      AND (authors OR EXISTS (SELECT 1 FROM operations operation
        WHERE operation.operator_id = p_organization
          AND becomuna_auth.actor_works_in_operation(operation.id, NULL, NULL, 'write_catalog')))

    UNION ALL
    -- Files from Create curriculum that the organization may let others use.
    SELECT asset.id, coalesce(
        (SELECT document.title FROM document_versions version
          JOIN documents document ON document.id = version.document_id
          WHERE version.asset_id = asset.id ORDER BY version.created_at LIMIT 1),
        (SELECT activity.title FROM activity_assets used
          JOIN activities activity ON activity.id = used.activity_id
          WHERE used.asset_id = asset.id ORDER BY used.created_at LIMIT 1),
        'Untitled file'),
      asset.mime_type, NULL, NULL, NULL, asset.created_at
    FROM assets asset
    WHERE p_kind = 'curriculum_file' AND asset.owner_id = p_organization
      AND EXISTS (SELECT 1 FROM asset_rights_grants own
        WHERE own.asset_id = asset.id AND own.grantee_id = p_organization
          AND own.purpose = 'instruction' AND own.revoked_at IS NULL AND own.valid_from <= now()
          AND (own.valid_to IS NULL OR own.valid_to > now()))
      AND NOT EXISTS (SELECT 1 FROM credential_artifact_uploads x WHERE x.upload_id = asset.id)
      AND NOT EXISTS (SELECT 1 FROM file_upload_intents upload WHERE upload.activated_asset_id = asset.id
        AND (upload.recipient_id IS NOT NULL OR upload.assignment_revision_id IS NOT NULL))

    UNION ALL
    SELECT granted.id, coalesce(
        (SELECT document.title FROM document_versions version
          JOIN documents document ON document.id = version.document_id
          WHERE version.asset_id = asset.id ORDER BY version.created_at LIMIT 1),
        (SELECT activity.title FROM activity_assets used
          JOIN activities activity ON activity.id = used.activity_id
          WHERE used.asset_id = asset.id ORDER BY used.created_at LIMIT 1),
        'Untitled file'),
      distributor.name, NULL, distributor.id, NULL, granted.valid_to
    FROM asset_rights_grants granted
    JOIN assets asset ON asset.id = granted.asset_id
    JOIN organizations distributor ON distributor.id = granted.grantee_id
    WHERE p_kind = 'distribution_grant' AND asset.owner_id = p_organization
      AND granted.purpose = 'distribution' AND granted.revoked_at IS NULL
      AND (granted.valid_to IS NULL OR granted.valid_to > now())

    UNION ALL
    SELECT version.id, assessment.title, 'Version ' || version.revision, version.state,
      assessment.id, NULL, version.published_at
    FROM assessment_versions version JOIN assessments assessment ON assessment.id = version.assessment_id
    WHERE p_kind = 'assessment_version' AND assessment.owner_id = p_organization
      AND version.state = 'published' AND (authors OR EXISTS (
        SELECT 1 FROM class_staff_assignments staff
        JOIN classes class ON class.id = staff.class_id
        JOIN deployments deployment ON deployment.id = class.deployment_id
        JOIN operations operation ON operation.id = deployment.operation_id
        WHERE staff.person_id = becomuna_auth.actor() AND operation.operator_id = p_organization
          AND becomuna_auth.actor_teaches_class(class.id)))

    UNION ALL
    SELECT bank.id, bank.name, NULL, NULL, NULL, NULL, bank.created_at
    FROM item_banks bank WHERE p_kind = 'item_bank' AND bank.owner_id = p_organization

    UNION ALL
    SELECT version.id,
      coalesce(version.prompt->>'text', version.prompt->>'prompt', version.prompt->>'stem', bank.name),
      bank.name || ' · version ' || version.revision, version.state, bank.id, NULL, version.created_at
    FROM item_versions version
    JOIN assessment_items item ON item.id = version.item_id
    JOIN item_banks bank ON bank.id = item.bank_id
    WHERE p_kind = 'item_version' AND bank.owner_id = p_organization AND version.state = 'published'

    UNION ALL
    -- The reference carries the settings later steps follow: purpose, then the
    -- rules that apply.
    SELECT administration.id, assessment.title, class.title, administration.state, class.id,
      concat_ws(' ', administration.purpose,
        CASE WHEN administration.requires_access_grant THEN 'access_grant' END,
        CASE WHEN administration.requires_result_review THEN 'result_review' END),
      administration.opens_at
    FROM assessment_administrations administration
    JOIN assessment_versions version ON version.id = administration.assessment_version_id
    JOIN assessments assessment ON assessment.id = version.assessment_id
    JOIN classes class ON class.id = administration.class_id
    JOIN deployments deployment ON deployment.id = class.deployment_id
    JOIN operations operation ON operation.id = deployment.operation_id
    WHERE p_kind = 'assessment_administration' AND operation.operator_id = p_organization
      AND administration.state IN ('draft', 'open')
      AND becomuna_auth.actor_teaches_class(class.id)

    UNION ALL
    -- Finalized results with no accepted or rejected review.
    SELECT result.id, becomuna_auth.record_choice_person(enrollment.person_id),
      assessment.title || ' · attempt ' || attempt.attempt_no, NULL, class.id, NULL, result.finalized_at
    FROM assessment_results result
    JOIN assessment_attempts attempt ON attempt.id = result.attempt_id
    JOIN assessment_administrations administration ON administration.id = attempt.administration_id
    JOIN assessment_versions version ON version.id = administration.assessment_version_id
    JOIN assessments assessment ON assessment.id = version.assessment_id
    JOIN class_enrollments enrollment ON enrollment.id = attempt.class_enrollment_id
    JOIN classes class ON class.id = attempt.class_id
    JOIN deployments deployment ON deployment.id = class.deployment_id
    JOIN operations operation ON operation.id = deployment.operation_id
    WHERE p_kind = 'assessment_result' AND operation.operator_id = p_organization
      AND becomuna_auth.actor_teaches_class(class.id)
      AND NOT EXISTS (SELECT 1 FROM assessment_result_reviews review
        WHERE review.result_id = result.id AND review.decision IN ('accepted', 'rejected'))

    UNION ALL
    -- Captured values nothing has replaced yet. The value itself is not here.
    SELECT observation.id, metric.name,
      observation.period_start || ' to ' || observation.period_end, NULL, version.id, NULL,
      observation.computed_at
    FROM metric_observations observation
    JOIN metric_versions version ON version.id = observation.metric_version_id
    JOIN metric_definitions metric ON metric.id = version.metric_id
    WHERE p_kind = 'metric_observation' AND observation.capture_owner_id = p_organization
      AND NOT EXISTS (SELECT 1 FROM metric_observations later WHERE later.supersedes_id = observation.id)

    UNION ALL
    -- Proposals someone else prepared and nobody has decided.
    SELECT proposal.id, metric.name,
      observation.period_start || ' to ' || observation.period_end, proposal.state,
      observation.id, NULL, proposal.covered_through
    FROM becomuna_reporting.coverage_proposals proposal
    JOIN metric_observations observation ON observation.id = proposal.observation_id
    JOIN metric_versions version ON version.id = observation.metric_version_id
    JOIN metric_definitions metric ON metric.id = version.metric_id
    WHERE p_kind = 'coverage_proposal' AND proposal.owner_id = p_organization
      AND proposal.preparer_id IS DISTINCT FROM becomuna_auth.actor()
      AND NOT EXISTS (SELECT 1 FROM becomuna_reporting.coverage_proposal_decisions decided
        WHERE decided.proposal_id = proposal.id)

    UNION ALL
    SELECT attestation.id, metric.name,
      observation.period_start || ' to ' || observation.period_end, attestation.state,
      observation.id, NULL, attestation.covered_through
    FROM becomuna_reporting.coverage_attestations attestation
    JOIN metric_observations observation ON observation.id = attestation.observation_id
    JOIN metric_versions version ON version.id = observation.metric_version_id
    JOIN metric_definitions metric ON metric.id = version.metric_id
    WHERE p_kind = 'coverage_attestation' AND attestation.owner_id = p_organization
      AND NOT EXISTS (SELECT 1 FROM becomuna_reporting.coverage_attestations later
        WHERE later.supersedes_id = attestation.id)

    UNION ALL
    -- Only documents staff uploaded to an operation the actor works in. Files
    -- sent to a person, handed in for a class or issued as a credential are not here.
    SELECT version.id, document.title, 'Version ' || version.revision, NULL,
      upload.operation_id, version.digest, version.created_at
    FROM document_versions version
    JOIN documents document ON document.id = version.document_id
    JOIN file_upload_intents upload ON upload.activated_asset_id = version.asset_id
    WHERE p_kind = 'document_version' AND document.owner_id = p_organization
      AND upload.organization_id = p_organization AND upload.state = 'verified'
      AND upload.recipient_id IS NULL AND upload.assignment_revision_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM credential_artifact_uploads x WHERE x.upload_id = upload.id)
      AND (becomuna_auth.actor_works_in_operation(upload.operation_id, NULL, NULL, 'write_catalog')
        OR becomuna_auth.actor_leads_operation_site(upload.operation_id)
        OR becomuna_auth.actor_has_organization_permission(p_organization, 'reporting_coverage_prepare'))

    UNION ALL
    SELECT version.id, brand.name, 'Version ' || version.revision, version.state, brand.id, NULL,
      version.created_at
    FROM brand_versions version JOIN brands brand ON brand.id = version.brand_id
    WHERE p_kind = 'brand_version' AND brand.owner_id = p_organization AND version.state = 'published'
      AND (manages OR EXISTS (SELECT 1 FROM operations operation
        WHERE operation.operator_id = p_organization
          AND becomuna_auth.actor_leads_operation_site(operation.id)))

    UNION ALL
    SELECT version.id, course.title, 'Version ' || version.revision, version.state, course.id, NULL,
      version.published_at
    FROM course_versions version JOIN courses course ON course.id = version.course_id
    WHERE p_kind = 'course_version' AND version.state = 'published'
      AND (course.publisher_id = p_organization OR EXISTS (SELECT 1 FROM content_licenses license
        WHERE license.course_version_id = version.id AND license.licensee_id = p_organization
          AND license.status = 'active' AND license.valid_from <= now()
          AND (license.valid_to IS NULL OR license.valid_to > now())))
      AND (manages OR authors OR EXISTS (SELECT 1 FROM operations operation
        WHERE operation.operator_id = p_organization
          AND becomuna_auth.actor_works_in_operation(operation.id, NULL, NULL, 'write_catalog')))

    UNION ALL
    SELECT version.id, competency.title, competency.code || ' · version ' || version.revision,
      version.state, competency.id, NULL, version.created_at
    FROM competency_versions version JOIN competencies competency ON competency.id = version.competency_id
    WHERE p_kind = 'competency_version' AND version.state = 'published'
      AND competency.owner_id = p_organization
      AND (authors OR EXISTS (SELECT 1 FROM operations operation
        WHERE operation.operator_id = p_organization
          AND becomuna_auth.actor_works_in_operation(operation.id, NULL, NULL, 'write_catalog')))
  )
  SELECT choice.id, choice.label, choice.detail, choice.state, choice.related_id,
    choice.reference, choice.occurs_at
  FROM choice
  WHERE (p_related IS NULL OR choice.related_id = p_related)
    AND (p_after IS NULL OR choice.id > p_after)
    AND (nullif(btrim(p_search), '') IS NULL
      OR strpos(lower(concat_ws(' ', choice.label, choice.detail)), lower(btrim(p_search))) > 0)
  ORDER BY choice.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

-- What the signed-in learner may start, or go on with, in a class. The start
-- command still checks every rule.
CREATE FUNCTION becomuna_auth.my_open_assessments(p_class uuid)
RETURNS TABLE (
  administration_id uuid,
  title text,
  purpose text,
  opens_at timestamptz,
  closes_at timestamptz,
  access_grant_id uuid,
  class_enrollment_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT administration.id, assessment.title, administration.purpose, administration.opens_at,
    administration.closes_at, access.id, enrollment.id
  FROM class_enrollments enrollment
  JOIN assessment_administrations administration ON administration.class_id = enrollment.class_id
  JOIN assessment_versions version ON version.id = administration.assessment_version_id
  JOIN assessments assessment ON assessment.id = version.assessment_id
  LEFT JOIN LATERAL (
    SELECT granted.id FROM assessment_access_grants granted
    WHERE granted.administration_id = administration.id
      AND granted.class_enrollment_id = enrollment.id AND granted.revoked_at IS NULL
      AND granted.valid_from <= now() AND granted.valid_to > now()
    ORDER BY granted.valid_to DESC LIMIT 1
  ) access ON administration.requires_access_grant
  WHERE enrollment.class_id = p_class AND enrollment.person_id = becomuna_auth.actor()
    AND enrollment.state = 'active' AND administration.state = 'open'
    AND administration.opens_at <= now()
    AND (administration.closes_at IS NULL OR administration.closes_at > now())
    AND version.state = 'published' AND administration.track_policy_id IS NULL
    AND administration.course_unit_id IS NULL
    AND (NOT administration.requires_access_grant OR access.id IS NOT NULL)
  ORDER BY administration.closes_at NULLS LAST, administration.id
  LIMIT 100
$$;

REVOKE ALL ON FUNCTION becomuna_auth.actor_works_in_operation(uuid, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.actor_handles_finance(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.actor_teaches_class(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.actor_sells_curriculum(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.record_choice_person(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_record_choices(uuid, text, uuid, text, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_open_assessments(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_record_choices(uuid, text, uuid, text, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_open_assessments(uuid) TO becomuna_app;
