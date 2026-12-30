# Teacher 360 current teaching workload

[WS-PEOPLE-LIFECYCLE-360](../../work/PEOPLE-LIFECYCLE-360.md). Follow-up candidate based on the staffing handoff candidate `eedd2eeaa0f1dd16561f9c153b64d47ac2f9e43f`, not a separate durable integration baseline.

## Meaningful changes

The person profile previously counted staff-role assignment rows, included future and completed Classes and could count a teacher who also facilitates a Class twice. Align its current teaching count with the canonical person details teaching-load read: distinct planned/active class IDs and current assignments (start inclusive, end exclusive). Keep each role assignment visible in Teaching, but describe these as assignments, not separate Classes. Show future, ended and unavailable validity honestly in the Class assignment and program placement panels. These projections do not alter authority, assignment data or any API contract.

## Verification

- All 19 person-record tests pass locally, including distinct Class counts, simultaneous roles, future and ended assignments, completed/cancelled Classes and exact interval boundaries.
- Focused changed-feature TypeScript checks use the recovered approved Brentwood archive, verified against its SHA-256, with the available SDK. The new browser assertion compares the rendered profile metric to the canonical person details teaching-load read for the existing teacher/facilitator after the staffing command. Exact-revision CI must execute this journey.

## Remaining work

The preceding staffing candidate and this cumulative candidate require both canonical checks before advancement of main. No migrations or package promotion are required. Full exact web and browser verification remains the responsibility of CI.

## References

- [Staffing handoff candidate](2026-12-29-teacher-class-staffing-handoff.md)
- [Learning and instruction](../../../product/LEARNING-AND-INSTRUCTION.md)
- [Canonical person detail teaching-load projection](../../../../packages/database/schema/forward/0142-person-record-depth.sql)
