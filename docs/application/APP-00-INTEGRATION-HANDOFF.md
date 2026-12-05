# APP-00 application integration handoff

Status: implementation complete for the provider-independent application foundation. Native access establishes the same canonical API session consumed by APP-01 through APP-06; optional external identity integration remains an APP-00 concern.

Baseline: Becomuna `b1add1403be972caace17e63d1f6ab1d7ca6df9f` plus the working-tree changes described in `APP-00-EVIDENCE.md`.

## Runtime and package decisions

- The application remains `apps/web`.
- React Router 7.13.1 owns browser routing, deep links, browser history, and route focus. The manifest is `apps/web/src/app.tsx`.
- The canonical `@becomuna/sdk` workspace package is the only business HTTP client. `apps/web/src/lib/api.ts` owns SDK construction, bearer transport, error mapping, and tenant headers.
- `useSdkQuery` in `apps/web/src/lib/query.ts` owns bounded request cancellation, retry, late-response suppression, and a cache keyed by actor, organization, operation, site, resource, and resource parameters.
- Session and represented-subject authority live in `apps/web/src/lib/session.tsx`. `SessionProvider` exposes canonical session state through `useSession`; APP-00's sign-in UI uses provider-neutral `useAuthentication`, while only the optional compatibility callback uses `useExternalAuthentication`.
- The common `/api/v1/auth/sessions` operation accepts native access or an external identity credential and always returns the same canonical session, actor, represented context, workspace, roles, capabilities, and expiry.
- Native access is the default development and operational path. OIDC authorization-code plus PKCE remains optional in `apps/web/src/lib/oidc.ts`; no provider credential is persisted, and only the API-issued session credential is held in session storage.
- Brentwood is consumed only from the retained immutable tarball. Provenance is `sha256:956e96d12b93b46fedf62b41c033ec49e168814f40e22ff472e1f40e0b4f8f25`, source `c47d407dab84e714c7955c5b8bf28b51920da61a`, package `@becomuna/brentwood@1.0.0-alpha.1`.
- No Brentwood source is copied and no second design-system, SDK, fetch client, or QA backend exists.

## Shared extension contracts

| Contract                                                              | Owner                                        | Consumers                                                                           |
| --------------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------- |
| `ApiContextProvider` / `useApiContext`                                | `apps/web/src/lib/api-context.tsx`           | API origin and persisted non-secret scope                                           |
| `createApi`, `apiHeaders`, `unwrap`, `ApiRequestError`                | `apps/web/src/lib/api.ts`                    | All generated SDK calls                                                             |
| `SessionProvider` / `useSession`                                      | `apps/web/src/lib/session.tsx`               | Provider-agnostic session, actor, representation, workspace, context switch, logout |
| Authentication context / `useAuthentication`                          | `apps/web/src/lib/session.tsx`               | APP-00 native sign-in and invitation acquisition only                               |
| External context / `useExternalAuthentication`                        | `apps/web/src/lib/session.tsx`               | APP-00 optional compatibility callback only                                         |
| `useSdkQuery`, `clearQueryCache`                                      | `apps/web/src/lib/query.ts`                  | Read lifecycle and context-scoped cache                                             |
| `OperationForm`                                                       | `apps/web/src/components/operation-form.tsx` | Shared retained-draft command interaction                                           |
| `ProductShell`, `PageFrame`, `PageHeader`, `RecordHeader` composition | `apps/web/src/app.tsx` and route pages       | All application routes                                                              |
| Route registration                                                    | `apps/web/src/app.tsx`                       | Additive, APP-00-reviewed feature routes only                                       |

Feature modules must not create another root shell, token store, API client, query cache, authorization resolver, or organization-wide role inference. New feature routes are added to the existing manifest and use the returned session capabilities and domain API outcomes.

## Route and operation map

| Route                                                                                                                         | Foundation capability                                              | SDK operations                                  | Owner                            |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------- | -------------------------------- |
| `/`                                                                                                                           | current authorized workspace and highlights                        | `getMyWorkspace`, `listDashboardHighlights`     | APP-00                           |
| `/organizations`                                                                                                              | bounded organization collection and persisted create               | `listOrganizations`, `createOrganization`       | APP-00 reference; APP-01 details |
| `/organizations/:organizationId`                                                                                              | authorized record and independent API readback                     | `getOrganization`                               | APP-00 reference; APP-01 details |
| `*`                                                                                                                           | explicit not-found state                                           | none                                            | APP-00                           |
| `/learning`, `/family`, `/classes/:classId`                                                                                   | learner, represented-subject, and shared Class workspaces          | learning and representation SDK operations      | APP-03                           |
| `/discover`, `/discover/:deploymentId`, `/register/:classId`                                                                  | authorized discovery and registration                              | program/enrollment SDK operations               | APP-02/03 boundary               |
| `/conferences`, `/sessions/:occurrenceId`, `/attendance`, `/student-services`                                                 | conference, instruction, attendance, and student-service consumers | conference, instruction, and SIS SDK operations | feature route owners             |
| `/programs`, `/catalog`, `/curriculum`, `/deployments/:deploymentId`, `/classes`, `/enrollments`, `/completion`, `/registrar` | program and registrar administration                               | program, enrollment, and SIS SDK operations     | APP-02                           |

