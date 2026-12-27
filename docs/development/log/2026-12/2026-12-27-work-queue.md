# December 27 — One Work queue for staff, and announcements inside the class

Date: 2026-12-27. Product-owner directed: step 4 of the approved [placement map](../../intake/product-cohesion/PLACEMENT-MAP.md), except recording class completion. No migration, API or generated contract changed. The owner directed the merge to main ("merge step 4 to main once it's done").

## Meaningful changes

- `/work` is one page for teachers, facilitators, registrars and site leaders. It lists what is waiting, grouped by kind, and each item opens where the work is done. It is second in the menu for teachers, registrars and site leaders; facilitators open it from Home.
- Teachers see work to grade, grades to release, attendance not recorded and room duties. Facilitators see the last two. Registrars see applications, absence notices, excuse requests, class changes and records transfers. Site leaders see unfinished setup, website changes that are not published, and days in the last week with missing attendance.
- Each Home shows one line for each kind of work and opens the queue. A single item opens directly.
- `/teaching/gradebook` and `/teacher/gradebook` redirect to the queue. Each class keeps its own gradebook. Someone who scores but does not teach finds their class gradebooks on the queue.
- Announcements are a tab in the class for its teachers and learners, instead of a button in the header. `/classes/:classId/announcements` still works, because notifications open it and guardians have no class page.

## Limitations

- **Class completion is not included.** The app role cannot read which completion policy a class uses, and recording requires `write_enrollment`, which teachers do not hold. It needs a database change and an owner decision.
- The queue is assembled from existing reads with fixed limits: 20 classes, 10 ended sessions from the last 14 days, 10 sites and 200 records in each list. Past a limit the count says "at least".
- Attendance is checked only for sessions the person facilitates, because that is the only list of a person's sessions the API returns.
- Class changes and records transfers open their list, not the single request.
- An absence notice or excuse for a learner outside the registrar's directory shows "A learner outside your directory", because those reads return only an id.
- A declined launch approval appears as unfinished setup, not as its own item.

## Verification

- Passed locally on the merge with main at `d6f196de` (Node 22, not the pinned Node 24): 454 web tests, web typecheck, lint, formatting, web production build, architecture, migration and documentation checks, and `brentwood:check`, `brentwood:test`, `brentwood:pages` and `brentwood:audit`.
- `web-browser-regression.mjs` passed in full on a disposable PostgreSQL 16 database (CI uses 18), with 10 synthetic personas. New journeys: a learner submits work, the teacher finds it on Home and in the queue, grades and releases it, and it leaves the queue; a session without attendance is listed; the old gradebook address opens the queue; a registrar opens a family's class change from the queue; a teacher posts in the announcements tab and the learner reads it; a learner cannot open the queue.
- The run used the container's installed Chromium and still paused after each Program Studio step. After it, one group title changed wording.
- The browser fixtures give the synthetic teacher a grading grant for the synthetic learner, and add one ended session.
- Not covered by a browser journey: absence notices, excuses, records transfers, and attendance gaps with real data. Unit tests cover how they are listed.

## Remaining work

- Confirm the deployed release separately from the merge.
- Class completion, after the owner's decision.
- Steps 5 to 8 of the map.
- A plan for private messaging, guardian access and Safety alerts, which need database changes and their own approval.

## References

- [Work groups](../../../../apps/web/src/lib/staff-work.ts)
- [Work reads](../../../../apps/web/src/lib/staff-work-queries.ts)
- [Unit tests](../../../../apps/web/tests/staff-work.test.ts)
- [Browser journeys](../../../../scripts/web-browser-regression.mjs)
