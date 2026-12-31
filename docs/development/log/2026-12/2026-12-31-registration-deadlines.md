# When applications and registration open and close

Deadlines for admissions. Migration `0292-registration-deadlines`, not applied to primary.

## Meaningful changes

- **Dates for applications.** Enrollment staff set when a running program takes applications, on its Application tab. **Dates for registration.** They set the same for a class, with its registration switch. Both are typed and shown on the institution's clock. Leaving a date empty means no limit, so nothing already set up changes.
- **The database decides.** Outside the dates it refuses a new application, registration or place in line, and the page says whether it has closed or not opened yet.
- **Learners read it first.** The public program page, the program page and the class page show the closing or opening time before somebody starts. Buttons that would be refused are gone.
- **What closing does not touch.** An offered or held seat keeps its own deadline. A sent application goes on, and one sent back with a question can still be answered. An unsent one is closed; staff can still send it, which is recorded.
- **Staff after closing.** They can enroll somebody directly. Class History says it was after closing, without a name. Before opening they change the date instead.
- **Returning from a deferral.** Someone who comes back into a later class still needs the earlier one, also when staff place them, and is told which. Staff can waive it. Returning to the same class needs permission to take it again; that is now said in plain words.
- **Found on the screens.** An application the school sent back could not be sent again after closing, because the button was off. Someone whose place is put off did not see that on the program page. A held seat's time ran over its box on a phone. A draft showed staff an error instead of saying they can write once it is sent. A program's start could show a day early on its public page, and as 2026-12-30 on its own page. Raw words such as `open` and `active` now read normally.

## Order of release

Release first, under the standing rule. Existing commands change: enrollment staff may place somebody in a closed class, and a held seat can be claimed after closing. The migration adds the table `application_windows` and seven functions, replaces others with the same signatures and changes no row. It touches no notification function.

## Verification

- `registration-deadlines.test.ts` sets everything up through the API as the restricted role: no dates, before opening, open and closed, for an applicant, a stranger, someone signed out and staff; an old page and a retry; a held seat claimed late; a consent that is still required; class and program history.
- `program-pathways.test.ts` covers the return from a deferral into a class that needs an earlier one. The return to the same class was read, not run.
- `registration-dates.test.ts` covers the wording and the clock.
- Production build looked at in a browser at 390 and 1440 with synthetic people: public page, program page, class registration, application dates, class page, the enrollment queues, an application under review and a deferred enrollment. No page was wider than the screen.
- Passed: formatting and lint on changed files, typecheck, `db:verify`, `db:apply`, `migrations:check`, `architecture:check`, `features:check`, `brentwood:check`, `brentwood:pages`, 799 web, 78 SDK and 507 API unit tests, and twenty existing integration files that touch the same functions, one at a time. `docs:check` reports only the next migration id in `STATE.json`, which the coordinator keeps.
- The new API passed nine integration files on a database without this migration.
- Not run: the whole integration suite, the whole scenario runner and the browser suite.

## Remaining work

- The browser suite has no journey for these screens.
- Nobody is reminded before a closing time.
- Staff cannot join, hold or offer a waitlist seat after closing; they enroll the person directly. People already in line get no automatic seat after closing, as before.
- Whether a class open to everyone should refuse people without an accepted offer, whether SHCU takes applications, and whether one day is long enough to hold a seat are with the owner.

## References

- [Programs and enrollment](../../../product/PROGRAMS-AND-ENROLLMENT.md)
- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
