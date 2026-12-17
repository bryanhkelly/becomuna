# Native media join API candidate

## Meaningful changes

Connect the pending native-room command to the existing authenticated and workspace-scoped resource foundation. The application passes only the occurrence and idempotency key, resolves the command's exact owner and provider account, independently checks the canonical opaque room and identity, and returns an ephemeral restricted credential. Account mismatch or absence aborts the transaction; no token is stored or logged. Adds an optional hosted account resolver requiring an explicit owner and provider connection ID alongside the existing LiveKit secret configuration; no cross-account fallback. Route factory remains unregistered, with no generated SDK or OpenAPI changes. Age-policy work deferred by the owner.

## Verification

The preceding rollback-only SQL candidate passed both canonical CI jobs at 4c1b3257 (run 49943345179). Local SDK build, API TypeScript check, focused lint, docs, architecture and schema checks passed. All 14 focused native media, credential and webhook tests passed using the actual signed JWT implementation. Isolated PostgreSQL 18.7 successfully applied the canonical compiled schema and ran the existing resource grant/meeting scenario including native join and receipt rollback assertions. Verify this combined proposed integration revision in canonical CI; no active route, HTTP/SDK acceptance, provider acceptance or production application is claimed.

## Remaining work

WS-00 migration/model allocation, provider account provisioning and removal lifecycle, durable webhook receipt and correlation, canonical route registration and generated SDK, approved Brentwood patterns and LiveKit client, two-client media acceptance. The owner confirmed no LiveKit Cloud project is configured yet. No primary migration or age-policy change in this slice.

## References

Reconciled against main `fd162d3285488c6d5f5fd918fc1b8a076c0671ac`. [Workstream issue](https://github.com/bryanhkelly/becomuna/issues/212), [native media candidate](https://github.com/bryanhkelly/becomuna/pull/215).
