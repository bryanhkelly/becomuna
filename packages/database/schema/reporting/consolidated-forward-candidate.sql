-- WS-09A consolidated forward CANDIDATE (unallocated; not production-approved).
-- Generated from pinned source blobs below. Structural DDL supports both historical upgrade
-- and the compiler's final model. Canonical runner/catalog/scenario acceptance still required.
-- No transaction wrapper: the allocated migration runner owns the transaction.

-- Source: ws09a-candidate.sql (aee3355f85753c8f6e7423c059844751492b21e7)
-- WS-09A candidate. UNALLOCATED: do not put in forward/ or apply to primary.
-- PostgreSQL 18; execution only on a disposable acceptance database.
-- No new operational tables. All views and functions are owner-only.
CREATE SCHEMA becomuna_reporting;
REVOKE ALL ON SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;

CREATE VIEW becomuna_reporting.metric_catalog AS
SELECT * FROM (VALUES
  ('organizations_created_still_active', 'executive', 'organizations', 'organization', 'count', 'organizations', 'created in window and still active at refresh; not historical stock', 'created_at', 'current'),
  ('sites_created_still_active', 'geographic', 'sites', 'site', 'count', 'sites', 'created in window and still active; not delivery sites or reach', 'created_at', 'current'),
  ('operations_created_still_active', 'institutional', 'operations', 'operation', 'count', 'operations', 'created in window and still active at refresh', 'created_at', 'current'),
  ('class_enrollment_records', 'enrollment', 'class_enrollments', 'Class enrollment', 'count', 'enrollments', 'active, completed, transferred or withdrawn; excludes pending/cancelled', 'starts_at', 'current'),
  ('unique_enrolled_learners', 'community_impact', 'class_enrollments', 'canonical Person', 'distinct_person', 'learners', 'same eligible Class enrollment cohort; dedupe across Classes', 'starts_at', 'current'),
  ('attested_attendance', 'participation', 'session_attendance', 'current attendance decision', 'count', 'decisions', 'all current attested decisions; not physical presence', 'observed_at', 'revisioned'),
  ('attendance_present_or_late_rate', 'participation', 'session_attendance', 'current attendance decision', 'ratio', 'percent', 'present or late / present, late, partial or absent; excused excluded; partial not full attendance', 'observed_at', 'revisioned'),
  ('completion_decisions', 'learning', 'class_outcomes', 'current completion decision', 'count', 'decisions', 'kind completion with policy pin; not interpreted as pass or unique completed learner', 'decided_at', 'revisioned'),
  ('verified_minutes', 'learning', 'verified_learning_time', 'current verified time decision', 'sum', 'minutes', 'verified only; voided excluded; effective local date represented as UTC date key', 'occurred_on', 'revisioned'),
  ('assessment_points_rate', 'learning', 'assessment_results', 'latest result per attempt', 'ratio', 'percent', 'latest finalized result; weighted points / max points; all purposes, not official grade', 'finalized_at', 'revisioned'),
  ('academic_credits_awarded', 'academic', 'credit_awards', 'formal credit award', 'sum', 'credits', 'recorded formal awards only; not inferred from completion', 'awarded_at', 'current'),
  ('official_grade_decisions', 'academic', 'official_academic_grades', 'current official grade', 'count', 'grades', 'current official grade adoption; no score interpretation', 'finalized_at', 'revisioned'),
  ('sessions_ended', 'operational', 'class_sessions', 'scheduled Class occurrence', 'count', 'sessions', 'actual start and end recorded; not verified learning minutes', 'actual_end', 'current'),
  ('launch_workflows', 'operational', 'launch_workflows', 'launch workflow', 'count', 'workflows', 'all recorded launch workflows; not open sites', 'created_at', 'current'),
  ('accepted_relationships', 'partnerships', 'relationships', 'formal relationship', 'count', 'relationships', 'currently accepted relationship whose validity start is in period; not acceptance chronology or authority', 'valid_from', 'current'),
  ('funding_award_commitment', 'funding', 'funding_awards', 'award', 'sum', 'currency', 'active/completed awards; recipient-side commitment, not cash', 'valid_from', 'current'),
  ('funding_reconciled_receipts', 'funding', 'funding_disbursements', 'reconciled disbursement', 'sum', 'currency', 'reconciled with evidence; reversed excluded; recipient-side receipt', 'received_at', 'current'),
  ('settled_payment_amount', 'financial', 'payments', 'payment', 'sum', 'currency', 'settled payments by invoice issuer; gross before refunds', 'settled_at', 'current'),
  ('settled_refund_amount', 'financial', 'refunds', 'refund', 'sum', 'currency', 'settled refunds by original invoice issuer; separate from payment totals', 'occurred_at', 'current'),
  ('campaign_recipient_records', 'communications', 'campaign_recipients', 'frozen recipient', 'count', 'recipients', 'frozen audience entries; not consent or engagement', 'created_at', 'current'),
  ('campaign_delivery_confirmed', 'communications', 'campaign_deliveries', 'delivery identity', 'count', 'deliveries', 'current delivered projection with matching receipt; not opens, clicks or participation', 'provider receipt occurred_at', 'current'),
  ('survey_response_records', 'engagement', 'survey_responses', 'response', 'count', 'responses', 'response receipt; no respondent identity or answers', 'submitted_at', 'current')
) AS m(metric_code,domain,source_table,grain,aggregation,unit,population,time_basis,history_kind);

-- Current observation, not a historical reconstruction. Source revision IDs retained.
-- Class delivery site is deliberately NULL until an authoritative assignment is supplied.
CREATE VIEW becomuna_reporting.current_facts AS
SELECT 'organizations_created_still_active'::text AS metric_code, 'organizations'::text AS source_table, x.id AS source_id,
       x.id AS owner_id, NULL::uuid AS operation_id, NULL::uuid AS site_id, NULL::uuid AS program_id, NULL::uuid AS class_id,
       NULL::uuid AS person_id, x.created_at AS business_at, x.created_at AS recorded_at, NULL::uuid AS supersedes_id,
       1::numeric AS amount, NULL::numeric AS denominator, NULL::text AS currency
FROM public.organizations x
WHERE x.status='active'
UNION ALL
SELECT 'sites_created_still_active'::text AS metric_code, 'sites'::text AS source_table, x.id AS source_id,
       x.owner_id AS owner_id, NULL::uuid AS operation_id, x.id AS site_id, NULL::uuid AS program_id, NULL::uuid AS class_id,
       NULL::uuid AS person_id, x.created_at AS business_at, x.created_at AS recorded_at, NULL::uuid AS supersedes_id,
       1::numeric AS amount, NULL::numeric AS denominator, NULL::text AS currency
FROM public.sites x
WHERE x.status='active'
UNION ALL
SELECT 'operations_created_still_active'::text AS metric_code, 'operations'::text AS source_table, x.id AS source_id,
       x.operator_id AS owner_id, x.id AS operation_id, NULL::uuid AS site_id, NULL::uuid AS program_id, NULL::uuid AS class_id,
       NULL::uuid AS person_id, x.created_at AS business_at, x.created_at AS recorded_at, NULL::uuid AS supersedes_id,
       1::numeric AS amount, NULL::numeric AS denominator, NULL::text AS currency
FROM public.operations x
WHERE x.status='active'
UNION ALL
SELECT 'class_enrollment_records'::text AS metric_code, 'class_enrollments'::text AS source_table, e.id AS source_id,
       o.operator_id AS owner_id, o.id AS operation_id, NULL::uuid AS site_id, pv.program_id AS program_id, e.class_id AS class_id,
       e.person_id AS person_id, e.starts_at AS business_at, e.created_at AS recorded_at, e.previous_id AS supersedes_id,
       1::numeric AS amount, NULL::numeric AS denominator, NULL::text AS currency
FROM public.class_enrollments e JOIN public.operations o ON o.id=e.operation_id JOIN public.deployments d ON d.id=e.deployment_id AND d.operation_id=o.id JOIN public.offering_versions ov ON ov.id=d.offering_version_id JOIN public.program_versions pv ON pv.id=ov.program_version_id
WHERE e.state IN ('active','completed','transferred','withdrawn') AND e.starts_at IS NOT NULL
UNION ALL
SELECT 'unique_enrolled_learners'::text AS metric_code, 'class_enrollments'::text AS source_table, e.id AS source_id,
       o.operator_id AS owner_id, o.id AS operation_id, NULL::uuid AS site_id, pv.program_id AS program_id, e.class_id AS class_id,
       e.person_id AS person_id, e.starts_at AS business_at, e.created_at AS recorded_at, e.previous_id AS supersedes_id,
       1::numeric AS amount, NULL::numeric AS denominator, NULL::text AS currency
FROM public.class_enrollments e JOIN public.operations o ON o.id=e.operation_id JOIN public.deployments d ON d.id=e.deployment_id AND d.operation_id=o.id JOIN public.offering_versions ov ON ov.id=d.offering_version_id JOIN public.program_versions pv ON pv.id=ov.program_version_id
WHERE e.state IN ('active','completed','transferred','withdrawn') AND e.starts_at IS NOT NULL
UNION ALL
SELECT 'attested_attendance'::text AS metric_code, 'session_attendance'::text AS source_table, x.id AS source_id,
       o.operator_id AS owner_id, o.id AS operation_id, NULL::uuid AS site_id, pv.program_id AS program_id, e.class_id AS class_id,
       e.person_id AS person_id, x.observed_at AS business_at, x.created_at AS recorded_at, x.supersedes_id AS supersedes_id,
       1::numeric AS amount, NULL::numeric AS denominator, NULL::text AS currency
FROM public.session_attendance x JOIN public.session_participants sp ON sp.id=x.participant_id JOIN public.class_enrollments e ON e.id=sp.class_enrollment_id JOIN public.class_sessions cs ON cs.id=sp.session_id AND cs.class_id=e.class_id JOIN public.operations o ON o.id=e.operation_id JOIN public.deployments d ON d.id=e.deployment_id AND d.operation_id=o.id JOIN public.offering_versions ov ON ov.id=d.offering_version_id JOIN public.program_versions pv ON pv.id=ov.program_version_id
WHERE x.is_current
UNION ALL
SELECT 'attendance_present_or_late_rate'::text AS metric_code, 'session_attendance'::text AS source_table, x.id AS source_id,
       o.operator_id AS owner_id, o.id AS operation_id, NULL::uuid AS site_id, pv.program_id AS program_id, e.class_id AS class_id,
       e.person_id AS person_id, x.observed_at AS business_at, x.created_at AS recorded_at, x.supersedes_id AS supersedes_id,
       CASE WHEN x.state IN ('present','late') THEN 1::numeric ELSE 0::numeric END AS amount, 1::numeric AS denominator, NULL::text AS currency
FROM public.session_attendance x JOIN public.session_participants sp ON sp.id=x.participant_id JOIN public.class_enrollments e ON e.id=sp.class_enrollment_id JOIN public.class_sessions cs ON cs.id=sp.session_id AND cs.class_id=e.class_id JOIN public.operations o ON o.id=e.operation_id JOIN public.deployments d ON d.id=e.deployment_id AND d.operation_id=o.id JOIN public.offering_versions ov ON ov.id=d.offering_version_id JOIN public.program_versions pv ON pv.id=ov.program_version_id
WHERE x.is_current AND x.state IN ('present','late','partial','absent')
UNION ALL
SELECT 'completion_decisions'::text AS metric_code, 'class_outcomes'::text AS source_table, x.id AS source_id,
       o.operator_id AS owner_id, o.id AS operation_id, NULL::uuid AS site_id, pv.program_id AS program_id, e.class_id AS class_id,
       e.person_id AS person_id, x.decided_at AS business_at, x.created_at AS recorded_at, x.supersedes_id AS supersedes_id,
       1::numeric AS amount, NULL::numeric AS denominator, NULL::text AS currency
FROM public.class_outcomes x JOIN public.class_enrollments e ON e.id=x.class_enrollment_id AND e.class_id=x.class_id JOIN public.operations o ON o.id=e.operation_id JOIN public.deployments d ON d.id=e.deployment_id AND d.operation_id=o.id JOIN public.offering_versions ov ON ov.id=d.offering_version_id JOIN public.program_versions pv ON pv.id=ov.program_version_id
WHERE x.is_current AND x.kind='completion' AND x.completion_policy_version_id IS NOT NULL
UNION ALL
SELECT 'verified_minutes'::text AS metric_code, 'verified_learning_time'::text AS source_table, x.id AS source_id,
       o.operator_id AS owner_id, o.id AS operation_id, NULL::uuid AS site_id, pv.program_id AS program_id, e.class_id AS class_id,
       e.person_id AS person_id, (x.occurred_on::timestamp AT TIME ZONE 'UTC') AS business_at, x.created_at AS recorded_at, x.supersedes_id AS supersedes_id,
       x.minutes AS amount, NULL::numeric AS denominator, NULL::text AS currency
FROM public.verified_learning_time x JOIN public.class_enrollments e ON e.id=x.class_enrollment_id JOIN public.operations o ON o.id=e.operation_id JOIN public.deployments d ON d.id=e.deployment_id AND d.operation_id=o.id JOIN public.offering_versions ov ON ov.id=d.offering_version_id JOIN public.program_versions pv ON pv.id=ov.program_version_id
WHERE x.is_current AND x.decision='verified'
UNION ALL
SELECT 'assessment_points_rate'::text AS metric_code, 'assessment_results'::text AS source_table, x.id AS source_id,
       o.operator_id AS owner_id, o.id AS operation_id, NULL::uuid AS site_id, pv.program_id AS program_id, e.class_id AS class_id,
       e.person_id AS person_id, x.finalized_at AS business_at, x.created_at AS recorded_at, NULL::uuid AS supersedes_id,
       x.points AS amount, x.max_points AS denominator, NULL::text AS currency
FROM public.assessment_results x JOIN public.assessment_attempts a ON a.id=x.attempt_id JOIN public.class_enrollments e ON e.id=a.class_enrollment_id AND e.class_id=a.class_id JOIN public.operations o ON o.id=e.operation_id JOIN public.deployments d ON d.id=e.deployment_id AND d.operation_id=o.id JOIN public.offering_versions ov ON ov.id=d.offering_version_id JOIN public.program_versions pv ON pv.id=ov.program_version_id
WHERE x.finalized_at IS NOT NULL AND x.max_points>0 AND NOT EXISTS (SELECT 1 FROM public.assessment_results r WHERE r.attempt_id=x.attempt_id AND r.revision>x.revision)
UNION ALL
SELECT 'academic_credits_awarded'::text AS metric_code, 'credit_awards'::text AS source_table, x.id AS source_id,
       o.operator_id AS owner_id, o.id AS operation_id, NULL::uuid AS site_id, NULL::uuid AS program_id, NULL::uuid AS class_id,
       s.person_id AS person_id, x.awarded_at AS business_at, x.created_at AS recorded_at, NULL::uuid AS supersedes_id,
       x.credits AS amount, NULL::numeric AS denominator, NULL::text AS currency
FROM public.credit_awards x JOIN public.operations o ON o.id=x.operation_id JOIN public.academic_student_records s ON s.id=x.student_record_id
WHERE TRUE
UNION ALL
SELECT 'official_grade_decisions'::text AS metric_code, 'official_academic_grades'::text AS source_table, x.id AS source_id,
       o.operator_id AS owner_id, o.id AS operation_id, NULL::uuid AS site_id, pv.program_id AS program_id, e.class_id AS class_id,
       e.person_id AS person_id, x.finalized_at AS business_at, x.created_at AS recorded_at, x.supersedes_id AS supersedes_id,
       1::numeric AS amount, NULL::numeric AS denominator, NULL::text AS currency
FROM public.official_academic_grades x JOIN public.class_enrollments e ON e.id=x.class_enrollment_id AND e.operation_id=x.operation_id JOIN public.operations o ON o.id=e.operation_id JOIN public.deployments d ON d.id=e.deployment_id AND d.operation_id=o.id JOIN public.offering_versions ov ON ov.id=d.offering_version_id JOIN public.program_versions pv ON pv.id=ov.program_version_id
WHERE x.is_current
UNION ALL
SELECT 'sessions_ended'::text AS metric_code, 'class_sessions'::text AS source_table, x.id AS source_id,
       o.operator_id AS owner_id, o.id AS operation_id, NULL::uuid AS site_id, pv.program_id AS program_id, c.id AS class_id,
       NULL::uuid AS person_id, x.actual_end AS business_at, x.created_at AS recorded_at, NULL::uuid AS supersedes_id,
       1::numeric AS amount, NULL::numeric AS denominator, NULL::text AS currency
FROM public.class_sessions x JOIN public.classes c ON c.id=x.class_id JOIN public.deployments d ON d.id=c.deployment_id JOIN public.operations o ON o.id=d.operation_id JOIN public.offering_versions ov ON ov.id=d.offering_version_id JOIN public.program_versions pv ON pv.id=ov.program_version_id
WHERE x.actual_start IS NOT NULL AND x.actual_end IS NOT NULL
UNION ALL
SELECT 'launch_workflows'::text AS metric_code, 'launch_workflows'::text AS source_table, x.id AS source_id,
       o.operator_id AS owner_id, o.id AS operation_id, x.site_id AS site_id, NULL::uuid AS program_id, NULL::uuid AS class_id,
       NULL::uuid AS person_id, x.created_at AS business_at, x.created_at AS recorded_at, NULL::uuid AS supersedes_id,
       1::numeric AS amount, NULL::numeric AS denominator, NULL::text AS currency
