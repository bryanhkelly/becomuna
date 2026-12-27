# December 27 — Safety report notices, Operations, and attendance without IDs

Date: 2026-12-27. Product-owner directed ("Do the previous recommendations as well as 1 (shouldn't this also leverage notifications). 4,5"): the remaining recommendations from the [placement map](../../intake/product-cohesion/PLACEMENT-MAP.md) review, notifications for new safety reports, the attendance form, and learners' names on absence notices. Two migrations are allocated and neither is applied to primary. The work is on a branch for review and is not merged.

## Meaningful changes

- A new safety report notifies everyone who may review it, except the person who sent it and the person it is about. It is an emergency notice: in the app, by email and on subscribed browsers, whatever their quiet hours. It names no one and says nothing from the report. Taking the report up as a case clears the notice for everyone. A failed notice never loses the report. (`0202-safeguarding-report-notices`)
- Absence notices and excuse requests carry the learner's name from the server, so the Work queue and Attendance no longer say "A learner outside your directory". (`0203-attendance-learner-names`)
- Attendance no longer asks for an enrollment ID, a typed date or evidence IDs. A day is marked from the list of learners, and a record is corrected by choosing the new state. Room arrivals are attached automatically, and present, late and partial are offered only when there is one.
- Operations is a page of its own: what needs attention, the person's sites, then students, communications, money and organization, with only what they may open. It has a search. The organization record groups its links the same way.
- Class rosters, session rosters, Student records, Attendance and Enrollment applications open the one person page for anyone who may read the directory. Others keep the separate links they had.
- Someone who works here and also has children or classes of their own sees those menu items grouped as Work and Family (or Learning). Everyone else keeps one plain list.
- Intelligence is called Reports, and deployments and program offerings are called site programs, wherever the application owns the words.
- About 150 phrases written for engineers, such as "authorized", "projection" and "bounded read", are in plain words, and dates on attendance, people, affiliations and site programs use the shared date style.
- Messages opens without an organization selected; the menu offered it but the page refused. When there is no one to write to, New message is replaced by the reason.

## Limitations

- The API that reads learners' names needs migration 0202 first. Neither migration changes what the running API returns.
- If main takes 0201 first, both migrations are renumbered.
- Text inside pinned Brentwood pages still says Deployment and Intelligence in places. The renaming there is on an unmerged Brentwood branch.
- The placements lists in Enrollment and Student records hold only the viewer's own and their children's placements, and still show references. Naming people there needs a server change.
- Who may message whom is unchanged.
- The learner's safety form still needs review by a safeguarding expert, and still does not promise when a report will be read.

## Verification

VERIFICATION

## Remaining work

- Owner authorization to apply 0201 and 0202 to primary, before the API release.
- Safeguarding review of the learner's form.
- Steps 6 and 7 of the map, and class completion.

## References

- [Safety report notices](../../../../packages/database/schema/forward/0202-safeguarding-report-notices.sql)
- [Learner names](../../../../packages/database/schema/forward/0203-attendance-learner-names.sql)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Notification channels](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md)
- [Operations](../../../../apps/web/src/pages/operations-page.tsx)
- [Attendance correction](../../../../apps/web/src/components/attendance-correction-form.tsx)
- [Browser journeys](../../../../scripts/web-browser-regression.mjs)
