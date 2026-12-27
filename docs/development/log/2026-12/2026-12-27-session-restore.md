# December 27 — Saved sign-in survives a failed check

Date: 2026-12-27. Product-owner directed: cycle 1 after the [placement map](../../intake/product-cohesion/PLACEMENT-MAP.md) ("Start cycle 1"). No migration and no API change. Merging to main waits for the owner's direction.

## Meaningful changes

- **Cause.** Opening a page reads the current session. Any failure of that read, including a dropped connection, a reload that interrupted it or a server error, discarded the saved sign-in.
- Only a refusal from the server discards it now. Otherwise the person sees that Becomuna did not answer, and can try again or sign out.
- A failure to read the account's other contexts no longer ends a valid session.
- Classification offers the organization's tag catalog instead of asking for a tag reference.
- The database work of this cycle is [proposed](../../intake/product-cohesion/MISSING-LISTS-PROPOSAL.md), not built.

## Verification

- Passed locally (Node 22, not the pinned Node 24): web unit tests, typecheck and lint, and the organization browser journey, which now drops the session read, retries it, and finds a new tag after a reload.
- The full local suites were not run. The two required checks on GitHub still gate main.

## Remaining work

- Merge, then confirm the deployed release separately.
- The owner's decision on the proposal, then its two migrations.
- The forms in the proposal that need no database change.

## References

- [Session restore](../../../../apps/web/src/lib/session.tsx)
- [Refusal rule](../../../../apps/web/src/lib/session-ended.ts)
- [Unit tests](../../../../apps/web/tests/session-ended.test.ts)
