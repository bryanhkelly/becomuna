# Organization events: records and organizer commands

## Meaningful changes

WS-CALENDAR slice 2 on branch `claude/youthful-bohr-u4x5ai`, after slice 1 (`ba81a6a`). Candidate migration `0099-organization-events` follows candidate 0097. Both numbers still need WS-00 allocation.

**Record.** Organization events extend the existing `interest_events` record and its `calendar_events` occurrence. There is no new events table. The record gains:

- Purpose: recruitment, community or organization.
- Visibility: public, members or invited.
- Publication state: draft or published.
- Description, site, organizer, capacity, a registration window, and a revision.

Existing Launch recruitment events read as published public recruitment events through column defaults. Each event lives on a shared operation calendar keyed by operation and time zone.

**Rooms.** An event's room is a `resource_reservations` row, so the 0097 exclusion constraint applies.

**Authorization.** The new `write_event` permission is granted to teachers, the same way they received `write_conference`. Organization administrators and site leaders organize through `manage_organization`. Registrars and learners do not organize events.

**Commands.** All commands run in `becomuna_auth`:

- **Create** makes a draft. Replaying the same id with the same payload returns the event; a different payload conflicts. It refuses past events, invalid time zones, rooms outside the operation, and occupied rooms.
- **Revise** changes title, description, visibility, capacity and registration window against an expected revision. Capacity cannot drop below current registrations.
- **Reschedule** changes times and room against the expected current times. It moves or releases the reservation.
- **Publish** and **cancel** use an expected revision. Cancellation cancels the reservation and keeps registrations as history.

Every change is audited as `organization_event.*`. Organizer list and get return nothing outside the actor's authority.

**API.** The Organization module adds `listOrganizationEvents`, `getOrganizationEvent`, `createOrganizationEvent` (PUT), `reviseOrganizationEvent`, `rescheduleOrganizationEvent`, `publishOrganizationEvent` and `cancelOrganizationEvent` under `/api/v1/organization-events`, scoped to the selected workspace. OpenAPI and the SDK were regenerated.

Drafts stay off My Calendar and My Events. Both reads show community events only through a registration, and no registration command exists yet. Slice 3 must refuse registration for drafts.

## Verification

The product owner directed that testing not be the focus, so this is limited.

- The schema compiles and matches the model.
- The numbered chain applied 0098. The synthetic seed loaded, and fresh, upgraded and compiled catalogs match.
- In a rolled-back transaction on the seeded database, with only the session check stubbed, every command and read ran once:
  - Create, replay and conflicting replay.
  - Room double-booking refusal.
  - Stale revision and stale time refusals.
  - Revise; publish and its replay; reschedule with a room move; list and get.
  - Cancel with room release, and its replay.
  - All five audit actions were recorded.
- `status:repo`, `foundation:check`, `contracts:check`, `sdk:check`, `lint`, `format` and `typecheck` pass.

Not done: no committed scenario or integration test, no authorization or denial proof under the restricted runtime role, no canonical CI run.

## Remaining work

- WS-00 allocation for 0097 and 0098.
- Committed scenario and HTTP evidence, including denial for non-organizers.
- Canonical CI, merge, and separately authorized primary application.
- Slice 3: registration, waitlist and attendance; person registrations in `listMyEvents`.
- Slice 5: the organizer and public screens.

## References

- [WS-CALENDAR](../../work/CALENDAR.md)
- [Room reservation exclusion](2026-12-17-room-reservation-exclusion.md)
- [Organization events migration](../../../../packages/database/schema/forward/0099-organization-events.sql)
- [Capability registry](../../../capabilities/registry.csv) (CAP-017)
- [Development coordination](../../README.md)
