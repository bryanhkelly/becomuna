# Setup readiness

Status is evidence-based. A provisional candidate is not an accepted foundation.

| Gate                                  | Status                           | Evidence / blocker                                                                                                                                                          |
| ------------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S0 — repository and engineering       | locally complete; remote pending | Empty `main` initialized with exact workspace, lockfile, build, tests, and provenance docs. Push and remote CI are required for final evidence.                             |
| S1 — database acceptance and transfer | blocked                          | Exact V0.4.7 source imported and compiler check passed. Live PostgreSQL catalog, missing scenario replay, non-owner isolation, Neon access, and source handoff remain open. |
| S2 — Brentwood integration            | provisional candidate            | Exact green candidate retained, hashed, installable, and build-smoked. Owner visual signoff, reporting acceptance, browser app reflow, and whole-system lock remain open.   |
| S3 — API engineering baseline         | locally complete                 | Real health host, typed configuration, validation/error handling, correlation IDs, generated OpenAPI, generated SDK, host/SDK smoke, and ADRs exist. Remote CI is pending.  |
| S4 — setup handoff                    | blocked                          | S1 and S2 acceptance plus exact remote-main evidence and owner review are required.                                                                                         |

## Owner decisions required

1. Provide an approved isolated Neon project/branch/database and separate migration/runtime roles for V0.4.7 acceptance.
2. Resolve or explicitly accept the database's open scenario, authorization, and commercial-model gaps.
3. Approve the visual and intelligence/design workstreams required for a whole-system Brentwood lock.
4. Review the proposed Fastify, code-first OpenAPI, and authorization-boundary ADRs.
5. Confirm the production hosting/deployment target before deployment automation is added.

## Stop boundary

No product API or business screen work is authorized by this setup candidate. The next directive may proceed only after database and design acceptance, an explicit API implementation authorization, and review of these setup decisions.
