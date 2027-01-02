# Names in Becomuna video

The product owner held the first two-account meeting, saw "Participant 1", and approved showing people's names to everyone in a meeting and sending them to LiveKit.

## Meaningful changes

- The join credential of events, appointments, class sessions and study groups carries the person's given and family name. The meeting already shows that name when it has one.
- LiveKit receives the name only. Room and person identifiers stay derived and opaque.

## Verification

- `livekit.test.ts` and `native-meeting-join.test.ts` check the signed name; `platform-video.test.ts` passes.
- The owner's meeting on 2027-01-02 reached LiveKit from two accounts: the room's start, both people joining and both leaving were recorded.

## Remaining work

- The full-screen meeting, approved by the owner from pictures, and the class tools inside it.
- Sound and screen sharing have not been tried in a real meeting.

## References

- [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md)
