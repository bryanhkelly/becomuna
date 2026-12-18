# School closure days and due dates on calendars

## Meaningful changes

WS-CALENDAR follow-up, committed directly to main by the product owner's direction ("make all of the recommended changes"). Academic years, terms and grading periods already existed in the SIS module; the recommendation to add them was corrected to adding a read, a screen and closure days.

- **Migration `0135-calendar-closures-and-due-dates`.** Its wrapper guards the `0134-curriculum-supplier-payouts` ledger row (renumbered from 0134 when main registered the supplier payouts migration).
  - `operation_closures` (forward-owned, closed to `becomuna_app`): name, reason (holiday, weather, staff day, other), first and last day (at most 31 days), the declaring person, the number of sessions cancelled and the withdrawal time.
  - `declare_operation_closure` requires `write_catalog` in the operation. It adds an all-day entry on the operation's "School calendar" and cancels each class session that starts in the closure and has not begun, with no delivery run or supervision block, exactly as `instruction_change_occurrence` cancels one: reservations released, staff and participants cleared. The 0114 change trigger sends the cancellation notices. Replays return the first result; a different request under the same id is refused. Audited.
  - `withdraw_operation_closure` marks it withdrawn and cancels its entry; cancelled sessions stay cancelled. Audited.
  - `operation_school_calendar` reads years, terms, grading periods and closures that overlap a date range of at most 800 days in a resolved workspace operation.
  - `person_assignment_due_dates`: published assignments with a due date issued to the person's current active class enrollment, at the latest revision issued to them.
  - `my_calendar_range` adds `closure` (for people taking part in the operation, the 0073 rule) and `due` (calendar id null; start and end both the due time). `workspace_calendar_range` adds the same two sources.
  - `issue_assignment_due_reminders`: one reminder per learner, assignment and due time, 24 to 21 hours ahead. The notification class (action required), email title and email purpose (learning) functions add it.
- **API.** SIS: `listSchoolCalendar`, `declareSchoolClosure`, `withdrawSchoolClosure`. Workspaces: the `listMyCalendar` and `listWorkspaceCalendar` source enums add `closure` and `due`, with nullable calendar and event ids. The feed writes a due date as `DTSTART` only and marks due dates and closures `TRANSP:TRANSPARENT`. Both worker entry points run the due-date reminder pass after calendar reminders.
- **SDK.** The notification vocabulary registers `assignment_due`. The SDK test that compares email purposes now reads only the purpose function's body, not the whole migration file that defines it.
- **Web.** A School calendar page (navigation for any operation workspace) lists years, terms, grading periods and closures, and lets catalog managers add closures, years and terms and withdraw closures. My Calendar and the workspace calendar show "No classes" all day and "Due" entries with the Brentwood `observance` and `assignment` activities. Due reminders open Assignments.

## Verification

- The schema compiles and matches the model. The numbered chain applied through 0135 on a fresh disposable database (PostgreSQL 16).
- `organization-journeys.test.ts` passed with new checks. A registrar declares a closure on the first session day of a scheduled class: the response counts the sessions cancelled on that day, and the persisted sessions and calendar entries are cancelled. A replay matches, a changed reason is refused (409), the school calendar read returns the closure, the learner cannot declare one, the closure appears on the learner's My Calendar, and withdrawal cancels its entry. A published assignment due in 22 hours appears on the learner's My Calendar as `due`, and two reminder passes issue exactly one reminder.
- Unit tests: web 236, API 335 and SDK 71 pass. `typecheck`, `lint`, `contracts:check`, `sdk:check` and `foundation:check` pass.

## Remaining work

- 0135 was applied to primary on 2026-12-18 at 09:22 UTC (product-owner authorized; ledger checksums match the manifest). Release the API and web: the My Calendar read now returns closure and due rows, and due rows have no calendar id.
- Withdrawing a closure does not restore the sessions it cancelled.
- Guardians do not yet see their children's due dates; that is the family view in the next slice.
- No browser regression was run for the School calendar page.

## References

- [Work specification](../../work/CALENDAR.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
