# Notification channel standard

The product owner approved this standard on December 17, 2026. It decides, for every notification, which channels carry it and whether the person can turn a channel off. Producers choose a message class; they never choose channels. The [WS-COMMUNICATIONS work specification](../development/work/COMMUNICATIONS.md) tracks delivery.

It follows:

- the CAN-SPAM distinction between transactional or relationship messages and commercial messages;
- the Gmail and Yahoo bulk-sender requirements for authenticated, easily unsubscribed commercial mail (RFC 8058 one-click unsubscribe);
- Apple and Google guidance that push is for timely, personal and actionable content, and that sensitive content stays off the lock screen;
- FERPA and COPPA data minimization for learners, especially minors.

## Message classes

Every notification type has exactly one class. An event can override its type's class; missing work is an `action_required` grade event while other grade events are `activity`.

| Class             | Meaning                                                                                                   | Current types                                                                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `security`        | Sign-in and account changes the person must know about.                                                   | Sign-in on a new device, sign-out by an administrator                                                                                                           |
| `emergency`       | Closures and safety alerts from an organization, and safety reports waiting for a reviewer.               | Organization alerts, new safety reports                                                                                                                         |
| `transactional`   | A record of something that happened to the person's own account, enrollment, purchase or official record. | Purchase complete, refund issued, enrollment changes, absence excuse decisions, absence notice acknowledgements, report cards, credentials, conference bookings |
| `action_required` | Something the person should act on or attend soon.                                                        | Absence recorded, missing work, calendar changes, calendar reminders                                                                                            |
| `activity`        | Updates the person may want to follow.                                                                    | Grades, feedback, private Class messages, class and organization announcements                                                                                  |

Marketing is not a notification class. Campaigns use their own explicit, recorded consent and never appear in the feed.

## Channel matrix

| Class                 | In app | Email                             | Push          | Quiet hours | Read in the app first                 |
| --------------------- | ------ | --------------------------------- | ------------- | ----------- | ------------------------------------- |
| `security`            | Always | Always                            | On by default | Ignored     | Still emailed                         |
| `emergency`           | Always | Always                            | Always        | Ignored     | Still emailed                         |
| `transactional`       | Always | Always                            | Never         | Respected   | Still emailed                         |
| `action_required`     | Always | On unless turned off              | On by default | Respected   | Email skipped                         |
| `activity`            | Always | Off until turned on, per category | On by default | Respected   | Email skipped; email waits 10 minutes |
| Marketing (campaigns) | Never  | Explicit opt-in only              | Never         | Respected   | Not applicable                        |

The SDK exports this table as `notificationChannelPolicy` and `marketingChannelPolicy` (`packages/sdk/src/notifications.ts`). The database function `becomuna_auth.notification_class` mirrors the SDK class of every type, and an SDK test fails when they disagree.

## Channel roles

- **In app.** The feed is the system of record for every class except marketing. Read, unread and dismiss state lives there. It is never the only channel for security or emergency content.
  - It says what a notification is about: whoever may open a thing is told what it is. A message shows its writer and the start of its text; other notices name the class, event, work, program or group, the child or student, and who asked. This includes health, custody, absence and safety notices.
  - The API reads those details when the feed is read, with the reader's own access. They are never stored in the payload, and they disappear with the access. Email and push show only what the next bullets allow.
  - A row opens the item itself: the message, the request in its list, or the page of the one child it concerns. If the item belongs to another workspace, opening it changes to that workspace first. Changing the workspace never grants access.
  - Reading a message anywhere reads its notice, so the bell stops counting it and its email is skipped.
  - A person can put a notice off for an hour or until the next morning. It leaves the list and the count, its waiting email is skipped if the class allows that, and it returns at the top.
  - A person can mute one conversation or one class. Its `activity` notices then arrive already read, so they are listed but not counted, emailed or pushed. Nothing in another class can be muted, and missing work always arrives. Notification settings list what is muted.
  - While a page is visible the count is read every 15 seconds, and the list when the count changed. A push that reaches the browser refreshes both at once.
  - One notice stays general: the safeguarding team's reply to a child's own safety alert. The child may share a screen with the person they asked for help about.
- **Email.**
  - It goes to people who are not in the app, so it says what happened and links to it. The link is `/notifications/<id>`, which says nothing about the item, asks the person to sign in, marks the notice read and opens the item. A summary links to the feed.
  - It carries a title. For a message or a class announcement the title says who sent it: "New message from Theo Marsh". It never carries a grade, the name of the child it is about, or anything on health, custody or safety.
  - Someone who turns on "Show message previews" for email also sees the start of the message, or the announcement's title. A summary lists titles only.
  - The name and the preview are read when the email is sent, and only while the person may still open the item; otherwise the title is general.
  - The footer names the preference that turned the email on, or says that the email cannot be turned off.
  - A dismissed notification is not emailed unless it is `security` or `emergency`.
  - Optional notification email and campaign email will carry `List-Unsubscribe`. Transactional, security and emergency mail does not.
- **Push** (mobile and web).
  - Push interrupts, so it carries only short, actionable text that links into the app.
  - It follows the same rule as email: it names who sent a message or class announcement, and shows how it starts only to someone who turned previews on for push. Every other push keeps its general title, so nothing sensitive appears on the lock screen.
  - A push opens its item through the same link as email. The safeguarding team's reply to a child's own safety alert is never emailed or pushed.
  - Repeats are collapsed and push is rate-limited.
  - The app badge counts only action-required items.
- **SMS** is reserved for emergencies and needs documented consent.

