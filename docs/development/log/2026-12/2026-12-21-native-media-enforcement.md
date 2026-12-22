# Native media enforcement at LiveKit

Date: 2026-12-21. Product owner directed: "do 2-7" (item 2: removing video, cancelling an event or revoking the account must end the room at LiveKit, not only in Becomuna's records).

## Meaningful changes

- **Migration `0168-native-media-enforcement`.** It adds `native_media_enforcements`, a queue of what must no longer be live at the provider: one `close_room` per room instance and one `remove_participant` per connection intent, each with its reason, attempts and completion.
- **Worker functions.** `claim_native_media_enforcements` and `complete_native_media_enforcement` run only as `becomuna_realtime_worker`, scoped to one provider connection.
  - Claiming first queues rooms closed in Becomuna, rooms whose provider connection is no longer active, rooms whose video was detached, rooms whose calendar event is cancelled, and revoked connections in rooms that stay open. Only rooms created in the last seven days count.
  - It then leases pending work. A lease lasts 30 seconds and the backoff doubles up to ten minutes; work stops after 20 attempts.
  - No existing table or function changes, so it may be applied before the API release.
- **LiveKit room service.** `apps/api/src/foundation/livekit-room-service.ts` calls LiveKit's Twirp room service (`DeleteRoom`, `RemoveParticipant`) with a 60-second token scoped to that one room. A room or participant the provider no longer has counts as done.
- **Enforcement loop.** `apps/api/src/modules/resources/native-media-enforcement.ts` claims work every five seconds and calls LiveKit, then completes what succeeded.
  - It runs in the API process with the restricted receipt worker database. It starts only where `BECOMUNA_LIVEKIT_RECEIPTS_ENABLED=1` and the worker target are configured.
  - Several API instances are safe, because the database leases each item to one claimant.
- **Docs.** The Classroom Connect and scheduling domain documents state the rule.

## Verification

- `db:verify` matches the logical model and `migrations:check` agrees with the register once the next manifest id moves to `0166`.
- **Database scenario.** `native_media_enforcement.sql` covers:
  - privileges: the application cannot claim or complete, and the worker cannot read the table;
  - the invalid limit;
  - the closed room's `room_closed` close and the revoked connection's removal; a kept connection is not removed;
  - the lease not being handed out twice;
  - idempotent completion that is scoped to the provider connection;
  - a cancelled event's `event_cancelled` close, with no new removal for a closing room;
  - the 20-attempt stop.
- **API unit tests.** Six tests cover the token, the Twirp requests, treating a missing room or participant as done, provider failures, refused foreign names, the pass and the loop.
- **REF-07E integration.** After the organizer removes the event video, a pass on the real restricted worker role closes that room at a recording LiveKit stand-in and completes it.

## Remaining work

- Production needs `BECOMUNA_LIVEKIT_RECEIPTS_ENABLED=1`, `LIVEKIT_RECEIPT_DATABASE_URL` and `LIVEKIT_RECEIPT_DATABASE_NAME` for the `becomuna_realtime_worker_runtime` login. Without them nothing is enforced at LiveKit, and connections still end only when their credentials expire.
- Nothing yet has been tried against the real LiveKit project.

## References

- [Organization event video](2026-12-21-organization-event-video.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [0168 migration](../../../../packages/database/schema/forward/0168-native-media-enforcement.sql)
