# Weekly class sessions

Staff place a class on a weekly pattern, such as Tuesdays and Thursdays from 6 to 8 PM, see every date first and create the sessions together. Follows [class schedule clashes](2026-12-31-class-schedule-clashes.md).

## Meaningful changes

- **Preview.** A Weekly sessions tab on the class page, for staff with `write_catalog`, lists every date with closures and booked teachers marked. A date outside the class, already scheduled, without a teacher, or at a time the clocks skip cannot be chosen, and says why. Closed days start left out and can be put back.
- **Create once.** `PUT /classes/{classId}/session-patterns/{patternId}` creates the chosen dates or none. The same request again answers with what was created. The same id for something else, and the same dates under another id, are refused. A clash that was not on screen refuses the request, and accepted ones are recorded for each session.
- **Clock changes.** Each date keeps its clock time in the named zone.
- Sessions are ordinary class sessions afterwards: each is moved or cancelled on its own.
- Limits: one year and 200 sessions for one pattern.

Migration `0298-class-session-patterns` adds one table and functions, and goes before the API release that calls them. The schema tools learned the `integer[]` and `date[]` column types.

## Verification

- `scenarios/class_session_patterns.sql`: six o'clock on both sides of March 14, 2027, a skipped hour, each limit, all or none, repeats, and refusals.
- `class-session-patterns.test.ts`: preview, closure, one creation, repeats, and refusals for a teacher, an outsider and another program, under the restricted role.
- `class-pattern.test.ts`: which dates and clashes a form asks for.
- In a production web build at 390 and 1440 pixels with the browser in New York: a registrar previewed six dates at a Los Angeles school, with a booked teacher and a closure, and created five.
- Not run: the full integration suite and the browser suite.

## Remaining work

- A pattern cannot be changed or cancelled as a whole.
- A pattern does not reserve a room or attach a meeting link. Both are added to each session.
- The class creation form still offers consecutive days only.

## References

- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
