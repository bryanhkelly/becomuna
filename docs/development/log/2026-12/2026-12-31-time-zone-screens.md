# Date and time screens checked from another time zone

A production web build was opened as a learner, teacher, facilitator, registrar, site leader and guardian of a Los Angeles school, at 390 and 1440 pixels, with the browser in New York and, for the learner's calendar and Home and one teacher week, in Honolulu or Tokyo. This follows [institution time zones](2026-12-31-institution-time-zones.md).

## Meaningful changes

- **Repeated sessions.** A teacher's calendar listed each class session twice, once from the person's calendar and once from the workspace's. The two were compared by different ids, before the time zone work too. `loadPersonalCalendar` now passes on the calendar event's id, and the calendar compares that.
- **Closed days.** An all-day entry took the reader's day, so a closure in Los Angeles appeared a day early in Honolulu. It now keeps the day where it was declared, and its last day.
- **Appointment page.** An appointment made in another zone showed the organizer's clock, and its edit form named that zone while it read the reader's clock. The page and form now both use the reader's clock, with the organizer's time beside it.
- **Class staff form.** "Valid from" and "Valid until" were read on the reader's clock beside forms that take the school's. They now take the school's and say so.
- **Class schedules.** The learner's, teacher's and registrar's session lists were in no order. They now follow the date. A session that has not begun says "Not recorded" for its actual times.
- **Names.** The calendar, its create forms and the event page say "Los Angeles time" instead of `America/Los_Angeles`. A learner's schedule for today adds the time at the school.

No API, SQL or migration changed.

## Verification

- The screens above were opened again after the changes. No page was wider than its window.
- New unit tests cover a closed day read from Honolulu, New York and Tokyo, a three-day closure over the start of daylight saving time, and session order. The repeated sessions and the appointment page were checked in the browser only.
- Not run: the integration and browser suites.

## Remaining work

- Not opened: school office, exits, letters, conferences, surveys, campaigns, student care, reports, and the class creation form. The facilitator and guardian had nothing scheduled, so their dated lists were empty.
- The month, week and day views, the class schedule tabs, and a teacher's Home and a person's schedule do not show the time at the school. The class schedule and facilitated session reads would have to name the zone, and the month, week and day views have no place for it in Brentwood.
- A class card on Home shows its first and last dates on the reader's clock, so they were a day earlier in Honolulu than in Tokyo.
- For Brentwood: the closure form says "Dates use your time zone" when they use the school's, and on a phone the month view cuts off long labels.

## References

- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
