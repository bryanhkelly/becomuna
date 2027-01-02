# Every organization has online video

The product owner, asked to turn video on for an organization before a test: "i should not need to do this. its standard platform functionality". Migration `0319-video-for-everyone`.

## Meaningful changes

- **No first step.** Classes, events, appointments and study groups of every organization offer Becomuna video as soon as the platform's LiveKit settings are present. The record an organization's rooms and usage hang on is made with its first meeting.
- **Still theirs to turn off.** A manager can turn video off in Organization settings, also before the first meeting, and on again. Turning it off closes every open room, as before. Who may add, join and manage a meeting is unchanged.
- The settings panel says On or Turned off. "Activate" and "Revoke" are gone.

## Verification

- `platform-video.test.ts`: two organizations add and join video without turning it on, and one that turns it off is refused until it turns it on again.
- `study-groups.test.ts` and the scenarios `native_meeting_join.sql`, `organization_event_video.sql` and `study_groups.sql`.

The update was rehearsed on a duplicate of production and applied to primary on 2027-01-02 at 08:58:34 UTC. Its functions match the tested ones, no account record was added or changed, all 11 organizations have video, and the live API stayed ready.

## Remaining work

- No meeting has been held on the real LiveKit project yet.

## References

- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Classroom Connect](../../../product/CLASSROOM-CONNECT.md)
- [One LiveKit project for the platform](2027-01-01-platform-video-and-optional-services.md)
