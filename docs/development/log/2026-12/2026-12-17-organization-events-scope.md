# Organization events leave registration out

## Meaningful changes

This corrects [organization events](2026-12-17-organization-events.md) on branch `claude/youthful-bohr-u4x5ai`. The product owner agreed that event registration, waitlist and attendance are out of WS-CALENDAR. Class registration, waitlists and session attendance already exist under WS-REGISTRATION and WS-ATTENDANCE, and they are tied to Class enrollment.

Candidate migration `0098-organization-events` no longer adds `capacity`, `registration_opens_at` or `registration_closes_at`, and the event record no longer reports a registration count. The create and revise commands, the API body and record schemas, the OpenAPI contract and the SDK dropped those fields. The manifest pins the new model and artifact checksums. Slice 3 is withdrawn in the [work specification](../../work/CALENDAR.md). If events later need answers, the plan reuses the personal-appointment participants from 0073.

## Verification

The schema compiles and matches the model. The numbered chain applies 0098, the synthetic seed loads, and fresh, upgraded and compiled catalogs match. The same rolled-back runtime pass, with only the session check stubbed, ran create, replay, revise, publish, reschedule with a room move, list, get and cancel, and recorded five audit actions. `db:verify`, `contracts:check`, `sdk:check`, `typecheck`, `lint` and `format` pass. No committed tests and no canonical CI.

## Remaining work

Unchanged from the corrected entry, without slice 3.

## References

- [WS-CALENDAR](../../work/CALENDAR.md)
- [Organization events](2026-12-17-organization-events.md)
- [Development coordination](../../README.md)