FROM public.launch_workflows x JOIN public.operations o ON o.id=x.operation_id
WHERE TRUE
UNION ALL
SELECT 'accepted_relationships'::text AS metric_code, 'relationships'::text AS source_table, x.id AS source_id,
       org.id AS owner_id, NULL::uuid AS operation_id, NULL::uuid AS site_id, NULL::uuid AS program_id, NULL::uuid AS class_id,
       NULL::uuid AS person_id, x.valid_from AS business_at, x.created_at AS recorded_at, NULL::uuid AS supersedes_id,
       1::numeric AS amount, NULL::numeric AS denominator, NULL::text AS currency
FROM public.relationships x JOIN public.entity_refs er ON er.id=x.source_id JOIN public.organizations org ON org.id=er.organization_id
WHERE x.state='accepted' AND x.valid_from<=now() AND (x.valid_to IS NULL OR x.valid_to>now())
UNION ALL
SELECT 'funding_award_commitment'::text AS metric_code, 'funding_awards'::text AS source_table, x.id AS source_id,
       x.recipient_id AS owner_id, NULL::uuid AS operation_id, NULL::uuid AS site_id, NULL::uuid AS program_id, NULL::uuid AS class_id,
       NULL::uuid AS person_id, x.valid_from AS business_at, x.created_at AS recorded_at, NULL::uuid AS supersedes_id,
       x.amount AS amount, NULL::numeric AS denominator, x.currency AS currency
FROM public.funding_awards x
WHERE x.state IN ('active','completed')
UNION ALL
SELECT 'funding_reconciled_receipts'::text AS metric_code, 'funding_disbursements'::text AS source_table, x.id AS source_id,
       a.recipient_id AS owner_id, NULL::uuid AS operation_id, NULL::uuid AS site_id, NULL::uuid AS program_id, NULL::uuid AS class_id,
       NULL::uuid AS person_id, x.received_at AS business_at, x.created_at AS recorded_at, NULL::uuid AS supersedes_id,
       x.amount AS amount, NULL::numeric AS denominator, x.currency AS currency
FROM public.funding_disbursements x JOIN public.funding_awards a ON a.id=x.award_id
WHERE x.state='reconciled' AND x.reconciliation_evidence_id IS NOT NULL AND x.reconciled_at IS NOT NULL AND x.received_at IS NOT NULL AND x.currency=a.currency
UNION ALL
SELECT 'settled_payment_amount'::text AS metric_code, 'payments'::text AS source_table, x.id AS source_id,
       i.issuer_id AS owner_id, NULL::uuid AS operation_id, NULL::uuid AS site_id, NULL::uuid AS program_id, NULL::uuid AS class_id,
       NULL::uuid AS person_id, x.settled_at AS business_at, x.created_at AS recorded_at, NULL::uuid AS supersedes_id,
       x.amount AS amount, NULL::numeric AS denominator, x.currency AS currency
FROM public.payments x JOIN public.invoices i ON i.id=x.invoice_id
WHERE x.state='settled' AND x.currency=i.currency AND x.settled_at IS NOT NULL
UNION ALL
SELECT 'settled_refund_amount'::text AS metric_code, 'refunds'::text AS source_table, x.id AS source_id,
       i.issuer_id AS owner_id, NULL::uuid AS operation_id, NULL::uuid AS site_id, NULL::uuid AS program_id, NULL::uuid AS class_id,
       NULL::uuid AS person_id, x.occurred_at AS business_at, x.created_at AS recorded_at, NULL::uuid AS supersedes_id,
       x.amount AS amount, NULL::numeric AS denominator, pay.currency AS currency
FROM public.refunds x JOIN public.payments pay ON pay.id=x.payment_id JOIN public.invoices i ON i.id=pay.invoice_id
WHERE x.state='settled' AND pay.state='settled' AND pay.currency=i.currency
UNION ALL
SELECT 'campaign_recipient_records'::text AS metric_code, 'campaign_recipients'::text AS source_table, x.id AS source_id,
       c.owner_id AS owner_id, NULL::uuid AS operation_id, NULL::uuid AS site_id, NULL::uuid AS program_id, NULL::uuid AS class_id,
       NULL::uuid AS person_id, x.created_at AS business_at, x.created_at AS recorded_at, NULL::uuid AS supersedes_id,
       1::numeric AS amount, NULL::numeric AS denominator, NULL::text AS currency
FROM public.campaign_recipients x JOIN public.campaigns c ON c.id=x.campaign_id
WHERE TRUE
UNION ALL
SELECT 'campaign_delivery_confirmed'::text AS metric_code, 'campaign_deliveries'::text AS source_table, x.id AS source_id,
       c.owner_id AS owner_id, NULL::uuid AS operation_id, NULL::uuid AS site_id, NULL::uuid AS program_id, NULL::uuid AS class_id,
       NULL::uuid AS person_id, receipt.occurred_at AS business_at, receipt.created_at AS recorded_at, NULL::uuid AS supersedes_id,
       1::numeric AS amount, NULL::numeric AS denominator, NULL::text AS currency
FROM public.campaign_deliveries x JOIN public.campaign_recipients r ON r.id=x.recipient_id JOIN public.campaigns c ON c.id=r.campaign_id
JOIN LATERAL (
  SELECT e.occurred_at,e.created_at FROM public.domain_events e
  WHERE e.aggregate_type='campaign_delivery' AND e.aggregate_id=x.id
    AND e.event_kind='campaign.delivery.receipt_recorded' AND e.payload->>'state'='delivered'
    AND e.payload->>'reference'=x.provider_ref
  ORDER BY e.occurred_at,e.id LIMIT 1
) receipt ON TRUE
WHERE x.state='delivered'
UNION ALL
SELECT 'survey_response_records'::text AS metric_code, 'survey_responses'::text AS source_table, x.id AS source_id,
       c.owner_id AS owner_id, NULL::uuid AS operation_id, NULL::uuid AS site_id, NULL::uuid AS program_id, NULL::uuid AS class_id,
       NULL::uuid AS person_id, x.submitted_at AS business_at, x.created_at AS recorded_at, NULL::uuid AS supersedes_id,
       1::numeric AS amount, NULL::numeric AS denominator, NULL::text AS currency
FROM public.survey_responses x JOIN public.survey_campaigns c ON c.id=x.campaign_id
WHERE TRUE;

CREATE VIEW becomuna_reporting.fact_geography AS
SELECT f.metric_code,f.source_id,f.owner_id,g.area_id,g.area_version_id
FROM becomuna_reporting.current_facts f JOIN public.site_geographic_assignments g ON g.site_id=f.site_id
JOIN public.geographic_area_versions v ON v.id=g.area_version_id AND v.area_id=g.area_id
WHERE g.valid_from<=f.business_at AND (g.valid_to IS NULL OR g.valid_to>f.business_at)
  AND v.valid_from<=(f.business_at AT TIME ZONE 'UTC')::date
  AND (v.valid_to IS NULL OR v.valid_to>(f.business_at AT TIME ZONE 'UTC')::date);

-- Eligibility evidence only. This is not a disclosure decision or a runtime grant.
CREATE VIEW becomuna_reporting.eligible_grant_metrics AS
SELECT g.id AS grant_id, gm.metric_id, g.scope_id, g.grantee_id, g.min_cell_size,
       g.valid_from, g.valid_to
FROM public.reporting_grants g
JOIN public.reporting_grant_metrics gm ON gm.grant_id=g.id
JOIN public.relationships r ON r.id=g.relationship_id AND r.source_id=g.scope_id
JOIN public.entity_refs target ON target.id=r.target_id AND target.kind='organization' AND target.organization_id=g.grantee_id
WHERE g.aggregation='aggregate_only' AND g.revoked_at IS NULL
  AND g.valid_from<=now() AND (g.valid_to IS NULL OR g.valid_to>now())
  AND r.state='accepted' AND r.valid_from<=now() AND (r.valid_to IS NULL OR r.valid_to>now())
  AND g.min_cell_size>0;

-- Direct classifications are separate from authorization. Tags have no temporal removal
-- history in the operational model; do not claim they are historical.
CREATE VIEW becomuna_reporting.fact_entity_scopes AS
SELECT f.metric_code,f.source_id,f.owner_id,r.id AS scope_id
FROM becomuna_reporting.current_facts f
JOIN public.entity_refs r ON
 (r.kind='organization' AND r.organization_id=f.owner_id)
 OR (r.kind='operation' AND r.operation_id=f.operation_id)
 OR (r.kind='site' AND r.site_id=f.site_id)
 OR (r.kind='program' AND r.program_id=f.program_id)
 OR (r.kind='class' AND r.class_id=f.class_id)
 OR (r.kind='deployment' AND EXISTS (SELECT 1 FROM public.classes c WHERE c.id=f.class_id AND c.deployment_id=r.deployment_id));

CREATE VIEW becomuna_reporting.fact_current_tags AS
SELECT DISTINCT s.metric_code,s.source_id,s.owner_id,t.tag_id
FROM becomuna_reporting.fact_entity_scopes s
JOIN public.entity_tags t ON t.entity_id=s.scope_id
JOIN public.tags tag ON tag.id=t.tag_id AND tag.owner_id=s.owner_id;

CREATE VIEW becomuna_reporting.fact_formal_relationships AS
SELECT DISTINCT s.metric_code,s.source_id,s.owner_id,r.id AS relationship_id,
       target.organization_id AS affiliated_organization_id,target.network_id
FROM becomuna_reporting.fact_entity_scopes s
JOIN becomuna_reporting.current_facts f USING(metric_code,source_id,owner_id)
JOIN public.relationships r ON r.source_id=s.scope_id
JOIN public.entity_refs target ON target.id=r.target_id
WHERE r.state='accepted' AND r.valid_from<=f.business_at
  AND (r.valid_to IS NULL OR r.valid_to>f.business_at)
  AND r.valid_from<=now() AND (r.valid_to IS NULL OR r.valid_to>now())
  AND target.kind IN ('organization','network');

CREATE FUNCTION becomuna_reporting.owner_aggregate(
 p_owner uuid,p_from timestamptz,p_to timestamptz,
 p_operation uuid DEFAULT NULL,p_class uuid DEFAULT NULL,
 p_program uuid DEFAULT NULL,p_site uuid DEFAULT NULL,
 p_area uuid DEFAULT NULL,p_tag uuid DEFAULT NULL,p_network uuid DEFAULT NULL,
 p_relationship uuid DEFAULT NULL
) RETURNS TABLE(metric_code text,owner_id uuid,currency text,unit text,aggregation text,
 fact_count bigint,identified_person_count bigint,value numeric)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public
AS $aggregate$
SELECT f.metric_code, f.owner_id, f.currency, m.unit, m.aggregation,
       count(*) AS fact_count, count(DISTINCT f.person_id) AS identified_person_count,
       CASE m.aggregation
         WHEN 'distinct_person' THEN count(DISTINCT f.person_id)::numeric
         WHEN 'ratio' THEN 100 * sum(f.amount) / NULLIF(sum(f.denominator),0)
         WHEN 'sum' THEN sum(f.amount)
         WHEN 'count' THEN count(*)::numeric
       END AS value
FROM becomuna_reporting.current_facts f
JOIN becomuna_reporting.metric_catalog m USING(metric_code)
WHERE f.owner_id=p_owner AND f.business_at>=p_from AND f.business_at<p_to
  -- Stock measures represent creations still active at the current refresh, not past stock.
  AND (p_operation IS NULL OR f.operation_id=p_operation)
  AND (p_class IS NULL OR f.class_id=p_class)
  AND (p_program IS NULL OR f.program_id=p_program)
  AND (p_site IS NULL OR f.site_id=p_site)
  AND (p_area IS NULL OR EXISTS (SELECT 1 FROM becomuna_reporting.fact_geography g
    WHERE g.metric_code=f.metric_code AND g.source_id=f.source_id AND g.owner_id=f.owner_id AND g.area_id=p_area))
  AND (p_tag IS NULL OR EXISTS (SELECT 1 FROM becomuna_reporting.fact_current_tags t
    WHERE t.metric_code=f.metric_code AND t.source_id=f.source_id AND t.owner_id=f.owner_id AND t.tag_id=p_tag))
  AND ((p_network IS NULL AND p_relationship IS NULL) OR EXISTS (
    SELECT 1 FROM becomuna_reporting.fact_formal_relationships r
    WHERE r.metric_code=f.metric_code AND r.source_id=f.source_id AND r.owner_id=f.owner_id
      AND (p_network IS NULL OR r.network_id=p_network)
      AND (p_relationship IS NULL OR r.relationship_id=p_relationship)))
GROUP BY f.metric_code,f.owner_id,f.currency,m.unit,m.aggregation
$aggregate$;

REVOKE ALL ON ALL TABLES IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;

