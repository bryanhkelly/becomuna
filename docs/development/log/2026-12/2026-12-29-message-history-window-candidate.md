# Message history window candidate and receipt drain

Base revision: `8a039211b41fba7c8d29df3844d055f86519a254`.

## Meaningful changes

- Serialize receipt batches across changing message plans in the same authenticated conversation. A replacement window waits for accepted writes, skips IDs acknowledged by this drain, and respects the manual-unread pause. A rejected batch does not wake its own retry prematurely.
- Start inbox readback inside the accepted manual-unread callback, so closing the conversation cannot suppress that refresh.
- Prepare an unregistered chronological database read candidate. The existing UUID-ordered read remains compatible; both paths share one guarded visibility/author/read-state projection. The newest-first mode uses the existing thread/time/id index, a strict timestamp-and-UUID boundary, and a 101-row bounded fetch for the public 100-row page sentinel.
- Candidate acceptance follows the existing private-message scenario's synthetic context and actual start/post/report commands. It verifies tied timestamps, a newly arrived message between windows, hidden messages, author/read/reply identity, old UUID ordering, cursor shape, workspace/organization denial, helper invocation denial and the 101-row sentinel.

## Verification

- Focused receipt suite: 5/5 passed locally with Node 24 native TypeScript stripping (only the temporary test import was changed from .js to .ts for the local runner).
- The canonical full application checks, lint, formatting, SDK and browser regressions are required on the exact verification ref before main integration.
- The canonical disposable scenario runner now rehearses the candidate on fresh and numbered-migration catalogs and compares the installed function definitions before and after the rollback. The test forces deterministic timestamps, hides the page anchor, verifies unchanged older paging, and checks accepted read-receipt readback.
- The SQL candidate and its rollback-only scenario have been authored but not executed: this environment has no PostgreSQL executable or approved isolated target. No migration number, generated artifact, API registry, production pin or production database was changed. The candidate does not change current runtime behavior.

## Remaining work

- WS-00 must register the next contiguous migration after 0248's allocation is resolved. Verify the candidate on an isolated PostgreSQL 18 target and review scope, query plans and backward-compatible result equivalence before assigning it.
- Extend the existing history route with an explicitly selected recent-order mode and a versioned opaque timestamp/UUID cursor, preserving the existing UUID cursor contract. Regenerate OpenAPI/SDK through the canonical generator. Do not activate this mode before its database dependency is available.
- Add the Brentwood-owned earlier-history loading, pending and retry presentation contract; prove prepend scroll anchoring, changing permissions and real readbacks. Then consume a bounded initial history page and bounded refresh, not a silent cap or a retained unvalidated older window.
- No change to the approved Brentwood pin or production migration ledger.

## References

- [Communications work](../../work/COMMUNICATIONS.md)
- [Receipt drain](../../../../apps/web/src/lib/conversation-read-receipt.ts)
- [Candidate database read](../../../../packages/database/schema/candidates/recent-message-history.sql)
- [Candidate scenario](../../../../packages/database/schema/candidates/recent-message-history-scenario.sql)
