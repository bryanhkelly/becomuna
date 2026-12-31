# One Work queue for staff, learners and families

Date: 2026-12-30. Base revision `08a424568`. Adds migration `0273-my-work-items`, which adds functions and corrects three attendance reads. Not applied to primary, and not yet merged.

## Meaningful changes

- **One read.** `GET /api/v1/me/work-items` returns what is waiting for the signed-in person: a page of items, soonest due first, and counts of what is overdue, for today, upcoming, or waiting without a date. The database works each item out from its source record, so an item goes when the record is done. Nothing is stored.
- **Staff** see the kinds they had before, and also grades a learner asked about, records to correct, guardians to confirm and sites asking to launch.
- **Learners** see assignments that are due, late, missing, returned or open again, and their own applications, offers and field trips.
- **Guardians** see applications and offers for a child, field trips, class changes, programs and study groups to decide, and children asking for a guardian. Anyone sees a role they were offered.
- **The Work queue page** opens for everyone, in the same layout. Home for each role and Site settings use the same read. The browser no longer gathers staff work from separate lists, or checks each class for work not handed in.
- **Refresh.** Any accepted command refreshes the lists on screen.

## Changes people may notice

- An absence notice or records transfer for a later day is under Upcoming instead of Waiting.
- Attendance counts only the learners the person may record, and only sessions that were started.
- An excuse request shows the program instead of the written reason, which can hold health details.
- A field trip that has left, or an offer that has run out, is no longer listed.

- **A refusal that depended on the plan.** Three attendance reads checked the selected workspace with a function that raises, inside a plain `WHERE`. With some data PostgreSQL ran it on other organizations' programs first and refused teachers their own sessions. A speed test on a large school found it. The reads now find the record first, and the scenario runs with other join plans too.

## Verification

- `scenarios/my_work_items.sql` passed on a disposable PostgreSQL 16 database. It covers a learner, a child, a guardian, a teacher, a registrar and a site leader; another organization, an ended class assignment, revoked roles and an ended guardianship; items leaving when their source is done; and 153 items read in pages of 1, 7 and 100. `scenarios/family_tutoring.sql` now follows tutoring through the queue, from a tutor to find to a session to confirm. Every scenario in the runner's list also passed on the compiled schema.
- The route answered over HTTP for the scenario's people on a disposable database, through a restricted login made for that run.
- Web unit tests cover the words and address of every kind, the counts, paging, and the empty and failed states.

## Limitations

- Not run: the API integration suite, the migration replay it does, and the browser regression. `family-tutoring.test.ts` and the browser steps for `/work` were updated but not run.
- Response time was not measured on a large school.
- These stay with their own reads: unread notifications, supplier bills to approve, health updates to review, assessments to take or score, requests to start a study group, and requests for an age exception. Each needs a rule or an exact address the database read cannot give yet, or holds health details.
- Brentwood has no page made for a Work queue. The page still uses the teaching dashboard's export and places its groups in the general slot.
- The menus for learners and families are unchanged. They reach the queue from Home and from search.

## Remaining work

- Apply `0273-my-work-items` to primary before the API release that reads it.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
