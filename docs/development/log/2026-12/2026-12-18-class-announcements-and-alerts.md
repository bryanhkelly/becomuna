# Class announcements and school-family alerts (0140)

WS-COMMUNICATIONS built class announcements and urgent alerts under the product owner's December 18 decisions (recorded in [WS-COMMUNICATIONS](../../work/COMMUNICATIONS.md)):

- a class's teachers and the organization's administrators post announcements to the class's learners and their guardians;
- only organization administrators send alerts, to a site or the whole organization, as emergency class.

The work is migration `0140-class-announcements-and-alerts`; its wrapper guards the `0139-notification-delivery-controls` ledger row. It was later applied to primary on December 18 ([primary application log](2026-12-18-primary-0138-0143.md)). It only adds tables and functions and adds new sources to the notification classifiers, so it may be applied before the API release. Base revision: main `c5263c6` plus the `0135`–`0138` allocations.

## Meaningful changes

**Database** (`0140-class-announcements-and-alerts`).

- Two forward-owned tables, revoked from `PUBLIC` and `becomuna_app` and reached only through functions: `class_announcements` (title up to 160 characters, body up to 5,000, withdrawal time) and `organization_alerts` (optional site, title, body up to 2,000, recipient count).
- `can_announce_to_class`: an active teacher or instructor of the class, or a manager over the class.
- `class_announcement_audience`: active learners, plus the guardians whose `learning` authority covers them (`notification_guardians`); guardians are marked `family`.
- `post_class_announcement` notifies the audience once with kind `announcement` (source `class_announcement`). A replay with the same content returns it; a changed replay is refused.
- `withdraw_class_announcement` is idempotent and archives the notifications.
- `class_announcement_access(class)` returns `manage`, `read` or nothing. `class_announcements_for` lists what the actor may see; withdrawn announcements are visible only to those who manage them.
- `organization_alert_audience(organization, site)`: everyone with a current role in the organization, or under the site, the learners enrolled in its classes there, and the guardians of all of them. The learners were added while building push, when an alert reached staff but not a learner.
- `send_organization_alert` requires `manage_organization` over the organization, requires the site to belong to it, notifies with kind `safety` (source `organization_alert`) and records the recipient count. Replays behave like announcements.
- `organization_alert` is readable by the organization's managers and anyone notified; `organization_alerts_for` by managers only.
- `notification_class`, `notification_email_purpose` and `notification_email_title` add the two sources:
  - announcements are activity, Communications, and use the `communications` email choice;
  - alerts are emergency: always emailed and never held for quiet hours.

**API** (communications module).

- `GET` and `POST /api/v1/classes/{classId}/announcements` (`listClassAnnouncements`, `postClassAnnouncement`). The list returns `canPost`; a person outside the audience gets 404.
- `POST /api/v1/class-announcements/{announcementId}/withdraw` (`withdrawClassAnnouncement`).
- `GET` and `POST /api/v1/organizations/{organizationId}/alerts` (`listOrganizationAlerts`, `sendOrganizationAlert`), with the organization taken from the path as the workspace.
- `GET /api/v1/alerts/{alertId}` (`getOrganizationAlert`).

**SDK.** The `class_announcement` and `organization_alert` notification subjects, their classes, categories and titles. The preference groups gain Emergencies.

**Web.**

- `/classes/:classId/announcements` lets those who may post do so and withdraw, and lets learners and guardians read. It is linked from the learner and staff class pages.
- `/organizations/:organizationId/alerts` sends an alert to a site or the whole organization and lists sent alerts. It is linked from the organization page for managers.
- `/alerts/:alertId` shows one alert.
- Notification destinations, wording and actions cover both subjects. The preference screen shows an Emergencies row that is always emailed.

## Verification

All of the following ran on local disposable PostgreSQL 16:

- `migrations:check`, `db:verify` and `db:scenarios` passed. The new `class_announcements_and_alerts.sql` covers:
  - a learner refused;
  - post, replay and changed replay;
  - the learner and guardian audience with the family flag;
  - classes and email purpose;
  - read access, and none for an unrelated person;
  - withdrawal archiving and hiding;
  - a non-manager refused an alert;
  - a site outside the organization refused;
  - send and replay;
  - manager and recipient reads, an unrelated person refused, and the recipient count;
  - table privileges.
- `reference-workflows` REF-04c passed (20 of 20): post with replay and conflict, the learner notified, the learner reading but not posting, an outsider's 404, withdrawal archiving, a teacher refused an alert, an organization administrator sending one, the recipient count matching notifications, and an outsider's 404 on the alert.
- Unit tests passed: SDK notifications (15) and web (245, including the Emergencies preference row). API and web typecheck, lint and `foundation:check` passed.

Both canonical CI jobs run on the landing revision. No browser journey exercises the new pages yet.

## Remaining work

- Applied to primary on December 18 on the product owner's authorization ([primary application log](2026-12-18-primary-0138-0143.md)). Release the API to use it.
- Push for alerts arrives with `0141-notification-web-push`.
- A browser journey for posting and reading an announcement.

## References

- [WS-COMMUNICATIONS](../../work/COMMUNICATIONS.md)
- [Notification channel standard](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md)
