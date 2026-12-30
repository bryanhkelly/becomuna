# A notification opens its item, and can be snoozed or muted

Assignment: product owner, December 30: "Make all of the updates and changes" to the notification gaps listed that day.

## Meaningful changes

- **Links.** Notices for a guardian open the page of the one child they concern. A child's class session opens in the family's calendar. An answered referral opens the student. A reported message, health update, custody request, support referral and safety report open at that one item.
- **Workspace.** `/notifications/:notificationId` changes to the workspace the notice belongs to, marks it read and opens the item. The bell links there when the item does not open in the selected workspace. If several workspaces fit, the person chooses.
- **Email and phone alerts** link to that page instead of the feed. Summaries still open the feed.
- **Read status.** Reading a message reads its notice. The migration also reads the notices of messages people had already read.
- **Snooze and mute.** A notice can be put off for an hour or until eight the next morning. A conversation or class can be muted. Notification settings list what is muted.
- **Speed.** The visible bell checks its count every 15 seconds instead of every two minutes, and at once when a push arrives.
- **Wording.** Rows show relative times under Today and Yesterday. The delivery disclaimer is gone, with the unused panel that repeated it.
- Migration `0256-notification-follow-through` adds `notifications.snoozed_until`, `notification_mutes` and their functions, and two triggers. The running API works before and after it, and this API needs it, so it is applied before the release.
- The session lists, for each organization, the person's roles, whether a learner's or guardian's workspace opens there, and its operations.
- Brentwood `5e1d6b31`: the feed's owner chooses which management actions it offers.

## Verification

Passed locally: web and API unit tests, the database scenarios for this change, and the integration suites for messages, child safety, communications, learning, minor accounts, organizations and reference workflows. They ran with the migration placed after 0253, before 0254 and 0255 were merged. `verify` and `browser-regression` run in CI. The feed, snoozing, a missing notification, and opening a child's, a custody and a health notice were looked at in a browser, the child's from another workspace.

## Primary

Applied to `becomuna_v1` at 2026-12-30 12:27:51 UTC, before the release, as the product owner authorized. The 14 functions and their grants were compared with a fresh load of the compiled schema and match. The API release `c94b1490`, which contains this work, was live and ready at 12:55 UTC. The web app was released before the API, so for up to about 20 minutes links from email, snoozing and muting had no server behind them.

## Remaining work

Look at muting and a real email link on screen.

## References

- [Migration](../../../../packages/database/schema/forward/0256-notification-follow-through.sql)
- [Scenario](../../../../packages/database/schema/scenarios/notification_follow_through.sql)
- [Channel standard](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md)
