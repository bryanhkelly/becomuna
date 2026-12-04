# WS-05 handoff

## Phase 03 status (2026-12-04)

Integrated on main through migration `0013-ws05-conference-lifecycle` (not the historical `0010` proposal). Conference idempotency, series lifecycle, and restricted outcomes are present. Issue #8 disposition: resolved for internal scope; primary apply deferred. Exact-head CI green: [verify 47300476087](https://github.com/bryanhkelly/becomuna/actions/runs/47300476087).

Branch: `ws05-receipt-integration`
Pull request: #14
Directive: v1.2
Implementation source: `1d56fe1`

## Delivered

- Preserved the existing conference mutation-receipt correction and fixed
  uppercase UUID normalization.
- Bound conference idempotency to authenticated actor + key, persisted the
  complete replacement lineage, replayed completed replacements before old
  booking-state checks, and preserved the original booking on failed
  replacement.
- Added teacher series/slot/publication, preparation, held/no-show completion,
  restricted notes, canonical support follow-up, and automatic WS-07 outbox
  notification intents with cancellation invalidation.
- Added formal academic year/term, institutional student, placement, daily
  attendance/corrections, exact released-grade adoption, separate credit,
  immutable transcript issuance/reissue and graduation decisions.
- Added purpose-scoped custody, safeguarding, health, support and pickup
  commands. Active custody holds force a denied pickup decision.
- Added composed teacher/learner/guardian/registrar/facilitator and scoped
  administrator/operator workspace data plus recipient/effective-date/position
  ordered dashboard highlights.
- Generated OpenAPI and the TypeScript SDK from the registered route source.

## Executed evidence

Disposable local PostgreSQL 18 (isolated port; `becomuna_test_*` databases):

- `REF-05`: passed.
- `API-E2E-06`: passed through generated SDK; independently read booking,
  note, support-action, domain-event and notification-intent state.
- `API-E2E-07 / WS05-01`: passed through generated SDK; two official-grade and
  transcript revisions, one credit award, attendance correction and graduation
  eligibility/decision persisted.
- `WS05-03`: passed; unrelated teacher received no restricted rows and active
  custody hold denied pickup.
- `API-E2E-15 / WS05-04`: passed for five personas; future/foreign dashboard
  items were excluded and retained items were position ordered.
- `npm run build -w @becomuna/api`, API/SDK typecheck, schema compilation,
  OpenAPI generation and conference unit receipt tests passed.
- Full `npm run check` and `npm run foundation:accept` passed.
- Complete API integration suite passed on the merged, formatted source.
- All 16 SQL scenarios and four concurrency races passed.
- Fresh migration, historical upgrade, and compiled catalogs matched.

The combined-main CI run and any coordinator integration commit remain to be
recorded after PR integration. This handoff does not claim production, live
Neon, or external provider acceptance.

## Migration and grants

Proposed immutable forward migration
`0013-ws05-conference-lifecycle` adds replacement lineage and the restricted
WS-05 functions/triggers. It requires the frozen 0009 ledger row, revokes
`PUBLIC`, grants only `becomuna_app`, and is included by the deterministic
schema compiler and manifest. Do not advance primary until the integration
coordinator verifies the exact artifact checksum and isolated upgrade/fresh
equivalence.

## Consumers and source facts

See [consumer contract](consumer-contract.md),
[capability matrix](capability-matrix.csv),
[scenario register](scenario-register.md), and
[legacy disposition](legacy-disposition.md).

## Remaining external blockers

- `WS05-B01`: live Neon/primary migration and exact-combined-main CI require
  the WS-00 coordinator. Attempted: isolated PG18 and manifest/ledger
  verification. Continued: all domain journeys. Owner: WS-00.
- `WS05-B02`: approved live identity and external notification delivery are
  unavailable. Attempted: production verifier with test issuer and durable
  intent readback. Continued: all API/business behavior. Owner: WS-01/WS-07.
- `WS05-B03`: jurisdiction-specific graduation, custody, clinical and
  safeguarding policy content must be configured by the institution. The API
  enforces purpose, evidence and revision but does not invent policy. Owner:
  deployment/operator policy.
