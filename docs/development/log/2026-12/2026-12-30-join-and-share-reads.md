# Reads for joining an online class and sharing a record

Date: 2026-12-30. Base revision `6949c581a`. Closes the gaps listed in [the screens' entry](2026-12-30-join-and-share-screens.md) with migration `0272-join-and-share-reads`, which adds four functions and changes no table, data or existing function. Not applied to primary.

## Meaningful changes

- **Teachers to share with** (`GET /learners/{learnerId}/record-share-options`): the class and teacher pairs `share_learner_record` would accept now, each with the latest end it would accept, for the learner or a guardian whose authority covers instruction. The sharing form uses it in place of pairing three reads in the browser. A guardian no longer needs enrollment authority, and a teacher of several classes is offered for each.
- **Shares a teacher holds** (`GET /classes/{classId}/record-shares`): the caller's own shares in force in a class. The class roster shows "Shared with you until" and the time.
- **Running session** (`GET /class-sessions/{occurrenceId}/online-run`): the run a learner can join, and null for anyone else. Join class on the class page and the calendar opens the live class. Its video room is beside it as "Open video", and stays the way in when no live class is running.
- **Contact from an online connection**: the existing heartbeat route records it through a new function that accepts only the learner's own connection without a classroom device. Staff see the learner as recently seen, and activities stay open after a reload or in another tab.

## Verification

- `scenarios/join_and_share_reads.sql` passed on a disposable PostgreSQL 16 database. It shares with every offered teacher until the offered end, is refused one minute later, and is refused for each person not offered. It also covers a guardian without instruction, another teacher, a role in another organization, someone not in the session, a session in a room, and an ended enrollment.
- The browser fixture loaded on the seeds the regression uses, and the reads answered for its learner and guardian.
- Unit tests cover the form, the roster, Join class and the heartbeat.
- The integration tests and `join-and-share-browser-journey.mjs` were extended. The full browser regression (10 personas, 60 destinations, 217 checks), including this journey, and all 136 API integration tests passed before release. 0272 was applied to primary at 2026-12-30 21:56:21 UTC, ahead of the API release.

## Limitations

- The API needs the migration first: without it the heartbeat route fails for classroom devices too.
- A learner already connected on another device sees that connection when they choose Join class, and can leave it there.

## Remaining work

## References

- [Classroom Connect](../../../product/CLASSROOM-CONNECT.md)
- [Student information](../../../product/STUDENT-INFORMATION.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
