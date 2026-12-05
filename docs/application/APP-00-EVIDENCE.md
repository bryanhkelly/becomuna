# APP-00 application evidence

Recorded from Becomuna baseline `b1add1403be972caace17e63d1f6ab1d7ca6df9f` on December 4, 2026. The native authentication foundation and final handoff corrections are integrated on local `main` as `ff47131` and `7cebb1f`.

## Package and code verification

Executed from the repository root:

```text
npx tsx --test apps/api/tests/native-access.test.ts
npm test -w @becomuna/web
npm run typecheck -w @becomuna/api
npm run typecheck -w @becomuna/web
npm run contracts:check
npm run sdk:check
npm run db:verify
```

Result:

- Native access tests passed: salted scrypt behavior, identity canonicalization/privacy, and native session creation without an OIDC verifier with common workspace projection.
- 10 web tests passed, including APP-00's provider-boundary tests for all downstream pages.
- API and web TypeScript completed without diagnostics after SDK regeneration.
- OpenAPI and generated SDK checks passed with the unified `createAuthSession` and `acceptAccessInvitation` contracts.
- Schema compilation matched logical-model digest `294681967b25`.
- Focused API, web, script, and documentation lint/format checks passed.

The lockfile contains the exact Brentwood file package, exact `@becomuna/sdk` workspace version `0.0.0`, and exact React Router `7.13.1` version. The retained Brentwood SHA-256 remains `956e96d12b93b46fedf62b41c033ec49e168814f40e22ff472e1f40e0b4f8f25` and matches `apps/web/vendor/SHA256SUMS` and `apps/web/vendor/provenance.json`.

## Browser verification

The real Vite application was served with only `VITE_API_BASE_URL`; native email/access-code sign-in and invitation acceptance render without any OIDC client endpoint. The optional callback is registered only in the APP-00 root manifest and no provider state is consumed by downstream routes. No API response is mocked.

On the disposable localhost runtime, the fixture Platform Super Administrator signed in natively, restored the canonical session, selected Harbor Learning Center through the shared APP-00 workspace switcher, and rendered real authorized teaching-class data. Sam's roles resolved as `registrar`, `teacher`, `organization_administrator`, and `platform_operator` from the server projection.

At 320, 390, 768, 1280, and 1440 CSS pixels, the document reported:

- `scrollWidth === viewport width` (no horizontal overflow)
- exactly one `<main>` landmark
- exactly one `<h1>`
- the expected `Sign in to your workspace` heading
- the native email and private access-code form
- the invitation-acceptance mode
- an actionable sign-in command independent of OIDC configuration

Representative reviewed screenshots:

- [Mobile 390px](../app/evidence/screenshots/sign-in-390.png)
- [Desktop 1440px](../app/evidence/screenshots/sign-in-1440.png)

## Repository gate results

- `npm run lint` passed.
- All API, SDK, and web typechecks passed.
- Architecture validation passed for 112 product files.
- Foundation registry validation passed.
- Database schema compilation matched logical model digest `294681967b25`.
- SDK tests (10), web tests (10), and native access tests (3) passed.
- OpenAPI contract and generated SDK drift checks passed.
- API and generated SDK smoke passed.
- Focused ESLint and Prettier checks passed for the shared auth integration, and the complete web package typechecked.
- Migration `0038-native-access`, the canonical API routes, generated OpenAPI/SDK, and synthetic persona tooling are part of this common authentication foundation.
- The focused native, SDK, and web tests passed. The full API unit suite previously reported the existing FFmpeg image-derivative environment failure; it is unrelated to authentication.

## Acceptance execution prerequisites

Authenticated acceptance requires an approved disposable/integration `DATABASE_URL`, `BECOMUNA_DISPOSABLE=1`, the canonical API, migration `0038-native-access`, and the centrally activated native synthetic personas. APP-00 provides those sessions. It does not require OIDC issuer/audience/JWKS values, a browser authorization endpoint, token endpoint, client ID, or callback URL.

The shared commands are `npm run auth:bootstrap-native-personas`, `npm run auth:activate-native-personas`, and `npm run auth:open-native-persona -- <persona-key>`. The first command is guarded operator bootstrap; activation and reusable sessions use only generated SDK/HTTP operations. Downstream scenarios consume `useSession()` or `openSyntheticNativeSession()` and remain unaware of token acquisition.

For each browser mutation, capture sanitized operation/correlation/resource IDs and run independent database readback on the same approved target. External-provider activation remains a separate optional APP-00 test.

## Authenticated acceptance

Executed against disposable `becomuna_test_ws01` with the real PostgreSQL catalog, restricted runtime role, canonical Fastify API, generated SDK, and Vite application:

- Migration `0038-native-access` applied through the canonical runner and replayed deterministically.
- The existing WS-01 suite plus the APP-00 native journey passed 11 tests, including platform login, invitation registration, session validation and expiry, disabled-account denial, logout, relogin, rate limiting, and an authorized directory transaction.
- All ten reserved synthetic personas activated through the owner-gated APP-00 scripts, reopened through `openSyntheticNativeSession()`, and revoked cleanly.
- The Platform Super Administrator retained `organization_administrator` and `platform_operator`; its unrelated-tenant read remained `404`.
- The browser signed in as the fixture Platform Super Administrator, selected Harbor through the shared workspace switcher, and rendered real teaching-class and dashboard projections.

External identity-provider configuration is not a gate. No primary database mutation or production credential was used.

## Main integration status

The common native authentication contract and verified follow-up are integrated on local `main`. Generated OpenAPI/SDK artifacts are regenerated from the API source, while database authority and the Brentwood source package remain unchanged.
