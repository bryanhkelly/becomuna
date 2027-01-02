# The class in one window

The class pages use the class tools in the meeting window, as the product owner approved from pictures ("images approved").

## Meaningful changes

- Join class joins and opens the class at once, from the class page and the calendar. There is no second button for its video.
- A learner sees the activity, answers it, raises a hand and writes messages inside the class. Joining with a room's code gives the same without camera or sound.
- Whoever teaches shows planned activities and videos, asks a quick question, shows or hides results, lowers hands, marks attendance and ends the class inside it. Showing something new closes what was open.
- A short network loss no longer closes the class over somebody.
- Brentwood `26800f96` is the approved baseline.

## Verification

- `join-and-share.test.tsx` covers a learner who joins, answers and raises a hand, and a teacher who shows, asks, lowers a hand and marks an absence with its reason.
- The browser regression journeys are updated for the new window and were not run to completion; the check level is none.

## Remaining work

- The room screen keeps its earlier page and shows no live video yet.
- Reactions, raising a hand in ordinary meetings, captions and background blur are later.
- Sound and screen sharing are proven locally, not yet between two accounts on the live site.

## References

- [Class tools in the meeting](2027-01-02-class-tools-in-the-meeting.md)
- [Classroom Connect](../../../product/CLASSROOM-CONNECT.md)
