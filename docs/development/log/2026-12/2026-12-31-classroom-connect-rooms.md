# Classroom Connect rooms, substitutes and recovery

An instructor and the people in the rooms can run one class session from start to finish, also when a connection drops or somebody is replaced. It works with an outside meeting link and never says that a room is on a call.

## Meaningful changes

- **Rooms of a session.** A class session can reserve rooms at several sites. Whoever schedules the class puts a person in charge of each room and learners in a room or online; the next sessions keep the last places. Where a minor is expected, a person in charge needs the existing approval as room supervisor.
- **Session page.** The instructor sees every room; a person in charge sees only their own room and its learners, from a day before the session until two days after. Attendance and answers can be recorded per room. Rooms report their connection, equipment and need for help, with who said it and when. A report older than 15 minutes is marked as old.
- **Two defects corrected.** Only a person named "facilitator" could open a session page or run, and attendance needed a grant for each learner that nothing issues. Teachers and instructors of the session now do both. Attendance is written by the people who may read it. The site roster and the Work queue follow the same rule: whoever leads a session finds its learners there and may record, and a finished session with learners left waits for each of them until it is done.
- **Substitutes.** Whoever schedules the class replaces the teacher of one session, before or during it. The substitute gets that session, not the class or its grades. Both are told. Teaching as a substitute and running a room count as booked when a class is scheduled.
- **Recovery.** Attendance marks made without a connection wait on the device, say so, and are sent once with the same ids. Whoever led a session that could never be opened records within 14 days when it took place, then takes attendance. A supervised session is excluded.
- **Rooms compared.** A Rooms tab in the class workspace gives its teachers attendance, answered questions, average grade and reported trouble per room and for the class, from the latest 40 finished sessions.

Migration `0306-classroom-connect-rooms` adds four tables and functions and changes no stored row. Release first: existing commands accept people and times they refused before. Until it is applied, the session page works as before without the rooms; substitutes, late records and the comparison answer with an error.

`learner_class_positions` (migration 0296) was missing from the private tables in `verify_schema.py`, which made `db:apply` fail. It is listed now.

## Verification

- `classroom-connect-rooms.test.ts` and `session-substitutes.test.ts`: complete sessions over HTTP under the restricted role, with refusals for another room's learners, somebody replaced, learners, a scheduler where only the class's teachers may read, and another organization.
- `session-attendance-roles.test.ts`: a teacher, an instructor and a facilitator record, and see the same in the site roster and the Work queue, with a teaching role and no grant for any learner. An assistant, a tutor, a grader and a teacher of the program who is not in the session are refused.
- `scenarios/classroom_connect_rooms.sql`: how long a room's learners are visible, what an ended approval, place or role takes away, and who counts as booked.
- `session-rooms.test.tsx` and `class-room-measures.test.ts`: marks kept through a lost connection, a refused mark, a substitute who is booked, a late record, and the wording of numbers.
- `my_work_items.sql` and `attendance-site-verification-scenario.sql` expected attendance by a grant for each learner. They now expect it from whoever leads the session, and that it ends with the role.
- Also run: the integration tests for instruction delivery, launch and room actions, schedule clashes and room supervisors; the web, SDK and API unit tests; lint, type check, schema, migration, documentation, architecture and Brentwood checks. The documentation check reports one difference: `STATE.json` still names 0301 as the next migration, which the coordinator updates.
- Not run: the full integration suite and the browser suite.

## Remaining work

- Not looked at in a browser.
- Somebody who no longer teaches a class still leads its earlier sessions for attendance while they hold the teaching role; only the Work queue leaves them out. There is also no time limit outside supervised sessions, and nothing stops staff who are learners in the session from recording themselves. These wait for the combined attendance rules.
- A supervised session still needs a reason for each attendance entry. A change to make it optional waits for the product owner's confirmation.
- Substitutes and people running rooms find the session under their sessions and through a notice; the personal calendar still shows teaching from the class's own staff only.
- A person who selected one site does not find a session whose rooms are at several sites until they choose all sites.
- Explanations typed while disconnected are not kept on the device; only the marks are.
- Somebody whose teaching role covers one site only does not lead sessions: the shared permission check has no rule for a teaching role at a site.
- The site roster still leaves out blended and online sessions, and sessions with rooms at several sites.
- Whether an instructor may arrange their own substitute or room staff is the product owner's decision. Today only people who schedule the class do.

## References

- [Classroom Connect](../../../product/CLASSROOM-CONNECT.md)
- [Traceability](../../work/CLASSROOM-CONNECT.md)
