# Email and push say who sent a message

Base revision: `8936dd65`.

## Meaningful changes

The product owner directed on December 29, 2026: "now do the email and phone alerts". It follows the bell, which already names people.

- **Migration `0250-alerts-name-the-sender`.** An email, a summary or a push about a private message or a class announcement says who sent it: "New message from Theo Marsh". The worker reads the name when it sends, and only while the recipient may still open the item. Nothing is added to stored payloads.
- **Previews are a choice.** "Show message previews" on the notification settings screen has one switch for email and one for push, both off. On, the alert also shows the start of the message, up to 140 characters on one line, or the announcement's title. A summary never does.
- **Everything else stays general.** Grades, absences, health, custody, safety and all other notices keep their fixed titles. The reply to a child's own safety alert is still neither emailed nor pushed.
- A message push opens its conversation instead of the notification list.
- The API works before and after the migration: without the new column it sends no preview.

## Verification

- The new scenario `alerts_name_the_sender.sql` checks the name, both preview choices, the summary, and that the name goes when a message is hidden, someone leaves the conversation or class, or an announcement is withdrawn. It sends as both sending roles. All database scenarios, including migration equivalence, passed on PostgreSQL 18.
- `private-messages.test.ts` turns email and previews on through the SDK, sends a message, and reads the email the API's sending role would hand to the provider. It also proves the reply to a safety alert sends the learner nothing.
- `communications-journeys.test.ts` caught the migration dropping the API's permission to send. The permission is restored, and a comparison of every function's grants before and after shows only the two new private functions.
- Unit tests, type checks, lint, formatting and the repository checks passed locally.
- GitHub CI and the browser regression have not run on this revision.

## Remaining work

- Merge, release the API, then apply 0250 to primary, as the product owner authorized on December 30 when it was numbered 0249. It follows 0248 and `0249-child-and-teen-accounts`, which are not on primary yet.
- An alert already on a phone or in an inbox keeps the name and preview it was sent with, even if the message is hidden later.
- No email or push has been sent to a real inbox or device from this revision.

## References

- [Notification channel standard](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md)
- [The bell shows the message, the child and who asked](2026-12-29-notification-details.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
