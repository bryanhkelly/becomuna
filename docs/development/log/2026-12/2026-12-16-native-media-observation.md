# Signed native media observation projection

## Meaningful changes

Normalize signed LiveKit room start/finish and participant join/leave/connection-aborted events into minimal account-bound evidence. Preserve provider room and participant SIDs, opaque identities and timestamps; reject malformed canonical-correlation events and ignore unsupported or unrelated rooms only after signature verification. Stable normalized signal hash differentiates changed replays from harmless transport metadata; raw delivery digest remains evidence and no private payload is returned. A provider room-finishing event is not a business session closure, and a participant connection is not attendance.

## Verification

Added signed actual JWT tests for scope, replay, privacy, malformed input, foreign rooms, unsupported events, room finish and wrong signing project. Local focused suite passed 14/14; canonical PostgreSQL 18.7 compiled-schema application and resource grant/meeting rollback scenario including receipt replay, wrong owner, unknown participant, app-role denial and no lifecycle mutation passed. Canonical CI is required. Adds an unallocated append-only receipt table and owner-only SQL command/scenario to the existing rollback rehearsal; correlates account, room and participant, preserves the original body digest, and rejects conflicting replay. No runtime worker grant, HTTP endpoint, application activation or production migration.

## Remaining work

Coordinate with WS-00 on logical model/migration allocation and a restricted callback worker identity; register the durable receipt command and bounded raw-body endpoint only after worker-role tests. Provider room/participant revocation and real two-client Cloud acceptance remain. Owner confirmed a Cloud project is not yet present. Age policy deferred.

## References

[LiveKit webhook protocol](https://docs.livekit.io/intro/basics/rooms-participants-tracks/webhooks-events/); [workstream #212](https://github.com/bryanhkelly/becomuna/issues/212).
