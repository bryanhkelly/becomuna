# One LiveKit project for the platform, and a server that starts with settings missing

The product owner: "the env vars should not 'point' to a certain org. the vars should be for the platform not individual tenants". Migration `0318-platform-video`.

## Meaningful changes

- **Video for every organization.** Classes, events, appointments and study groups of every organization use one LiveKit project from `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`. The settings that named one organization and its account are gone, and ignored if still set.
- **Still separate.** Each organization turns video on for itself and keeps its account record, rooms, usage cap and recordings. Room and person names derive from the organization that holds the meeting, and the database authorizes every join. A signed LiveKit event belongs to the organization whose stored room it names; nothing else in it is read for that.
- **No second database login.** The API records events, closes rooms, removes people and follows recordings with its own login, which takes the new role `becomuna_api_media` for that work. The role may call five functions and read no table, and request handling cannot take it. The worker is on whenever video is, so its switch, address and database name are gone.
- **The database can sleep.** The worker looked for work every five seconds. It now looks after a request or a LiveKit event, every few seconds while there is work, and otherwise every 15 minutes.
- **Starting with settings missing.** A blank setting counts as not set. An optional service with some settings missing or unusable is off alone; before, it stopped the server. The log names the missing settings and readiness reports the service. Incomplete recording storage now turns off recording, not video.
- **Ask needs only a key.** `GLOO_API_KEY` or `OPENAI_API_KEY` without a model turns off Launch Studio's assistant and writing help, and Ask works.
- **Scanning never falls away.** With broken scanner settings no file is accepted, even with `FILE_SCANNER_SKIP=1`. Only that switch with sound settings accepts files unscanned.

## Order of release

`0318` goes to primary before the API release, which needs it. It replaces five functions that the live API cannot have called, because the login they were granted to was never made, and it changes no row. The live API keeps working after it.

It was rehearsed on a duplicate of production and applied to primary on 2027-01-01 at 21:48:31 UTC. Only the ledger changed, the functions match the rehearsal, and the live API stayed ready.

## Verification

- `platform-video.test.ts` runs the API from the three settings, with the old ones still set: two organizations turn video on, add it to their own event and join on one project in two rooms; neither manager reads, adds, joins or removes the other's video; signed events are stored under the organization that holds the room, also when the event names another; a person of one organization in the other's room and an unknown room are refused; and the API ends both rooms at a stand-in for LiveKit. The media role cannot read a table and `becomuna_app` cannot call the worker's functions.
- `optional-services.test.ts` starts the server with every optional setting blank, with incomplete groups and with unusable values. It checks which services are off, the names logged, that no value is logged, that Ask stays connected, and that broken scanner settings never skip scanning.
- `native_media_observations.sql`, `native_media_enforcement.sql` and `native_meeting_recording.sql` run with the new role and functions.
- Passed: all API integration files, all API unit tests, the whole scenario runner, `db:apply`, `db:verify`, `migrations:check`, `sdk:prepare` (the API contract is unchanged), typecheck, lint and formatting of the changed files, `architecture:check`, `docs:check` and `docs:test`.
- Not run: the browser suite, whose two removed settings and new grant are therefore unproven.

## Remaining work

- No room has been opened at a real LiveKit project, so its events, closing a room and recording are proven against stand-ins only.
- A failing worker does not turn video off. People can still join, and the log says that rooms are not being closed.
- Two API processes each look for work after their own requests; work made by another process waits for the next look, at most 15 minutes.

## References

- [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md#online-video)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Classroom Connect](../../../product/CLASSROOM-CONNECT.md)
- [Native media enforcement](../2026-12/2026-12-21-native-media-enforcement.md)
- [Meeting recording](../2026-12/2026-12-22-native-meeting-recording.md)
