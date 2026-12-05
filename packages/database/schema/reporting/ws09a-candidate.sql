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
