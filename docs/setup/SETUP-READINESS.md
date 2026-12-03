# Setup readiness

Status is evidence-based. A provisional candidate is not an accepted foundation.

| Gate                                  | Status                | Evidence / blocker                                                                                                                                                                                                                                              |
| ------------------------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S0 — repository and engineering       | verification pending  | The exact workspace passes fresh `npm ci`, lint, format, typecheck, deterministic generation, builds, OpenAPI/SDK drift, tests and SDK smoke locally. The consolidated `main` CI result is pending.                                                             |
| S1 — database acceptance and transfer | verification pending  | Canonical baseline deployed in Neon `becomuna_v1`; catalog, migration ledger, seed and runtime login verified. Eight live SQL scenario files passed on an isolated branch. Full replay and reconciliation CI remain open. |
| S2 — Brentwood integration            | provisional candidate | Exact green candidate retained, hashed, installable, and build-smoked. Owner visual signoff, reporting acceptance, browser app reflow, and whole-system lock remain open.                                                                                       |
| S3 — API engineering baseline         | complete              | Real health host, typed configuration, validation/error handling, correlation IDs, generated OpenAPI, generated SDK, package build, and host/SDK smoke pass locally and in remote CI.                                                                           |
| S4 — setup handoff                    | blocked               | S1 and S2 acceptance plus exact remote-main evidence and owner review are required.                                                                                                                                                                             |

## Owner decisions required

1. Configure the API secret for the provisioned `becomuna_api_runtime` login on `becomuna_v1`; keep verification on a separate branch. See [live database provenance](../../packages/database/PROVENANCE.md).
2. Resolve or explicitly accept the database's open scenario, authorization, and commercial-model gaps.
3. Approve the visual and intelligence/design workstreams required for a whole-system Brentwood lock.
4. Review the proposed Fastify, code-first OpenAPI, and authorization-boundary ADRs.
5. Confirm the production hosting/deployment target before deployment automation is added.

## Stop boundary

No product API or business screen work is authorized by this setup candidate. The next directive may proceed only after database and design acceptance, an explicit API implementation authorization, and review of these setup decisions.