-- Source: ws09a-snapshot-candidate.sql (55c0834fe94f82e45c5924265c8b18b4082cf6ca)
-- Unallocated snapshot model delta; disposable execution only, not a forward migration.
DO $reporting_structure$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observations'::regclass AND attname='capture_contract' AND attnum>0 AND NOT attisdropped) THEN
  ALTER TABLE public.metric_observations
   ALTER COLUMN value DROP NOT NULL,
   ADD COLUMN capture_contract text,
   ADD COLUMN capture_state text,
   ADD COLUMN capture_fact_count bigint,
   ADD COLUMN capture_owner_id uuid REFERENCES public.organizations(id),
   ADD COLUMN capture_currency text,
   ADD COLUMN capture_key text UNIQUE,
   ADD COLUMN supersedes_id uuid UNIQUE REFERENCES public.metric_observations(id),
   ADD CONSTRAINT metric_observations_capture_context CHECK (
   (capture_contract IS NULL AND capture_owner_id IS NULL AND capture_currency IS NULL AND capture_key IS NULL AND supersedes_id IS NULL AND capture_state IS NULL AND capture_fact_count IS NULL AND value IS NOT NULL) OR (capture_contract IS NOT NULL AND capture_contract = 'ws09a-v1' AND capture_owner_id IS NOT NULL AND capture_key IS NOT NULL AND capture_state IS NOT NULL AND capture_fact_count IS NOT NULL AND capture_fact_count >= 0 AND (supersedes_id IS NULL OR supersedes_id <> id) AND ((capture_state = 'available' AND value IS NOT NULL AND capture_fact_count > 0) OR (capture_state = 'unavailable' AND value IS NULL AND capture_fact_count = 0 AND population_count = 0)))
   );
  ALTER TABLE public.metric_observation_sources DROP CONSTRAINT metric_observation_sources_exactly_one;
  ALTER TABLE public.metric_observation_sources
   ADD COLUMN organization_id uuid CONSTRAINT "metric_observation_sources_organization_id_fkey" REFERENCES public.organizations(id),
   ADD CONSTRAINT "metric_observation_sources_observation_id_organization_id_key" UNIQUE (observation_id,organization_id),
   ADD COLUMN site_id uuid CONSTRAINT "metric_observation_sources_site_id_fkey" REFERENCES public.sites(id),
   ADD CONSTRAINT "metric_observation_sources_observation_id_site_id_key" UNIQUE (observation_id,site_id),
   ADD COLUMN operation_id uuid CONSTRAINT "metric_observation_sources_operation_id_fkey" REFERENCES public.operations(id),
   ADD CONSTRAINT "metric_observation_sources_observation_id_operation_id_key" UNIQUE (observation_id,operation_id),
   ADD COLUMN class_enrollment_id uuid CONSTRAINT "metric_observation_sources_class_enrollment_id_fkey" REFERENCES public.class_enrollments(id),
   ADD CONSTRAINT "metric_observation_sources_observation_id_class_enro_9bd490bfbb" UNIQUE (observation_id,class_enrollment_id),
   ADD COLUMN verified_learning_time_id uuid CONSTRAINT "metric_observation_sources_verified_learning_time_id_fkey" REFERENCES public.verified_learning_time(id),
   ADD CONSTRAINT "metric_observation_sources_observation_id_verified_l_a34fbf4ea5" UNIQUE (observation_id,verified_learning_time_id),
   ADD COLUMN assessment_result_id uuid CONSTRAINT "metric_observation_sources_assessment_result_id_fkey" REFERENCES public.assessment_results(id),
   ADD CONSTRAINT "metric_observation_sources_observation_id_assessment_1a87de0509" UNIQUE (observation_id,assessment_result_id),
   ADD COLUMN credit_award_id uuid CONSTRAINT "metric_observation_sources_credit_award_id_fkey" REFERENCES public.credit_awards(id),
   ADD CONSTRAINT "metric_observation_sources_observation_id_credit_award_id_key" UNIQUE (observation_id,credit_award_id),
   ADD COLUMN official_grade_id uuid CONSTRAINT "metric_observation_sources_official_grade_id_fkey" REFERENCES public.official_academic_grades(id),
   ADD CONSTRAINT "metric_observation_sources_observation_id_official_grade_id_key" UNIQUE (observation_id,official_grade_id),
   ADD COLUMN class_session_id uuid CONSTRAINT "metric_observation_sources_class_session_id_fkey" REFERENCES public.class_sessions(id),
   ADD CONSTRAINT "metric_observation_sources_observation_id_class_session_id_key" UNIQUE (observation_id,class_session_id),
   ADD COLUMN launch_workflow_id uuid CONSTRAINT "metric_observation_sources_launch_workflow_id_fkey" REFERENCES public.launch_workflows(id),
   ADD CONSTRAINT "metric_observation_sources_observation_id_launch_wor_fbc76a61f8" UNIQUE (observation_id,launch_workflow_id),
   ADD COLUMN relationship_id uuid CONSTRAINT "metric_observation_sources_relationship_id_fkey" REFERENCES public.relationships(id),
   ADD CONSTRAINT "metric_observation_sources_observation_id_relationship_id_key" UNIQUE (observation_id,relationship_id),
   ADD COLUMN funding_award_id uuid CONSTRAINT "metric_observation_sources_funding_award_id_fkey" REFERENCES public.funding_awards(id),
   ADD CONSTRAINT "metric_observation_sources_observation_id_funding_award_id_key" UNIQUE (observation_id,funding_award_id),
   ADD COLUMN payment_id uuid CONSTRAINT "metric_observation_sources_payment_id_fkey" REFERENCES public.payments(id),
   ADD CONSTRAINT "metric_observation_sources_observation_id_payment_id_key" UNIQUE (observation_id,payment_id),
   ADD COLUMN refund_id uuid CONSTRAINT "metric_observation_sources_refund_id_fkey" REFERENCES public.refunds(id),
   ADD CONSTRAINT "metric_observation_sources_observation_id_refund_id_key" UNIQUE (observation_id,refund_id),
   ADD COLUMN campaign_recipient_id uuid CONSTRAINT "metric_observation_sources_campaign_recipient_id_fkey" REFERENCES public.campaign_recipients(id),
   ADD CONSTRAINT "metric_observation_sources_observation_id_campaign_r_fec8e2dc92" UNIQUE (observation_id,campaign_recipient_id),
   ADD COLUMN campaign_delivery_id uuid CONSTRAINT "metric_observation_sources_campaign_delivery_id_fkey" REFERENCES public.campaign_deliveries(id),
   ADD CONSTRAINT "metric_observation_sources_observation_id_campaign_d_be8fc36d2a" UNIQUE (observation_id,campaign_delivery_id),
   ADD CONSTRAINT metric_observation_sources_exactly_one CHECK (num_nonnulls(enrollment_id,session_attendance_id,outcome_id,survey_response_id,funding_disbursement_id,organization_id,site_id,operation_id,class_enrollment_id,verified_learning_time_id,assessment_result_id,credit_award_id,official_grade_id,class_session_id,launch_workflow_id,relationship_id,funding_award_id,payment_id,refund_id,campaign_recipient_id,campaign_delivery_id)=1);
  CREATE INDEX "ix_metric_observation_sources_organization_id" ON public.metric_observation_sources(organization_id);
  CREATE INDEX "ix_metric_observation_sources_site_id" ON public.metric_observation_sources(site_id);
  CREATE INDEX "ix_metric_observation_sources_operation_id" ON public.metric_observation_sources(operation_id);
  CREATE INDEX "ix_metric_observation_sources_class_enrollment_id" ON public.metric_observation_sources(class_enrollment_id);
  CREATE INDEX "ix_metric_observation_sources_verified_learning_time_id" ON public.metric_observation_sources(verified_learning_time_id);
  CREATE INDEX "ix_metric_observation_sources_assessment_result_id" ON public.metric_observation_sources(assessment_result_id);
  CREATE INDEX "ix_metric_observation_sources_credit_award_id" ON public.metric_observation_sources(credit_award_id);
  CREATE INDEX "ix_metric_observation_sources_official_grade_id" ON public.metric_observation_sources(official_grade_id);
  CREATE INDEX "ix_metric_observation_sources_class_session_id" ON public.metric_observation_sources(class_session_id);
  CREATE INDEX "ix_metric_observation_sources_launch_workflow_id" ON public.metric_observation_sources(launch_workflow_id);
  CREATE INDEX "ix_metric_observation_sources_relationship_id" ON public.metric_observation_sources(relationship_id);
  CREATE INDEX "ix_metric_observation_sources_funding_award_id" ON public.metric_observation_sources(funding_award_id);
  CREATE INDEX "ix_metric_observation_sources_payment_id" ON public.metric_observation_sources(payment_id);
  CREATE INDEX "ix_metric_observation_sources_refund_id" ON public.metric_observation_sources(refund_id);
  CREATE INDEX "ix_metric_observation_sources_campaign_recipient_id" ON public.metric_observation_sources(campaign_recipient_id);
  CREATE INDEX "ix_metric_observation_sources_campaign_delivery_id" ON public.metric_observation_sources(campaign_delivery_id);
 ELSIF NOT (EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observations'::regclass AND attname='capture_contract' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observations'::regclass AND attname='capture_state' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observations'::regclass AND attname='capture_fact_count' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observations'::regclass AND attname='capture_owner_id' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observations'::regclass AND attname='capture_currency' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observations'::regclass AND attname='capture_key' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observations'::regclass AND attname='supersedes_id' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observation_sources'::regclass AND attname='organization_id' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observation_sources'::regclass AND attname='site_id' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observation_sources'::regclass AND attname='operation_id' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observation_sources'::regclass AND attname='class_enrollment_id' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observation_sources'::regclass AND attname='verified_learning_time_id' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observation_sources'::regclass AND attname='assessment_result_id' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observation_sources'::regclass AND attname='credit_award_id' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observation_sources'::regclass AND attname='official_grade_id' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observation_sources'::regclass AND attname='class_session_id' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observation_sources'::regclass AND attname='launch_workflow_id' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observation_sources'::regclass AND attname='relationship_id' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observation_sources'::regclass AND attname='funding_award_id' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observation_sources'::regclass AND attname='payment_id' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observation_sources'::regclass AND attname='refund_id' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observation_sources'::regclass AND attname='campaign_recipient_id' AND attnum>0 AND NOT attisdropped)
     AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.metric_observation_sources'::regclass AND attname='campaign_delivery_id' AND attnum>0 AND NOT attisdropped)) THEN
  RAISE EXCEPTION 'partially installed reporting capture model';
 END IF;
END $reporting_structure$;

-- Only candidate observations and their pins become immutable; preexisting legacy behavior is unchanged.
CREATE FUNCTION becomuna_reporting.protect_capture() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_TABLE_NAME='metric_observations' THEN
   IF OLD.capture_contract='ws09a-v1' THEN RAISE EXCEPTION 'immutable reporting capture'; END IF;
 ELSE
   IF EXISTS(SELECT 1 FROM public.metric_observations o WHERE o.id=OLD.observation_id AND o.capture_contract='ws09a-v1') THEN
     RAISE EXCEPTION 'immutable reporting source pin';
   END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ws09a_protect_observation BEFORE UPDATE OR DELETE ON public.metric_observations
 FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.protect_capture();
CREATE TRIGGER ws09a_protect_source_pin BEFORE UPDATE OR DELETE ON public.metric_observation_sources
 FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.protect_capture();

-- A metric version is an owner-approved catalog contract, not a UI definition.
-- Seed only on the disposable candidate; conflicting existing version is not overwritten.
INSERT INTO public.metric_definitions(id,code,name)
SELECT md5('ws09a:metric:'||metric_code)::uuid,metric_code,replace(metric_code,'_',' ')
FROM becomuna_reporting.metric_catalog ON CONFLICT(code) DO NOTHING;
INSERT INTO public.metric_versions(id,metric_id,revision,grain,calculation,state,unit,eligible_population,aggregation_method)
SELECT md5('ws09a:version:'||m.metric_code)::uuid,d.id,1,m.grain,
 jsonb_build_object('candidate','ws09a-v1','source',m.source_table,'timeBasis',m.time_basis,'historyKind',m.history_kind),
 'published',m.unit,jsonb_build_object('definition',m.population),
 CASE m.aggregation WHEN 'distinct_person' THEN 'distinct_count' WHEN 'ratio' THEN 'rate' ELSE m.aggregation END
FROM becomuna_reporting.metric_catalog m JOIN public.metric_definitions d ON d.code=m.metric_code
ON CONFLICT(metric_id,revision) DO NOTHING;

-- Capture current observed facts in one statement snapshot. This is not a historical reconstruction.
-- One explicit tenant, exact direct scope, UTC date window [start,end), single currency.
-- No measured-zero claim for absent source rows; persist an unavailable capture with NULL value. No source identity or digest is exposed to app roles.
CREATE FUNCTION becomuna_reporting.capture_metric(
 p_owner uuid,p_scope uuid,p_metric_version uuid,p_start date,p_end date,
 p_currency text DEFAULT NULL,p_supersedes uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,public
AS $capture$
DECLARE m record; prior public.metric_observations%ROWTYPE; head public.metric_observations%ROWTYPE; manifest jsonb; v numeric;
 n bigint; pop bigint; digest text; key text; result_id uuid; observed_at timestamptz:=statement_timestamp();
BEGIN
 IF p_owner IS NULL OR p_scope IS NULL OR p_start IS NULL OR p_end IS NULL OR p_start>=p_end OR p_end>(observed_at AT TIME ZONE 'UTC')::date+1 THEN
   RAISE EXCEPTION 'invalid capture scope or period';
 END IF;
 SELECT c.*, mv.id AS version_id INTO STRICT m FROM public.metric_versions mv
 JOIN public.metric_definitions md ON md.id=mv.metric_id
 JOIN becomuna_reporting.metric_catalog c ON c.metric_code=md.code
 WHERE mv.id=p_metric_version AND mv.revision=1 AND mv.state='published'
   AND mv.calculation->>'candidate'='ws09a-v1' AND mv.calculation->>'source'=c.source_table
   AND mv.calculation->>'timeBasis'=c.time_basis AND mv.calculation->>'historyKind'=c.history_kind
   AND mv.grain=c.grain AND mv.unit=c.unit AND mv.eligible_population->>'definition'=c.population
   AND mv.aggregation_method=CASE c.aggregation WHEN 'distinct_person' THEN 'distinct_count' WHEN 'ratio' THEN 'rate' ELSE c.aggregation END;
 IF (m.unit='currency') IS DISTINCT FROM (p_currency IS NOT NULL) THEN RAISE EXCEPTION 'currency required only for monetary metric'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.entity_refs e WHERE e.id=p_scope AND
    ((e.kind='organization' AND e.organization_id=p_owner)
      OR (e.kind='operation' AND EXISTS(SELECT 1 FROM public.operations o WHERE o.id=e.operation_id AND o.operator_id=p_owner))
      OR (e.kind='site' AND EXISTS(SELECT 1 FROM public.sites s WHERE s.id=e.site_id AND s.owner_id=p_owner))
      OR (e.kind='class' AND EXISTS(SELECT 1 FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id JOIN public.operations o ON o.id=d.operation_id WHERE c.id=e.class_id AND o.operator_id=p_owner))
      OR (e.kind='deployment' AND EXISTS(SELECT 1 FROM public.deployments d JOIN public.operations o ON o.id=d.operation_id WHERE d.id=e.deployment_id AND o.operator_id=p_owner)))) THEN
   RAISE EXCEPTION 'scope not owned by capture tenant';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws('|',p_owner,p_scope,p_metric_version,p_start,p_end,coalesce(p_currency,'-')),0));
 IF p_supersedes IS NOT NULL THEN
   SELECT * INTO STRICT prior FROM public.metric_observations WHERE id=p_supersedes;
   IF prior.capture_contract IS DISTINCT FROM 'ws09a-v1' OR prior.capture_owner_id IS DISTINCT FROM p_owner
      OR prior.scope_id IS DISTINCT FROM p_scope OR prior.metric_version_id IS DISTINCT FROM p_metric_version
      OR prior.period_start IS DISTINCT FROM p_start OR prior.period_end IS DISTINCT FROM p_end-1
      OR prior.capture_currency IS DISTINCT FROM p_currency THEN
     RAISE EXCEPTION 'incompatible correction predecessor';
   END IF;
 END IF;
 WITH selected AS MATERIALIZED (
 SELECT f.* FROM becomuna_reporting.current_facts f
 WHERE f.metric_code=m.metric_code AND f.owner_id=p_owner AND f.currency IS NOT DISTINCT FROM p_currency
   AND f.business_at>= (p_start::timestamp AT TIME ZONE 'UTC') AND f.business_at < (p_end::timestamp AT TIME ZONE 'UTC')
   AND f.recorded_at<=observed_at AND EXISTS(SELECT 1 FROM becomuna_reporting.fact_entity_scopes s
     WHERE s.metric_code=f.metric_code AND s.source_id=f.source_id AND s.owner_id=f.owner_id AND s.scope_id=p_scope)
 )
 SELECT jsonb_agg(to_jsonb(selected) ORDER BY source_table,source_id),count(*),
   CASE WHEN count(person_id)=count(*) THEN count(DISTINCT person_id) ELSE count(*) END,
   CASE m.aggregation WHEN 'distinct_person' THEN count(DISTINCT person_id)::numeric
     WHEN 'ratio' THEN 100*sum(amount)/NULLIF(sum(denominator),0)
     WHEN 'sum' THEN sum(amount) WHEN 'count' THEN count(*)::numeric END
 INTO manifest,n,pop,v FROM selected;
 IF n=0 THEN v:=NULL; ELSIF v IS NULL THEN RAISE EXCEPTION 'invalid aggregate denominator'; END IF;
 manifest:=coalesce(manifest,'[]'::jsonb);
 digest:=encode(sha256(convert_to(jsonb_build_object('version',p_metric_version,'owner',p_owner,'scope',p_scope,'start',p_start,'endExclusive',p_end,'currency',p_currency,'facts',manifest)::text,'UTF8')),'hex');
 key:=encode(sha256(convert_to(jsonb_build_array(digest,p_supersedes)::text,'UTF8')),'hex');
 SELECT id INTO result_id FROM public.metric_observations WHERE capture_key=key;
 IF FOUND THEN RETURN result_id; END IF;
 SELECT o.* INTO head FROM public.metric_observations o WHERE o.capture_contract='ws09a-v1'
   AND o.capture_owner_id=p_owner AND o.scope_id=p_scope AND o.metric_version_id=p_metric_version
   AND o.period_start=p_start AND o.period_end=p_end-1 AND o.capture_currency IS NOT DISTINCT FROM p_currency
   AND NOT EXISTS(SELECT 1 FROM public.metric_observations child WHERE child.supersedes_id=o.id);
 IF FOUND AND p_supersedes IS NULL THEN
   IF head.input_digest=digest THEN RETURN head.id; END IF;
   RAISE EXCEPTION 'changed inputs require explicit correction predecessor';
 END IF;
 IF p_supersedes IS NOT NULL AND prior.input_digest=digest THEN RETURN prior.id; END IF;
 IF p_supersedes IS NOT NULL AND EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=p_supersedes) THEN RAISE EXCEPTION 'correction head advanced'; END IF;
 result_id:=gen_random_uuid();
 INSERT INTO public.metric_observations(id,metric_version_id,scope_id,value,period_start,period_end,computed_at,source_cutoff_at,population_count,input_digest,capture_contract,capture_owner_id,capture_currency,capture_key,supersedes_id,capture_state,capture_fact_count)
 VALUES(result_id,p_metric_version,p_scope,v,p_start,p_end-1,observed_at,observed_at,pop,digest,'ws09a-v1',p_owner,p_currency,key,p_supersedes,CASE WHEN n=0 THEN 'unavailable' ELSE 'available' END,n);
 INSERT INTO public.metric_observation_sources(id,observation_id,fact_at,fact_projection,deduplication_key,deduplication_namespace,
   session_attendance_id,outcome_id,survey_response_id,funding_disbursement_id,organization_id,site_id,operation_id,class_enrollment_id,verified_learning_time_id,assessment_result_id,credit_award_id,official_grade_id,class_session_id,launch_workflow_id,relationship_id,funding_award_id,payment_id,refund_id,campaign_recipient_id,campaign_delivery_id)
 SELECT gen_random_uuid(),result_id,(j->>'business_at')::timestamptz,j-'person_id',
  CASE WHEN m.aggregation='distinct_person' THEN j->>'person_id' ELSE j->>'source_id' END,
  m.metric_code||':v1',
  CASE WHEN j->>'source_table'='session_attendance' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='class_outcomes' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='survey_responses' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='funding_disbursements' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='organizations' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='sites' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='operations' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='class_enrollments' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='verified_learning_time' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='assessment_results' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='credit_awards' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='official_academic_grades' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='class_sessions' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='launch_workflows' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='relationships' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='funding_awards' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='payments' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='refunds' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='campaign_recipients' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='campaign_deliveries' THEN (j->>'source_id')::uuid END
 FROM jsonb_array_elements(manifest) j;
 RETURN result_id;
END
$capture$;

-- Owner-only eligibility check; not a public release. No values or identities leave this gate.
CREATE FUNCTION becomuna_reporting.capture_disclosure_status(p_capture uuid,p_grant uuid,p_grantee uuid)
RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $disclosure$
 SELECT coalesce((
   SELECT CASE
    WHEN o.capture_contract IS DISTINCT FROM 'ws09a-v1' THEN 'ineligible'
    WHEN NOT EXISTS(SELECT 1 FROM becomuna_reporting.eligible_grant_metrics g
      WHERE g.grant_id=p_grant AND g.grantee_id=p_grantee AND g.scope_id=o.scope_id AND g.metric_id=v.metric_id) THEN 'ineligible'
    WHEN EXISTS(SELECT 1 FROM public.metric_observations child WHERE child.supersedes_id=o.id) THEN 'superseded'
    WHEN o.capture_state='unavailable' THEN 'unavailable'
    WHEN o.population_count < greatest(5,(SELECT g.min_cell_size FROM becomuna_reporting.eligible_grant_metrics g
      WHERE g.grant_id=p_grant AND g.grantee_id=p_grantee AND g.scope_id=o.scope_id AND g.metric_id=v.metric_id)) THEN 'suppressed'
    ELSE 'independent_review_required'
   END
   FROM public.metric_observations o JOIN public.metric_versions v ON v.id=o.metric_version_id WHERE o.id=p_capture
 ) ,'ineligible')
