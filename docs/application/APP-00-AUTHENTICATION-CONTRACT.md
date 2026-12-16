# APP-00 authentication and session contract

Effective: 2026-12-04

## Ownership

APP-00 is the only application owner for authentication providers, credential acquisition, session restoration, workspace selection, and sign-out. APP-01 through APP-06 consume the shared session component and generated SDK client. They do not select an identity provider, parse provider configuration, validate an external credential, acquire an external token, or bind an identity directly.

Native Becomuna access is the default. OIDC remains an optional adapter inside APP-00 only; its absence never blocks or disables native sign-in.

## Canonical API

The generated `@becomuna/sdk` is the only HTTP authentication client.

| Operation                | Route                                  | Foundation purpose                                                                                     |
| ------------------------ | -------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `createAuthSession`      | `POST /api/v1/auth/sessions`           | Establish a canonical session from native email/access code or an optional external adapter credential |
| `acceptAccessInvitation` | `POST /api/v1/auth/registrations`      | Activate an issued native invitation and create the first canonical session                            |
| `getCurrentSession`      | `GET /api/v1/auth/sessions/current`    | Restore session, actor, representation, workspace, roles, permissions, organizations, and expiry       |
| `listAuthContexts`       | `GET /api/v1/auth/contexts`            | List authorized represented contexts                                                                   |
| `selectAuthContext`      | `POST /api/v1/auth/context`            | Select representation and receive a replacement credential                                             |
| `deleteCurrentSession`   | `DELETE /api/v1/auth/sessions/current` | Revoke the current API session                                                                         |

The API, not the browser, resolves account status, identity, actor, represented person, role assignments, permissions, and workspace scope. Native and external adapters return the same session shape.

## Shared Web Components

`SessionProvider` in `apps/web/src/lib/session.tsx` is the only session owner. APP-01 through APP-06 consume only:

```ts
useSession();
// session, contexts, restoring, contextPending, error
// selectContext, selectOrganization, signOut, reload
// scopeKey, headers
```

APP-00's root sign-in UI alone consumes `useAuthentication` for native sign-in and invitation acceptance. `useExternalAuthentication` is restricted to the APP-00 compatibility callback page and is not a downstream contract.

Downstream screens obtain the SDK client through `useApiContext` and `createApi`, and authenticated scope headers through `useSession`. They must not store, refresh, exchange, validate, synthesize, or log a credential.

Only the API-issued session credential is held in APP-00 `sessionStorage`. Access codes, invitation codes, and optional external identity tokens are not persisted by the browser.

## Session And Workspace Invariants

- Identity, account status, actor, represented person, roles, permissions, organization, operation, site, and expiry come from the API session projection.
- Organization and account-context changes require a successful replacement session before UI state changes.
- The session exposes authorized operation choices. APP-00 may select only one of those server-returned choices and updates the canonical scope/cache; it does not enumerate or infer operation authority in feature code.
- Shared query cache keys include actor and workspace scope. Context changes clear stale data and abort outstanding work.
- Protected reads and commands continue through the generated SDK and database transaction boundary with the verified actor.
- Tenant isolation remains explicit. Platform authority does not grant unrelated tenant visibility.
- Sign-out revokes the server session and clears the browser credential and protected cache.
- Native access is not a development authentication bypass. It uses persisted account identities, salted credential hashes, rate limits, expiry, revocation, and normal authorization.

## Native Access Lifecycle

1. An authorized administrator issues a normal staff invitation for an existing pending account/person, or the owner-gated synthetic bootstrap prepares the reserved fixture invitations.
2. The API records an expiring, one-use native invitation with a SHA-256 digest of the invitation code.
3. APP-00's shared sign-in component accepts email, invitation code, and a new private access code.
4. The server hashes the access code with salted scrypt, activates the existing account, binds the native identity, and opens the ordinary canonical session.
5. Later sessions use the same `/api/v1/auth/sessions` operation with email and access code. No provider token or browser redirect is required.

The API redacts access and invitation codes from structured request logging. Native authentication rate limits failed attempts per normalized email and client address.

## Platform Super Administrator

Alex Platform Administrator (`10000000-0000-4000-8000-000000001009`) is the reserved synthetic Platform Super Administrator for the Becomuna Platform organization (`10000000-0000-4000-8000-000000000001`).

The existing canonical `platform_operator` role is the super-administrator role. It carries `establish_organization` and `administer_accounts`. Alex's explicit assignments over the eight approved synthetic tenant organizations remain separate from that platform role. The activation script verifies that the unrelated tenant is still denied. APP-00 does not create a second super-administrator role or infer authority from a display name.

### Production owner onboarding

Migration `0065-platform-role-catalog` establishes the canonical role and its two
permissions independently of the synthetic fixture seed. It grants no person
or account platform authority. Owner onboarding remains a separate approved
operation.

Production owner enrollment must be authorized independently through the
database owner's approved operational process. The synthetic bootstrap is
never a production onboarding mechanism. Do not expose a public endpoint,
email allowlist, or automatic grant on sign-in to establish platform authority.

The initial owner must have a distinct real person and account, a self grant,
a verified contact through the approved invitation process, and an explicit
platform-scoped `platform_operator` assignment. A pending assignment does not
provide privileges. Deliver a short-lived, single-use native access invitation
through a verified private channel; do not log or commit its code. The
authorized operator provides the assignment reference separately.

