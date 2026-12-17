# Session activity reconciliation and bounded ingestion

Owner-directed continuation of WS-SESSION-ACTIVITY-MANAGEMENT, reconciled with main `15744d29` (94 registered migrations).

## Meaningful changes

- Recover the verified personal activity candidate in [PR #203](https://github.com/bryanhkelly/becomuna/pull/203); classify the newly added settings-section route using the existing coarse settings identifier without exposing section parameters.
- Serialize the rolling 120-new-events-per-minute ceiling against each session, allow exact replays without consuming capacity, reject over-limit batches atomically and return HTTP 429 with Retry-After.
- Forbid activity endpoint caching including failure responses; bound browser retry delay and discard stale-session observations.
- Add restricted HTTP/database acceptance cases for atomic rollback, concurrent competition for the final slot, free exact replay at capacity, cross-session rate isolation and revocation.

## Verification

The earlier exact PR revision `c03f579a` passed [verify and browser-regression](https://github.com/bryanhkelly/becomuna/actions/runs/49942075115); the verify log includes the executed restricted HTTP/DB persistence and replay integration test. This is evidence for that earlier revision only. Ten focused TypeScript tests passed locally after reconciliation, including route-policy completeness, retry delay and runtime session isolation; focused lint and formatting passed. The expanded PostgreSQL checks require the disposable CI environment and have not yet been executed on this revision.

## Remaining work

[WS-00 coordination](https://github.com/bryanhkelly/becomuna/issues/119) was requested for migration allocation and shared integration. The activity model remains an unallocated candidate: no primary DDL, production route registration, SDK publication or global collector activation. Institutional and anonymous collection, retention and actor-wide readback, and active-session administration remain outstanding. Website Templates integration remains deferred at owner direction.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
