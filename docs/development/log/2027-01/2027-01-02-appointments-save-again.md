# Appointments can be added again

Since the calendar time change of 2026-12-31 (`4a0a8277e` and `8213bbf05`), pressing "Add appointment" did nothing and said nothing. The start field was checked against a stand-in end of 9999-12-31. Working out a zone's clock looks one day further, which is the year 10000, and that stopped the form before it sent anything.

## Meaningful changes

- **The stand-in end is gone.** The same check served new and edited appointments, new organization events, rescheduling an event and changing a series, so all five are corrected.
- **A day with none after it is refused, not a crash.** `momentAt` now answers that there is no such moment, and the form shows its message.

## Verification

- Reproduced in a browser against the local production build: "Invalid time value" and no request. After the change, a learner, a platform administrator and a registrar each saved an appointment and saw it on the calendar.
- The browser regression opened this form but never submitted it. It now adds the appointment and looks for it on the calendar.
- Passed: the web calendar unit tests, typecheck and lint of the changed files.

## Remaining work

- Editing an appointment and the organization event forms use the corrected check but were not pressed in a browser.

## References

- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
