-- Deterministic read-only verification. All identities are fictional seed ecosystem IDs.
WITH facts AS (SELECT x.metric_code,'fixture'::text AS source_table,x.source_id::uuid,x.owner_id::uuid,NULL::uuid AS operation_id,NULL::uuid AS site_id,NULL::uuid AS program_id,NULL::uuid AS class_id,x.person_id::uuid,'2026-06-05T12:00Z'::timestamptz AS business_at,'2026-06-05T12:00Z'::timestamptz AS recorded_at,NULL::uuid AS supersedes_id,x.amount::numeric,x.denominator::numeric,x.currency::text FROM (VALUES
('unique_enrolled_learners','10000000-0000-4000-8000-000000009001','10000000-0000-4000-8000-000000000013','10000000-0000-4000-8000-000000001001',1,NULL,NULL),
('unique_enrolled_learners','10000000-0000-4000-8000-000000009002','10000000-0000-4000-8000-000000000013','10000000-0000-4000-8000-000000001001',1,NULL,NULL),
('unique_enrolled_learners','10000000-0000-4000-8000-000000009003','10000000-0000-4000-8000-000000000013','10000000-0000-4000-8000-000000001002',1,NULL,NULL),
('unique_enrolled_learners','10000000-0000-4000-8000-000000009004','10000000-0000-4000-8000-000000000099','10000000-0000-4000-8000-000000001010',1,NULL,NULL),
('assessment_points_rate','10000000-0000-4000-8000-000000009005','10000000-0000-4000-8000-000000000013','10000000-0000-4000-8000-000000001001',8,10,NULL),
('assessment_points_rate','10000000-0000-4000-8000-000000009006','10000000-0000-4000-8000-000000000013','10000000-0000-4000-8000-000000001002',10,20,NULL),
('settled_payment_amount','10000000-0000-4000-8000-000000009007','10000000-0000-4000-8000-000000000013',NULL,100,NULL,'USD'),
('settled_payment_amount','10000000-0000-4000-8000-000000009008','10000000-0000-4000-8000-000000000013',NULL,25,NULL,'EUR'),
('settled_refund_amount','10000000-0000-4000-8000-000000009009','10000000-0000-4000-8000-000000000013',NULL,10,NULL,'USD')
) x(metric_code,source_id,owner_id,person_id,amount,denominator,currency)),catalog AS (SELECT * FROM (VALUES
  ('organizations_active', 'executive', 'organizations', 'organization', 'count', 'organizations', 'status active at refresh; current stock', 'created_at', 'current'),
  ('sites_active', 'geographic', 'sites', 'site', 'count', 'sites', 'active sites; not delivery sites or reach', 'created_at', 'current'),
  ('operations_active', 'institutional', 'operations', 'operation', 'count', 'operations', 'active operations at refresh', 'created_at', 'current'),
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
  ('accepted_relationships', 'partnerships', 'relationships', 'formal relationship', 'count', 'relationships', 'accepted relationship at refresh; no authority inferred', 'valid_from', 'current'),
  ('funding_award_commitment', 'funding', 'funding_awards', 'award', 'sum', 'currency', 'active/completed awards; recipient-side commitment, not cash', 'valid_from', 'current'),
  ('funding_reconciled_receipts', 'funding', 'funding_disbursements', 'reconciled disbursement', 'sum', 'currency', 'reconciled with evidence; reversed excluded; recipient-side receipt', 'received_at', 'current'),
  ('settled_payment_amount', 'financial', 'payments', 'payment', 'sum', 'currency', 'settled payments by invoice issuer; gross before refunds', 'settled_at', 'current'),
  ('settled_refund_amount', 'financial', 'refunds', 'refund', 'sum', 'currency', 'settled refunds by original invoice issuer; separate from payment totals', 'occurred_at', 'current'),
  ('campaign_recipient_records', 'communications', 'campaign_recipients', 'frozen recipient', 'count', 'recipients', 'frozen audience entries; not consent or engagement', 'created_at', 'current'),
  ('campaign_delivery_confirmed', 'communications', 'campaign_deliveries', 'delivery identity', 'count', 'deliveries', 'current delivered projection only; not opens, clicks or participation', 'attempted_at', 'current'),
  ('survey_response_records', 'engagement', 'survey_responses', 'response', 'count', 'responses', 'response receipt; no respondent identity or answers', 'submitted_at', 'current')
) AS m(metric_code,domain,source_table,grain,aggregation,unit,population,time_basis,history_kind)), result AS (SELECT f.metric_code, f.owner_id, f.currency, m.unit, m.aggregation,
       count(*) AS fact_count, count(DISTINCT f.person_id) AS identified_person_count,
       CASE m.aggregation
         WHEN 'distinct_person' THEN count(DISTINCT f.person_id)::numeric
         WHEN 'ratio' THEN 100 * sum(f.amount) / NULLIF(sum(f.denominator),0)
         WHEN 'sum' THEN sum(f.amount)
         WHEN 'count' THEN count(*)::numeric
       END AS value
FROM facts f
JOIN catalog m USING(metric_code)
WHERE f.owner_id='10000000-0000-4000-8000-000000000013'::uuid AND f.business_at>='2026-01-01'::timestamptz AND f.business_at<'2027-01-01'::timestamptz
  AND (NULL::uuid IS NULL OR f.operation_id=NULL::uuid)
  AND (NULL::uuid IS NULL OR f.class_id=NULL::uuid)
  AND (NULL::uuid IS NULL OR f.program_id=NULL::uuid)
  AND (NULL::uuid IS NULL OR f.site_id=NULL::uuid)
GROUP BY f.metric_code,f.owner_id,f.currency,m.unit,m.aggregation) SELECT (SELECT value FROM result WHERE metric_code='unique_enrolled_learners')=2 AS distinct_and_tenant,(SELECT value FROM result WHERE metric_code='assessment_points_rate')=60 AS weighted_rate,(SELECT value FROM result WHERE metric_code='settled_payment_amount' AND currency='USD')=100 AND (SELECT value FROM result WHERE metric_code='settled_payment_amount' AND currency='EUR')=25 AS currency_separation,(SELECT value FROM result WHERE metric_code='settled_refund_amount' AND currency='USD')=10 AS refund_separation,NOT EXISTS(SELECT 1 FROM result WHERE metric_code='verified_minutes') AS absent_not_zero;
