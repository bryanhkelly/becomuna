# Universal reporting and intelligence foundation

Status: first application increment, not reporting-service acceptance.

## Product contract

Every authenticated user gets My intelligence and My reports. The current session's actor, represented subject, account grant and active workspace determine relevance. An organizational level, geography, tag, affiliation or role label never grants additional analytical authority. National, regional, network, partner and funder visibility must come from canonical reporting grants and metric allowlists, not the organization tree or a client role heuristic.

Routes:

- /intelligence — personalized domain priorities and connected reports.
- /intelligence/:domain — contextual analytical domain.
- /reports — searchable versioned report discovery, not a redirect.
- /reports/:reportKey — shared report definition and scoped reader.

Future accepted capabilities: saved, favorites, recent, shared, schedules, runs, explorer, evidence, metric governance, access and review. Do not register nonfunctional routes or present future features as live.

The initial local catalog is discovery metadata only, not an access or business-metric registry. Replace its relevance resolver with server-issued reporting entitlements and definitions when the governed service becomes available. Existing operational entity views remain drilldowns. The superseded bounded browser inventory aggregation has been removed, not promoted to strategic analytics.

## Dashboard and report roadmap

| Domain               | Decisions / required reporting                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------- |
| Personal and family  | Participation, selected learner progress, released grades, attendance, achievements               |
| Instruction          | Assigned Class progress, attendance, assessment, session delivery and support                     |
| Executive            | Strategic targets, deduplicated reach, growth, learning and funding                               |
| Network/site         | Coverage, launch readiness, capacity, utilization and performance                                 |
| Geography            | Effective assignment, boundary version, reach, market opportunity, missing geography              |
| Enrollment           | Admissions funnel, capacity, waitlist, retention, distinct learners                               |
| Learning             | Verified minutes, attested attendance, assessment points, completion, official grades and credits |
| Support              | Purpose-restricted interventions and authorized aggregate effectiveness                           |
| Impact               | Verified outcomes, attributable evidence, funded beneficiaries                                    |
| Partnerships/funding | Authorized partner contributions, commitments, reconciled receipts and grant obligations          |
| Finance              | Settled payments/refunds, receivables, funding utilization by currency                            |
| Engagement           | Receipt-confirmed delivery, recipient reach and survey outcomes                                   |
| Quality              | Coverage, freshness, missingness, provenance and release status                                   |

Configure common report definitions with version, audience relevance, permitted scope, metric versions, dimensions, interval/time basis, comparison, presentation, drilldown, sensitivity and distribution constraints. Use Brentwood PageFrame, FilterBar, StatCard, ReportChart, GeographicEvidence and document compositions as appropriate; definitions and exact source values must accompany charts. Personal progress reads are current enrollment facts, not institutional observations.

## Canonical service handoff (WS-09)

WS-09A migration 0036 establishes private reporting structures. The application must not access those views or functions directly. Coordinate with the WS-09 API/database owners before allocating migrations or generating new contracts.

Prioritize:

1. Server-resolved reporting context, permitted audiences/scopes and versioned catalog/metric discovery.
2. Scope-aware filter options, allowed dimensions and time/period policies.
3. Governed query execution and observation readback with explicit missing, withheld and unavailable states, evidence and source coverage.
4. Dashboard composition, drilldown, comparisons, targets and versioned report runs.
5. Saved configurations, sharing, export, review, scheduling and revocation.

Use the canonical Fastify route registry, restricted database commands and generated SDK. Proposed route families are /api/v1/reporting/metrics, /dimensions, /filter-options, /catalog, /queries, /observations, /dashboards and /report-runs beneath the reporting prefix; final paths and schemas require API-owner acceptance. No arbitrary SQL, caller-supplied owner authority, parallel report engine or synthetic aggregates.

Validate deduplication across overlapping grants, weighted rates, currency separation, historical attribution, corrections, verified zero, suppression and differencing, subject and purpose restrictions, authorization at query/read/export time, concurrent updates, bounded cost, cancellation, and responsive/browser acceptance. Keep unsupported institutional metrics unavailable until the canonical service releases them.

## First application increment

Connected source readers: own participation, own events, selected Class learning progress, assigned teaching Classes, assigned facilitated sessions, dependent relationship records (self context). Other report definitions remain explicitly pending. Live readers use the generated SDK and existing session-scoped query hook; an account or scope change clears prior screen data. No browser-generated institutional totals. Discovery tests cover self, delegated, learner, staff, finance and workspace levels; server authorization and authenticated browser acceptance remain separate gates.

## Instructional analytics increment

The universal catalog now includes Class submission review and monthly
facilitated-session evidence. These are connected, scoped source reports,
not governed institutional aggregates.

- Submission review uses the authorized assigned-Class list and the current
  evaluation head returned by the submissions API. Classification distinguishes
  missing evaluation/revision, unreleased head and released head. A current
  unreleased head is not proof that no earlier grade was released. The population
  is existing submissions, not all recipients.
- Facilitator analysis uses the authorized assigned-session projection. Month
  membership is based on scheduled start in browser local time, with an
  exclusive end boundary. Actual start/end coverage is not attendance,
  completion, or individual staff time. Prior-month comparison uses the same
  current assignment projection and is not a historical snapshot.
- Both analyses withhold summary counts when a bounded read is incomplete or
  duplicate IDs occur. Chart focus uses the same classified evidence rows.
  Session, workspace, Class and role boundaries remain canonical API concerns.
- Entry points reuse the universal report route and catalog; instructor and
  facilitator intelligence homes expose the relevant reports. No migration or
  alternate reporting API is introduced.

The pure instructional classification helper was independently compiled with
strict TypeScript settings; 21 assertions passed against source whose Git blob
hash matched the committed file. Full application and authenticated browser
acceptance remain separate gates.
