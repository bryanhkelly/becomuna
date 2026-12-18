# Repeating organization events and "this and following" edits

## Meaningful changes

WS-CALENDAR follow-up, committed directly to main by the product owner's direction ("make all of the recommended changes"). It follows `0136-calendar-family-office-hours-and-links`.

- **Migration `0137-calendar-event-series-edits`.** Its wrapper guards the `0136-calendar-family-office-hours-and-links` ledger row. No new tables: an organization event is a calendar event, so its series uses the 0129 `calendar_event_series` and `calendar_series_occurrences` tables, naming the operation's "Organization events" calendar. The table comment and model meaning now cover both kinds.
  - `create_organization_event_series` checks event management in the operation and the 0129 bounds, then creates each occurrence through `create_organization_event`, so purpose, visibility, site and room rules are unchanged. Occurrence ids derive from the series, so replays are exact; a different request under the same series id is refused. Audited.
  - `organization_event_series_of` reads series facts for people who can manage events in the operation.
  - `cancel_organization_event_series_from` cancels the occurrence and every later scheduled one through `cancel_organization_event`.
  - `change_calendar_series_from` moves an appointment or organization event and every later scheduled occurrence to the new local time and length, each in its place in the pattern (`calendar_series_start`), and renames them. Appointments go through `change_my_calendar_event`, so invitees answer again when times move; events go through `revise_organization_event` and `reschedule_organization_event`, so rooms move with them. Changing from the first occurrence updates the series row. Audited.
- **API.** Workspaces: `changeMyCalendarSeriesFrom`. Organization: `createOrganizationEventSeries`, `getOrganizationEventSeries`, `changeOrganizationEventSeriesFrom`, `cancelOrganizationEventSeriesFrom`.
- **Web.** The appointment change form offers "This and following" when later appointments remain. The event planning form repeats like appointments. The event page shows the pattern and a This and following panel to change or cancel later events.
- **Fix.** `listSchoolCalendar` (0135) returned no `nextCursor`, which its collection schema requires, so the production server failed to serialize it. Found by the new browser check.
- **Browser regression.** The learner opens My Calendar, switches to the Family filter and opens the new appointment form; the registrar declares a closure on the School calendar and sees it listed.
- **Registry.** CAP-010's note that `listConferenceSeries` and `listConferenceBookings` lacked direct HTTP assertions was stale: `reference-workflows.test.ts` asserts both (API-E2E-06 and REF-05). Removed.

## Verification

- The schema compiles and matches the model. The numbered chain applied through 0137 on a fresh disposable database (PostgreSQL 16).
- `organization-journeys.test.ts` passed: changing the second of three weekly appointments an hour later with a 45-minute length moves the second and third and leaves the first; a replay succeeds.
- `launch-workflows.test.ts` passed: a three-week organization event series is created and replayed, series facts read, the second and third are renamed and moved two hours later, and cancelling from the second cancels two and leaves the first.
- `npm run test:browser` passed locally against the production build, migrated and seeded as CI does: 10 personas, 52 destinations, 173 persona-route checks.

## Remaining work

- 0135, 0136 and 0137 were applied to primary on 2026-12-18 between 09:22 and 09:25 UTC (product-owner authorized; ledger checksums match the manifest and the function definitions match a fresh migration).
- A series cannot be extended or shortened after creation.
- Changing from one occurrence on does not move the series' later occurrences that were already cancelled.

## References

- [Work specification](../../work/CALENDAR.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