After accepting the native invitation in APP-00, the owner opens **Accept role
invitation** from the signed-in account controls. This is also available to a
signed-in person without an institutional workspace. It calls the existing
authenticated role-acceptance API; it does not create roles, bind identities,
or confer authority on its own. The API must verify that the assignment
belongs to the actor. Refresh the session and verify `platform_operator`,
`establish_organization`, and `administer_accounts` in the platform scope.
Verify unrelated tenant access remains denied.

**Release blocker:** the first real administrator must be provisioned through
the independently authorized owner-controlled procedure in
[production owner enrollment](../setup/BUILD-RELEASE-DEPLOYMENT.md#production-owner-enrollment).
The owner cannot self-register as a platform operator through the ordinary
institutional invitation API. The local preflight utility verifies readiness;
it cannot authorize or execute privileged account provisioning.

## Synthetic Development Sessions

Owner-controlled scripts in the repository root:

| Command                                             | Purpose                                                                                                                                               |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run auth:bootstrap-native-personas`            | Prepare deterministic invitations for pending disposable personas and bind native credentials to already-active reserved synthetic personas           |
| `npm run auth:activate-native-personas`             | Accept/reopen each native session, accept each persona's role assignments through the generated API, verify independent persisted state, and sign out |
| `npm run auth:open-native-persona -- <persona-key>` | Open and display sanitized session/workspace metadata for one persona, then revoke the session                                                        |

`openSyntheticNativeSession()` in `scripts/synthetic-native-session.mjs` is the reusable generated-SDK helper for automated scenarios. It returns the client, opaque credential store, session projection, and logout function. It does not expose the access code to feature code.

Reserved persona keys:

- `learner-harbor`
- `learner-open-fields`
- `teacher`
- `facilitator`
- `guardian`
- `registrar`
- `site-leader`
- `partner-operator`
- `platform-administrator`
- `unrelated-tenant-administrator`

Required owner inputs are listed in `.env.example`. Populated bootstrap secrets and the centrally managed synthetic access code remain environment-only. The scripts require `BECOMUNA_ALLOW_SYNTHETIC_BOOTSTRAP=1`, `BECOMUNA_DISPOSABLE=1`, an exact approved database host, and an explicitly named `becomuna_test_*` target. They refuse primary or non-test databases, remote HTTP API URLs, and missing SSL for non-local database targets.

Feature test code imports the shared helper or uses the common web component. It does not implement provider login, token issuance, credential validation, a second client, or a direct database session.

## Optional External Adapters

OIDC remains optional and isolated in APP-00. Its PKCE exchange and callback complete through the same `createAuthSession` operation. APP-01 through APP-06 do not import `oidc.ts`, `useExternalAuthentication`, `VITE_OIDC_*`, ID-token types, or provider SDKs.

## Downstream Prohibitions

- Do not import a provider adapter or credential-acquisition helper from a feature route.
- Do not request, paste, persist, forward, or refresh an external identity credential.
- Do not create a second login screen, session store, token issuer, API client, query cache, or authentication middleware.
- Do not infer role authority from names, route visibility, or UI controls; consume `session.workspace.roles`, `capabilities`, and authoritative API responses.
- Do not create a QA token, direct database session, production bypass, or client-side principal/context override.

## Regression Verification

- `apps/web/tests/authentication-foundation.test.ts` enforces that the root shell uses APP-00 authentication, the standard session contract hides provider credentials, and downstream pages do not acquire external identity credentials.
- `apps/api/tests/native-access.test.ts` covers salted scrypt hashing plus native session creation without an OIDC verifier and common workspace projection.
- Generated OpenAPI and SDK checks ensure the unified session/registration operations remain source-derived.

## Native email challenge

APP-00 offers **Forgot password?** and **Sign in with an email code**. Enter the full account email. Only an enabled native credential with an active account, matching native identity, valid self grant and verified email can receive a code. A pending invitation still requires invitation acceptance. Public sites hand off to the application and never collect a password or code.

| SDK operation      | Effect                                                                                                                                                |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requestEmailCode` | Request a reset or sign-in challenge. HTTP 202 returns an opaque challenge ID for eligible and unknown addresses alike. It does not confirm delivery. |
| `signInByEmail`    | Exchange the ID, email and eight digits for a canonical session with method `email_otp`.                                                              |
| `resetPassword`    | Exchange a reset proof and new private access code for credential rotation and revocation of all prior sessions. Sign in again afterward.             |

The ID and code stay in the current form. The newest request replaces the prior code across both actions. A keyed digest binds the email, action, ID and code. Expiry is ten minutes with five failed guesses. Requests and verification have independent email and client address limits of five per fifteen minutes. Verify client address handling at the hosting proxy before enabling the feature.

Deploy the coordinated database migration before the API and web app. The API requires a verified Resend sender in `AUTH_EMAIL_FROM`, `RESEND_API_KEY` and an independent random `AUTH_EMAIL_CODE_SECRET` with at least 32 random bytes encoded as base64, shared by all instances. Keep these in server secrets. Rotation invalidates outstanding proofs. Missing delivery configuration returns 503. An asynchronous provider rejection emits a generic warning. There is no durable retry. Verify delivery to an approved test inbox before rollout.
