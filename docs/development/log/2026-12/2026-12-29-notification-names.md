# Notifications say who and what

Base revision: `c1560070`.

## Meaningful changes

The feed showed "New message" and "Open the related workspace for details" for every private message, and most other notices named nothing.

- `listMyNotifications` returns an optional `context` with `personName`, `className` and `title`. The communications module reads it through existing functions that already decide what the reader can open. A payload still holds only ids. There is no migration.
- A message names its writer and conversation. A class announcement names its author, class and title. Calendar notices name the event, assignment notices the assignment, and grade notices the work and, for a guardian, the learner.
- Private messages, safety alerts, safeguarding replies and reported messages have their own text instead of the general fallback.
- Email and push are unchanged. Safety, health, support and custody notices are never named.

## Verification

- Integration suites passed on a disposable PostgreSQL 18 through the generated SDK: private messages, learning, organization, reference workflows, communications and child safety. They now assert the names for a message, an announcement, a grade read by the learner and by a guardian, a returned assignment and a moved appointment.
- Workspace unit tests, type checks, lint, formatting, and the architecture, documentation, contract, SDK, foundation, migration and Brentwood checks passed locally, and the web app built within its bundle budgets.
- GitHub CI and the browser regression have not run on this revision, and nothing is deployed.

## Remaining work

- Names follow the selected workspace: a conversation in another organization keeps the general text until that organization is selected.
- The lookups read at most the first 100 conversations, classes and announcements of the reader. Later ones keep the general text.
- A guardian's class session, enrollment, absence, admission and program notices still say "a learner you support", because their payloads do not identify the learner.

## References

- [Notification channel standard](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md)
