# WS-SESSION-ACTIVITY-MANAGEMENT: Sign-in session management and product activity

Status, dependencies and coordination live in [STATE.json](../STATE.json). Follow [AGENTS.md](../../../AGENTS.md) and inspect existing work before implementation.

## Outcome

A signed-in person can see every active sign-in session on their account, tell which one is current and when each was last used, end any other session or all other sessions, and be told clearly when their own session ends, is revoked elsewhere or reaches a managed-device idle limit. Personal product activity history follows only after that, as a separately accepted slice. Becomuna owns sessions, collection, consent, authorization and persistence; Brentwood supplies the exported visual patterns; Website Templates only emits declarative metadata.

## Scope and order

1. **Account sessions.** Allocate one migration for the staged account session functions and authenticated-use activity recording (`packages/database/schema/candidates/account-session-administration.sql`), integrate them into the logical model and generated schema, register the identity routes, call `record_session_activity` once per verified request from the common foundation transaction, generate OpenAPI and SDK, and add sign-out of all other sessions. Order the inventory with the current session first, then by most recent recorded activity.
2. **Ended-session handling in the browser.** Clear the session and route to a sign-in page that states the reason when any canonical request reports a revoked, expired, idle or otherwise invalid session. Add an idle warning only where a managed-device policy applies.
3. **Brentwood patterns.** Exported, story-verified session list (using the API field names), sign-out-all confirmation, idle warning, session-ended notice and re-authentication prompt; merge the pending account settings composition and `actionId` branches; publish a new versioned artifact and re-pin Becomuna.
4. **Settings > Security.** Compose the sessions page from the shared scoped SDK and Brentwood patterns, with browser acceptance against the production build proving that revoking a session ends it on the other client.
5. **Personal activity history (separate acceptance).** Move the page and action allowlist out of the table check constraint into a governed registry, define retention and erasure, allocate the `product_activity_events` candidate, mount the existing collector and build My Activity. Reconcile the name of Brentwood's existing learning-completion `PersonalActivityPage`.
6. **Public website metadata (deferred).** Website Templates PR #4 page and control metadata and a versioned action vocabulary contract. No anonymous visitor collection until a consent and scope contract is accepted.

## Acceptance

Prove with the restricted runtime role on a disposable database: inventory isolation and pagination, remote and all-other revocation with one audit receipt each, delegated denial, activity recording that is throttled, never waits on locks and never revives a revoked, expired or idle session, and browser readback that a revoked session is signed out. Both canonical CI jobs must pass on the integration revision. Primary application requires separate owner authorization.

## Integration status

On main: SDK request correlation (#201) is active. Account session inventory and revocation (#236) and personal activity persistence (#203) are merged as unallocated candidates; their routes are not registered and the browser collector is not mounted. Authenticated-use activity recording and sign-out of all other sessions are staged in the account session candidate, with the candidate route `DELETE /api/v1/auth/sessions/others`. The web application now confirms and handles a session that ended on the server (step 2, first part). A 401 for a credential that still resolves to a session carries `x-becomuna-session-state: revoked | expired | idle | ended` (exposed through CORS; unknown credentials receive no header), and the browser shows the matching reason. The managed-device idle warning remains. Migration allocation is requested on [WS-00 issue #119](https://github.com/bryanhkelly/becomuna/issues/119). Evidence: [account session administration](../log/2026-12/2026-12-16-account-session-administration-candidate.md), [activity reconciliation](../log/2026-12/2026-12-16-session-activity-reconciliation.md), [session activity recording](../log/2026-12/2026-12-17-session-activity-recording-candidate.md), [sign-out-all and ended-session handling](../log/2026-12/2026-12-17-sign-out-all-and-ended-session-handling.md).

Record actual acceptance and remaining limitations in the development log. Do not claim completion from source presence.
