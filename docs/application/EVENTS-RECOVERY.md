# Event screen recovery — calendar and event operations

Reference: CAN OS `src/routes/calendar.tsx`, `src/routes/operations.interest-events.tsx`, `src/routes/operations.interest-events_.new.tsx`, `src/routes/operations.interest-events_.$eventId.tsx`, `src/routes/interest-event.ts`.

## Connected application surface

- Calendar event type filtering and an authenticated event detail route. Details resolve from the existing authorized calendar collection, never from a guessed identifier.
- Exact Class destinations for scheduled Class events, facilitator session and conference links. No alternate event store.

## Backend dependencies before event administration screens can be accepted

The current OpenAPI has POST `/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/interest-events`, which associates an existing calendar event ID and optional deployment with a title. It does not itself create a timed calendar event or provide a directory, detail projection, public registration, attendance or lifecycle commands. The existing virtual-meeting association command likewise requires an existing event.

Recover using the canonical calendar and interest-event entities, not a parallel event system. Coordinate database/API owners to confirm existing commands and add missing authenticated list/detail, create/reschedule/cancel, audience/invitations and RSVP/attendance capabilities, plus authorized public/invitation-only registration where required. Validate site/program/deployment scope, timezone, replay, visibility, and corrections. Once supported, wire independent Events directory, create/edit, detail, participant/attendance and registration screens outside Launch Studio. Calendar should consume the same authorized event facts.

General event creation and interest-event management remain blocked until those contracts are available. Calendar month/week/day and personal event composer are not claimed as restored.
