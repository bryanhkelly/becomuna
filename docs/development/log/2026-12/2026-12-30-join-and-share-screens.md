# Screens for joining an online class and sharing a record

Date: 2026-12-30. Base revision `ace397691`. Gives migration `0270-online-join-and-learner-record-sharing` its web screens. No API, database or Brentwood change.

## Meaningful changes

- **Sharing a record**: My Learning, Records, has "Sharing with teachers". A learner of any age picks a teacher of a current class and an end time, sees what is shared and until when, and takes it back after confirming. A guardian whose relationship covers instruction has the same on the child's My Family page.
- **Join class, class page**: the class Overview has an "Online class" panel. It shows Join class while the API says the learner can join, and otherwise when the next session starts or that no room is open yet. Becomuna video opens on the Schedule tab; a link to another service opens in a new tab.
- **Join class, calendar**: a learner's online class entry offers Join class on the same condition. Before, it went by time alone and only worked for links to other services.
- **Join class, Classroom Connect**: with a link that names the run, an enrolled learner joins a running online class without a code or device. A blended class offers this until a code is entered.

## Verification

- Unit tests: `record-sharing.test.ts`, `online-class.test.ts` and `join-and-share.test.tsx` (share, take back, expired, refused, room open and closed, joining online with a retry).
- `join-and-share-browser-journey.mjs` covers sharing, taking back, expiry and refusal with the teacher's roster read each time, and joining from the class, the calendar and Classroom Connect. The full browser regression (10 personas, 60 destinations, 217 checks), including this journey, and all 136 API integration tests passed before release.

## Limitations

- No learner read returns the id of a running session, so the class page and calendar open the video room but cannot start the 0270 connection. Activities and chat need the facilitator's link.
- The device heartbeat refuses a connection without a classroom device. The page relies on the classroom state instead, in the tab that joined; in another tab activities stay paused. Staff do not see such a learner as recently seen.
- A teacher has no read of the shares they hold, so no screen shows them the status or end time. The learner is on their class roster while the share lasts.
- A guardian is offered only the first class of a teacher who teaches the child in several, and none unless the relationship also covers enrollment.

## Remaining work

- Add the run to the learner's session read, a read of the shares a teacher holds, and a read of the teachers a class enrollment may be shared with.

## References

- [Classroom Connect](../../../product/CLASSROOM-CONNECT.md)
- [Student information](../../../product/STUDENT-INFORMATION.md)
