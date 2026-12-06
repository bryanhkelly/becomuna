# Setup readiness

**Historical setup checkpoint (December 2–3, 2026).** The statuses and counts below describe original setup acceptance, not current product readiness. The stop boundary belongs to SETUP-001 and does not prohibit separately authorized product work. See the [consolidation checkpoint](../engineering/CONSOLIDATION-CHECKPOINT.md) and the actual target ledger for later evidence.

Status is evidence-based. A provisional candidate is not an accepted foundation.

| Gate                                  | Status                | Evidence / blocker                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S0 — repository and engineering       | complete              | Fresh `npm ci`, lint, format, typecheck, deterministic generation, builds, OpenAPI/SDK drift, tests, smoke and Brentwood integrity pass. Reconciled root CI [47118632068](https://github.com/bryanhkelly/becomuna/actions/runs/47118632068) is green.                                                                                                                                                                                                   |
| S1 — database acceptance and transfer | foundation complete   | Root CI verifies fresh PostgreSQL 18.7 with 400 tables, 3,004 columns, 70 partial uniques, 47 triggers, 38 forced-RLS tables, all 16 scenarios, four concurrency checks, migration history and seed. The exact source bytes are also deployed to Neon `becomuna_v1`; catalog, ledger, runtime role and seed are verified, while 10 scenarios and four races have been replayed on an isolated live branch. Full live replay and acceptance remain open. |
| S2 — Brentwood integration            | provisional candidate | Exact green candidate retained, hashed, installable, and build-smoked. Owner visual signoff, reporting acceptance, browser app reflow, and whole-system lock remain open.                                                                                                                                                                                                                                                                               |
| S3 — API engineering baseline         | complete              | Real health host, typed configuration, validation/error handling, correlation IDs, generated OpenAPI, generated SDK, package build, and host/SDK smoke pass locally and in remote CI.                                                                                                                                                                                                                                                                   |
| S4 — setup handoff                    | blocked               | CI and isolated Neon verification establish the foundation only. Complete live authorization replay, API secret binding, Brentwood owner signoff and owner review remain required.                                                                                                                                                                                                                                                                      |

## Owner decisions required

1. Configure the API secret for the provisioned `becomuna_api_runtime` login on `becomuna_v1`; keep verification on a separate branch. See [live database provenance](../../packages/database/PROVENANCE.md).
2. Resolve or explicitly accept the database's open scenario, authorization, and commercial-model gaps.
3. Approve the visual and intelligence/design workstreams required for a whole-system Brentwood lock.
4. Review the proposed Fastify, code-first OpenAPI, and authorization-boundary ADRs.
5. Confirm the production hosting/deployment target before deployment automation is added.

## Stop boundary

No product API or business screen work is authorized by this setup candidate. The next directive may proceed only after database and design acceptance, an explicit API implementation authorization, and review of these setup decisions.
