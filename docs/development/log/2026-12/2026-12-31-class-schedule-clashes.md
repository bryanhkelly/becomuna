# Class sessions warn about booked teachers and closed days

Staff who place or move a class session are told first when a teacher is already teaching or booked, or the school is closed. They may go ahead, and that is recorded.

## Meaningful changes

- **One check.** The calendar's check for a busy person now answers from the list of bookings behind it (`calendar_person_bookings`), and class sessions use the same list. A closure counts when it is current and overlaps the session.
- **What is shown.** The teacher's name, and the other class with its times when the reader may schedule that class too. Any other booking says only that the teacher is already booked.
- **Going ahead.** The first request stops and lists the clashes. Choosing the button again accepts exactly those. A clash that appears in between refuses the request (`409 schedule_clash`). An accepted clash writes the audit action `class_schedule.clash_accepted` with who, when and what clashed.
- **Unchanged.** Double booking a room and overlapping a session of the same class are still refused.
- **Registrar's class schedule.** The screen said they had no access. Their role may schedule classes (`write_catalog`), and only the read was limited to learners and staff of the class. Staff who may schedule a class now read its sessions. The class roster still needs `read_learner`.
- **Time at the school.** Class schedule tabs, a teacher's sessions, duties and classes, and a person's schedule add the time at the school when its clock differs. A class card's first and last dates are days at the school.

Migration `0297-class-schedule-clashes` adds and replaces functions only. It goes before the API release that calls them: the running API keeps using functions it leaves in place.

## Verification

- `scenarios/class_schedule_clashes.sql`: private bookings, a class the reader may not schedule, repeated requests, accepted and new clashes, and the audit record.
- `class-schedule-clashes.test.ts`: a booked teacher, a closed day, moving a session, and refusals for a teacher, an outsider and another program, under the restricted role.
- In a production web build with the browser in New York and the school in Los Angeles: a registrar scheduled over a booked teacher, was stopped, and went ahead; the schedule tabs, teacher's lists and a person's schedule were opened at 390 and 1440 pixels.
- Not run: the full integration suite and the browser suite.

## Remaining work

- Creating a class with sessions and adding a teacher to a class do not warn. Both can cause a clash.
- Room supervision duties and substitutes who are not session staff are not bookings in the shared check, for classes or for appointments.
- An accepted clash is in the audit record, not on the class's History tab.

## References

- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