$disclosure$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;

-- Source: ws09a-capture-integrity.sql (04a4302dbfbbb3d249a39986f83456c65f563531)
-- Unallocated WS-09A candidate hardening; apply after snapshot candidate and before union candidate.
-- The capture command inserts its complete evidence set in one statement. The deferred
-- observation check also rejects incomplete direct captures at commit. This protects
-- normal DML, not a database owner who disables triggers or changes DDL.
CREATE FUNCTION becomuna_reporting.assert_capture_pin_count(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE expected bigint; actual bigint;
BEGIN
 SELECT capture_fact_count INTO expected FROM public.metric_observations WHERE id=p_id AND capture_contract='ws09a-v1';
 IF NOT FOUND THEN RETURN; END IF;
 SELECT count(*) INTO actual FROM public.metric_observation_sources WHERE observation_id=p_id;
 IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'reporting capture evidence count mismatch' USING ERRCODE='23514'; END IF;
END $$;

CREATE FUNCTION becomuna_reporting.check_capture_on_commit() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN PERFORM becomuna_reporting.assert_capture_pin_count(NEW.id); RETURN NULL; END $$;

CREATE CONSTRAINT TRIGGER ws09a_complete_capture AFTER INSERT ON public.metric_observations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.capture_contract='ws09a-v1') EXECUTE FUNCTION becomuna_reporting.check_capture_on_commit();

CREATE FUNCTION becomuna_reporting.check_inserted_pins() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE capture_id uuid;
BEGIN
 FOR capture_id IN SELECT DISTINCT p.observation_id FROM inserted_pins p JOIN public.metric_observations o ON o.id=p.observation_id WHERE o.capture_contract='ws09a-v1' LOOP
  PERFORM becomuna_reporting.assert_capture_pin_count(capture_id);
 END LOOP;
 RETURN NULL;
END $$;

CREATE TRIGGER ws09a_seal_pins AFTER INSERT ON public.metric_observation_sources REFERENCING NEW TABLE AS inserted_pins FOR EACH STATEMENT EXECUTE FUNCTION becomuna_reporting.check_inserted_pins();

CREATE FUNCTION becomuna_reporting.reject_capture_conversion() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_TABLE_NAME='metric_observations' THEN
  IF NEW.capture_contract='ws09a-v1' AND OLD.capture_contract IS DISTINCT FROM 'ws09a-v1' THEN RAISE EXCEPTION 'cannot convert legacy observation into reporting capture' USING ERRCODE='23514'; END IF;
 ELSE
  IF NEW.observation_id IS DISTINCT FROM OLD.observation_id AND EXISTS(SELECT 1 FROM public.metric_observations WHERE id=NEW.observation_id AND capture_contract='ws09a-v1') THEN RAISE EXCEPTION 'cannot move evidence into reporting capture' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;

CREATE TRIGGER ws09a_no_capture_conversion BEFORE UPDATE ON public.metric_observations FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.reject_capture_conversion();

CREATE TRIGGER ws09a_no_pin_conversion BEFORE UPDATE ON public.metric_observation_sources FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.reject_capture_conversion();

CREATE FUNCTION becomuna_reporting.freeze_candidate_metric() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_TABLE_NAME='metric_versions' THEN
  IF OLD.calculation->>'candidate'='ws09a-v1' THEN RAISE EXCEPTION 'immutable reporting metric version' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' THEN
   IF NEW.calculation->>'candidate'='ws09a-v1' THEN RAISE EXCEPTION 'cannot convert legacy metric version' USING ERRCODE='23514'; END IF;
  END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM public.metric_versions WHERE metric_id=OLD.id AND calculation->>'candidate'='ws09a-v1') THEN RAISE EXCEPTION 'immutable reporting metric identity' USING ERRCODE='23514'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;

CREATE TRIGGER ws09a_freeze_metric_version BEFORE UPDATE OR DELETE ON public.metric_versions FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.freeze_candidate_metric();

CREATE TRIGGER ws09a_freeze_metric_identity BEFORE UPDATE OR DELETE ON public.metric_definitions FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.freeze_candidate_metric();

-- The final union-aware root is installed once after all capture fields exist.

DO $$ DECLARE c uuid; BEGIN FOR c IN SELECT id FROM public.metric_observations WHERE capture_contract='ws09a-v1' LOOP PERFORM becomuna_reporting.assert_capture_pin_count(c); END LOOP; END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;

-- Enforce compatible correction identity even for direct inserts.
CREATE FUNCTION becomuna_reporting.check_capture_predecessor() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE p public.metric_observations%ROWTYPE;
BEGIN
 IF NEW.supersedes_id IS NULL THEN RETURN NEW; END IF;
 SELECT * INTO STRICT p FROM public.metric_observations WHERE id=NEW.supersedes_id;
 IF p.capture_contract IS DISTINCT FROM NEW.capture_contract
 OR p.capture_owner_id IS DISTINCT FROM NEW.capture_owner_id
 OR p.scope_id IS DISTINCT FROM NEW.scope_id
 OR p.metric_version_id IS DISTINCT FROM NEW.metric_version_id
 OR p.period_start IS DISTINCT FROM NEW.period_start
 OR p.period_end IS DISTINCT FROM NEW.period_end
 OR p.capture_currency IS DISTINCT FROM NEW.capture_currency THEN
  RAISE EXCEPTION 'incompatible reporting capture predecessor' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

CREATE TRIGGER ws09a_check_predecessor BEFORE INSERT ON public.metric_observations FOR EACH ROW WHEN (NEW.capture_contract='ws09a-v1') EXECUTE FUNCTION becomuna_reporting.check_capture_predecessor();

REVOKE ALL ON FUNCTION becomuna_reporting.check_capture_predecessor() FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_reporting.check_capture_predecessor() FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;

-- Source: ws09a-filtered-capture.sql (6cb5554d06273aa96e1f7911941fe9bf1068159f)
-- Unallocated candidate. Apply after capture integrity; not a primary migration.
-- Existing unfiltered digest and public owner-only signature remain compatible.
CREATE FUNCTION becomuna_reporting.valid_capture_filters(p jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE k text; v jsonb;
BEGIN
 IF p IS NULL OR jsonb_typeof(p)<>'object' THEN RETURN false; END IF;
 FOR k,v IN SELECT key,value FROM jsonb_each(p) LOOP
  IF k NOT IN ('operation','class','program','site','area','tag','network','relationship') OR jsonb_typeof(v)<>'string' OR (v#>>'{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
END $$;

ALTER TABLE public.metric_observations ADD COLUMN IF NOT EXISTS capture_filters jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.metric_observations ADD CONSTRAINT ws09a_capture_filters CHECK (becomuna_reporting.valid_capture_filters(capture_filters) AND (capture_contract IS NOT NULL OR capture_filters='{}'::jsonb));





CREATE FUNCTION becomuna_reporting.capture_dimension_evidence(f becomuna_reporting.current_facts,p_filters jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE refs uuid[]; g jsonb:='[]'; t jsonb:='[]'; r jsonb:='[]';
BEGIN
 IF (p_filters?'operation' AND f.operation_id IS DISTINCT FROM (p_filters->>'operation')::uuid)
 OR (p_filters?'class' AND f.class_id IS DISTINCT FROM (p_filters->>'class')::uuid)
 OR (p_filters?'program' AND f.program_id IS DISTINCT FROM (p_filters->>'program')::uuid)
 OR (p_filters?'site' AND f.site_id IS DISTINCT FROM (p_filters->>'site')::uuid) THEN RETURN NULL; END IF;
 IF p_filters?'area' THEN
 SELECT coalesce(jsonb_agg(jsonb_build_object('assignment',a.id,'area',a.area_id,'boundary_version',a.area_version_id,'valid_from',a.valid_from,'valid_to',a.valid_to,'boundary_valid_from',v.valid_from,'boundary_valid_to',v.valid_to) ORDER BY a.id),'[]') INTO g
 FROM public.site_geographic_assignments a JOIN public.geographic_area_versions v ON v.id=a.area_version_id AND v.area_id=a.area_id
 WHERE a.site_id=f.site_id AND a.area_id=(p_filters->>'area')::uuid AND a.valid_from<=f.business_at AND (a.valid_to IS NULL OR a.valid_to>f.business_at)
 AND v.valid_from<=(f.business_at AT TIME ZONE 'UTC')::date AND (v.valid_to IS NULL OR v.valid_to>(f.business_at AT TIME ZONE 'UTC')::date);
 IF g='[]' THEN RETURN NULL; END IF;
 END IF;
 IF p_filters?'tag' OR p_filters?'network' OR p_filters?'relationship' THEN
 SELECT array_agg(e.id) INTO refs FROM public.entity_refs e WHERE
 (e.kind='organization' AND e.organization_id=f.owner_id) OR (e.kind='operation' AND e.operation_id=f.operation_id) OR (e.kind='site' AND e.site_id=f.site_id)
 OR (e.kind='program' AND e.program_id=f.program_id) OR (e.kind='class' AND e.class_id=f.class_id)
 OR (e.kind='deployment' AND EXISTS(SELECT 1 FROM public.classes c WHERE c.id=f.class_id AND c.deployment_id=e.deployment_id));
 END IF;
 IF p_filters?'tag' THEN
 SELECT coalesce(jsonb_agg(jsonb_build_object('assignment',et.id,'tag',et.tag_id,'entity',et.entity_id,'created_at',et.created_at) ORDER BY et.id),'[]') INTO t
 FROM public.entity_tags et JOIN public.tags tag ON tag.id=et.tag_id AND tag.owner_id=f.owner_id WHERE et.entity_id=ANY(refs) AND et.tag_id=(p_filters->>'tag')::uuid;
 IF t='[]' THEN RETURN NULL; END IF;
 END IF;
 IF p_filters?'network' OR p_filters?'relationship' THEN
 SELECT coalesce(jsonb_agg(jsonb_build_object('relationship',rel.id,'source',rel.source_id,'target',rel.target_id,'type',rel.type_id,'state',rel.state,'valid_from',rel.valid_from,'valid_to',rel.valid_to,'network',target.network_id) ORDER BY rel.id),'[]') INTO r
 FROM public.relationships rel JOIN public.entity_refs target ON target.id=rel.target_id
 WHERE rel.source_id=ANY(refs) AND rel.state='accepted' AND target.kind IN ('organization','network')
 AND rel.valid_from<=f.business_at AND (rel.valid_to IS NULL OR rel.valid_to>f.business_at) AND rel.valid_from<=now() AND (rel.valid_to IS NULL OR rel.valid_to>now())
 AND (NOT (p_filters?'network') OR target.network_id=(p_filters->>'network')::uuid) AND (NOT (p_filters?'relationship') OR rel.id=(p_filters->>'relationship')::uuid);
 IF r='[]' THEN RETURN NULL; END IF;
 END IF;
 RETURN jsonb_build_object('geography',g,'tags_at_capture',t,'relationships_at_capture',r);
END $$;

CREATE OR REPLACE FUNCTION becomuna_reporting.check_capture_predecessor() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE p public.metric_observations%ROWTYPE;
BEGIN
 IF NEW.supersedes_id IS NULL THEN RETURN NEW; END IF;
 SELECT * INTO STRICT p FROM public.metric_observations WHERE id=NEW.supersedes_id;
 IF p.capture_contract IS DISTINCT FROM NEW.capture_contract
 OR p.capture_owner_id IS DISTINCT FROM NEW.capture_owner_id
 OR p.scope_id IS DISTINCT FROM NEW.scope_id
 OR p.metric_version_id IS DISTINCT FROM NEW.metric_version_id
 OR p.period_start IS DISTINCT FROM NEW.period_start
 OR p.period_end IS DISTINCT FROM NEW.period_end
 OR p.capture_currency IS DISTINCT FROM NEW.capture_currency OR p.capture_filters IS DISTINCT FROM NEW.capture_filters THEN
  RAISE EXCEPTION 'incompatible reporting capture predecessor' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

CREATE FUNCTION becomuna_reporting.capture_metric_filtered(
 p_owner uuid,p_scope uuid,p_metric_version uuid,p_start date,p_end date,
 p_currency text,p_supersedes uuid,p_filters jsonb
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,public
AS $capture$
DECLARE m record; prior public.metric_observations%ROWTYPE; head public.metric_observations%ROWTYPE; manifest jsonb; v numeric;
 n bigint; pop bigint; digest text; key text; result_id uuid; observed_at timestamptz:=statement_timestamp();
BEGIN
 IF NOT becomuna_reporting.valid_capture_filters(p_filters) THEN RAISE EXCEPTION 'invalid capture filters'; END IF;
 IF p_owner IS NULL OR p_scope IS NULL OR p_start IS NULL OR p_end IS NULL OR p_start>=p_end OR p_end>(observed_at AT TIME ZONE 'UTC')::date+1 THEN
   RAISE EXCEPTION 'invalid capture scope or period';
 END IF;
 SELECT c.*, mv.id AS version_id INTO STRICT m FROM public.metric_versions mv
 JOIN public.metric_definitions md ON md.id=mv.metric_id
 JOIN becomuna_reporting.metric_catalog c ON c.metric_code=md.code
 WHERE mv.id=p_metric_version AND mv.revision=1 AND mv.state='published'
   AND mv.calculation->>'candidate'='ws09a-v1' AND mv.calculation->>'source'=c.source_table
   AND mv.calculation->>'timeBasis'=c.time_basis AND mv.calculation->>'historyKind'=c.history_kind
   AND mv.grain=c.grain AND mv.unit=c.unit AND mv.eligible_population->>'definition'=c.population
   AND mv.aggregation_method=CASE c.aggregation WHEN 'distinct_person' THEN 'distinct_count' WHEN 'ratio' THEN 'rate' ELSE c.aggregation END;
 IF (m.unit='currency') IS DISTINCT FROM (p_currency IS NOT NULL) THEN RAISE EXCEPTION 'currency required only for monetary metric'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.entity_refs e WHERE e.id=p_scope AND
    ((e.kind='organization' AND e.organization_id=p_owner)
      OR (e.kind='operation' AND EXISTS(SELECT 1 FROM public.operations o WHERE o.id=e.operation_id AND o.operator_id=p_owner))
      OR (e.kind='site' AND EXISTS(SELECT 1 FROM public.sites s WHERE s.id=e.site_id AND s.owner_id=p_owner))
      OR (e.kind='class' AND EXISTS(SELECT 1 FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id JOIN public.operations o ON o.id=d.operation_id WHERE c.id=e.class_id AND o.operator_id=p_owner))
      OR (e.kind='deployment' AND EXISTS(SELECT 1 FROM public.deployments d JOIN public.operations o ON o.id=d.operation_id WHERE d.id=e.deployment_id AND o.operator_id=p_owner)))) THEN
   RAISE EXCEPTION 'scope not owned by capture tenant';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws('|',p_owner,p_scope,p_metric_version,p_start,p_end,coalesce(p_currency,'-'),p_filters::text),0));
 IF p_supersedes IS NOT NULL THEN
   SELECT * INTO STRICT prior FROM public.metric_observations WHERE id=p_supersedes;
   IF prior.capture_contract IS DISTINCT FROM 'ws09a-v1' OR prior.capture_owner_id IS DISTINCT FROM p_owner
      OR prior.scope_id IS DISTINCT FROM p_scope OR prior.metric_version_id IS DISTINCT FROM p_metric_version
      OR prior.period_start IS DISTINCT FROM p_start OR prior.period_end IS DISTINCT FROM p_end-1
      OR prior.capture_currency IS DISTINCT FROM p_currency OR prior.capture_filters IS DISTINCT FROM p_filters THEN
     RAISE EXCEPTION 'incompatible correction predecessor';
   END IF;
 END IF;
 WITH base AS MATERIALIZED (
 SELECT f FROM becomuna_reporting.current_facts f JOIN public.entity_refs e ON e.id=p_scope
 WHERE f.metric_code=m.metric_code AND f.owner_id=p_owner AND f.currency IS NOT DISTINCT FROM p_currency
 AND f.business_at>= (p_start::timestamp AT TIME ZONE 'UTC') AND f.business_at < (p_end::timestamp AT TIME ZONE 'UTC') AND f.recorded_at<=observed_at
 AND ((e.kind='organization' AND e.organization_id=f.owner_id) OR (e.kind='operation' AND e.operation_id=f.operation_id) OR (e.kind='site' AND e.site_id=f.site_id)
 OR (e.kind='class' AND e.class_id=f.class_id) OR (e.kind='deployment' AND EXISTS(SELECT 1 FROM public.classes c WHERE c.id=f.class_id AND c.deployment_id=e.deployment_id)))
 ), classified AS MATERIALIZED (
 SELECT (b.f).*, CASE WHEN p_filters='{}' THEN '{}'::jsonb ELSE becomuna_reporting.capture_dimension_evidence(b.f,p_filters) END AS dimension_evidence FROM base b
 ), selected AS MATERIALIZED (SELECT * FROM classified WHERE dimension_evidence IS NOT NULL)
 SELECT jsonb_agg(CASE WHEN p_filters='{}'::jsonb THEN to_jsonb(selected)-'dimension_evidence' ELSE to_jsonb(selected) END ORDER BY source_table,source_id),count(*),
   CASE WHEN count(person_id)=count(*) THEN count(DISTINCT person_id) ELSE count(*) END,
   CASE m.aggregation WHEN 'distinct_person' THEN count(DISTINCT person_id)::numeric
     WHEN 'ratio' THEN 100*sum(amount)/NULLIF(sum(denominator),0)
     WHEN 'sum' THEN sum(amount) WHEN 'count' THEN count(*)::numeric END
 INTO manifest,n,pop,v FROM selected;
 IF n=0 THEN v:=NULL; ELSIF v IS NULL THEN RAISE EXCEPTION 'invalid aggregate denominator'; END IF;
 manifest:=coalesce(manifest,'[]'::jsonb);
 digest:=encode(sha256(convert_to((jsonb_build_object('version',p_metric_version,'owner',p_owner,'scope',p_scope,'start',p_start,'endExclusive',p_end,'currency',p_currency,'facts',manifest) || CASE WHEN p_filters='{}'::jsonb THEN '{}'::jsonb ELSE jsonb_build_object('filters',p_filters) END)::text,'UTF8')),'hex');
 key:=encode(sha256(convert_to(jsonb_build_array(digest,p_supersedes)::text,'UTF8')),'hex');
 SELECT id INTO result_id FROM public.metric_observations WHERE capture_key=key;
 IF FOUND THEN RETURN result_id; END IF;
 SELECT o.* INTO head FROM public.metric_observations o WHERE o.capture_contract='ws09a-v1'
   AND o.capture_owner_id=p_owner AND o.scope_id=p_scope AND o.metric_version_id=p_metric_version
   AND o.period_start=p_start AND o.period_end=p_end-1 AND o.capture_currency IS NOT DISTINCT FROM p_currency AND o.capture_filters=p_filters
   AND NOT EXISTS(SELECT 1 FROM public.metric_observations child WHERE child.supersedes_id=o.id);
 IF FOUND AND p_supersedes IS NULL THEN
   IF head.input_digest=digest THEN RETURN head.id; END IF;
   RAISE EXCEPTION 'changed inputs require explicit correction predecessor';
 END IF;
 IF p_supersedes IS NOT NULL AND prior.input_digest=digest THEN RETURN prior.id; END IF;
 IF p_supersedes IS NOT NULL AND EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=p_supersedes) THEN RAISE EXCEPTION 'correction head advanced'; END IF;
 result_id:=gen_random_uuid();
 INSERT INTO public.metric_observations(id,metric_version_id,scope_id,value,period_start,period_end,computed_at,source_cutoff_at,population_count,input_digest,capture_contract,capture_owner_id,capture_currency,capture_key,supersedes_id,capture_state,capture_fact_count,capture_filters)
 VALUES(result_id,p_metric_version,p_scope,v,p_start,p_end-1,observed_at,observed_at,pop,digest,'ws09a-v1',p_owner,p_currency,key,p_supersedes,CASE WHEN n=0 THEN 'unavailable' ELSE 'available' END,n,p_filters);
 INSERT INTO public.metric_observation_sources(id,observation_id,fact_at,fact_projection,deduplication_key,deduplication_namespace,
   session_attendance_id,outcome_id,survey_response_id,funding_disbursement_id,organization_id,site_id,operation_id,class_enrollment_id,verified_learning_time_id,assessment_result_id,credit_award_id,official_grade_id,class_session_id,launch_workflow_id,relationship_id,funding_award_id,payment_id,refund_id,campaign_recipient_id,campaign_delivery_id)
 SELECT gen_random_uuid(),result_id,(j->>'business_at')::timestamptz,j-'person_id',
  CASE WHEN m.aggregation='distinct_person' THEN j->>'person_id' ELSE j->>'source_id' END,
  m.metric_code||':v1',
  CASE WHEN j->>'source_table'='session_attendance' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='class_outcomes' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='survey_responses' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='funding_disbursements' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='organizations' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='sites' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='operations' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='class_enrollments' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='verified_learning_time' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='assessment_results' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='credit_awards' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='official_academic_grades' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='class_sessions' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='launch_workflows' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='relationships' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='funding_awards' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='payments' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='refunds' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='campaign_recipients' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='campaign_deliveries' THEN (j->>'source_id')::uuid END
 FROM jsonb_array_elements(manifest) j;
 RETURN result_id;
