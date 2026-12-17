# Native meeting room and connection authorization candidate

## Meaningful changes

Added an unallocated rollback-only database candidate for native meeting room instances and actor/session-bound connection intents. Room identity derives from the existing event/virtual-meeting association and owner/provider connection; connection retry scope is the actor and room. The extracted restricted meeting eligibility resolver is shared by link-only launch and native join while preserving the external provider allowlist and launch audit. Native join requires an active organization-owned provider connection, returns canonical IDs and server-derived participation, and never accepts a browser-supplied room, role or provider account. Provider names match the accepted adapter's SHA-256 tuples; no token or raw media payload is persisted.

## Verification

The existing resource grant/meeting scenario exercises installed contracts first, then includes the candidate in its existing disposable rollback transaction. It reuses canonical scenario identities/commands, tests exact adapter hash vectors, provider boundaries, denied actors and credential replay, scoped connection idempotency, account revocation and restricted storage. Limited owner setup is necessary because provider provisioning and detachment commands are not yet active. No tests have been executed locally; require exact-revision canonical CI. Not registered in the migration manifest or logical model; no production activation or primary SQL writes.

## Remaining work

WS-00 allocation and model/compiler reconciliation; canonical provider provisioning, lifecycle and grant/revocation commands; durable verified callback receipts and provider correlation; API contracts/SDK; Brentwood presentation and LiveKit media client; cloud two-client acceptance including staff, facilitated and cross-tenant cases. A connection intent is not observed participant presence or verified attendance. Cloud revocation and consent must be enforced before release.

## References

Base main `8ef779431173f5a750a75eb6f076751b04e82043` (foundation merged via #211/#213). [Native realtime work](https://github.com/bryanhkelly/becomuna/issues/212).
