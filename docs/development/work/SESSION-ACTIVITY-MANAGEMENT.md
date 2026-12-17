# WS-SESSION-ACTIVITY-MANAGEMENT: Sign-in session management and product activity

Status, dependencies and coordination live in [STATE.json](../STATE.json). Follow [AGENTS.md](../../../AGENTS.md) and inspect existing work before implementation.

## Outcome

A signed-in person can see every active sign-in session on their account, tell which one is current and when each was last used, end any other session or all other sessions, and be told clearly when their own session ends, is revoked elsewhere or reaches a managed-device idle limit. Personal product activity history follows only after that, as a separately accepted slice. Becomuna owns sessions, collection, consent, authorization and persistence; Brentwood supplies the exported visual patterns; Website Templates only emits declarative metadata.

## Scope and order

1. **Account sessions.** Allocate one migration for the staged account session functions and authenticated-use activity recording (now `packages/database/schema/forward/0099-account-session-administration.sql`), integrate them into the logical model and generated schema, register the identity routes, call `record_session_activity` once per verified request from the common foundation transaction, generate OpenAPI and SDK, and add sign-out of all other sessions. Order the inventory with the current session first, then by most recent recorded activity.
2. **Ended-session handling in the browser.** Clear the session and route to a sign-in page that states the reason when any canonical request reports a revoked, expired, idle or otherwise invalid session. Add an idle warning only where a managed-device policy applies.
3. **Brentwood patterns.** Exported, story-verified session list (using the API field names), sign-out-all confirmation, idle warning, session-ended notice and re-authentication prompt; merge the pending account settings composition and `actionId` branches; publish a new versioned artifact and re-pin Becomuna.
4. **Settings > Security.** Compose the sessions page from the shared scoped SDK and Brentwood patterns, with browser acceptance against the production build proving that revoking a session ends it on the other client.
5. **Personal activity history (separate acceptance).** Move the page and action allowlist out of the table check constraint into a governed registry, define retention and erasure, allocate the `product_activity_events` candidate, mount the existing collector and build My Activity. Reconcile the name of Brentwood's existing learning-completion `PersonalActivityPage`.
6. **Public website metadata (deferred).** Website Templates PR #4 page and control metadata and a versioned action vocabulary contract. No anonymous visitor collection until a consent and scope contract is accepted.

## Acceptance

Prove with the restricted runtime role on a disposable database: inventory isolation and pagination, remote and all-other revocation with one audit receipt each, delegated denial, activity recording that is throttled, never waits on locks and never revives a revoked, expired or idle session, and browser readback that a revoked session is signed out. Both canonical CI jobs must pass on the integration revision. Primary application requires separate owner authorization.

## Integration status

On the integrated baseline (owner-directed, 2026-12-17), the session administration routes are registered and in the generated contract and SDK. **Settings > Sign-in & security** now lists where the account is signed in through Brentwood `AccountSessionList`, with sign-out of one other session, all other sessions or this session. Brentwood #64 is merged, and the app's archive is built from Brentwood main `fbaea9dd`. The SQL is now migration `0099-account-session-administration` (after 0098). It is compiled into `schema.sql` but not applied to any shared environment; primary `becomuna_v1` needs separate owner authorization. Every authenticated request through `withPrincipal` now records session activity (`apps/api/src/foundation/session-activity.ts`). This includes denied commands. Recording runs in its own short write transaction after the request, throttled to one attempt per session per minute per process and by the same interval in SQL. It is best effort, so a failure never fails the request. The idle warning is mounted in the product shell (`IdleSessionWarning`, Brentwood `IdleTimeoutDialog`). When the deadline passes, it re-reads the server so the session-end monitor applies the server's reason. Personal product activity is active (step 5). Migration `0104-product-activity` is registered after `0103`. The ingestion and readback routes are registered, and `usePersonalActivityCollection` mounts the collector in the product shell. It runs only in the person's own self context, with governed `me.*` page and pagination identifiers. My Activity shows this session's recorded observations under **This session**. The class-history Previous and Next buttons carry the governed `me.activity.previous` and `me.activity.next` action identifiers.

SDK request correlation (#201) remains active. Account-session and personal-activity migrations were registered and the associated routes and collector activated in source; primary application and canonical acceptance remain unverified. Browser session-end reasons and sign-out are implemented. Universal action coverage beyond the governed self-context allowlist, retention and erasure, and public metadata remain open.

Record actual acceptance and remaining limitations in the development log. Do not claim completion from source presence.
