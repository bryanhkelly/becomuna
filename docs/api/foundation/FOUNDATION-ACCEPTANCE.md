# Foundation acceptance

Recommendation: the foundation is ready for continued development. It is not accepted for production. Identity verification is `test-issuer`, not a live provider.

## Evidence recorded in this workspace

- `npm run check` passed: lint, format, typecheck, architecture imports, registry structure, schema compile, build, unit tests, and SDK smoke. Smoke expects readiness 503 when the database and issuer are unset.
- Disposable schema verification passed on `becomuna_test_core`: 400 tables, 3,004 columns, 47 triggers, 38 forced-RLS tables. The runner reports `production_ready=false`.
- All 16 scenario files passed, plus the four concurrency races: conference capacity, funding cap, held class seat, and benefit cap.
- Fresh installation and upgrade from the historical `0001-v047` artifact produce the same `becomuna_auth` catalog as compiled `schema.sql`. A second run skips both versions. A tampered `0002` checksum is rejected before SQL.
- `0002-api-foundation` records schema `0a500e5bd29aa9a4a74ecb575627d9852176e06daec7310de48d6057c97cd059`, the digest of `api_foundation.sql`.
- `apps/api/tests/integration/reference-workflows.test.ts` names and passes REF-01 through REF-06 through the generated SDK and an independent SQL session. The direct application-role insert was rejected. A read-only transaction rejected a session write. Partial pagination reports `complete: false`.
- On December 3, 2026 at 7:36 AM Pacific Time, Neon branch `br-wispy-silence-bewrqjpq` kept the historical `0001-v047` row, applied only `0002`, and passed all 16 scenario files plus four concurrency races on `becomuna_test_core`. Primary `becomuna_v1` (`br-quiet-surf-bedh51zp`) then received the same `0002` apply. Baseline DDL was not replayed.

## External blockers

- Live identity-provider approval and credentials are absent. AUTH-01 is verified only as `test-issuer` through the same `jwtVerify` path.
- HTTP reference workflows were not repeated on Neon. The runtime login is shared by the project, and the harness must not change its password.

## Not started

Broad business APIs and application screens remain out of scope. Deferred components have no routes.
