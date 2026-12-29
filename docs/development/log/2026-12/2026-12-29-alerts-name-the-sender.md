# Email and push say who sent a message

Base revision: `8936dd65`.

## Meaningful changes

The product owner directed on December 29, 2026: "now do the email and phone alerts". It follows the bell, which already names people.

- **Migration `0249-alerts-name-the-sender`.** An email, a summary or a push about a private message or a class announcement says who sent it: "New message from Theo Marsh". The worker reads the name when it sends, and only while the recipient may still open the item. Nothing is added to stored payloads.
- **Previews are a choice.** "Show message previews" on the notification settings screen has one switch for email and one for push, both off. On, the alert also shows the start of the message, up to 140 characters on one line, or the announcement's title. A summary never does.
- **Everything else stays general.** Grades, absences, health, custody, safety and all other notices keep their fixed titles. The reply to a child's own safety alert is still neither emailed nor pushed.
- A message push opens its conversation instead of the notification list.
- The API works before and after the migration: without the new column it sends no preview.

## Verification

VERIFY

## Remaining work

- Merge, release the API, then apply 0249 to primary. The product owner has authorized none of these yet.
- An alert already on a phone or in an inbox keeps the name and preview it was sent with, even if the message is hidden later.
- No email or push has been sent to a real inbox or device from this revision.

## References

- [Notification channel standard](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md)
- [The bell shows the message, the child and who asked](2026-12-29-notification-details.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
