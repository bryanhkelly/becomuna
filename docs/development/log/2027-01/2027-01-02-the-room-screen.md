# The room screen

The last of the four class screens the product owner approved from pictures.

## Meaningful changes

- The classroom display shows the activity large, the people in the class video and a code to scan, scaled to the screen.
- `native-media-join` takes `roomScreen`. Whoever teaches then gets a credential that only watches, named Room screen; anyone else is refused.
- The pairing code never opens the video, because learners scan the same code. A screen that is not signed in shows the activities only.
- The screen plays no sound, so a teacher using one computer does not hear the class twice.

## Verification

- `native-meeting-join.test.ts` covers the watch-only credential and its refusal. `join-and-share.test.tsx` covers the screen without video.
- The screen was reviewed as pictures at 1280 and 1920 wide. It has not been tried with live video yet.

## Remaining work

- Reactions and raising a hand in ordinary meetings, then captions and background blur.

## References

- [The class in one window](2027-01-02-the-class-in-one-window.md)
- [Classroom Connect](../../../product/CLASSROOM-CONNECT.md)