END
$capture$;

CREATE OR REPLACE FUNCTION becomuna_reporting.capture_metric(p_owner uuid,p_scope uuid,p_metric_version uuid,p_start date,p_end date,p_currency text DEFAULT NULL,p_supersedes uuid DEFAULT NULL) RETURNS uuid LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,public AS $$ SELECT becomuna_reporting.capture_metric_filtered(p_owner,p_scope,p_metric_version,p_start,p_end,p_currency,p_supersedes,'{}'::jsonb) $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;

-- Source: ws09a-union-candidate.sql (485b94d43851240be7ba0bc46a71acaf0edbb101)
-- Owner-only candidate union; no report issuance, consumer grant or application exposure.
CREATE FUNCTION becomuna_reporting.granted_union_candidate(
 p_grantee uuid,p_metric_version uuid,p_from timestamptz,p_to timestamptz,p_grants uuid[],p_currency text DEFAULT NULL
) RETURNS TABLE(value numeric,fact_count bigint,population_count bigint,disclosure_status text)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $union$
DECLARE m record; v_count bigint; v_floor integer;
BEGIN
 IF p_grantee IS NULL OR p_from IS NULL OR p_to IS NULL OR p_from>=p_to OR p_to>statement_timestamp() OR
    p_grants IS NULL OR cardinality(p_grants)<1 OR cardinality(p_grants)>100 OR
    cardinality(p_grants)<>(SELECT count(DISTINCT x) FROM unnest(p_grants) x) THEN
   RAISE EXCEPTION 'invalid requested union scope';
 END IF;
 SELECT c.*,v.metric_id INTO STRICT m
 FROM public.metric_versions v JOIN public.metric_definitions d ON d.id=v.metric_id
 JOIN becomuna_reporting.metric_catalog c ON c.metric_code=d.code
 WHERE v.id=p_metric_version AND v.revision=1 AND v.state='published'
 AND v.calculation->>'candidate'='ws09a-v1' AND v.calculation->>'source'=c.source_table
 AND v.calculation->>'timeBasis'=c.time_basis AND v.calculation->>'historyKind'=c.history_kind
 AND v.grain=c.grain AND v.unit=c.unit AND v.eligible_population->>'definition'=c.population
 AND v.aggregation_method=CASE c.aggregation WHEN 'distinct_person' THEN 'distinct_count' WHEN 'ratio' THEN 'rate' ELSE c.aggregation END;
 IF (m.unit='currency') IS DISTINCT FROM (p_currency IS NOT NULL) THEN RAISE EXCEPTION 'currency required only for monetary metric'; END IF;
 SELECT count(*),greatest(5,max(g.min_cell_size)) INTO v_count,v_floor
 FROM becomuna_reporting.eligible_grant_metrics g JOIN public.entity_refs e ON e.id=g.scope_id
 WHERE g.grant_id=ANY(p_grants) AND g.grantee_id=p_grantee AND g.metric_id=m.metric_id
 AND e.kind IN ('organization','operation','site','class','deployment')
 AND becomuna_auth.organization_of_ref(e.id) IS NOT NULL;
 IF v_count<>cardinality(p_grants) THEN RAISE EXCEPTION 'union includes ineligible grant'; END IF;
 RETURN QUERY
 WITH allowed AS MATERIALIZED (
   SELECT g.scope_id,becomuna_auth.organization_of_ref(g.scope_id) AS owner_id
   FROM becomuna_reporting.eligible_grant_metrics g
   WHERE g.grant_id=ANY(p_grants) AND g.grantee_id=p_grantee AND g.metric_id=m.metric_id
 ), cohort AS MATERIALIZED (
   SELECT f.* FROM becomuna_reporting.current_facts f
   WHERE f.metric_code=m.metric_code AND f.currency IS NOT DISTINCT FROM p_currency
   AND f.business_at>=p_from AND f.business_at<p_to
   AND EXISTS(SELECT 1 FROM allowed a JOIN becomuna_reporting.fact_entity_scopes s
     ON s.scope_id=a.scope_id AND s.owner_id=a.owner_id
     WHERE s.metric_code=f.metric_code AND s.source_id=f.source_id AND s.owner_id=f.owner_id)
 ), result AS (
   SELECT count(*) AS n,CASE WHEN count(person_id)=count(*) THEN count(DISTINCT person_id) ELSE count(*) END AS pop,
     CASE m.aggregation WHEN 'distinct_person' THEN count(DISTINCT person_id)::numeric
     WHEN 'ratio' THEN 100*sum(amount)/NULLIF(sum(denominator),0)
     WHEN 'sum' THEN sum(amount) WHEN 'count' THEN count(*)::numeric END AS metric_value
   FROM cohort
 )
 SELECT CASE WHEN n=0 THEN NULL::numeric ELSE metric_value END,n,pop,
   CASE WHEN n=0 OR metric_value IS NULL THEN 'unavailable'
        WHEN pop<v_floor THEN 'suppressed' ELSE 'independent_review_required' END
 FROM result;
END
$union$;

REVOKE ALL ON FUNCTION becomuna_reporting.granted_union_candidate(uuid,uuid,timestamptz,timestamptz,uuid[],text) FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_reporting.granted_union_candidate(uuid,uuid,timestamptz,timestamptz,uuid[],text) FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;

-- Source: ws09a-union-capture.sql (46c91fc0832d21318338ecebe63a4b17581b0e7b)
-- Unallocated candidate: apply after filtered capture and union candidate. No runtime grant or report release.
CREATE FUNCTION becomuna_reporting.canonical_grant_ids(p uuid[]) RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
SELECT p IS NOT NULL AND p=ARRAY(SELECT DISTINCT x FROM unnest(p) x WHERE x IS NOT NULL ORDER BY x) AND cardinality(p)<=100
$$;

ALTER TABLE public.metric_observations ADD COLUMN IF NOT EXISTS capture_grant_ids uuid[] NOT NULL DEFAULT '{}'::uuid[], ADD COLUMN IF NOT EXISTS capture_grant_evidence jsonb, ADD COLUMN IF NOT EXISTS capture_disclosure_floor integer;
ALTER TABLE public.metric_observations ADD CONSTRAINT ws09a_capture_grant_context CHECK (becomuna_reporting.canonical_grant_ids(capture_grant_ids) AND ((cardinality(capture_grant_ids)=0 AND capture_grant_evidence IS NULL AND capture_disclosure_floor IS NULL) OR (capture_contract IS NOT NULL AND cardinality(capture_grant_ids)>0 AND capture_grant_evidence IS NOT NULL AND jsonb_typeof(capture_grant_evidence)='array' AND jsonb_array_length(capture_grant_evidence)=cardinality(capture_grant_ids) AND capture_disclosure_floor IS NOT NULL AND capture_disclosure_floor>=5)));

CREATE UNIQUE INDEX IF NOT EXISTS ws09a_one_union_aware_capture_root ON public.metric_observations(capture_owner_id,scope_id,metric_version_id,period_start,period_end,capture_currency,capture_filters,capture_grant_ids) NULLS NOT DISTINCT WHERE capture_contract='ws09a-v1' AND supersedes_id IS NULL;



CREATE FUNCTION becomuna_reporting.union_grant_evidence(p_grantee uuid,p_metric uuid,p_grants uuid[]) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
SELECT coalesce(jsonb_agg(jsonb_build_object('grant',g.id,'scope',g.scope_id,'owner',becomuna_auth.organization_of_ref(g.scope_id),'grantee',g.grantee_id,'metric',gm.metric_id,'allowlist',gm.id,'relationship',r.id,'relationship_type',r.type_id,'relationship_source',r.source_id,'relationship_target',r.target_id,'relationship_valid_from',r.valid_from,'relationship_valid_to',r.valid_to,'valid_from',g.valid_from,'valid_to',g.valid_to,'min_cell_size',g.min_cell_size) ORDER BY g.id),'[]'::jsonb)
FROM becomuna_reporting.eligible_grant_metrics eg JOIN public.reporting_grants g ON g.id=eg.grant_id
JOIN public.reporting_grant_metrics gm ON gm.grant_id=g.id AND gm.metric_id=eg.metric_id
JOIN public.relationships r ON r.id=g.relationship_id JOIN public.entity_refs e ON e.id=g.scope_id
WHERE eg.grantee_id=p_grantee AND eg.metric_id=p_metric AND eg.grant_id=ANY(p_grants)
AND e.kind IN ('organization','operation','site','class','deployment') AND becomuna_auth.organization_of_ref(e.id) IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION becomuna_reporting.check_capture_predecessor() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE p public.metric_observations%ROWTYPE;
BEGIN
 IF NEW.supersedes_id IS NULL THEN RETURN NEW; END IF;
 SELECT * INTO STRICT p FROM public.metric_observations WHERE id=NEW.supersedes_id;
 IF p.capture_contract IS DISTINCT FROM NEW.capture_contract
 OR p.capture_owner_id IS DISTINCT FROM NEW.capture_owner_id
 OR p.scope_id IS DISTINCT FROM NEW.scope_id
 OR p.metric_version_id IS DISTINCT FROM NEW.metric_version_id
 OR p.period_start IS DISTINCT FROM NEW.period_start
 OR p.period_end IS DISTINCT FROM NEW.period_end
 OR p.capture_currency IS DISTINCT FROM NEW.capture_currency OR p.capture_filters IS DISTINCT FROM NEW.capture_filters OR p.capture_grant_ids IS DISTINCT FROM NEW.capture_grant_ids THEN
  RAISE EXCEPTION 'incompatible reporting capture predecessor' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION becomuna_reporting.capture_metric_filtered(
 p_owner uuid,p_scope uuid,p_metric_version uuid,p_start date,p_end date,
 p_currency text,p_supersedes uuid,p_filters jsonb
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,public
AS $capture$
DECLARE m record; prior public.metric_observations%ROWTYPE; head public.metric_observations%ROWTYPE; manifest jsonb; v numeric;
 n bigint; pop bigint; digest text; key text; result_id uuid; observed_at timestamptz:=statement_timestamp();
BEGIN
 IF NOT becomuna_reporting.valid_capture_filters(p_filters) THEN RAISE EXCEPTION 'invalid capture filters'; END IF;
 IF p_owner IS NULL OR p_scope IS NULL OR p_start IS NULL OR p_end IS NULL OR p_start>=p_end OR p_end>(observed_at AT TIME ZONE 'UTC')::date+1 THEN
   RAISE EXCEPTION 'invalid capture scope or period';
 END IF;
 SELECT c.*, mv.id AS version_id INTO STRICT m FROM public.metric_versions mv
 JOIN public.metric_definitions md ON md.id=mv.metric_id
 JOIN becomuna_reporting.metric_catalog c ON c.metric_code=md.code
 WHERE mv.id=p_metric_version AND mv.revision=1 AND mv.state='published'
   AND mv.calculation->>'candidate'='ws09a-v1' AND mv.calculation->>'source'=c.source_table
   AND mv.calculation->>'timeBasis'=c.time_basis AND mv.calculation->>'historyKind'=c.history_kind
   AND mv.grain=c.grain AND mv.unit=c.unit AND mv.eligible_population->>'definition'=c.population
   AND mv.aggregation_method=CASE c.aggregation WHEN 'distinct_person' THEN 'distinct_count' WHEN 'ratio' THEN 'rate' ELSE c.aggregation END;
 IF (m.unit='currency') IS DISTINCT FROM (p_currency IS NOT NULL) THEN RAISE EXCEPTION 'currency required only for monetary metric'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.entity_refs e WHERE e.id=p_scope AND
    ((e.kind='organization' AND e.organization_id=p_owner)
      OR (e.kind='operation' AND EXISTS(SELECT 1 FROM public.operations o WHERE o.id=e.operation_id AND o.operator_id=p_owner))
      OR (e.kind='site' AND EXISTS(SELECT 1 FROM public.sites s WHERE s.id=e.site_id AND s.owner_id=p_owner))
      OR (e.kind='class' AND EXISTS(SELECT 1 FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id JOIN public.operations o ON o.id=d.operation_id WHERE c.id=e.class_id AND o.operator_id=p_owner))
      OR (e.kind='deployment' AND EXISTS(SELECT 1 FROM public.deployments d JOIN public.operations o ON o.id=d.operation_id WHERE d.id=e.deployment_id AND o.operator_id=p_owner)))) THEN
   RAISE EXCEPTION 'scope not owned by capture tenant';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws('|',p_owner,p_scope,p_metric_version,p_start,p_end,coalesce(p_currency,'-'),p_filters::text),0));
 IF p_supersedes IS NOT NULL THEN
   SELECT * INTO STRICT prior FROM public.metric_observations WHERE id=p_supersedes;
   IF prior.capture_contract IS DISTINCT FROM 'ws09a-v1' OR prior.capture_owner_id IS DISTINCT FROM p_owner
      OR prior.scope_id IS DISTINCT FROM p_scope OR prior.metric_version_id IS DISTINCT FROM p_metric_version
      OR prior.period_start IS DISTINCT FROM p_start OR prior.period_end IS DISTINCT FROM p_end-1
      OR prior.capture_currency IS DISTINCT FROM p_currency OR prior.capture_filters IS DISTINCT FROM p_filters OR cardinality(prior.capture_grant_ids)<>0 THEN
     RAISE EXCEPTION 'incompatible correction predecessor';
   END IF;
 END IF;
 WITH base AS MATERIALIZED (
 SELECT f FROM becomuna_reporting.current_facts f JOIN public.entity_refs e ON e.id=p_scope
 WHERE f.metric_code=m.metric_code AND f.owner_id=p_owner AND f.currency IS NOT DISTINCT FROM p_currency
 AND f.business_at>= (p_start::timestamp AT TIME ZONE 'UTC') AND f.business_at < (p_end::timestamp AT TIME ZONE 'UTC') AND f.recorded_at<=observed_at
 AND ((e.kind='organization' AND e.organization_id=f.owner_id) OR (e.kind='operation' AND e.operation_id=f.operation_id) OR (e.kind='site' AND e.site_id=f.site_id)
 OR (e.kind='class' AND e.class_id=f.class_id) OR (e.kind='deployment' AND EXISTS(SELECT 1 FROM public.classes c WHERE c.id=f.class_id AND c.deployment_id=e.deployment_id)))
 ), classified AS MATERIALIZED (
 SELECT (b.f).*, CASE WHEN p_filters='{}' THEN '{}'::jsonb ELSE becomuna_reporting.capture_dimension_evidence(b.f,p_filters) END AS dimension_evidence FROM base b
 ), selected AS MATERIALIZED (SELECT * FROM classified WHERE dimension_evidence IS NOT NULL)
 SELECT jsonb_agg(CASE WHEN p_filters='{}'::jsonb THEN to_jsonb(selected)-'dimension_evidence' ELSE to_jsonb(selected) END ORDER BY source_table,source_id),count(*),
   CASE WHEN count(person_id)=count(*) THEN count(DISTINCT person_id) ELSE count(*) END,
   CASE m.aggregation WHEN 'distinct_person' THEN count(DISTINCT person_id)::numeric
     WHEN 'ratio' THEN 100*sum(amount)/NULLIF(sum(denominator),0)
     WHEN 'sum' THEN sum(amount) WHEN 'count' THEN count(*)::numeric END
 INTO manifest,n,pop,v FROM selected;
 IF n=0 THEN v:=NULL; ELSIF v IS NULL THEN RAISE EXCEPTION 'invalid aggregate denominator'; END IF;
 manifest:=coalesce(manifest,'[]'::jsonb);
 digest:=encode(sha256(convert_to((jsonb_build_object('version',p_metric_version,'owner',p_owner,'scope',p_scope,'start',p_start,'endExclusive',p_end,'currency',p_currency,'facts',manifest) || CASE WHEN p_filters='{}'::jsonb THEN '{}'::jsonb ELSE jsonb_build_object('filters',p_filters) END)::text,'UTF8')),'hex');
 key:=encode(sha256(convert_to(jsonb_build_array(digest,p_supersedes)::text,'UTF8')),'hex');
 SELECT id INTO result_id FROM public.metric_observations WHERE capture_key=key;
 IF FOUND THEN RETURN result_id; END IF;
 SELECT o.* INTO head FROM public.metric_observations o WHERE o.capture_contract='ws09a-v1'
   AND o.capture_owner_id=p_owner AND o.scope_id=p_scope AND o.metric_version_id=p_metric_version
   AND o.period_start=p_start AND o.period_end=p_end-1 AND o.capture_currency IS NOT DISTINCT FROM p_currency AND o.capture_filters=p_filters AND cardinality(o.capture_grant_ids)=0
   AND NOT EXISTS(SELECT 1 FROM public.metric_observations child WHERE child.supersedes_id=o.id);
 IF FOUND AND p_supersedes IS NULL THEN
   IF head.input_digest=digest THEN RETURN head.id; END IF;
   RAISE EXCEPTION 'changed inputs require explicit correction predecessor';
 END IF;
 IF p_supersedes IS NOT NULL AND prior.input_digest=digest THEN RETURN prior.id; END IF;
 IF p_supersedes IS NOT NULL AND EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=p_supersedes) THEN RAISE EXCEPTION 'correction head advanced'; END IF;
 result_id:=gen_random_uuid();
 INSERT INTO public.metric_observations(id,metric_version_id,scope_id,value,period_start,period_end,computed_at,source_cutoff_at,population_count,input_digest,capture_contract,capture_owner_id,capture_currency,capture_key,supersedes_id,capture_state,capture_fact_count,capture_filters)
 VALUES(result_id,p_metric_version,p_scope,v,p_start,p_end-1,observed_at,observed_at,pop,digest,'ws09a-v1',p_owner,p_currency,key,p_supersedes,CASE WHEN n=0 THEN 'unavailable' ELSE 'available' END,n,p_filters);
 INSERT INTO public.metric_observation_sources(id,observation_id,fact_at,fact_projection,deduplication_key,deduplication_namespace,
   session_attendance_id,outcome_id,survey_response_id,funding_disbursement_id,organization_id,site_id,operation_id,class_enrollment_id,verified_learning_time_id,assessment_result_id,credit_award_id,official_grade_id,class_session_id,launch_workflow_id,relationship_id,funding_award_id,payment_id,refund_id,campaign_recipient_id,campaign_delivery_id)
 SELECT gen_random_uuid(),result_id,(j->>'business_at')::timestamptz,j-'person_id',
  CASE WHEN m.aggregation='distinct_person' THEN j->>'person_id' ELSE j->>'source_id' END,
  m.metric_code||':v1',
  CASE WHEN j->>'source_table'='session_attendance' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='class_outcomes' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='survey_responses' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='funding_disbursements' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='organizations' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='sites' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='operations' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='class_enrollments' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='verified_learning_time' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='assessment_results' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='credit_awards' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='official_academic_grades' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='class_sessions' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='launch_workflows' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='relationships' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='funding_awards' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='payments' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='refunds' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='campaign_recipients' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='campaign_deliveries' THEN (j->>'source_id')::uuid END
 FROM jsonb_array_elements(manifest) j;
 RETURN result_id;
