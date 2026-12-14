# API reconciliation: generalized site readback and lifecycle

## Revision and scope

Implementation revision: `ee43d46e7ff641b5b08d712f930297cd320ee8cb`.

Merged branch base: `2b95c29383b38bd59299d07b5be095e001c2b558`; reviewed main: `9f6c4668cb42675a1a21b1ba151da0729f8c72b9`; reviewed Brentwood: `842bff8da5d6fd2914d82e181d58b4336aaae95e`.

## Meaningful changes

WS-API-RECONCILIATION adds `getSite` and `transitionSite` to the existing Organization module, canonical restricted SQL functions, generated OpenAPI/SDK artifacts and WS01-08. The slice covers arbitrary organization/operation/site creation, two independent sites, fresh-session direct readback, close/reopen, exact replay, changed-command conflict, stale revision, invalid transitions, same-organization wrong-site and cross-tenant denial, active-staff closure denial and independent SQL readback. It reuses sites, operation_sites, role_assignments, deployment_sites, institution_lifecycle_events, domain_events and audit_events. No table, competing domain model, SDK, simulation adapter, reference workflow or production UI was added.

The proposed migration remains `0069-site-operational-lifecycle`; its forward artifact SHA-256 is `526f1472a82ad0333efd4783c061771382d86a952c308effcd4517baa1b5dcfa`. Canonical model SHA-256 remains `3440962b8bcae491e481db1bd9bec6f99af54694a6342780427e40c4141bdbf5`.

## Verification

At implementation revision `ee43d46e7ff641b5b08d712f930297cd320ee8cb`:

- `python packages/database/schema/compile_schema.py --check` passed: generated schema matches the canonical model.
- `npm run contracts:check` passed: OpenAPI is current.
- `npm run sdk:check` and the SDK build passed: generated types are current.
- `npm run typecheck` passed for API, SDK and web.
- `npm run lint` passed with zero warnings.
- Targeted Prettier checks passed for every changed source, JSON and Markdown file; generated/database artifacts remain governed by their canonical generators and ignore rules.
- `npm run architecture:check` and `npm run foundation:check` passed. Only the existing documented web debt entries were reported.
- `npm run docs:check` passed: 209 Markdown files, zero errors and zero warnings. `npm run docs:test` passed all 9 tests.
- `npm run brentwood:check`, `npm run brentwood:test` and `npm run brentwood:audit` passed with zero violations.
- `VITE_API_BASE_URL=http://localhost:3000 npm run build` passed, including API build, current OpenAPI/SDK checks, SDK build, Brentwood check and the production web build. The URL is build configuration only; no deployed API was contacted.
- Web unit tests passed 115/115 and SDK unit tests passed 30/30. API unit tests passed 193/194; the sole failure is the pre-existing `FFmpeg produces a bounded digest-pinned image derivative` test because neither `ffmpeg` nor an equivalent executable is installed. This is not a site lifecycle test and was not bypassed.
- `git diff --check` passed before the implementation commit.
- Canonical workflow run `49186160209` on proposed revision `9f43472e57d3e4f542ec8523b1ae64155a64cf1c`: `browser-regression` passed. That job applied canonical migrations, including `0069-site-operational-lifecycle`, loaded the synthetic ecosystem on PostgreSQL 18 and completed browser regression. This is real fresh-migration application evidence, not WS01-08 API journey evidence. `verify` failed after 1 minute 9 seconds; the detailed hosted job log was not accessible to this agent. The local migration-sequence failure is recorded separately below. Netlify preview checks and the Cloudflare worker build also failed and are not canonical acceptance substitutes.

## Remaining work

- WS01-08 has not executed. No API integration test, database scenario, migration-equivalence run, restricted-role runtime journey or smoke test is claimed for this revision. Fresh migration application and browser regression passed in run `49186160209` as described above, but that job does not execute WS01-08. The test and capability registers remain `pending verification`.
- `npm run docs:inventory` and `npm run status:repo` both fail with `Invalid migration sequence: 0069-site-operational-lifecycle`. PR #132 (`839811f9c295568781a78f7e5feb063e22877610`) remains open and owns `0068-launch-foundation`. This slice preserves that allocation; it does not steal `0068`, add a placeholder, weaken the checker or merge the other owner's branch. WS-00/coordinator sequencing is required before same-head canonical CI can be accepted.
- Full `npm run format` reports 701 pre-existing checkout files. The machine has `core.autocrlf=true`; for example, unchanged `AGENTS.md` contains 40 CRLF line endings while Prettier emits LF. The checked-in baseline exhibits the same mismatch. No repository-wide line-ending rewrite or formatting-rule change was made; all changed files pass targeted checks.
- Local Node is `24.21.0` and npm is `11.12.1`, while the repository requests Node `24.22.1` and npm `11.19.1`. Dependencies installed with `npm ci`; no package pin was changed.
- No local `psql`, Docker, Podman or disposable database connection is available. Read-only Neon inspection found PostgreSQL 18 and an existing disposable schema with the required function dependencies, but no inspected database at the required `0067` migration baseline. With owner approval, creation of isolated branch `ws-api-site-lifecycle-20261213` from non-primary acceptance branch `br-odd-paper-bezg6tnb` was attempted; Neon rejected it with `branches limit exceeded` (request `adc77f59-8068-4753-a7c4-cdd224f55445`). No Neon branch or SQL write occurred. No other owner's branch was deleted or reset. Primary `becomuna_v1` was not migrated or mutated.
- Both canonical jobs must pass on the final proposed head. Run `49186160209` had passing `browser-regression` and failing `verify`; independent review, coordinator integration and explicit merge authorization remain required. No merge to main, production deployment, performance work, primary migration or package-pin change is included.
- Evidence-derived operational reporting remains a separate gap. Existing executive reporting reads captured/reviewed metric observations; this slice does not claim automatic operational totals or define new metric denominators.

## References

- [API reconciliation assignment](../../../development/intake/api-reconciliation/README.md) and [execution brief](../../../development/intake/api-reconciliation/EXECUTION-BRIEF.md); the superseded institutional crosswalk was removed during `0068`/`0069` integration.
- [WS-01 scenario register](../../../api/workstreams/ws-01/scenario-register.md) and [capability matrix](../../../api/workstreams/ws-01/capability-matrix.csv).
- [Implementation commit](https://github.com/bryanhkelly/becomuna/commit/ee43d46e7ff641b5b08d712f930297cd320ee8cb), [PR #122](https://github.com/bryanhkelly/becomuna/pull/122) and migration dependency [PR #132](https://github.com/bryanhkelly/becomuna/pull/132).
