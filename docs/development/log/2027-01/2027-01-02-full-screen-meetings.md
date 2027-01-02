# Full-screen meetings

The product owner approved the meeting room from desktop and phone pictures as the shared base for meetings and classes: "like any other zoom/teams/google meet interface".

## Meaningful changes

- Events, appointments, study groups and class sessions open the same full-window meeting, `MeetingRoom` from Brentwood, under their own title.
- Join meeting first shows the person themselves, with a choice of microphone and camera. Nobody else sees or hears them until Join now. They can join with both off, or when the browser refuses them.
- Sound starts on joining. A Turn on sound button appears only when the browser holds it back.
- The meeting shows who is speaking, everyone's name, a shared screen with its sound, and how long the person has been in it. Organizers admit or deny people who wait, and start or stop recording, from inside. Share is not offered on phones, whose browsers cannot do it.
- Someone in an event's or appointment's meeting stays in it past the scheduled end. Joining still closes at the end.
- An event saved in another time zone also shows the organizer their own time.

## Verification

- `native-media-room.test.tsx`, `event-video.test.tsx` and `event-online.test.tsx` cover the step before joining, retries with the same request, closing, and aborting when the page goes away.
- Two browsers joined a local LiveKit server through this component with test devices: each received the other's sound, picture and name; the phone-size one had no Share button; a shared screen, muting, stopping video and leaving reached the other side.
- The full browser journeys were not run.

## Remaining work

- Class tools inside the meeting wait for the owner's approval of the drawn screens.
- Sound and sharing between two real devices, and recording, have not been tried on the live site.

## References

- [Names in Becomuna video](2027-01-02-names-in-meetings.md)
- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
