# Personal product activity ingestion candidate

## Meaningful changes

WS-SESSION-ACTIVITY-MANAGEMENT. Extends PR #203 with owning module contracts, bound repository calls, session-scoped transactional batch ingestion, current-session readback, candidate Fastify registration and focused negative tests. The initial explicit allowlist is four personal pages and two pagination actions; no sensitive support routes or arbitrary URL/form/identity data. A batch is limited to 25 observations and 16 KiB transport payload. It carries expected session and grant identifiers only as stale-context guards; identity is server resolved. Initial service excludes institutional and delegated workspaces until scoped attribution is implemented.

The route policy inventory now classifies all 97 unique patterns in the current canonical router, including restricted, public, system and redirect surfaces. The workspace route path type and route inventory test require future routes to be classified. Only the four personal pages are currently eligible for collection. A dedicated integration test rehearses actual Fastify candidate ingestion and readback on a uniquely named disposable loopback PostgreSQL database with a restricted runtime role, checking replay, isolation, stale contexts and revocation.

## Remaining work

Not registered in createApp, not in generated OpenAPI/SDK, not deployed. Database candidate remains unallocated; actual PostgreSQL, Fastify, typecheck and integration verification are outstanding. Activation also requires per-session rate limiting, retention/privacy policy, no-store handling on all errors, canonical schema integration, approved event registry coverage, context-rotation tests and browser readback. The user-facing My Activity page is not yet wired. No primary migration or CI bypass. Reconcile with WS-00 and current main before integration.

## Verification

CI reported TS4111 index-signature access errors and missing log headings. Both are corrected in the subsequent candidate revision; rerun required. Database and runtime tests remain unexecuted. The new integration test is registered by the existing API integration test glob and must pass before activation.

## References

- [PR #203](https://github.com/bryanhkelly/becomuna/pull/203)