END
$capture$;

CREATE OR REPLACE FUNCTION becomuna_reporting.capture_disclosure_status(p_capture uuid,p_grant uuid,p_grantee uuid)
RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $disclosure$
 SELECT coalesce((
   SELECT CASE
    WHEN o.capture_contract IS DISTINCT FROM 'ws09a-v1' OR cardinality(o.capture_grant_ids)<>0 THEN 'ineligible'
    WHEN NOT EXISTS(SELECT 1 FROM becomuna_reporting.eligible_grant_metrics g
      WHERE g.grant_id=p_grant AND g.grantee_id=p_grantee AND g.scope_id=o.scope_id AND g.metric_id=v.metric_id) THEN 'ineligible'
    WHEN EXISTS(SELECT 1 FROM public.metric_observations child WHERE child.supersedes_id=o.id) THEN 'superseded'
    WHEN o.capture_state='unavailable' THEN 'unavailable'
    WHEN o.population_count < greatest(5,(SELECT g.min_cell_size FROM becomuna_reporting.eligible_grant_metrics g
      WHERE g.grant_id=p_grant AND g.grantee_id=p_grantee AND g.scope_id=o.scope_id AND g.metric_id=v.metric_id)) THEN 'suppressed'
    ELSE 'independent_review_required'
   END
   FROM public.metric_observations o JOIN public.metric_versions v ON v.id=o.metric_version_id WHERE o.id=p_capture
 ) ,'ineligible')
$disclosure$;

CREATE FUNCTION becomuna_reporting.capture_granted_union(
 p_owner uuid,p_metric_version uuid,p_start date,p_end date,p_grants uuid[],
 p_currency text,p_supersedes uuid,p_filters jsonb
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,public SET TimeZone='UTC'
AS $capture$
DECLARE m record; prior public.metric_observations%ROWTYPE; head public.metric_observations%ROWTYPE; manifest jsonb; v numeric;
 n bigint; pop bigint; digest text; key text; result_id uuid; observed_at timestamptz:=statement_timestamp(); p_scope uuid; grant_ids uuid[]; grant_evidence jsonb; floor_size int;
BEGIN
 IF NOT becomuna_reporting.valid_capture_filters(p_filters) THEN RAISE EXCEPTION 'invalid capture filters'; END IF;
 IF p_owner IS NULL OR p_start IS NULL OR p_end IS NULL OR p_start>=p_end OR p_end>(observed_at AT TIME ZONE 'UTC')::date+1 THEN
   RAISE EXCEPTION 'invalid capture scope or period';
 END IF;
 SELECT c.*, mv.id AS version_id,mv.metric_id INTO STRICT m FROM public.metric_versions mv
 JOIN public.metric_definitions md ON md.id=mv.metric_id
 JOIN becomuna_reporting.metric_catalog c ON c.metric_code=md.code
 WHERE mv.id=p_metric_version AND mv.revision=1 AND mv.state='published'
   AND mv.calculation->>'candidate'='ws09a-v1' AND mv.calculation->>'source'=c.source_table
   AND mv.calculation->>'timeBasis'=c.time_basis AND mv.calculation->>'historyKind'=c.history_kind
   AND mv.grain=c.grain AND mv.unit=c.unit AND mv.eligible_population->>'definition'=c.population
   AND mv.aggregation_method=CASE c.aggregation WHEN 'distinct_person' THEN 'distinct_count' WHEN 'ratio' THEN 'rate' ELSE c.aggregation END;
 IF (m.unit='currency') IS DISTINCT FROM (p_currency IS NOT NULL) THEN RAISE EXCEPTION 'currency required only for monetary metric'; END IF;
 SELECT e.id INTO STRICT p_scope FROM public.entity_refs e WHERE e.kind='organization' AND e.organization_id=p_owner;
 SELECT array_agg(DISTINCT x ORDER BY x) INTO grant_ids FROM unnest(p_grants) x WHERE x IS NOT NULL;
 IF p_grants IS NULL OR cardinality(p_grants)<1 OR cardinality(p_grants)>100 OR cardinality(p_grants) IS DISTINCT FROM cardinality(grant_ids) THEN RAISE EXCEPTION 'invalid requested union scope'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws('|','union',p_owner,p_metric_version,p_start,p_end,coalesce(p_currency,'-'),p_filters::text,grant_ids::text),0));
 -- Hold authorization rows through commit; capture is private, not a release decision.
 PERFORM g.id FROM public.reporting_grants g WHERE g.id=ANY(grant_ids) ORDER BY g.id FOR SHARE;
 PERFORM r.id FROM public.relationships r WHERE r.id IN (SELECT g.relationship_id FROM public.reporting_grants g WHERE g.id=ANY(grant_ids)) ORDER BY r.id FOR SHARE;
 PERFORM gm.id FROM public.reporting_grant_metrics gm WHERE gm.grant_id=ANY(grant_ids) AND gm.metric_id=m.metric_id ORDER BY gm.id FOR SHARE;
 grant_evidence:=becomuna_reporting.union_grant_evidence(p_owner,m.metric_id,grant_ids);
 IF jsonb_array_length(grant_evidence)<>cardinality(grant_ids) THEN RAISE EXCEPTION 'union includes ineligible grant'; END IF;
 SELECT greatest(5,max((j->>'min_cell_size')::int)) INTO floor_size FROM jsonb_array_elements(grant_evidence) j;
 IF p_supersedes IS NOT NULL THEN
   SELECT * INTO STRICT prior FROM public.metric_observations WHERE id=p_supersedes;
   IF prior.capture_contract IS DISTINCT FROM 'ws09a-v1' OR prior.capture_owner_id IS DISTINCT FROM p_owner
      OR prior.scope_id IS DISTINCT FROM p_scope OR prior.metric_version_id IS DISTINCT FROM p_metric_version
      OR prior.period_start IS DISTINCT FROM p_start OR prior.period_end IS DISTINCT FROM p_end-1
      OR prior.capture_currency IS DISTINCT FROM p_currency OR prior.capture_filters IS DISTINCT FROM p_filters OR prior.capture_grant_ids IS DISTINCT FROM grant_ids THEN
     RAISE EXCEPTION 'incompatible correction predecessor';
   END IF;
 END IF;
 WITH allowed AS MATERIALIZED (
 SELECT (j->>'grant')::uuid AS grant_id,(j->>'owner')::uuid AS owner_id,e.*
 FROM jsonb_array_elements(grant_evidence) j JOIN public.entity_refs e ON e.id=(j->>'scope')::uuid
 ), base AS MATERIALIZED (
 SELECT f, (SELECT jsonb_agg(a.grant_id ORDER BY a.grant_id) FROM allowed a
 WHERE a.owner_id=f.owner_id AND ((a.kind='organization' AND a.organization_id=f.owner_id) OR (a.kind='operation' AND a.operation_id=f.operation_id) OR (a.kind='site' AND a.site_id=f.site_id)
 OR (a.kind='class' AND a.class_id=f.class_id) OR (a.kind='deployment' AND EXISTS(SELECT 1 FROM public.classes c WHERE c.id=f.class_id AND c.deployment_id=a.deployment_id)))) AS matching_grants
 FROM becomuna_reporting.current_facts f
 WHERE f.metric_code=m.metric_code AND f.currency IS NOT DISTINCT FROM p_currency AND f.owner_id IN (SELECT a.owner_id FROM allowed a)
 AND f.business_at>= (p_start::timestamp AT TIME ZONE 'UTC') AND f.business_at < (p_end::timestamp AT TIME ZONE 'UTC') AND f.recorded_at<=observed_at
 ), classified AS MATERIALIZED (
 SELECT (b.f).*, b.matching_grants, CASE WHEN p_filters='{}' THEN '{}'::jsonb ELSE becomuna_reporting.capture_dimension_evidence(b.f,p_filters) END AS dimension_evidence FROM base b WHERE matching_grants IS NOT NULL
 ), selected AS MATERIALIZED (SELECT * FROM classified WHERE dimension_evidence IS NOT NULL)
 SELECT jsonb_agg(to_jsonb(selected) ORDER BY owner_id,source_table,source_id),count(*),
   CASE WHEN count(person_id)=count(*) THEN count(DISTINCT person_id) ELSE count(*) END,
   CASE m.aggregation WHEN 'distinct_person' THEN count(DISTINCT person_id)::numeric
     WHEN 'ratio' THEN 100*sum(amount)/NULLIF(sum(denominator),0)
     WHEN 'sum' THEN sum(amount) WHEN 'count' THEN count(*)::numeric END
 INTO manifest,n,pop,v FROM selected;
 IF n=0 THEN v:=NULL; ELSIF v IS NULL THEN RAISE EXCEPTION 'invalid aggregate denominator'; END IF;
 manifest:=coalesce(manifest,'[]'::jsonb);
 digest:=encode(sha256(convert_to((jsonb_build_object('version',p_metric_version,'owner',p_owner,'scope',p_scope,'start',p_start,'endExclusive',p_end,'currency',p_currency,'facts',manifest,'filters',p_filters,'grants',grant_evidence))::text,'UTF8')),'hex');
 key:=encode(sha256(convert_to(jsonb_build_array(digest,p_supersedes)::text,'UTF8')),'hex');
 SELECT id INTO result_id FROM public.metric_observations WHERE capture_key=key;
 IF FOUND THEN RETURN result_id; END IF;
 SELECT o.* INTO head FROM public.metric_observations o WHERE o.capture_contract='ws09a-v1'
   AND o.capture_owner_id=p_owner AND o.scope_id=p_scope AND o.metric_version_id=p_metric_version
   AND o.period_start=p_start AND o.period_end=p_end-1 AND o.capture_currency IS NOT DISTINCT FROM p_currency AND o.capture_filters=p_filters AND o.capture_grant_ids=grant_ids
   AND NOT EXISTS(SELECT 1 FROM public.metric_observations child WHERE child.supersedes_id=o.id);
 IF FOUND AND p_supersedes IS NULL THEN
   IF head.input_digest=digest THEN RETURN head.id; END IF;
   RAISE EXCEPTION 'changed inputs require explicit correction predecessor';
 END IF;
 IF p_supersedes IS NOT NULL AND prior.input_digest=digest THEN RETURN prior.id; END IF;
 IF p_supersedes IS NOT NULL AND EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=p_supersedes) THEN RAISE EXCEPTION 'correction head advanced'; END IF;
 result_id:=gen_random_uuid();
 INSERT INTO public.metric_observations(id,metric_version_id,scope_id,value,period_start,period_end,computed_at,source_cutoff_at,population_count,input_digest,capture_contract,capture_owner_id,capture_currency,capture_key,supersedes_id,capture_state,capture_fact_count,capture_filters,capture_grant_ids,capture_grant_evidence,capture_disclosure_floor)
 VALUES(result_id,p_metric_version,p_scope,v,p_start,p_end-1,observed_at,observed_at,pop,digest,'ws09a-v1',p_owner,p_currency,key,p_supersedes,CASE WHEN n=0 THEN 'unavailable' ELSE 'available' END,n,p_filters,grant_ids,grant_evidence,floor_size);
 INSERT INTO public.metric_observation_sources(id,observation_id,fact_at,fact_projection,deduplication_key,deduplication_namespace,
   session_attendance_id,outcome_id,survey_response_id,funding_disbursement_id,organization_id,site_id,operation_id,class_enrollment_id,verified_learning_time_id,assessment_result_id,credit_award_id,official_grade_id,class_session_id,launch_workflow_id,relationship_id,funding_award_id,payment_id,refund_id,campaign_recipient_id,campaign_delivery_id)
 SELECT gen_random_uuid(),result_id,(j->>'business_at')::timestamptz,j-'person_id',
  CASE WHEN m.aggregation='distinct_person' THEN j->>'person_id' ELSE j->>'source_id' END,
  m.metric_code||':v1',
  CASE WHEN j->>'source_table'='session_attendance' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='class_outcomes' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='survey_responses' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='funding_disbursements' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='organizations' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='sites' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='operations' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='class_enrollments' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='verified_learning_time' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='assessment_results' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='credit_awards' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='official_academic_grades' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='class_sessions' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='launch_workflows' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='relationships' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='funding_awards' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='payments' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='refunds' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='campaign_recipients' THEN (j->>'source_id')::uuid END,
  CASE WHEN j->>'source_table'='campaign_deliveries' THEN (j->>'source_id')::uuid END
 FROM jsonb_array_elements(manifest) j;
 RETURN result_id;