The exact source-level operation inventory for feature consumers remains in each registered page module. APP-00 owns the one manifest plus the permission, session, cache, and composition contracts; feature owners own their domain acceptance details.

Navigation is derived from the server-returned workspace capabilities and role names. A shown or hidden action is never proof of authorization; every operation still succeeds or fails at the canonical API boundary.

## Context safety

- Organization and account-context changes require confirmation.
- A new context is displayed only after `selectAuthContext` returns a valid replacement session and credential.
- Switching clears shared cached query data and navigates to home.
- Each request carries only the current organization, operation, and site values.
- Every query loader receives an `AbortSignal`; stale generations and aborted responses cannot update state.
- Logout calls `deleteCurrentSession`, clears all API-scoped cache and browser session state, and cannot retain protected rendered data.
- Expiry is enforced from the API `expiresAt` value. There is no unsupported refresh-token or production test-login bypass.
- Feature routes consume `useSession` only. They do not import `useAuthentication`, `useExternalAuthentication`, provider configuration, access codes, or invitation codes.

## Persistent synthetic ecosystem

Use only an approved disposable or integration database. Seed with the existing runner:

```powershell
npm run db:seed
```

The seed is intentionally non-secret. It creates pending personas and canonical role assignments. APP-00's owner-gated native bootstrap prepares invitations, and the canonical API activation script establishes and verifies sessions without any external identity provider. Persistent public identifiers include:

| Persona                     | Person ID                              | Scope                                             |
| --------------------------- | -------------------------------------- | ------------------------------------------------- |
| Ada Learner                 | `10000000-0000-4000-8000-000000001001` | Harbor Learning Center operation                  |
| Milo Learner                | `10000000-0000-4000-8000-000000001002` | Open Fields School operation                      |
| Grace Teacher               | `10000000-0000-4000-8000-000000001003` | Harbor Learning Center operation                  |
| Sam Facilitator             | `10000000-0000-4000-8000-000000001004` | Harbor Hall site                                  |
| Ruth Guardian               | `10000000-0000-4000-8000-000000001005` | Harbor Learning Center organization               |
| Reese Registrar             | `10000000-0000-4000-8000-000000001006` | Harbor Learning Center organization               |
| Lee Site Leader             | `10000000-0000-4000-8000-000000001007` | Harbor Hall site                                  |
| Pat Partner Operator        | `10000000-0000-4000-8000-000000001008` | Northbridge provider organization                 |
| Alex Platform Administrator | `10000000-0000-4000-8000-000000001009` | platform plus eight named synthetic organizations |
| Uma Unrelated Tenant Admin  | `10000000-0000-4000-8000-000000001010` | unrelated synthetic tenant only                   |

Representative Harbor identifiers:

- Organization: `10000000-0000-4000-8000-000000000013`
- Operation: `10000000-0000-4000-8000-000000003001`
- Site: `10000000-0000-4000-8000-000000002001`

Persona emails end in `@example.invalid`. Production access codes, invitation secrets, API credentials, and tokens are never committed. The API test fixture contains one public disposable credential pair by design; it is inert outside a `becomuna_test_*` fixture. The foundation owns three native development commands: `auth:bootstrap-native-personas`, `auth:activate-native-personas`, and `auth:open-native-persona`. The first is a guarded disposable operator bootstrap; the latter two use only canonical HTTP/SDK operations. Role acceptance and every subsequent business mutation remain canonical API operations.

## Local activation

1. Install with the root lockfile: `npm install` and configure only `VITE_API_BASE_URL` in the untracked browser environment.
2. Apply the accepted native-access migration and run `npm run db:seed` on an approved disposable/integration database.
3. Foundation operators configure the guarded `BECOMUNA_SYNTHETIC_BOOTSTRAP_SECRET`, synthetic access code, database target, and API URL, then run `npm run auth:bootstrap-native-personas` followed by `npm run auth:activate-native-personas`.
4. Downstream test code uses `openSyntheticNativeSession()` or `npm run auth:open-native-persona -- <persona-key>`; it does not issue tokens, validate credentials, or configure an identity provider.
5. Start the canonical API with `DATABASE_URL`, then start the app with `npm exec -w @becomuna/web vite -- --host 127.0.0.1 --port 5173`.
6. Sign in with an activated synthetic persona. OIDC values are not required unless the optional external-provider flow is explicitly under test.

## APP owner release

APP-01 owns organization, operation, site, people, role, affiliation, and tagging business detail. APP-02 owns program, catalog, curriculum, Class administration, registrar enrollment, and capacity detail. APP-03 owns learner workspace, My Learning, shared learner Class routes, self-service, and learning actions. They may register additive route modules through `apps/web/src/app.tsx` and consume the shared interfaces above; they may not replace them.

## Acceptance prerequisites

Authenticated acceptance requires an approved disposable or integration database, the canonical API URL, the native-access migration, and activated synthetic personas. It does not require OIDC issuer/audience/JWKS values, an authorization endpoint, token endpoint, browser client ID, callback URL, or external provider. API 503/401/403 behavior and independent readback remain required evidence.
