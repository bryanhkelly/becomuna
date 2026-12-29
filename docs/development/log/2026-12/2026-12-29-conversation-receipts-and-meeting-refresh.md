# Conversation receipt and meeting status reliability

Base revision: `ac6fc765464ee4541040eb1d549a2cdb2522bfb9`.

## Meaningful changes

- Acknowledge only delivered unread messages through existing scoped message receipt commands. Bound concurrency to four, await the whole batch, distinguish accepted writes from inbox refresh failure, retry transient errors, and resume on visibility or reconnection. Manual unread waits for automatic receipts, closes only after acceptance, and uses the existing command lifecycle.
- Index reply parents instead of scanning history for each message.
- Share foreground/online polling and meeting-boundary refresh between messaging, study-group, class-session, appointment and organization-event status. The browser triggers readback, not permission decisions. Study-group unexpected read errors have a retry state; 404 remains absent.
- No schema, API contract, package pin, or production deployment change.

## Verification

- Formatted the changed TypeScript files with local Prettier. Three focused tests passed via local tsx: receipt plan, bounded batch failure ordering, and meeting-boundary timing. Local checkout is stale and Git network access is unavailable; full exact-revision TypeScript, architecture, browser and integration checks are pending on the scoped verification ref.

- First exact candidate CI: browser-regression passed; verify stopped on three test-only require-await warnings. Corrected the promise-returning test doubles and reconciled the newer main without overlapping files. Corrected candidate passed browser regression, lint, formatting, typecheck, schema verification and migration application; full verify remained in progress when main advanced independently. Reconciled main again without overlapping files; exact new candidate CI required.

## Remaining work

- Verify the exact revision in both canonical CI jobs before fast-forward integration. Review real conversation readback, transient recovery, and an open meeting crossing its joining window in a disposable environment. Incremental messaging pagination requires a separate governed contract. Privileged-role eligibility migration is separately allocated and remains with its owning work.
- No production migration or release was applied.

## References

- [Conversation read receipt](../../../../apps/web/src/lib/conversation-read-receipt.ts)
- [Foreground refresh](../../../../apps/web/src/lib/use-visible-refresh.ts)
- [Communication work](../../work/COMMUNICATIONS.md)