END
$capture$;

CREATE FUNCTION becomuna_reporting.union_capture_disclosure_status(p_capture uuid,p_grantee uuid) RETURNS text LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public SET TimeZone='UTC' AS $$
DECLARE o public.metric_observations%ROWTYPE; m uuid; live jsonb; floor_size int;
BEGIN
 SELECT * INTO o FROM public.metric_observations WHERE id=p_capture AND capture_owner_id=p_grantee AND capture_contract='ws09a-v1' AND cardinality(capture_grant_ids)>0;
 IF NOT FOUND THEN RETURN 'ineligible'; END IF;
 SELECT metric_id INTO m FROM public.metric_versions WHERE id=o.metric_version_id;
 live:=becomuna_reporting.union_grant_evidence(p_grantee,m,o.capture_grant_ids);
 IF live IS DISTINCT FROM o.capture_grant_evidence THEN RETURN 'ineligible'; END IF;
 IF EXISTS(SELECT 1 FROM public.metric_observations c WHERE c.supersedes_id=o.id) THEN RETURN 'superseded'; END IF;
 IF o.capture_state='unavailable' THEN RETURN 'unavailable'; END IF;
 SELECT greatest(o.capture_disclosure_floor,5,max((j->>'min_cell_size')::int)) INTO floor_size FROM jsonb_array_elements(live) j;
 IF o.population_count<floor_size THEN RETURN 'suppressed'; END IF;
 RETURN 'independent_review_required';
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;

-- Source: ws09a-quality-candidate.sql (a08f465dc695e972362a0757c300eb125b5641aa)
-- Unallocated owner-only quality candidate. Apply after union capture.
-- Expected scopes are captured grant scopes, not an inferred institutional census.
-- Attestations are evidence-backed owner assertions, not verified actor authority or public certification.
CREATE FUNCTION becomuna_reporting.expected_capture_scopes(p_capture uuid) RETURNS TABLE(scope_id uuid,owner_id uuid,fact_count bigint) LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 WITH obs AS MATERIALIZED (SELECT * FROM public.metric_observations WHERE id=p_capture AND capture_contract='ws09a-v1'),
 expected AS (SELECT o.scope_id,o.capture_owner_id AS owner_id FROM obs o WHERE cardinality(o.capture_grant_ids)=0
 UNION SELECT (j->>'scope')::uuid,(j->>'owner')::uuid FROM obs o CROSS JOIN LATERAL jsonb_array_elements(o.capture_grant_evidence) j)
 SELECT e.scope_id,e.owner_id,(SELECT count(*) FROM public.metric_observation_sources s CROSS JOIN obs o WHERE s.observation_id=o.id AND
 (cardinality(o.capture_grant_ids)=0 OR EXISTS(SELECT 1 FROM jsonb_array_elements(o.capture_grant_evidence) j WHERE (j->>'scope')::uuid=e.scope_id AND (j->>'owner')::uuid=e.owner_id AND (s.fact_projection->'matching_grants')?(j->>'grant'))))
 FROM expected e
$$;

CREATE TABLE becomuna_reporting.coverage_attestations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 observation_id uuid NOT NULL REFERENCES public.metric_observations(id),
 scope_id uuid NOT NULL REFERENCES public.entity_refs(id),
 owner_id uuid NOT NULL REFERENCES public.organizations(id),
 state text NOT NULL CHECK(state IN ('partial','complete')),
 covered_through timestamptz NOT NULL,
 evidence_version_id uuid NOT NULL REFERENCES public.document_versions(id),
 evidence_digest text NOT NULL,
 preparer_id uuid NOT NULL REFERENCES public.persons(id),
 reviewer_id uuid NOT NULL REFERENCES public.persons(id),
 attested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(preparer_id<>reviewer_id),
 UNIQUE(observation_id,scope_id)
);

CREATE FUNCTION becomuna_reporting.check_coverage_attestation() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE o public.metric_observations%ROWTYPE; expected_owner uuid; doc_digest text;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'immutable coverage attestation' USING ERRCODE='23514'; END IF;
 SELECT * INTO STRICT o FROM public.metric_observations WHERE id=NEW.observation_id AND capture_contract='ws09a-v1';
 IF EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=o.id) THEN RAISE EXCEPTION 'superseded observation' USING ERRCODE='23514'; END IF;
 SELECT e.owner_id INTO expected_owner FROM becomuna_reporting.expected_capture_scopes(o.id) e WHERE e.scope_id=NEW.scope_id;
 IF NOT FOUND OR expected_owner IS DISTINCT FROM NEW.owner_id THEN RAISE EXCEPTION 'coverage scope not in captured population' USING ERRCODE='23514'; END IF;
 SELECT v.digest INTO doc_digest FROM public.document_versions v JOIN public.documents d ON d.id=v.document_id JOIN public.assets a ON a.id=v.asset_id
 WHERE v.id=NEW.evidence_version_id AND d.owner_id=NEW.owner_id AND a.owner_id=NEW.owner_id AND v.digest=a.digest AND length(v.digest)>0;
 IF NOT FOUND OR doc_digest IS DISTINCT FROM NEW.evidence_digest THEN RAISE EXCEPTION 'coverage evidence ownership or digest mismatch' USING ERRCODE='23514'; END IF;
 IF NEW.covered_through>o.source_cutoff_at OR NEW.covered_through< (o.period_start::timestamp AT TIME ZONE 'UTC') OR
 (NEW.state='complete' AND NEW.covered_through<((o.period_end+1)::timestamp AT TIME ZONE 'UTC')) THEN RAISE EXCEPTION 'coverage watermark incompatible with captured period' USING ERRCODE='23514'; END IF;
 NEW.attested_at:=clock_timestamp();
 RETURN NEW;
END $$;

CREATE TRIGGER ws09a_coverage_guard BEFORE INSERT OR UPDATE OR DELETE ON becomuna_reporting.coverage_attestations FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.check_coverage_attestation();

CREATE FUNCTION becomuna_reporting.capture_quality(p_capture uuid,p_max_age interval) RETURNS TABLE(expected_scopes bigint,contributing_scopes bigint,attested_scopes bigint,complete_scopes bigint,missing_scopes bigint,coverage_state text,freshness_state text,oldest_coverage_watermark timestamptz,latest_fact_recorded_at timestamptz,value_state text,candidate_value numeric) LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE o public.metric_observations%ROWTYPE; agg text; is_superseded boolean; closed_period boolean;
BEGIN
 IF p_max_age IS NULL OR p_max_age<=interval '0' THEN RAISE EXCEPTION 'positive freshness interval required'; END IF;
 SELECT * INTO STRICT o FROM public.metric_observations WHERE id=p_capture AND capture_contract='ws09a-v1';
 SELECT aggregation_method INTO agg FROM public.metric_versions WHERE id=o.metric_version_id;
 SELECT EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=o.id) INTO is_superseded;
 closed_period:=o.source_cutoff_at>=((o.period_end+1)::timestamp AT TIME ZONE 'UTC');
 RETURN QUERY WITH coverage AS (
 SELECT count(*) AS expected,count(*) FILTER(WHERE e.fact_count>0) AS contributing,count(a.id) AS attested,count(*) FILTER(WHERE a.state='complete') AS complete,min(a.covered_through) AS watermark
 FROM becomuna_reporting.expected_capture_scopes(o.id) e LEFT JOIN becomuna_reporting.coverage_attestations a ON a.observation_id=o.id AND a.scope_id=e.scope_id AND a.owner_id=e.owner_id
 ), fact AS (SELECT max((s.fact_projection->>'recorded_at')::timestamptz) AS latest FROM public.metric_observation_sources s WHERE s.observation_id=o.id)
 SELECT c.expected,c.contributing,c.attested,c.complete,c.expected-c.attested,
 CASE WHEN is_superseded THEN 'superseded' WHEN c.expected=0 THEN 'unknown' WHEN c.complete=c.expected AND closed_period THEN 'attested_complete' WHEN c.attested>0 THEN 'partial' ELSE 'unverified' END,
 CASE WHEN statement_timestamp()-o.source_cutoff_at>p_max_age THEN 'stale' ELSE 'recent_capture' END,
 c.watermark,f.latest,
 CASE WHEN is_superseded THEN 'superseded' WHEN o.capture_fact_count>0 THEN 'observed' WHEN c.expected>0 AND c.complete=c.expected AND closed_period AND agg IN ('count','distinct_count','sum') THEN 'attested_zero_candidate' ELSE 'unavailable' END,
 CASE WHEN is_superseded THEN NULL::numeric WHEN o.capture_fact_count>0 THEN o.value WHEN c.expected>0 AND c.complete=c.expected AND closed_period AND agg IN ('count','distinct_count','sum') THEN 0::numeric ELSE NULL::numeric END
 FROM coverage c CROSS JOIN fact f;
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;

-- Append-only coverage revisions and fail-closed grant checks.
ALTER TABLE becomuna_reporting.coverage_attestations ADD COLUMN supersedes_id uuid UNIQUE REFERENCES becomuna_reporting.coverage_attestations(id), ADD CHECK(supersedes_id IS DISTINCT FROM id);

CREATE UNIQUE INDEX ws09a_coverage_one_root ON becomuna_reporting.coverage_attestations(observation_id,scope_id) WHERE supersedes_id IS NULL;

ALTER TABLE becomuna_reporting.coverage_attestations DROP CONSTRAINT coverage_attestations_observation_id_scope_id_key;

CREATE OR REPLACE FUNCTION becomuna_reporting.check_coverage_attestation() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE o public.metric_observations%ROWTYPE; expected_owner uuid; doc_digest text; prior becomuna_reporting.coverage_attestations%ROWTYPE;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'immutable coverage attestation' USING ERRCODE='23514'; END IF;
 SELECT * INTO STRICT o FROM public.metric_observations WHERE id=NEW.observation_id AND capture_contract='ws09a-v1';
 IF EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=o.id) THEN RAISE EXCEPTION 'superseded observation' USING ERRCODE='23514'; END IF;
 SELECT e.owner_id INTO expected_owner FROM becomuna_reporting.expected_capture_scopes(o.id) e WHERE e.scope_id=NEW.scope_id;
 IF NOT FOUND OR expected_owner IS DISTINCT FROM NEW.owner_id THEN RAISE EXCEPTION 'coverage scope not in captured population' USING ERRCODE='23514'; END IF;
 SELECT v.digest INTO doc_digest FROM public.document_versions v JOIN public.documents d ON d.id=v.document_id JOIN public.assets a ON a.id=v.asset_id
 WHERE v.id=NEW.evidence_version_id AND d.owner_id=NEW.owner_id AND a.owner_id=NEW.owner_id AND v.digest=a.digest AND length(v.digest)>0;
 IF NOT FOUND OR doc_digest IS DISTINCT FROM NEW.evidence_digest THEN RAISE EXCEPTION 'coverage evidence ownership or digest mismatch' USING ERRCODE='23514'; END IF;
 IF NEW.covered_through>o.source_cutoff_at OR NEW.covered_through< (o.period_start::timestamp AT TIME ZONE 'UTC') OR
 (NEW.state='complete' AND NEW.covered_through<((o.period_end+1)::timestamp AT TIME ZONE 'UTC')) THEN RAISE EXCEPTION 'coverage watermark incompatible with captured period' USING ERRCODE='23514'; END IF;
 IF NEW.supersedes_id IS NOT NULL THEN
 SELECT * INTO STRICT prior FROM becomuna_reporting.coverage_attestations WHERE id=NEW.supersedes_id;
 IF prior.observation_id IS DISTINCT FROM NEW.observation_id OR prior.scope_id IS DISTINCT FROM NEW.scope_id OR prior.owner_id IS DISTINCT FROM NEW.owner_id THEN RAISE EXCEPTION 'incompatible coverage predecessor' USING ERRCODE='23514'; END IF;
 END IF;
 NEW.attested_at:=clock_timestamp();
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION becomuna_reporting.capture_quality(p_capture uuid,p_max_age interval) RETURNS TABLE(expected_scopes bigint,contributing_scopes bigint,attested_scopes bigint,complete_scopes bigint,missing_scopes bigint,coverage_state text,freshness_state text,oldest_coverage_watermark timestamptz,latest_fact_recorded_at timestamptz,value_state text,candidate_value numeric) LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE o public.metric_observations%ROWTYPE; agg text; is_superseded boolean; closed_period boolean; authorization_current boolean:=true;
BEGIN
 IF p_max_age IS NULL OR p_max_age<=interval '0' THEN RAISE EXCEPTION 'positive freshness interval required'; END IF;
 SELECT * INTO STRICT o FROM public.metric_observations WHERE id=p_capture AND capture_contract='ws09a-v1';
 SELECT aggregation_method INTO agg FROM public.metric_versions WHERE id=o.metric_version_id;
 SELECT EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=o.id) INTO is_superseded;
 IF cardinality(o.capture_grant_ids)>0 THEN authorization_current:=becomuna_reporting.union_capture_disclosure_status(o.id,o.capture_owner_id)<>'ineligible'; END IF;
 closed_period:=o.source_cutoff_at>=((o.period_end+1)::timestamp AT TIME ZONE 'UTC');
 RETURN QUERY WITH coverage AS (
 SELECT count(*) AS expected,count(*) FILTER(WHERE e.fact_count>0) AS contributing,count(a.id) AS attested,count(*) FILTER(WHERE a.state='complete') AS complete,min(a.covered_through) AS watermark
 FROM becomuna_reporting.expected_capture_scopes(o.id) e LEFT JOIN becomuna_reporting.coverage_attestations a ON a.observation_id=o.id AND a.scope_id=e.scope_id AND a.owner_id=e.owner_id AND NOT EXISTS(SELECT 1 FROM becomuna_reporting.coverage_attestations child WHERE child.supersedes_id=a.id)
 ), fact AS (SELECT max((s.fact_projection->>'recorded_at')::timestamptz) AS latest FROM public.metric_observation_sources s WHERE s.observation_id=o.id)
 SELECT c.expected,c.contributing,c.attested,c.complete,c.expected-c.attested,
 CASE WHEN NOT authorization_current THEN 'ineligible' WHEN is_superseded THEN 'superseded' WHEN c.expected=0 THEN 'unknown' WHEN c.complete=c.expected AND closed_period THEN 'attested_complete' WHEN c.attested>0 THEN 'partial' ELSE 'unverified' END,
 CASE WHEN statement_timestamp()-o.source_cutoff_at>p_max_age THEN 'stale' ELSE 'recent_capture' END,
 c.watermark,f.latest,
 CASE WHEN NOT authorization_current THEN 'ineligible' WHEN is_superseded THEN 'superseded' WHEN o.capture_fact_count>0 THEN 'observed' WHEN c.expected>0 AND c.complete=c.expected AND closed_period AND agg IN ('count','distinct_count','sum') THEN 'attested_zero_candidate' ELSE 'unavailable' END,
 CASE WHEN NOT authorization_current OR is_superseded THEN NULL::numeric WHEN o.capture_fact_count>0 THEN o.value WHEN c.expected>0 AND c.complete=c.expected AND closed_period AND agg IN ('count','distinct_count','sum') THEN 0::numeric ELSE NULL::numeric END
 FROM coverage c CROSS JOIN fact f;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;

-- Source: ws09a-governance-candidate.sql (dc10f1988bd45e1fbe095d23095f603db772ae28)
-- Unallocated owner-only governance candidate; no publication or runtime grants.
-- Permission codes intentionally not assigned to existing roles pending policy approval.
SELECT becomuna_auth.ensure_permission(p) FROM unnest(ARRAY['reporting_prepare','reporting_review','reporting_read_status','reporting_revoke']) p;

CREATE TABLE becomuna_reporting.report_review_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 observation_id uuid NOT NULL UNIQUE REFERENCES public.metric_observations(id),
 organization_id uuid NOT NULL REFERENCES public.organizations(id),
 prepared_by uuid NOT NULL REFERENCES public.persons(id),
 prepared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 input_digest text NOT NULL,
 quality_snapshot jsonb NOT NULL,
 coverage_digest text NOT NULL
);

