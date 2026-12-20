# Appointments belong to the person

Product owner reported on 2026-12-20 that the new appointment drawer said "This organization has no operation you can add appointments to" in the Becomuna Platform organization, and directed: "an appointment should belong to a person but can be related to an a program, etc." as in other calendar programs.

## Meaningful changes

- **Cause.** `calendars.operation_id` was required, and the rule for who may make an appointment in an operation did not count organization-wide roles. Nobody could add an appointment in an organization without an operation.
- **Migration `0155-person-appointments`.** An appointment needs no organization or operation. A person holds one calendar of their own per time zone, so travelling no longer raises "timezone is fixed".
- **Optional relation.** `relatedTo` names an organization, program or class from `GET /api/v1/me/calendar/relations`. It is a label for the participants and shares the appointment with nobody.
- **Invitees.** Without an operation, the search and the create command accept people the person shares an active operation with, organization-level staff of an organization they are also staff in, and people whose directory they read. Two guardians or two learners of one organization do not find each other through the organization alone.
- **API.** `operationId` is optional and deprecated on create, series, invitees and busy. `organizationId`, `organizationName` and `operationId` can be null on My Calendar entries and appointments.
- **Drawer.** The organization and operation choices and the blocking notice are gone. Invitees and "Related to" are optional and follow the appointment's own fields (Brentwood `c6360a4`).
- **Subscription feed.** An entry without an organization has no description. Before this, one would have failed the whole feed.

## Verification

- A fresh and an upgraded catalog match (columns, constraints, indexes, functions and grants) on a disposable in-process PostgreSQL (PGlite), where the schema was compiled by `compile_schema.py` under Pyodide.
- The built API was run against that database: create with no organization, replay and conflict, second time zone, relations, refused relation and invitee, invitation and reply, busy times, change, meeting link, cancel, series, an operation appointment from an older client, reminders and the feed.
- The drawer was used in Chromium against that API: a platform administrator saved an appointment with an invitee and a program, and one with neither; the drawer opens for a learner at 390px.
- `WS01-10` in the organization journeys gains the same cases. It needs PostgreSQL and runs in CI.

## Remaining work

- None for the release: 0155 is applied to primary ([log](2026-12-20-primary-0155.md)) and the API and web are live.
- The appointment page shows the relation but cannot change it.

## References

- [WS-CALENDAR](../../work/CALENDAR.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [New appointment in the calendar's create drawer](2026-12-20-appointment-create-drawer.md)
