# Urgent alerts banner, site alert administrators and the Home picture

The product owner sent an alert to one site and saw it nowhere, then directed "Fix both" and "do it in main". They also reported that Home lacks the mountain banner of the Brentwood reference. Base revision: `c1560077`.

## Cause

- The alert went to the site's one staff member. `organization_alert_audience` (0140) tells people whose role is at or below the site, so an administrator of the whole organization is left out, even as the sender. The site had the same name as its organization, which hid the difference.
- Nothing showed an alert outside the notifications list.
- The bell's unread mark was reread every two minutes, but its list only once per page load.

## Meaningful changes

- **Banner.** `UrgentAlertBanner` shows the newest unread organization alert above every signed-in page, through Brentwood's `AnnouncementBanner`. Opening or dismissing it marks the notification read; it stays in the notifications list. It uses existing API routes.
- **Bell.** The list is reread with the unread mark, on focus and every two minutes, and stays usable meanwhile.
- **Names.** The alert form and table show a site as "Site: name".
- **Home.** The shell now passes Brentwood's `homePresentation` on `/`, which it never did, so every role's Home has the reference greeting, date and mountain picture. The greeting and date use the person's saved language and time zone. The reference's choice to hide the picture is not built.
- **Administrators.** `0245-organization-alert-administrators` adds anyone whose current role manages the organization over the site. It does not add those administrators' guardians. It is registered, release first, and not yet applied to primary.

## Verification

- `urgent-alert-banner.test.tsx`: title and link, dismissal, opening, no banner for other notifications, and an alert arriving on an open page. The last fails without the bell change.
- `home-greeting.test.ts`: greeting and date by time zone.
- `scenarios/organization_alert_administrators.sql` failed against the earlier function and passes with 0245. It covers a current, former and outside administrator, staff of another site, the recipient count and the unchanged whole-organization audience.
- The banner and Home picture were viewed at 1440 and 390 pixels in Chromium against a stubbed API, not the real one.
- GitHub CI, including the browser regression, has not run on this revision.

## Remaining work

- Apply 0245 to primary once this release is live and 0243 and 0244 are applied. The product owner authorized it.
- The age check moves to 0246; the official records and location changes on `verify/records-and-locations` need later numbers.

## References

- [Class announcements and alerts](2026-12-18-class-announcements-and-alerts.md)
- [WS-COMMUNICATIONS](../../work/COMMUNICATIONS.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