CREATE TABLE becomuna_reporting.report_review_decisions (
 request_id uuid PRIMARY KEY REFERENCES becomuna_reporting.report_review_requests(id),
 reviewed_by uuid NOT NULL REFERENCES public.persons(id),
 decision text NOT NULL CHECK(decision IN ('approved','rejected')),
 reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE becomuna_reporting.report_review_revocations (
 request_id uuid PRIMARY KEY REFERENCES becomuna_reporting.report_review_requests(id),
 revoked_by uuid NOT NULL REFERENCES public.persons(id),
 revoked_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE FUNCTION becomuna_reporting.immutable_review_record() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'immutable reporting review record' USING ERRCODE='23514'; END $$;

CREATE TRIGGER ws09a_immutable_review BEFORE UPDATE OR DELETE ON becomuna_reporting.report_review_requests FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.immutable_review_record();

CREATE TRIGGER ws09a_immutable_review BEFORE UPDATE OR DELETE ON becomuna_reporting.report_review_decisions FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.immutable_review_record();

CREATE TRIGGER ws09a_immutable_review BEFORE UPDATE OR DELETE ON becomuna_reporting.report_review_revocations FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.immutable_review_record();

CREATE FUNCTION becomuna_reporting.require_reporting_actor(p_session uuid,p_digest text,p_org uuid,p_permission text) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid;
BEGIN
 a:=becomuna_auth.require_command_actor(p_session,p_digest);
 IF p_permission NOT IN ('reporting_prepare','reporting_review','reporting_read_status','reporting_revoke') OR NOT becomuna_auth.actor_has_organization_permission(p_org,p_permission) THEN RAISE EXCEPTION 'reporting command not authorized' USING ERRCODE='42501'; END IF;
 RETURN a;
END $$;

CREATE FUNCTION becomuna_reporting.review_coverage_digest(p_observation uuid) RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public SET TimeZone='UTC' AS $$
 SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.scope_id),'[]'::jsonb)::text,'UTF8')),'hex')
 FROM becomuna_reporting.coverage_attestations a WHERE a.observation_id=p_observation AND NOT EXISTS(SELECT 1 FROM becomuna_reporting.coverage_attestations c WHERE c.supersedes_id=a.id)
$$;

CREATE FUNCTION becomuna_reporting.prepare_review(p_session uuid,p_digest text,p_org uuid,p_observation uuid) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; o public.metric_observations%ROWTYPE; r becomuna_reporting.report_review_requests%ROWTYPE; q jsonb; d text; result uuid;
BEGIN
 a:=becomuna_reporting.require_reporting_actor(p_session,p_digest,p_org,'reporting_prepare');
 PERFORM pg_advisory_xact_lock(hashtextextended('report-review:'||p_observation::text,0));
 SELECT * INTO o FROM public.metric_observations WHERE id=p_observation AND capture_owner_id=p_org AND capture_contract='ws09a-v1';
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=o.id) OR (cardinality(o.capture_grant_ids)>0 AND becomuna_reporting.union_capture_disclosure_status(o.id,p_org)='ineligible') THEN RAISE EXCEPTION 'reporting observation not eligible' USING ERRCODE='42501'; END IF;
 SELECT to_jsonb(x)-'candidate_value' INTO q FROM becomuna_reporting.capture_quality(o.id,interval '1 day') x;
 d:=becomuna_reporting.review_coverage_digest(o.id);
 SELECT * INTO r FROM becomuna_reporting.report_review_requests WHERE observation_id=o.id;
 IF FOUND THEN
 IF r.prepared_by=a AND r.coverage_digest=d AND r.input_digest=o.input_digest AND NOT EXISTS(SELECT 1 FROM becomuna_reporting.report_review_revocations WHERE request_id=r.id) THEN RETURN r.id; END IF;
 RAISE EXCEPTION 'review already exists or inputs changed' USING ERRCODE='23514';
 END IF;
 INSERT INTO becomuna_reporting.report_review_requests(observation_id,organization_id,prepared_by,input_digest,quality_snapshot,coverage_digest) VALUES(o.id,p_org,a,o.input_digest,q,d) RETURNING id INTO result;
 RETURN result;
END $$;

CREATE FUNCTION becomuna_reporting.decide_review(p_session uuid,p_digest text,p_org uuid,p_request uuid,p_decision text) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; r becomuna_reporting.report_review_requests%ROWTYPE; o public.metric_observations%ROWTYPE;
BEGIN
 a:=becomuna_reporting.require_reporting_actor(p_session,p_digest,p_org,'reporting_review');
 SELECT * INTO r FROM becomuna_reporting.report_review_requests WHERE id=p_request AND organization_id=p_org;
 IF NOT FOUND OR r.prepared_by=a THEN RAISE EXCEPTION 'independent reporting reviewer required' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('report-review:'||r.observation_id::text,0));
 SELECT * INTO STRICT o FROM public.metric_observations WHERE id=r.observation_id;
 IF p_decision IS NULL OR p_decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'invalid review decision' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_reporting.report_review_revocations WHERE request_id=r.id) OR EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=o.id) OR r.coverage_digest IS DISTINCT FROM becomuna_reporting.review_coverage_digest(o.id) OR (cardinality(o.capture_grant_ids)>0 AND becomuna_reporting.union_capture_disclosure_status(o.id,p_org)='ineligible') THEN RAISE EXCEPTION 'report review inputs no longer current' USING ERRCODE='42501'; END IF;
 INSERT INTO becomuna_reporting.report_review_decisions(request_id,reviewed_by,decision) VALUES(r.id,a,p_decision);
END $$;

CREATE FUNCTION becomuna_reporting.revoke_review(p_session uuid,p_digest text,p_org uuid,p_request uuid) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; r becomuna_reporting.report_review_requests%ROWTYPE;
BEGIN
 a:=becomuna_reporting.require_reporting_actor(p_session,p_digest,p_org,'reporting_revoke');
 SELECT * INTO r FROM becomuna_reporting.report_review_requests WHERE id=p_request AND organization_id=p_org;
 IF NOT FOUND THEN RAISE EXCEPTION 'report review unavailable' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('report-review:'||r.observation_id::text,0));
 INSERT INTO becomuna_reporting.report_review_revocations(request_id,revoked_by) VALUES(r.id,a) ON CONFLICT(request_id) DO NOTHING;
END $$;

CREATE FUNCTION becomuna_reporting.review_status(p_session uuid,p_digest text,p_org uuid,p_request uuid) RETURNS text LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE r becomuna_reporting.report_review_requests%ROWTYPE; o public.metric_observations%ROWTYPE; d text; q record; disclosure text;
BEGIN
 PERFORM becomuna_reporting.require_reporting_actor(p_session,p_digest,p_org,'reporting_read_status');
 SELECT * INTO r FROM becomuna_reporting.report_review_requests WHERE id=p_request AND organization_id=p_org;
 IF NOT FOUND THEN RETURN 'ineligible'; END IF;
 SELECT * INTO STRICT o FROM public.metric_observations WHERE id=r.observation_id;
 IF EXISTS(SELECT 1 FROM becomuna_reporting.report_review_revocations WHERE request_id=r.id) THEN RETURN 'revoked'; END IF;
 IF EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=o.id) OR r.coverage_digest IS DISTINCT FROM becomuna_reporting.review_coverage_digest(o.id) THEN RETURN 'superseded'; END IF;
 IF cardinality(o.capture_grant_ids)>0 THEN
 disclosure:=becomuna_reporting.union_capture_disclosure_status(o.id,p_org);
 IF disclosure IN ('ineligible','superseded') THEN RETURN 'ineligible'; END IF;
 END IF;
 SELECT decision INTO d FROM becomuna_reporting.report_review_decisions WHERE request_id=r.id;
 IF NOT FOUND THEN RETURN 'awaiting_review'; END IF;
 IF d='rejected' THEN RETURN 'rejected'; END IF;
 SELECT * INTO q FROM becomuna_reporting.capture_quality(o.id,interval '1 day');
 IF q.freshness_state='stale' THEN RETURN 'stale'; END IF;
 IF disclosure='suppressed' THEN RETURN 'suppressed'; END IF;
 IF q.coverage_state<>'attested_complete' OR q.value_state='unavailable' THEN RETURN 'coverage_required'; END IF;
 RETURN 'approved_internal_only';
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;

-- Source: ws09a-actor-capture-candidate.sql (5d2581f675642d593cd4873df02a3d5c9d29c6e1)
-- Unallocated owner-only candidate; explicit scoped permission and active self sessions.
-- Apply after governance candidate. No default roles or runtime grants.
SELECT becomuna_auth.ensure_permission(p) FROM unnest(ARRAY['reporting_capture','reporting_coverage_prepare','reporting_coverage_review']) p;

CREATE TABLE becomuna_reporting.capture_actor_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), observation_id uuid NOT NULL REFERENCES public.metric_observations(id),
 actor_id uuid NOT NULL REFERENCES public.persons(id), session_id uuid NOT NULL REFERENCES public.auth_sessions(id),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(observation_id,actor_id,session_id)
);

CREATE TABLE becomuna_reporting.coverage_proposals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), observation_id uuid NOT NULL REFERENCES public.metric_observations(id),
 scope_id uuid NOT NULL REFERENCES public.entity_refs(id), owner_id uuid NOT NULL REFERENCES public.organizations(id),
 state text NOT NULL CHECK(state IN ('partial','complete')), covered_through timestamptz NOT NULL,
 evidence_version_id uuid NOT NULL REFERENCES public.document_versions(id), evidence_digest text NOT NULL,
 preparer_id uuid NOT NULL REFERENCES public.persons(id), preparer_session_id uuid NOT NULL REFERENCES public.auth_sessions(id),
 supersedes_id uuid REFERENCES becomuna_reporting.coverage_attestations(id), proposed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE becomuna_reporting.coverage_proposal_decisions (
 proposal_id uuid PRIMARY KEY REFERENCES becomuna_reporting.coverage_proposals(id),
 reviewer_id uuid NOT NULL REFERENCES public.persons(id), reviewer_session_id uuid NOT NULL REFERENCES public.auth_sessions(id),
 decision text NOT NULL CHECK(decision IN ('approved','rejected')), attestation_id uuid UNIQUE REFERENCES becomuna_reporting.coverage_attestations(id),
 decided_at timestamptz NOT NULL DEFAULT clock_timestamp(), CHECK((decision='approved')=(attestation_id IS NOT NULL))
);

CREATE TRIGGER ws09a_immutable_actor_record BEFORE UPDATE OR DELETE ON becomuna_reporting.capture_actor_receipts FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.immutable_review_record();

CREATE TRIGGER ws09a_immutable_actor_record BEFORE UPDATE OR DELETE ON becomuna_reporting.coverage_proposals FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.immutable_review_record();

CREATE TRIGGER ws09a_immutable_actor_record BEFORE UPDATE OR DELETE ON becomuna_reporting.coverage_proposal_decisions FOR EACH ROW EXECUTE FUNCTION becomuna_reporting.immutable_review_record();

CREATE FUNCTION becomuna_reporting.require_capture_actor(p_session uuid,p_digest text,p_org uuid,p_permission text) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid;
BEGIN
 a:=becomuna_auth.require_command_actor(p_session,p_digest);
 IF p_permission NOT IN ('reporting_capture','reporting_coverage_prepare','reporting_coverage_review') OR NOT becomuna_auth.actor_has_organization_permission(p_org,p_permission) THEN RAISE EXCEPTION 'capture or coverage command not authorized' USING ERRCODE='42501'; END IF;
 RETURN a;
END $$;

CREATE FUNCTION becomuna_reporting.actor_capture(p_session uuid,p_digest text,p_org uuid,p_scope uuid,p_metric uuid,p_start date,p_end date,p_grants uuid[],p_currency text,p_predecessor uuid,p_filters jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; x uuid;
BEGIN
 a:=becomuna_reporting.require_capture_actor(p_session,p_digest,p_org,'reporting_capture');
 IF p_grants IS NULL THEN RAISE EXCEPTION 'explicit grant set required' USING ERRCODE='23514'; END IF;
 IF cardinality(p_grants)=0 THEN
 x:=becomuna_reporting.capture_metric_filtered(p_org,p_scope,p_metric,p_start,p_end,p_currency,p_predecessor,p_filters);
 ELSE
 IF p_scope IS NOT NULL THEN RAISE EXCEPTION 'union scope is derived from grantee' USING ERRCODE='23514'; END IF;
 x:=becomuna_reporting.capture_granted_union(p_org,p_metric,p_start,p_end,p_grants,p_currency,p_predecessor,p_filters);
 END IF;
 INSERT INTO becomuna_reporting.capture_actor_receipts(observation_id,actor_id,session_id) VALUES(x,a,p_session) ON CONFLICT DO NOTHING;
 RETURN x;
END $$;

CREATE FUNCTION becomuna_reporting.validate_coverage_proposal(p_observation uuid,p_scope uuid,p_org uuid,p_state text,p_watermark timestamptz,p_evidence uuid,p_digest text,p_predecessor uuid) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE o public.metric_observations%ROWTYPE; current_id uuid;
BEGIN
 SELECT * INTO o FROM public.metric_observations WHERE id=p_observation AND capture_contract='ws09a-v1';
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.metric_observations WHERE supersedes_id=o.id) OR NOT EXISTS(SELECT 1 FROM becomuna_reporting.expected_capture_scopes(o.id) e WHERE e.scope_id=p_scope AND e.owner_id=p_org) OR (cardinality(o.capture_grant_ids)>0 AND becomuna_reporting.union_capture_disclosure_status(o.id,o.capture_owner_id)='ineligible') THEN RAISE EXCEPTION 'coverage population not authorized' USING ERRCODE='42501'; END IF;
 IF p_state IS NULL OR p_state NOT IN ('partial','complete') OR p_watermark IS NULL OR p_watermark>o.source_cutoff_at OR p_watermark<(o.period_start::timestamp AT TIME ZONE 'UTC') OR (p_state='complete' AND p_watermark<((o.period_end+1)::timestamp AT TIME ZONE 'UTC')) THEN RAISE EXCEPTION 'invalid coverage watermark' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.document_versions v JOIN public.documents d ON d.id=v.document_id JOIN public.assets a ON a.id=v.asset_id WHERE v.id=p_evidence AND d.owner_id=p_org AND a.owner_id=p_org AND v.digest=a.digest AND v.digest=p_digest AND length(v.digest)>0) THEN RAISE EXCEPTION 'invalid coverage evidence' USING ERRCODE='23514'; END IF;
 SELECT a.id INTO current_id FROM becomuna_reporting.coverage_attestations a WHERE a.observation_id=o.id AND a.scope_id=p_scope AND NOT EXISTS(SELECT 1 FROM becomuna_reporting.coverage_attestations c WHERE c.supersedes_id=a.id);
 IF current_id IS DISTINCT FROM p_predecessor THEN RAISE EXCEPTION 'coverage predecessor not current' USING ERRCODE='23514'; END IF;
END $$;

CREATE FUNCTION becomuna_reporting.propose_coverage(p_session uuid,p_digest text,p_org uuid,p_observation uuid,p_scope uuid,p_state text,p_watermark timestamptz,p_evidence uuid,p_evidence_digest text,p_predecessor uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; x uuid;
BEGIN
 a:=becomuna_reporting.require_capture_actor(p_session,p_digest,p_org,'reporting_coverage_prepare');
 PERFORM pg_advisory_xact_lock(hashtextextended('coverage:'||p_observation::text||':'||p_scope::text,0));
 PERFORM becomuna_reporting.validate_coverage_proposal(p_observation,p_scope,p_org,p_state,p_watermark,p_evidence,p_evidence_digest,p_predecessor);
 INSERT INTO becomuna_reporting.coverage_proposals(observation_id,scope_id,owner_id,state,covered_through,evidence_version_id,evidence_digest,preparer_id,preparer_session_id,supersedes_id)
 VALUES(p_observation,p_scope,p_org,p_state,p_watermark,p_evidence,p_evidence_digest,a,p_session,p_predecessor) RETURNING id INTO x;
 RETURN x;
END $$;

CREATE FUNCTION becomuna_reporting.decide_coverage(p_session uuid,p_digest text,p_org uuid,p_proposal uuid,p_decision text) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE a uuid; p becomuna_reporting.coverage_proposals%ROWTYPE; x uuid;
BEGIN
 a:=becomuna_reporting.require_capture_actor(p_session,p_digest,p_org,'reporting_coverage_review');
 SELECT * INTO p FROM becomuna_reporting.coverage_proposals WHERE id=p_proposal AND owner_id=p_org;
 IF NOT FOUND OR p.preparer_id=a THEN RAISE EXCEPTION 'independent coverage reviewer required' USING ERRCODE='42501'; END IF;
 IF p_decision IS NULL OR p_decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'invalid coverage decision' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('coverage:'||p.observation_id::text||':'||p.scope_id::text,0));
 IF EXISTS(SELECT 1 FROM becomuna_reporting.coverage_proposal_decisions WHERE proposal_id=p.id) THEN RAISE EXCEPTION 'coverage proposal already decided' USING ERRCODE='23505'; END IF;
 IF p_decision='approved' THEN
 PERFORM becomuna_reporting.validate_coverage_proposal(p.observation_id,p.scope_id,p.owner_id,p.state,p.covered_through,p.evidence_version_id,p.evidence_digest,p.supersedes_id);
 INSERT INTO becomuna_reporting.coverage_attestations(observation_id,scope_id,owner_id,state,covered_through,evidence_version_id,evidence_digest,preparer_id,reviewer_id,supersedes_id)
 VALUES(p.observation_id,p.scope_id,p.owner_id,p.state,p.covered_through,p.evidence_version_id,p.evidence_digest,p.preparer_id,a,p.supersedes_id) RETURNING id INTO x;
 END IF;
 INSERT INTO becomuna_reporting.coverage_proposal_decisions(proposal_id,reviewer_id,reviewer_session_id,decision,attestation_id) VALUES(p.id,a,p_session,p_decision,x);
 RETURN x;
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM PUBLIC, becomuna_app;
DO $runtime_acl$
BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_reporting FROM becomuna_api_runtime;
  END IF;
END $runtime_acl$;
