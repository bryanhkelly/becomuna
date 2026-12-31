# Attendance by the people who hold the session

Date: 2026-12-31. The product owner approved the [curriculum to classroom design](../../intake/curriculum-to-classroom/DESIGN.md) with "approved, start with the attendance fix", set the correction deadline to four days, and asked that fixtures stop "doing things outside of the system and apis". Based on main at `59f880e5`. Built on the design's branch and not merged.

## Meaningful changes

Migration `0292-session-staff-attendance` (a provisional number, release first) and its API and screens:

- A teacher, instructor or facilitator on a session's staff records and corrects its attendance with only their own role, while they are assigned to the class, until 96 hours after the session ends. One function decides this for every attendance read and command, the Work list included.
- A registrar, an administrator or the site's leader corrects it at any time. Nobody records their own.
- A facilitated session still needs its exact run. In this version it also needs a reason for each entry, which is to go: see [Where the rules come from](#where-the-rules-come-from).
- `GET /api/v1/class-sessions/{occurrenceId}` reads one session for the people on its staff.
- "Add a supplement" is off the curriculum page until teacher additions are built. It saved only a title that no screen showed. The operation stays.

`fixtures/instruction_delivery.sql` is deleted. `support/delivery.ts` does its work through the API: real roles, rooms, classes, approved room supervisors, the device policy and pickup collectors. `instruction-delivery.test.ts` now writes nothing directly either: it had also inserted a custody hold and a birth date. The office and the teacher are now separate people, as they are in a school. The only other user of the file was `run_scenarios.py`, for the classroom rehearsal media scenario, which now makes the role and room it needs.

## Where the rules come from

| Rule                                                         | Source                                                                                                                                                                                                                                |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The session's staff record it with no grant for each learner | Section 8 of the design, approved by the product owner on 2026-12-31: "approved, start with the attendance fix". Earlier the owner wrote "yes, room facilitators take attendance"                                                     |
| Four days to correct                                         | The product owner on 2026-12-31: "should be 4 days. what about something happening on friday". It is counted as 96 hours from the end, so a Friday class closes at the same time on Tuesday                                           |
| The office corrects afterwards                               | Section 8 of the approved design                                                                                                                                                                                                      |
| Nobody records their own                                     | Not stated by the owner. Added here as a safeguard                                                                                                                                                                                    |
| A reason for each entry                                      | An existing rule, kept by the design. The integration coordinator reports that the owner has since said no entry needs a reason, facilitated sessions included. The coordinator removes it when combining this with Classroom Connect |

## What the wider role allows

`room_facilitator` gains `manage_delivery`. Where the role exists, the migration adds one `role_permissions` row. It changes no person's role assignment, but everyone who holds the role gets the permission. Every database function that checks it also asks for a place on that session's or class's staff, so with it a facilitator can, only where they are on the staff:

- open, run and finish the session, plan and release its activities, rehearse it, and use its conversation;
- record and read its attendance, and join its online meeting;
- manage the class's study groups and see their meetings on the calendar.

It does not let them schedule or cancel sessions, reserve rooms or assign staff, which need `write_catalog`, or lead class discussions and messages, which need a teacher or instructor.

## What the fixture was hiding

It gave its teacher a role with six permissions that no real role holds together.

- Neither the teacher nor the room facilitator role could record session attendance.
- A room facilitator could not open, run or finish a session.
- A teacher's link to a session opened an empty page, because the page only looked among facilitated sessions.
- The office could not correct the attendance of a session it was not on the staff of.
- A new school has no calendar, so its first class session was refused. The calendar is now made when it is first needed.
- An administrator of the whole organization could not reserve a room, because the command asked for a site they had no way to name. The room's own site is now used.

## Verification

- `session-attendance.test.ts` founds a school and does everything through the API: a teacher and a room facilitator with only their own roles record and correct; an assistant, another teacher, another school and a learner are refused; the office corrects; ending the assignment ends it. It and `instruction-delivery.test.ts`, `room-supervisors`, `launch-and-room-actions`, `learning-journeys`, `curriculum-planned-work`, `family-tutoring`, `private-messages`, `study-groups`, `school-office`, `organization-journeys`, `institution-time-zones`, `programs-enrollment` and `launch-workflows` passed on a disposable PostgreSQL 16.
- The API reads the deadline as exactly 96 hours after the session's end. That recording stops then was checked by moving a run's times inside a rolled-back transaction, and by the site verification scenario with a session four days old.
- `db:scenarios` passed. Six scenarios changed. The work list and site verification scenarios now use the real roles instead of a grant for each learner, and the second also checks the office after the deadline. The role inventory lists the new permission. The time zone scenario expects a school calendar where it expected a refusal. Two set up what they need themselves, by code instead of by fixed id or from the deleted fixture.
- Web and API unit tests, type checks and lint passed.
- The scripted browser regression on the production build passed through the teacher's session page (record and correct), the Work list, and the journeys up to join and share. It stopped at the minor accounts journey, where the second test server with email did not become ready in this container. That journey and the class staffing steps after it did not run.
- Not exercised: the remaining integration suites and CI.

## Remaining work

- The Classroom Connect work, not merged, changes the same attendance commands. The integration coordinator decides which version stays and gives the migration its number. `session-attendance.test.ts` and `instruction-delivery.test.ts` state the rules either version must meet.
- The lesson guide is on the teacher's class page already. It joins the session page after Classroom Connect merges, because that work is editing the page.
- A session nobody opened during its scheduled time cannot have attendance recorded. The design's phase 4 covers it.
- The office corrects online sessions through the API only. The Attendance page shows sessions held at a site.
- A person whose teacher or facilitator role is given at one site, not for the program, still can't be placed on class staff.

## References

- [Attendance](../../../product/ATTENDANCE.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Test architecture standard](../../../engineering/TEST-ARCHITECTURE-STANDARD.md)
