# WS-ATTENDANCE parity slice — 2026-12-15

Revision `8dcc0e73` on `main` after PR #168 (checkOutRoomPresence HTTP) and PR #169 (registrar admission consumers).

## Integrated this slice

- **PR #168** merged to `main`: disposable HTTP journey for `checkOutRoomPresence`.
- **Web — supervision block learner presence**: `SupervisionLearnerPresence` on teaching dashboard room assignments (`checkInRoomPresence` / `checkOutRoomPresence` via SDK).
- **Web — facilitated session**: verification window and persisted attendance revision readback on facilitator console.

## CAN OS → Becomuna gap lens (CAP-008 / attendance)

| Layer | Present on main | Operational gap |
| --- | --- | --- |
| Database | Session attendance, verification, daily roster, advance notices, physical presence | None for scoped scenarios; no new migration in this slice |
| API | Full mutation surface including supervision presence and verification reads | `listSupervisionBlockPresenceRoster` (0087) lists eligible session learners and open presence per block |
| SDK | Generated paths for all attendance/presence operations | Consumers catching up in web |
| Application | Facilitator, site session, personal advance/daily, operations roster panels | Supervision console uses roster-backed check-in/out (no manual UUID entry) |
| End-to-end | HTTP + database scenarios for core flows | Browser acceptance for facilitated verification receipt still separately owned in WS-ATTENDANCE acceptance note |

## Out of scope (separate owners)

Launch Studio M2/M3, migration 0076 correction work, Programs and Admissions implementation (PAP slice 2+).

## Limitations

No primary migration applied. Canonical CI not re-run locally (no disposable Postgres on agent VM).