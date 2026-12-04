# WS-08 handoff

## Phase 03 status (2026-12-04)

Integrated on `main` as `0010-commerce` (SHA-256 `6d8e3d1840a5a6e07276d829bdd5621fa455691cb8a7cf2dc6d4b899990ba470`) plus funding, marketplace, subscription and content-license commands in `0016-phase02-closure` (and the claim consent fix `0017-claim-consent-bind`). The `0010-commerce` id is the actual allocation; `0016` and `0017` are the Phase 02 closure migrations that carry the funding and marketplace evidence.

- Evidence: `commerce-lifecycle.test.ts` (API-E2E-10) and `phase02-closure.test.ts` (funding, marketplace, subscription, license, completion) passed in exact-head [verify 47300476087](https://github.com/bryanhkelly/becomuna/actions/runs/47300476087) at `909cc11`.
- Dependencies: WS-02 enrollment consent now binds through `0016`/`0017`; WS-03 and WS-06 are integrated (`0014`, `0015`) but this internal marketplace path does not consume sessions or launch tasks.
- Not asserted through HTTP: `listMyEntitlements`, `getMyBenefitBalance`, `reserveOrReleaseLearnerBenefit`. Invoice void/reissue, subscription renewal, license expiry and live provider payout/webhook acceptance remain unimplemented or external.
- Primary `becomuna_v1` is through `0009`; `0010`–`0017` are verified on disposable PostgreSQL and isolated Neon `br-odd-paper-bezg6tnb` only, and primary apply is owner-deferred.

## Integrated domain slice

`0010-commerce` adds purchase beneficiary lineage, explicit `write_finance`,
individual/guardian/institutional purchase commands, invoice issuance, settled
payment allocation, paid/free fulfillment, refund reversal, and self-service
benefit reservation/release. `0016-phase02-closure` adds funding
opportunity/application/award/claim/disbursement, professional service
request/match/complete, subscription issue/cancel, and content-license issue.
The generated OpenAPI and SDK expose these operations plus typed invoice,
entitlement and benefit projections.

## Verified consumers

- WS-02: entitlement represents access only and must not be treated as
  enrollment or eligibility evidence. Enrollment consent is owned by programs.
- WS-03: no marketplace scheduling duplicate is introduced.
- WS-06: no task/evidence duplicate is introduced; completion policy/outcome is
  recorded through commerce/programs completion commands.

## Blockers

| ID            | Dependency                | Attempted                                    | Affected scope                     | Work continued               | Remaining                                  | Owner          |
| ------------- | ------------------------- | -------------------------------------------- | ---------------------------------- | ---------------------------- | ------------------------------------------ | -------------- |
| ws08-block-01 | WS-00 primary advancement | 0010–0017 isolated Neon + local verification | primary `becomuna_v1` apply        | disposable and isolated Neon | explicit owner authorization for primary   | owner/WS-00    |
| ws08-block-04 | Approved provider sandbox | synthetic persisted evidence only            | external webhook/payout acceptance | internal replay-safe ledger  | signature contract and sandbox credentials | external owner |

Former subscription/license and marketplace seam blockers are closed for
internal durable processing; live money movement remains external.

## Environments

- Local disposable PostgreSQL and CI PostgreSQL 18 remain the release gate.
- Isolated Neon branch `br-odd-paper-bezg6tnb` holds `0010`–`0017` ledger rows (`0017` binds claim consent via `bound_consent_id`).
- HTTP/SDK verification used the production Fastify, transaction, session and
  role boundaries with independent SQL readback (`API-E2E-10`, `phase02-closure`).
- No real charge, refund, payout, recipient contact or production mutation was
  performed.
