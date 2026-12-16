# Personal product activity ingestion candidate

## Meaningful changes

WS-SESSION-ACTIVITY-MANAGEMENT. Extends PR #203 with owning module contracts, bound repository calls, session-scoped transactional batch ingestion, current-session readback, candidate Fastify registration and focused negative tests. The initial explicit allowlist is four personal pages and two pagination actions; no sensitive support routes or arbitrary URL/form/identity data. A batch is limited to 25 observations and 16 KiB transport payload. It carries expected session and grant identifiers only as stale-context guards; identity is server resolved. Initial service excludes institutional and delegated workspaces until scoped attribution is implemented.

## Remaining work

Not registered in createApp, not in generated OpenAPI/SDK, not deployed. Database candidate remains unallocated; actual PostgreSQL, Fastify, typecheck and integration verification are outstanding. Activation also requires per-session rate limiting, retention/privacy policy, no-store handling on all errors, canonical schema integration, approved event registry coverage, context-rotation tests and browser readback. The user-facing My Activity page is not yet wired. No primary migration or CI bypass. Reconcile with WS-00 and current main before integration.

## Verification

CI reported TS4111 index-signature access errors and missing log headings. Both are corrected in the subsequent candidate revision; rerun required. Database and runtime tests remain unexecuted.

## References

- [PR #203](https://github.com/bryanhkelly/becomuna/pull/203)
