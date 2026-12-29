# Study group notices and online meetings

Date: 2026-12-29. Issue #70. The product owner directed: "yes, build the notifications and online meetings in main".

## Meaningful changes

Migration `0243-study-group-notices-and-video`, with the API, SDK and web changes that use it.

- **Invitations.** A learner is told when they are invited, and whether a guardian has to agree first. Accepting, declining, removal or closing the group clears the notice.
- **Permission.** A child's guardians are asked when the child is invited, when the class's policy is published after the invitation, and when a guardian is linked to the child later. One guardian's answer clears the request for all of them, and the learner is told they can take part.
- **Sessions.** Members are told when a session is scheduled, moved or cancelled, and reminded a day and an hour before. Guardians are told about members who are not known to be adults. These use the calendar's existing notices, reminders, email preference and push rules.
- **Online meetings.** The class's teaching staff add Becomuna-hosted video to a session, remove it and present in it. Members who may take part join from 15 minutes before the start until the end. It uses the rooms, usage limits and enforcement of class sessions, events and appointments. The personal calendar marks the session as online.
- **Leaving ends the call.** When a member leaves or is removed, or permission is withdrawn, an open connection is revoked and the media worker removes them from the room.

The release goes before the migration: the calendar can report a new kind of online meeting. Until the migration is applied the video section stays hidden.

## Verification

- `scenarios/study_groups.sql` covers the notices, who receives them, joining, refusals and revocation under the restricted role.
- `study-groups.test.ts` runs the journey through the API and SDK, video included, with a synthetic hosting account.
- The browser regression schedules an online session as a teacher, and opens the invitation notice and the session as a learner. No step joins a room, so no provider was called.

## Remaining work

- Hosted video needs the LiveKit project and account binding in production (#212).
- Study group meetings cannot be recorded, and a Zoom or Teams link cannot be attached to one.
- Guardians receive session notices only if they hold the guardian role, as for every guardian notice. A guardian being linked to an invited child is asked for permission either way.
- Ending a class enrollment stops later joins but does not end a call in progress, as for class sessions.
- Reporting on study group activity for learners and teachers (#70).

## References

- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Roles and study group permission](2026-12-28-roles-study-group-permission-and-password-upgrades.md)
