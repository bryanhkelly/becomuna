# 06 Commerce partnerships intelligence — V0.4.3

48 tables. Generated from the canonical JSON; proposed constraints, not deployed. Cross-domain targets are in the other dictionaries.

## `prices`

Offering price and currency

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `offering_version_id` | uuid | no | offering_versions.id |
| `amount` | numeric(18,6) | no |  |
| `currency` | text | no | currencies.code |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null. amount >= 0.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** offering_version_id

## `entitlements`

Granted package access

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `offering_version_id` | uuid | no | offering_versions.id |
| `organization_id` | uuid | yes | organizations.id |
| `person_id` | uuid | yes | persons.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |
| `state` | text | no |  pending, active, expired, revoked |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null. Exactly one beneficiary (organization or person).

**Structured constraint candidates:**

- `entitlements_state_allowed` (check): {"expression": "state IN ('pending', 'active', 'expired', 'revoked')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** offering_version_id, organization_id, person_id

## `subscriptions`

Recurring commercial agreement

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `payer_id` | uuid | yes | organizations.id |
| `payer_person_id` | uuid | yes | persons.id |
| `price_id` | uuid | no | prices.id |
| `state` | text | no |  pending, active, past_due, paused, cancelled, expired |
| `starts_at` | timestamptz | no |  |
| `ends_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** ends_at > starts_at when both non-null. Exactly one payer (organization or person). One subscription purchases one priced offering version in this model; a bundle is an offering containing multiple components. Multi-price subscriptions deferred unless a demonstrated requirement emerges.

**Structured constraint candidates:**

- `subscriptions_state_allowed` (check): {"expression": "state IN ('pending', 'active', 'past_due', 'paused', 'cancelled', 'expired')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** payer_id, payer_person_id, price_id

## `invoices`

Receivable from organization or individual

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `issuer_id` | uuid | no | organizations.id |
| `payer_id` | uuid | yes | organizations.id |
| `payer_person_id` | uuid | yes | persons.id |
| `currency` | text | no | currencies.code |
| `state` | text | no |  draft, issued, paid, void, overdue |
| `issued_at` | timestamptz | no |  |

**Unique keys:** id, currency

**Business constraints:** Exactly one payer (organization or person).

**Structured constraint candidates:**

- `invoices_state_allowed` (check): {"expression": "state IN ('draft', 'issued', 'paid', 'void', 'overdue')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** issuer_id, payer_id, payer_person_id

## `invoice_lines`

Itemized obligation

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `invoice_id` | uuid | no | invoices.id |
| `price_id` | uuid | yes | prices.id |
| `enrollment_id` | uuid | yes | enrollments.id |
| `description` | text | no |  |
| `amount` | numeric(18,6) | no |  |

**Unique keys:** See business constraints.

**Business constraints:** amount >= 0. Currency inherited from invoice; price currency must match invoice when a price is referenced.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** invoice_id, price_id, enrollment_id

## `payments`

Settlement transaction

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `invoice_id` | uuid | no | invoices.id |
| `provider` | text | no |  |
| `external_id` | text | no |  |
| `amount` | numeric(18,6) | no |  |
| `currency` | text | no | currencies.code |
| `state` | text | no |  pending, authorized, settled, failed, cancelled |
| `settled_at` | timestamptz | yes |  |

**Unique keys:** provider, external_id

**Business constraints:** amount >= 0. Currency must equal invoice currency; enforce composite FK with invoice id and currency.

**Structured constraint candidates:**

- `payments_invoice_currency` (foreign_key): {"columns": ["invoice_id", "currency"], "target_table": "invoices", "target_columns": ["id", "currency"]}
- `payments_state_allowed` (check): {"expression": "state IN ('pending', 'authorized', 'settled', 'failed', 'cancelled')"}

**Verbs:** record, settle, fail, refund

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** invoice_id

## `refunds`

Payment reversal

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `payment_id` | uuid | no | payments.id |
| `external_id` | text | no |  |
| `amount` | numeric(18,6) | no |  |
| `state` | text | no |  pending, settled, failed, cancelled |
| `occurred_at` | timestamptz | no |  |

**Unique keys:** payment_id, external_id

**Business constraints:** amount >= 0. Inherits payment currency; lock payment when creating/settling refunds; total reserved and settled refunds cannot exceed settled payment amount. Provider reconciliation required.

**Structured constraint candidates:**

- `refunds_state_allowed` (check): {"expression": "state IN ('pending', 'settled', 'failed', 'cancelled')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** payment_id

## `revenue_share_agreements`

Partner share terms

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `relationship_id` | uuid | no | relationships.id |
| `revision` | integer | no |  |
| `terms` | jsonb | no |  |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** relationship_id, revision

**Business constraints:** valid_to > valid_from when both non-null. revision >= 1.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** relationship_id

## `partner_payables`

Earned payable with source payment

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `agreement_id` | uuid | no | revenue_share_agreements.id |
| `payment_id` | uuid | no | payments.id |
| `payee_id` | uuid | no | organizations.id |
| `amount` | numeric(18,6) | no |  |
| `currency` | text | no | currencies.code |
| `state` | text | no |  pending, approved, paid, cancelled |

**Unique keys:** See business constraints.

**Business constraints:** amount >= 0.

**Structured constraint candidates:**

- `partner_payables_state_allowed` (check): {"expression": "state IN ('pending', 'approved', 'paid', 'cancelled')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** agreement_id, payment_id, payee_id

## `initiatives`

Coordinated educational objective

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `title` | text | no |  |
| `state` | text | no |  planned, active, completed, cancelled |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `initiatives_state_allowed` (check): {"expression": "state IN ('planned', 'active', 'completed', 'cancelled')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** owner_id

## `initiative_deployments`

Participating operational deliveries

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `initiative_id` | uuid | no | initiatives.id |
| `deployment_id` | uuid | no | deployments.id |

**Unique keys:** initiative_id, deployment_id

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** initiative_id, deployment_id

## `funding_programs`

Sponsor funding mechanism

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `sponsor_id` | uuid | no | organizations.id |
| `title` | text | no |  |
| `eligibility` | jsonb | no |  |
| `state` | text | no |  draft, active, closed, retired |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `funding_programs_state_allowed` (check): {"expression": "state IN ('draft', 'active', 'closed', 'retired')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** sponsor_id

## `funding_awards`

Award terms

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `program_id` | uuid | no | funding_programs.id |
| `recipient_id` | uuid | no | organizations.id |
| `amount` | numeric(18,6) | no |  |
| `currency` | text | no | currencies.code |
| `terms` | jsonb | no |  |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |
| `state` | text | no |  pending, active, completed, revoked |
| `application_id` | uuid | yes | funding_applications.id |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null. amount >= 0. If application linked, match recipient, opportunity program and currency; preserve direct awards without application.

**Structured constraint candidates:**

- `funding_awards_state_allowed` (check): {"expression": "state IN ('pending', 'active', 'completed', 'revoked')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** program_id, recipient_id

## `funding_allocations`

Award budget assigned to deployment

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `award_id` | uuid | no | funding_awards.id |
| `deployment_id` | uuid | no | deployments.id |
| `amount` | numeric(18,6) | no |  |

**Unique keys:** See business constraints.

**Business constraints:** amount >= 0.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** award_id, deployment_id

## `funding_claims`

Claim against allocation

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `allocation_id` | uuid | no | funding_allocations.id |
| `amount` | numeric(18,6) | no |  |
| `state` | text | no |  draft, submitted, approved, rejected, paid |
| `submitted_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** amount >= 0.

**Structured constraint candidates:**

- `funding_claims_state_allowed` (check): {"expression": "state IN ('draft', 'submitted', 'approved', 'rejected', 'paid')"}

**Verbs:** prepare, submit, approve, reject

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** allocation_id

## `funding_claim_evidence`

Evidence for funding claim

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `claim_id` | uuid | no | funding_claims.id |
| `enrollment_id` | uuid | yes | enrollments.id |
| `document_version_id` | uuid | yes | document_versions.id |
| `outcome_id` | uuid | yes | class_outcomes.id |

**Unique keys:** See business constraints.

**Business constraints:** At least one evidence reference.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** claim_id, enrollment_id, document_version_id, outcome_id

## `geographic_areas`

Named geographic unit

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `code` | text | no |  |
| `kind` | text | no |  country, state, county, city, postal_area, market, district, region, other |
| `name` | text | no |  |

**Unique keys:** kind, code

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `geographic_areas_kind_allowed` (check): {"expression": "kind IN ('country', 'state', 'county', 'city', 'postal_area', 'market', 'district', 'region', 'other')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** Evaluate query patterns.

## `geographic_relationships`

Effective geographic containment or overlap

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `source_id` | uuid | no | geographic_areas.id |
| `target_id` | uuid | no | geographic_areas.id |
| `kind` | text | no |  contains, overlaps, belongs_to |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null.

**Structured constraint candidates:**

- `geographic_relationships_kind_allowed` (check): {"expression": "kind IN ('contains', 'overlaps', 'belongs_to')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** source_id, target_id

## `site_geographic_assignments`

Effective location classification

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `site_id` | uuid | no | sites.id |
| `area_id` | uuid | no | geographic_areas.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |
| `area_version_id` | uuid | yes | geographic_area_versions.id |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null.

**Structured constraint candidates:**

- `site_geographic_assignments_version_same_area` (foreign_key): {"columns": ["area_id", "area_version_id"], "target_table": "geographic_area_versions", "target_columns": ["area_id", "id"]}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** site_id, area_id

## `metric_definitions`

Stable metric identity

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `code` | text | no |  |
| `name` | text | no |  |

**Unique keys:** code

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** Evaluate query patterns.

## `metric_versions`

Pinned metric definition and grain

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `metric_id` | uuid | no | metric_definitions.id |
| `revision` | integer | no |  |
| `grain` | text | no |  |
| `calculation` | jsonb | no |  |
| `state` | text | no |  draft, published, retired |
| `unit` | text | no |  |
| `eligible_population` | jsonb | no |  |
| `aggregation_method` | text | no |  count, distinct_count, sum, mean, rate, median, other |

**Unique keys:** metric_id, revision

**Business constraints:** revision >= 1. Trigger: after first publication, freeze definition payload and parent/version identity; allow authorized retirement only; no return to draft. Define grain, deduplication key, period, denominator and comparable instruments in calculation; freeze released semantics.

**Structured constraint candidates:**

- `metric_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}
- `metric_versions_aggregation_method_allowed` (check): {"expression": "aggregation_method IN ('count', 'distinct_count', 'sum', 'mean', 'rate', 'median', 'other')"}

**Verbs:** author, release, retire

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** metric_id

## `attribution_rules`

Effective attribution terms

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `relationship_id` | uuid | no | relationships.id |
| `revision` | integer | no |  |
| `rule` | jsonb | no |  |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** relationship_id, revision

**Business constraints:** valid_to > valid_from when both non-null. revision >= 1.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** relationship_id

## `participation_attributions`

Evidence-backed attribution of enrollment

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `enrollment_id` | uuid | no | enrollments.id |
| `rule_id` | uuid | no | attribution_rules.id |
| `relationship_id` | uuid | no | relationships.id |
| `attributed_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** enrollment_id, rule_id, relationship_id

## `metric_observations`

External or manually verified metric fact, not duplicate operational counts

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `metric_version_id` | uuid | no | metric_versions.id |
| `scope_id` | uuid | no | entity_refs.id |
| `value` | numeric(18,6) | no |  |
| `period_start` | date | no |  |
| `period_end` | date | no |  |
| `evidence_id` | uuid | yes | document_versions.id |

**Unique keys:** See business constraints.

**Business constraints:** period_end >= period_start.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** metric_version_id, scope_id, evidence_id

## `report_issuances`

Governed point-in-time aggregate snapshot

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `grant_id` | uuid | no | reporting_grants.id |
| `metric_version_id` | uuid | no | metric_versions.id |
| `period_start` | date | no |  |
| `period_end` | date | no |  |
| `snapshot` | jsonb | no |  |
| `issued_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** period_end >= period_start.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** grant_id, metric_version_id

## `currencies`

Supported ISO 4217 currency reference data

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `code` | text | no |  |
| `minor_units` | smallint | no |  |

**Unique keys:** code

**Business constraints:** code matches three uppercase ASCII letters; seed verified ISO 4217 codes; minor_units between 0 and 4 for supported settlement currencies.

**Verbs:** enable supported currency via reviewed reference seed

**History:** Stable code; reference changes reviewed.

**Security:** Read-only reference data.

**Index candidates:** Evaluate query patterns.

## `funding_opportunities`

Funder opportunity and application window

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `program_id` | uuid | no | funding_programs.id |
| `funder_id` | uuid | no | organizations.id |
| `reference` | text | no |  |
| `title` | text | no |  |
| `opens_on` | date | yes |  |
| `deadline` | date | yes |  |
| `state` | text | no |  planned, open, closed, withdrawn |
| `source_id` | uuid | yes | document_versions.id |

**Unique keys:** funder_id, reference

**Business constraints:** deadline >= opens_on when both present.

**Structured constraint candidates:**

- `funding_opportunities_state_allowed` (check): {"expression": "state IN ('planned', 'open', 'closed', 'withdrawn')"}

**Verbs:** publish, close

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** program_id, funder_id, source_id

## `funding_applications`

Requested funding for an organization or initiative

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `opportunity_id` | uuid | no | funding_opportunities.id |
| `applicant_id` | uuid | no | organizations.id |
| `initiative_id` | uuid | yes | initiatives.id |
| `amount` | numeric(18,6) | no |  |
| `currency` | text | no | currencies.code |
| `state` | text | no |  draft, submitted, approved, denied, withdrawn |
| `submitted_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** amount >= 0; currency references currencies.code; applicant authority; award links approved application.

**Structured constraint candidates:**

- `funding_applications_state_allowed` (check): {"expression": "state IN ('draft', 'submitted', 'approved', 'denied', 'withdrawn')"}

**Verbs:** submit, decide

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** opportunity_id, applicant_id, initiative_id

## `funding_budget_versions`

Approved award budget and spending limits

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `award_id` | uuid | no | funding_awards.id |
| `revision` | integer | no |  |
| `state` | text | no |  draft, approved, superseded |
| `approved_by` | uuid | yes | persons.id |

**Unique keys:** award_id, revision

**Business constraints:** revision >= 1; one approved current budget; immutable approved lines.

**Structured constraint candidates:**

- `funding_budget_versions_state_allowed` (check): {"expression": "state IN ('draft', 'approved', 'superseded')"}

**Verbs:** approve, revise

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** award_id, approved_by

## `funding_budget_lines`

Eligible category and limit in award budget

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `budget_version_id` | uuid | no | funding_budget_versions.id |
| `category` | text | no |  |
| `limit_amount` | numeric(18,6) | no |  |

**Unique keys:** budget_version_id, category

**Business constraints:** limit_amount >= 0; inherited award currency; sum within authorized award.

**Verbs:** allocate

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** budget_version_id

## `funding_claim_lines`

Claim line against approved category and evidence

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `claim_id` | uuid | no | funding_claims.id |
| `budget_line_id` | uuid | no | funding_budget_lines.id |
| `amount` | numeric(18,6) | no |  |
| `evidence_id` | uuid | yes | document_versions.id |

**Unique keys:** See business constraints.

**Business constraints:** Positive amount; same award; claim total reconciles; approved eligible spend cannot exceed budget.

**Verbs:** claim, review

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** claim_id, budget_line_id, evidence_id

## `funding_disbursements`

Received funding settlement and reconciliation

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `award_id` | uuid | no | funding_awards.id |
| `claim_id` | uuid | yes | funding_claims.id |
| `amount` | numeric(18,6) | no |  |
| `reference` | text | no |  |
| `received_at` | timestamptz | no |  |
| `state` | text | no |  pending, received, reconciled, reversed |

**Unique keys:** award_id, reference

**Business constraints:** Positive amount; same award/currency; prevent over-disbursement and double claim settlement.

**Structured constraint candidates:**

- `funding_disbursements_state_allowed` (check): {"expression": "state IN ('pending', 'received', 'reconciled', 'reversed')"}

**Verbs:** receive, reconcile, reverse

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** award_id, claim_id

## `funding_reporting_obligations`

Required funding reporting and fulfillment

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `award_id` | uuid | no | funding_awards.id |
| `title` | text | no |  |
| `due_on` | date | no |  |
| `report_id` | uuid | yes | report_issuances.id |
| `state` | text | no |  pending, submitted, accepted, overdue, waived |

**Unique keys:** See business constraints.

**Business constraints:** Report must be authorized for award and reporting period.

**Structured constraint candidates:**

- `funding_reporting_obligations_state_allowed` (check): {"expression": "state IN ('pending', 'submitted', 'accepted', 'overdue', 'waived')"}

**Verbs:** submit, accept

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** award_id, report_id

## `learner_benefits`

Funded or purchased learner entitlement balance

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `entitlement_id` | uuid | yes | entitlements.id |
| `award_id` | uuid | yes | funding_awards.id |
| `unit` | text | no |  money, session, class, credit |
| `currency` | text | yes | currencies.code |
| `authorized_quantity` | numeric(18,6) | no |  |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** Positive quantity; money requires currency; nonmoney forbids currency; linked entitlement beneficiary matches.

**Structured constraint candidates:**

- `learner_benefits_unit_allowed` (check): {"expression": "unit IN ('money', 'session', 'class', 'credit')"}

**Verbs:** grant, expire, revoke

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** person_id, entitlement_id, award_id

## `learner_benefit_entries`

Append-only reserve, consume and reverse benefit ledger

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `benefit_id` | uuid | no | learner_benefits.id |
| `enrollment_id` | uuid | yes | enrollments.id |
| `kind` | text | no |  reserve, release, consume, reverse, adjust |
| `quantity` | numeric(18,6) | no |  |
| `request_key` | uuid | no |  |
| `occurred_at` | timestamptz | no |  |
| `predecessor_id` | uuid | yes | learner_benefit_entries.id |

**Unique keys:** benefit_id, request_key

**Business constraints:** Positive quantity; serialize balance changes; reversal references eligible entry of same benefit; no overspend; same learner.

**Structured constraint candidates:**

- `learner_benefit_entries_kind_allowed` (check): {"expression": "kind IN ('reserve', 'release', 'consume', 'reverse', 'adjust')"}

**Verbs:** reserve, consume, reverse

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** benefit_id, enrollment_id, predecessor_id

## `professional_service_offerings`

Available qualified instructional or support service

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `provider_id` | uuid | no | persons.id |
| `owner_id` | uuid | no | organizations.id |
| `capability_id` | uuid | no | capabilities.id |
| `title` | text | no |  |
| `state` | text | no |  draft, available, retired |

**Unique keys:** See business constraints.

**Business constraints:** Provider qualification and capacity verified for service; independent of curriculum presenter.

**Structured constraint candidates:**

- `professional_service_offerings_state_allowed` (check): {"expression": "state IN ('draft', 'available', 'retired')"}

**Verbs:** publish, retire

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** provider_id, owner_id, capability_id

## `professional_service_engagements`

Contracted service delivery

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `service_id` | uuid | no | professional_service_offerings.id |
| `operation_id` | uuid | no | operations.id |
| `learner_id` | uuid | yes | persons.id |
| `reservation_id` | uuid | yes | resource_reservations.id |
| `requested_by` | uuid | no | persons.id |
| `state` | text | no |  requested, accepted, scheduled, delivered, cancelled |
| `evidence_id` | uuid | yes | document_versions.id |

**Unique keys:** See business constraints.

**Business constraints:** Scoped provider authorization and qualification; reservation compatible with provider; delivery evidence distinct from compensation.

**Structured constraint candidates:**

- `professional_service_engagements_state_allowed` (check): {"expression": "state IN ('requested', 'accepted', 'scheduled', 'delivered', 'cancelled')"}

**Verbs:** request, accept, deliver

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** service_id, operation_id, learner_id, reservation_id, requested_by, evidence_id

## `professional_compensation_terms`

Effective compensation terms for contracted service

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `service_id` | uuid | no | professional_service_offerings.id |
| `payer_id` | uuid | no | organizations.id |
| `rate` | numeric(18,6) | no |  |
| `currency` | text | no | currencies.code |
| `basis` | text | no |  hour, session, engagement, learner |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** Rate >= 0; no overlapping effective terms for service/payer/basis.

**Structured constraint candidates:**

- `professional_compensation_terms_basis_allowed` (check): {"expression": "basis IN ('hour', 'session', 'engagement', 'learner')"}

**Verbs:** agree, revise

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** service_id, payer_id

## `professional_service_earnings`

Authorized payable evidence for delivered work

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `engagement_id` | uuid | no | professional_service_engagements.id |
| `terms_id` | uuid | no | professional_compensation_terms.id |
| `quantity` | numeric(18,6) | no |  |
| `amount` | numeric(18,6) | no |  |
| `approved_by` | uuid | no | persons.id |
| `payable_id` | uuid | yes | partner_payables.id |

**Unique keys:** See business constraints.

**Business constraints:** Delivered engagement and applicable terms required; reconcile quantity/rate/currency and prevent duplicate payable.

**Verbs:** approve, settle

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** engagement_id, terms_id, approved_by, payable_id

## `geographic_profiles`

Historical sourced community demographic indicators

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `area_id` | uuid | no | geographic_areas.id |
| `source` | text | no |  |
| `reference_period` | text | no |  |
| `retrieved_at` | timestamptz | no |  |
| `indicators` | jsonb | no |  |
| `source_id` | uuid | yes | document_versions.id |

**Unique keys:** area_id, source, reference_period, retrieved_at

**Business constraints:** Indicator definitions and units validated; preserve source vintages.

**Verbs:** import, supersede

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** area_id, source_id

## `metric_observation_sources`

Pinned fact lineage for governed metric observations

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `observation_id` | uuid | no | metric_observations.id |
| `enrollment_id` | uuid | yes | enrollments.id |
| `session_attendance_id` | uuid | yes | session_attendance.id |
| `outcome_id` | uuid | yes | class_outcomes.id |
| `survey_response_id` | uuid | yes | survey_responses.id |
| `funding_disbursement_id` | uuid | yes | funding_disbursements.id |

**Unique keys:** See business constraints.

**Business constraints:** Exactly one source; deduplicate source per observation; restrict identifiable lineage to authorized auditors, never aggregate consumer.

**Verbs:** pin

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** observation_id, enrollment_id, session_attendance_id, outcome_id, survey_response_id, funding_disbursement_id

## `outcome_attributions`

Governed attribution of individual attendance or outcomes

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `rule_id` | uuid | no | attribution_rules.id |
| `relationship_id` | uuid | no | relationships.id |
| `attendance_id` | uuid | yes | session_attendance.id |
| `outcome_id` | uuid | yes | class_outcomes.id |
| `attributed_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Exactly one source; rule relationship match; effective date and scope validated; deduplicate per rule/source; does not grant access.

**Verbs:** attribute

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** rule_id, relationship_id, attendance_id, outcome_id

## `payment_provider_events`

Verified provider event for payment/refund reconciliation

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `provider` | text | no |  |
| `provider_account` | text | no |  |
| `external_event_id` | text | no |  |
| `payment_id` | uuid | yes | payments.id |
| `refund_id` | uuid | yes | refunds.id |
| `verified_at` | timestamptz | no |  |
| `event_kind` | text | no |  |
| `payload_digest` | text | no |  |
| `state` | text | no |  received, applied, rejected |

**Unique keys:** provider, provider_account, external_event_id

**Business constraints:** Provider verification before application; event applies once; targets may be unresolved on receipt.

**Structured constraint candidates:**

- `payment_provider_events_state_allowed` (check): {"expression": "state IN ('received', 'applied', 'rejected')"}

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** payment_id, refund_id

## `financial_receipts`

Immutable issued receipt for settled payment or refund

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `payment_id` | uuid | yes | payments.id |
| `refund_id` | uuid | yes | refunds.id |
| `issuer_id` | uuid | no | organizations.id |
| `receipt_number` | text | no |  |
| `issued_at` | timestamptz | no |  |
| `snapshot` | jsonb | no |  |

**Unique keys:** issuer_id, receipt_number

**Business constraints:** Exactly one settled transaction; snapshot pins currency and amount.

**Structured constraint candidates:**

- `financial_receipts_one_transaction` (check): {"expression": "num_nonnulls(payment_id, refund_id) = 1"}

**Verbs:** See business transactions and verification plan

**History:** Immutable issued artifact

**Security:** Scoped authority; deny by default

**Index candidates:** payment_id, refund_id, issuer_id

## `commercial_contracts`

Accepted economic/service agreement distinct from affiliation

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `code` | text | no |  |
| `evidence_id` | uuid | no | document_versions.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |
| `state` | text | no |  draft, active, ended, terminated |

**Unique keys:** owner_id, code

**Business constraints:** Terms pinned to executed evidence; financial obligations require explicit party and authority.

**Structured constraint candidates:**

- `commercial_contracts_state_allowed` (check): {"expression": "state IN ('draft', 'active', 'ended', 'terminated')"}

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** owner_id, evidence_id

## `commercial_contract_parties`

Contract participant and economic role

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `contract_id` | uuid | no | commercial_contracts.id |
| `organization_id` | uuid | no | organizations.id |
| `role` | text | no |  |

**Unique keys:** contract_id, organization_id, role; contract_id, id

**Business constraints:** Contract participation confers no learner-data access.

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** contract_id, organization_id

## `contractual_milestones`

Contract delivery or payment milestone

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `contract_id` | uuid | no | commercial_contracts.id |
| `deployment_id` | uuid | yes | deployments.id |
| `responsible_party_id` | uuid | no | commercial_contract_parties.id |
| `code` | text | no |  |
| `amount` | numeric(18,6) | yes |  |
| `currency` | text | yes | currencies.code |
| `evidence_id` | uuid | yes | document_versions.id |
| `state` | text | no |  planned, submitted, accepted, rejected |

**Unique keys:** contract_id, code

**Business constraints:** Responsible party must belong to contract; accepted milestone requires evidence; payment not inferred from acceptance.

**Structured constraint candidates:**

- `contractual_milestones_party_same_contract` (foreign_key): {"columns": ["contract_id", "responsible_party_id"], "target_table": "commercial_contract_parties", "target_columns": ["contract_id", "id"]}
- `contractual_milestones_money_pair` (check): {"expression": "(amount IS NULL) = (currency IS NULL)"}
- `contractual_milestones_state_allowed` (check): {"expression": "state IN ('planned', 'submitted', 'accepted', 'rejected')"}

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** contract_id, deployment_id, responsible_party_id, currency, evidence_id

## `geographic_area_versions`

Historical boundary and source vintage for a stable area

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `area_id` | uuid | no | geographic_areas.id |
| `source` | text | no |  |
| `vintage` | text | no |  |
| `name` | text | no |  |
| `boundary_asset_id` | uuid | yes | assets.id |
| `valid_from` | date | no |  |
| `valid_to` | date | yes |  |

**Unique keys:** area_id, source, vintage; area_id, id

**Business constraints:** Boundary vintage and source are explicit; reporting pins geography as of observation period.

**Structured constraint candidates:**

- `geographic_area_versions_date_order` (check): {"expression": "valid_to IS NULL OR valid_to > valid_from"}

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** area_id, boundary_asset_id

