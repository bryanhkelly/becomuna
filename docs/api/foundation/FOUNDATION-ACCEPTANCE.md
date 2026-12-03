# Foundation acceptance

Recommendation: the foundation is ready for continued development. It is not accepted for production. Identity verification is `test-issuer`, not a live provider.

## Evidence recorded in this workspace

- `npm run check` passed: lint, format, typecheck, architecture imports, registry structure, schema compile, build, unit tests, and SDK smoke. Smoke expects readiness 503 when the database and issuer are unset.
- Disposable schema verification passed on `becomuna_test_core`: 400 tables, 3,004 columns, 47 triggers, 38 forced-RLS tables. The runner reports `production_ready=false`.
- All 16 scenario files passed, plus the four concurrency races: conference capacity, funding cap, held class seat, and benefit cap.
- Fresh installation and upgrade from the historical `0001-v047` artifact produce the same `becomuna_auth` catalog as compiled `schema.sql`. A second run skips `0001`, `0002`, and `0003`. A tampered `0002` checksum is rejected before SQL. A failing forward change rolls back its ledger row and function.
- `0001-v047` and `0002-api-foundation` stay frozen. `0002` records schema `0a500e5bd29aa9a4a74ecb575627d9852176e06daec7310de48d6057c97cd059`. `0003-request-context` records schema `02a991b816f64ad32a4b61d3846b56da7ab68149dc68c73ba56e85e9c62d3d12`. The runner pins each artifact checksum and does not require the current logical model to equal a historical model checksum.
- `apps/api/tests/integration/reference-workflows.test.ts` names and passes REF-01 through REF-06 through the generated SDK and an independent SQL session. The direct application-role insert was rejected. A read-only transaction rejected a session write. Partial pagination reports `complete: false`.
- On December 3, 2026 at 7:36 AM Pacific Time, Neon branch `br-wispy-silence-bewrqjpq` kept the historical `0001-v047` row, applied only `0002`, and passed all 16 scenario files plus four concurrency races on `becomuna_test_core`. Primary `becomuna_v1` (`br-quiet-surf-bedh51zp`) then received the same `0002` apply. Baseline DDL was not replayed.
- On December 3, 2026 at 8:21 AM Pacific Time, branch `api-foundation-ref-http` (`br-tiny-sky-be0ebgpr`) was created from `br-quiet-surf-bedh51zp`. Its `becomuna_v1` skipped `0001` and `0002` and applied only `0003-request-context`, recording schema `02a991b816f6`. REF-01 through REF-06 passed through the generated SDK against disposable `becomuna_test_api` on that branch, including the repeated run at 8:30 AM Pacific Time after the selection, forged-scope, and revoked-grant checks. The harness used the existing `becomuna_api_runtime` login and granted connect on that disposable database only. It did not create, alter, or reset the login. The runtime role remained `rolsuper=false`, `rolbypassrls=false`, and `rolcanlogin=true`. Primary `becomuna_v1` then received the same `0003` apply. Its ledger is `0001` schema `3b222904f400`, `0002` schema `0a500e5bd29a`, and `0003` schema `02a991b816f6`.

## External blockers

- Live identity-provider approval and credentials are absent. AUTH-01 is verified only as `test-issuer` through the same `jwtVerify` path.

## WS-01 local evidence

`0004-identity-organizations` records schema `0763d8497f9c1c70cabb5b621d63879491fcb77fd48fe56e57f68287d4913653`. It follows frozen `0003-request-context` and is deployed and immutable. Disposable migration equivalence and WS01-01 through WS01-06 passed on local PostgreSQL 16.15. The same forward file was applied to isolated Neon branch `ws01-scope-correction` (`br-old-sunset-be63w4ig`, PostgreSQL 18) on top of historical `0001` through `0003`, and the HTTP journeys passed there with the existing runtime role. The same file was then applied to primary `becomuna_v1`.

`0005-identity-binding` records schema `418b6c3efdc3036f94ad715c13f3adf8c0ce6e4a58d4a241f7a1d292a86445d1`. It replaces pending-account identity provisioning and stops role acceptance from marking an email verified. It does not change `0001` through `0004`. On December 3, 2026 at 10:20 AM Pacific Time, isolated Neon branch `ws01-identity-binding-exact` (`br-dawn-frost-bevle55d`, PostgreSQL 18) kept the historical `0001` through `0004` rows and applied only the corrected `0005`. WS01-01 through WS01-07 passed through the generated SDK on Neon PostgreSQL 18, including an exact spaced subject, unverified matching emails, a second identity on an already-activated pending invitation, and a missing person concealed as 404. On December 3, 2026 at 10:24 AM Pacific Time, the same runner applied that file to primary `becomuna_v1`. The primary ledger is `0001` schema `3b222904f400`, `0002` schema `0a500e5bd29a`, `0003` schema `02a991b816f6`, `0004` schema `0763d8497f9c`, and `0005` schema `418b6c3efdc3`.

WS-01 is accepted for continued development at main `559c0917da6f4d11f5f1c7c973b44dbadf4c13bd`. The `verify` check passed in [run 47173231171](https://github.com/bryanhkelly/becomuna/actions/runs/47173231171). It is not accepted for production. Verified invitation fulfillment and live identity-provider integration remain outstanding.

## Not started

Application screens remain out of scope. Unactivated demand-driven components have no routes; existing WS-01 tagging, affiliations, and channel choices are activated in the component registry. Favorites, geography, and provider account recovery remain outside this acceptance. Person-operation profiles are part of the accepted WS-01 contract.
