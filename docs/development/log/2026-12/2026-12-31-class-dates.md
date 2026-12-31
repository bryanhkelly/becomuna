# Dates of a class from its course

Staff set up the dates of a class from the published plan of its course, then move or cancel those that remain together. Replaces the tab from [weekly class sessions](2026-12-31-weekly-class-sessions.md).

## Meaningful changes

- **Set up.** A Class dates tab on the class page: a delivery plan of the course, a first day, one or more times for each weekday, a number of sessions or last day, a term and a room. Every date is shown with its planned session, lessons and whatever stands in the way. What is created is what was shown, or nothing.
- **The link to the plan.** `class_session_plans` keeps the delivery plan and planned session of each dated session, and whether it is in person or online. The lessons become the activities of the session.
- **Move and cancel the rest.** Together, only sessions that have not begun, with one notice for each person. Lessons move along only when asked, after the new order was shown.
- **A class without made-up sessions.** A class that meets had to start with 1 to 12 sessions of one hour on consecutive days. It now starts with none by default. A school without a calendar gets its school calendar with the first dates.
- **Busy staff.** Adding somebody to a class first says which of its sessions they are booked during.
- **Time zones.** Organization settings offered three zones. They now offer every zone of the United States and the ones the school uses, and the API takes any IANA zone.

`GET /classes/{classId}/session-pattern-check` is gone and `PUT /classes/{classId}/session-patterns/{patternId}` has a new body. Migration 0298 was never on primary, so no released client used them.

Migration `0304-class-dates` adds one table, an empty column and functions, lets one column be empty, and widens the check on `organizations.settings_timezone`. It rewrites no stored row and goes before the API release that uses it.

## Verification

- `scenarios/class_dates.sql`: clock times across the start of daylight saving time, a closed day, several sessions on one day, a room in use, moves, cancellations, one notice for each person and lessons that move along.
- `class-dates.test.ts`, under the restricted role: set up from an imported course plan, move, cancel, busy rooms and people, and refusals.
- `launch-workflows.test.ts`: a zone outside the former three is saved, and an unknown one is refused.
- Unit tests of the web application, the API and the SDK.
- In a production web build with the browser in New York and a school in Los Angeles, a registrar created a class, set up four dates from a course plan, moved two, cancelled one with its lessons moving along, and added dates again. An administrator saved Arizona as the time zone. The set-up form was looked at 390 and 1440 pixels wide.
- Not run: the full integration suite and the browser suite. The warning about busy staff was tested through the API, not in a browser.

## Remaining work

- A course that was not imported from a curriculum package has no plan to choose, so its sessions get dates but no lessons.
- Course plans do not say whether a session is in person or online, so a blended class chooses by weekday time.
- Somebody added to the staff of a class is not on the sessions that already have dates.
- A meeting link is still added to each session.
- The form that creates a class cannot explain that no sessions are needed or name the clock of its dates. Brentwood's `ClassCreation` has no text for its fields.
- Office hours are the weekly times under Conferences. They are open to every learner of the program, not to one class.

## References

- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
