# Finding a program and asking about it

A stranger finds a program, asks a question, asks to be kept informed or signs up for an information event without an account. Enrollment staff see who asked, where they came from and what to do next.

## Meaningful changes

- **Find.** `/public/programs` lists live programs with search and pages, and sign-in links to it. A link to an offering, which school websites use, opens the program's public page for someone who is not signed in. Program pages name themselves in the browser tab. The sitemap, `robots.txt` and the description in each program page are for search engines.
- **Ask.** The program page takes a question or a wish to be kept informed, and shows the next six public events of the program with sign-up. Public event pages take sign-ups without an account too. The form is missing when nobody could read what it sends.
- **Follow up.** Enrollment, Inquiries lists people who asked, with a record of each contact and the next day to contact them. It replaces the plain list of website messages, which are part of it. Staff are notified once for each person until they read it.
- **Stay in touch.** People who asked for it get an email when the program opens and one a week before it closes. Each has a link that stops them, for that organization only.
- **Where people come from.** Visits, questions, applications and enrollments for each program and source, for any period up to 800 days, and links that name their source.

Migration `0303-prospect-follow-up` adds four tables, one index, two triggers and functions, and replaces five functions without changing how they are called. It changes no existing row and goes before the API release that calls it.

## Verification

- `scenarios/prospect_follow_up.sql`: what each role may read and write, limits, one prospect for each address, and which emails are due.
- `program-interest.test.ts`: list, question, event sign-up, staff list and record, follow-up, figures, email and the stop link, with refusals for signed-out people and applicants, under the restricted role.
- `guest-invitation-email.test.ts`, `reminder-pass.test.ts`, `notifications.test.ts`: wording, delivery and the notification.
- `prospects.test.ts`, `website-worker.test.ts`: sources, figures, the description written into a page, and the paths forwarded to the API.
- In a production web build with the real Worker and API on a disposable database: at 390 pixels a visitor opened an offering link, asked, signed up for an event, searched programs and reached sign-in from Apply; at 1440 pixels a registrar opened the person, recorded a call, read the figures and made a link.
- `docs:check` reports one error, the next migration id in `STATE.json`, which the coordinator updates.
- Not run: the full integration suite and the browser suite.

## Remaining work

- Set `WEBSITE_INQUIRY_SECRET` in production. The forms described here do not use it; the forms on published websites do.
- The privacy notice does not mention questions from people without an account, or visit counts. Its words are the owner's.
- Offerings on published websites still link to `/discover`, and reach the program page by redirect.
- Published websites are not in the sitemap. Public pages are in English only.
- A prospect cannot book an appointment, and staff cannot assign one to a colleague or write from Becomuna.
- On Netlify, program pages carry no description for link previews.

## References

- [Programs and enrollment](../../../product/PROGRAMS-AND-ENROLLMENT.md)
- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
