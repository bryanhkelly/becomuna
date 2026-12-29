# The bell shows the message, the child and who asked

Base revision: `8528ad8c`.

## Meaningful changes

The product owner decided on December 29, 2026 that in-app notices were still too vague: their reader is signed in and may already open what the notice is about. The rule is now that whoever may open a thing is told what it is.

- `listMyNotifications` adds `learnerName`, `preview`, `day` and `startsAt` to the optional `context`. The communications module still reads everything through functions that decide what this reader may open. Payloads hold only ids, and there is no migration.
- A message shows its writer, their initials and the start of the text. Messages of one conversation from the same day are grouped.
- A guardian is told which child was absent, visited the nurse, was graded, or has a changed enrollment, requirement, application, excuse or conference.
- Staff are told which child or student a safety alert, custody request, health update or application is about, and who asked to lift a custody hold or reported a message.
- An organization alert shows its title and text, and a study group notice its group.
- The reply to a child's own safety alert says only "New message".
- A read that refuses the reader rolls back to a savepoint, so the notice keeps its general text and the feed still loads.
- Email and push are unchanged.

## Verification

- Integration suites passed on a disposable PostgreSQL 18 through the generated SDK: private messages, child safety, study groups, reference workflows, programs and enrollment, learning, organization and communications. They assert the message text, alert, conference, applications on both sides, study group and permission request, grade, absence, excuse, health update and visit, custody request, message report, and that a child's own reply notice carries nothing.
- Workspace unit tests, type checks, lint, formatting, and the repository checks passed locally.
- GitHub CI and the browser regression have not run on this revision, and nothing is deployed.

## Remaining work

- A collapsed group in Brentwood's `NotificationFeed` shows the newest message's text but no initials, unread mark or direct link. That is a Brentwood change.
- Report card, credential, support referral and decided custody notices, and a guardian's class session notices, stay general: their payloads do not say whom they are about. They need a migration.
- Email and push still do not name the sender. The product owner agreed to that as a later step, without message text or anything about health, custody or safety.
- Details follow the selected workspace, and lookups read at most 100 records of a kind (500 conversations). Others keep the general text.

## References

- [Notification channel standard](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md)
- [Notifications say who and what](2026-12-29-notification-names.md)