## Preferences

The preference screen has one row per class, except `activity`, which has one row per category so a person can take grade email without message email. In-app delivery and every channel marked "Always" are shown locked. Each optional email choice is a `communication_preferences` row for the email channel:

- `alerts` for `action_required`, on until set to `opted_out`;
- `learning` and `communications` for activity, off until set to `opted_in`;
- `previews` for the start of a message or announcement, off until set to `opted_in`, with its own choice for push;
- `marketing` for campaigns, together with the organization's marketing consent.

## Sending identities

Transactional, security and emergency email should be sent from a different subdomain than campaign email, so complaints about campaigns cannot affect delivery of account and record email. This needs the owner's DNS and Resend configuration.

## Status

Implemented in migration `0122-notification-channel-policy`, December 17, 2026 ([log](../development/log/2026-12/2026-12-17-notification-channel-policy.md)):

- the message classes and channel policy;
- the email decisions, including the activity wait and skipping email for notifications already read;
- the preference screen by class.

Quiet hours are implemented in migration `0126-notification-quiet-hours`, December 18, 2026 ([log](../development/log/2026-12/2026-12-18-notification-quiet-hours.md)):

- each person can save one daily window with a start, an end and an IANA time zone; a window may cross midnight;
- the email worker does not claim notification email for that person during the window, except `security` and `emergency`; the email is sent once the window ends;
- the setting is on the notification settings screen (`getMyNotificationQuietHours`, `setMyNotificationQuietHours`, `clearMyNotificationQuietHours`).

Email to outside calendar guests is implemented in migration `0197-calendar-guests` ([log](../development/log/2026-12/2026-12-27-calendar-guests.md)). It uses the notification sender and the same worker, attempts and receipts. The recipient has no account or preferences, so every email carries a one-click link that stops all invitation email to the address.

Digests are implemented in migration `0138-notification-digests`, December 18, 2026 ([log](../development/log/2026-12/2026-12-18-notification-digests.md)):

- each person can choose a daily or weekly summary of update (`activity`) email at a time and, for weekly, a day in their own time zone;
- while a summary is chosen, activity email is held instead of sent one by one; other classes are not held;
- at each scheduled time the worker gathers the held updates into one summary email, skipping any already read in the app; quiet hours, consent, suppression, retries and provider receipts follow the notification email contract;
- the setting is on the notification settings screen (`getMyNotificationDigest`, `setMyNotificationDigest`, `clearMyNotificationDigest`). Clearing it releases held email to the normal path.

Delivery controls are implemented in migration `0139-notification-delivery-controls` ([log](../development/log/2026-12/2026-12-18-notification-delivery-controls.md)):

- campaign email to a known person waits for the end of their quiet hours;
- optional notification email (`action_required` and `activity`), summaries and campaign email carry RFC 8058 one-click `List-Unsubscribe`. The link turns off only the choice that sent the message. Security, emergency and transactional email carry none;
- security, emergency and transactional email can be sent from a separate transactional sender on its own sending subdomain, so optional mail cannot damage the reputation of mandatory mail.

Security notices are produced for a sign-in on a new device and for sign-out by an administrator. Emergency notices are produced by organization alerts and, since migration `0206-safeguarding-report-notices`, by a new safety report, for the people who may review it. That notice names no one and says nothing from the report. Migration `0224-child-safety-workflows` adds the same notice with a `stage`: `overdue` for the reviewers and `unattended` for managers, issued at the start of each reminder and email pass. A learner's safety alert uses the same stages under its own name. It also adds notices for health updates, health visits, support referrals and requests to lift a custody hold: a request is `action_required` for the people who can act, with the same stages, and an answer is `transactional` for the person who asked. They carry only ids, and people choose email for them under Learning. Organization alerts, and class announcements as activity, came in migration `0140-class-announcements-and-alerts` ([log](../development/log/2026-12/2026-12-18-class-announcements-and-alerts.md)).

Since migration `0291-admission-to-class`, `class.seat.offered` tells a person on a waitlist, and the guardian who handles enrollment for a child, that a seat is held for them and until when. It is `action_required`. The reminder pass first offers seats whose hold ran out in the last week to the next person waiting.

Migration `0292-announcements-templates-follow-up` adds `organization_announcement` as activity, whose title names the organization. It also adds three `action_required` reminders, `class_starting`, `application_waiting` and `offer_ending`, issued once per person and event by the reminder pass. The same pass sends announcements whose time has come.

Sender names and previews in email and push are migration `0249-alerts-name-the-sender`, applied to primary December 30, 2026 ([log](../development/log/2026-12/2026-12-29-alerts-name-the-sender.md)).

Web push is implemented in migration `0141-notification-web-push` ([log](../development/log/2026-12/2026-12-18-notification-web-push.md)):

- a person turns push on per browser in account settings; the browser subscribes with the server's VAPID key (RFC 8292) and messages are encrypted for it (RFC 8291, `aes128gcm`); no third-party push service is used;
- security and emergency are always pushed; needs-attention and activity are pushed unless the person turns push off for the row (`communication_preferences` with channel `push`); transactional messages are never pushed;
- quiet hours hold every push except security and emergency; a push for something already read in the app is not sent, and activity pushes are limited to three in ten minutes per person;
- a push carries a title, one line and a link into the app. The line is general unless the person turned previews on;
- escalation: needs-attention email waits fifteen minutes behind a queued or sent push, so reading the push first skips the email;
- a browser that the push service reports gone (404 or 410) is removed.
