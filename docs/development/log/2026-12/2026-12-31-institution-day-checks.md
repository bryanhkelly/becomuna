# Ages, review dates and weeks on the institution's day

These checks used the database server's day, which is UTC. At a school in the United States it turns over in the afternoon or evening, so a person counted as 18 up to eight hours before their birthday there. Follows [institution time zones](2026-12-31-institution-time-zones.md).

## Meaningful changes

Migration `0293-institution-day-checks` replaces functions with the same signatures and can go to primary before or after any release. West of UTC, a birthday now counts later than before; east of it, earlier.

| Check                                                                                                                                                                                                                                                                                    | Whose day now                                      | Which way it moves in the United States         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------- |
| Adult for: sharing contact details, study groups and joining one without a guardian's consent, private messages, buying materials alone, reading or changing one's own emergency contacts, asking for an admission reference, inviting outside guests, the adult mark on a person record | The program's, once begun at all its current sites | Adult some hours later                          |
| Minor for: roles only adults may hold, room supervision, receiving a credential                                                                                                                                                                                                          | The program's, once begun at all its current sites | Minor some hours longer                         |
| Minor by a birth date someone declared; giving one's own birth date as an adult; sign-up at 13 and at 18; asking for a child's account; adding a child                                                                                                                                   | No institution is known: once begun everywhere     | Adult, or 13, up to twelve hours later than UTC |
| Review date for official records and safety reporting                                                                                                                                                                                                                                    | The program's, once begun at any current site      | Tomorrow's date is refused in the evening       |
| Review date for safety alerts                                                                                                                                                                                                                                                            | The organization's                                 | Tomorrow's date is refused in the evening       |
| A program's weekly enrollments                                                                                                                                                                                                                                                           | The organization's                                 | Weeks begin on its Monday, not on UTC's         |

The sign-up and registration screens use the same day for an age as the server.

## Verification

- `scenarios/institution_day_checks.sql` tests eighteen today and eighteen tomorrow in a program twelve hours behind UTC and one fourteen ahead, so one of them always differs from the server's date. It covers sharing contacts, study groups and their guardian consent, emergency contacts, the adult mark on a person record, private messages, materials, adult roles, room supervision, credential recipients, official record review dates, sign-up at 13 and 18, declared birth dates, adding a child, a program with sites in two zones, and the first second of a week.
- With the server's day put back, the scenario fails.
- Changed the same way but not tested at the boundary: admission references, outside guests, and the review dates of safety reporting and safety alerts.
- Not run: the full integration suite and the browser suite.

## Remaining work

- A program's age rule at registration measures on the organization's zone, not the program's site. It belongs to registration and was left alone.
- A birth date in the future is still compared with the server's day.
- The add-a-child form compares with the reader's day, and the server decides.
- An organization can only choose Los Angeles, Chicago or New York as its time zone. A program without a physical site elsewhere takes one of those.

## References

- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
