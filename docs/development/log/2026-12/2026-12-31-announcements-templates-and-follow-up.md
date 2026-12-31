# Announcements, message templates and follow-up

Date: 2026-12-31. The product owner asked for mature communications. The measure is finished tasks for a program for adults that starts on January 18, 2027. Based on main at `b2e285c49`.

## Meaningful changes

- **Announcements** in an organization's Communications section. Whoever manages the organization writes to all of it, one site, one program or one class; whoever manages a site writes to that site. The audience is everyone, learners and their guardians, or staff. The form shows how many people it reaches before anything is sent, and sends now or at a set time.
- **Delivery report** for these and for class announcements: who was told, how many opened it, and what became of each email and push, counted from the delivery records.
- **Class announcements** can wait for a set time. Learners and the author's own mailbox do not show one that waits.
- **Message templates**, shared by the organization or private to one person, in the announcement forms and the new message.
- **Follow-up reminders**, once per person and event: a class starts in two to seven days, a registrar's request for information is unanswered after three days, an admission offer ends within three days.
- **Correction:** an urgent alert to one site never reached the learners of its classes, their guardians or the class staff, because a site did not cover a class. It now goes to the classes that meet at that site, or whose program the site delivers when no room is booked.

Already on main and unchanged: private, class, lesson and study group conversations, moderation, muting, preferences, quiet hours, summaries and unsubscribing, and starting a conversation from an assignment, an application, an invoice or a conference.

Migration `0292-announcements-templates-follow-up` adds two tables, two empty columns on `class_announcements`, indexes and functions, and changes no existing row.

## Verification

- `announcements.test.ts` runs the journey through the API and SDK on a disposable database: a learner enrolled in a class that starts in five days is reached, other people are not, a set time is kept, and refused requests stay refused. Email uses the controlled provider; none was sent. `private-messages` and `communications-journeys` also pass.
- The new database scenario, the scenario suite, `db:verify`, `db:apply`, migration, contract, SDK, feature, architecture and Brentwood checks, type checks, lint and the SDK, API and web unit tests pass.
- `docs:check` reports one error: `STATE.json` still gives 0287 as the next migration, which the coordinator updates.
- Not run: the browser regression (one expected sentence in it changed with the screen), the full API integration suite, and a real email or push.

## Remaining work

- Campaign deliveries are still prepared one recipient at a time, so a campaign does not go out to its audience by itself.
- Announcements are updates, so email goes only to people who turned it on. Whether they should be emailed by default is the product owner's decision.

## References

- [Messaging and collaboration](../../../product/MESSAGING-AND-COLLABORATION.md)
- [Notification channel standard](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md)
