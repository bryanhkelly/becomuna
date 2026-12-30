# Messages can say which record they are about

Fourth slice of the [horizontal product work](../../work/HORIZONTAL-PRODUCT-CAPABILITIES.md). A person can write about an assignment, an application, an invoice or a conference from that record, and both people can open it from the conversation.

## Meaningful changes

- Migration `0275-messages-about-records` adds a table that ties a private conversation to one record, written when the conversation starts and never changed. It only adds, and the API in use now does not call it, so it goes to primary before the API release.
- Who may write to whom did not change. The existing start functions run first, with their rules for contact, blocks, minors and guardians. Then the sender must be able to open the record, and the other person must belong to it:
  - assignment: the class's teachers and the learners it was given to;
  - application: the applicant or a guardian who handles enrollment, and staff who work on enrollment there;
  - invoice: the person who pays, and staff who work with billing;
  - conference: the organizer, and whoever booked or attends.
- A reader sees the record's name and link only while they can open it. Otherwise nothing is said about a record. A guardian reading a child's conversation follows the same rule.
- The two commands that start a private conversation take an optional `about`. The thread lists and the private context return it. `GET /api/v1/me/message-records/{kind}/{recordId}` says what a record is called and whom the reader may write to about it.
- Messages accepts `about=assignment:<id>` in its address. A new message shows what it is about, offers only the people who belong to it, and lets the writer remove it. The conversation says "About" with a link.
- New links: "Ask your teacher" on an assignment, "Message" beside a learner's submission, applications for staff and for the applicant or guardian, invoices on a person's record, "Ask about a purchase" in Settings, and the conference details. They show only when the server names someone to write to. Where a missing button would puzzle staff or a payer, a sentence says why.
- A teacher's link to one assignment opens that assignment and the work handed in for it. Applications have one staff address and one applicant address in `record-routes.ts`.

## Verification

- `messages_about_records.sql` covers the allowed pairs for each kind, another organization, people with nothing to do with the record, a blocked person, records the sender cannot open, minors, exact retries, and names hidden after access ends. It passes with the two existing messaging scenarios and the full schema check.
- The compiled migration ran on a database built from the 272 earlier migrations, and refused to run twice. One read in it was simplified afterwards; the final file was then run on a fresh schema.
- All 714 web and 485 API unit tests pass, with the type, lint, architecture and Brentwood checks.
- `private-messages.test.ts`, extended for this work, passes against a private database with its own sign-in role. The functions that name the shared role were pointed at that role for the run.
- Not run: the full API integration suite, the browser suite, and any look at the new screens in a browser.
- Until this lands after `0273` and `0274`, `migrations:check` reports the gap in numbers, and `docs:check` reports the next number in STATE.json, which the coordinator updates.

## Remaining work

- The Brentwood receipt and invoice pages have no place for an action, so billing messages start from the person's record and from Settings. `MyPurchaseReceiptPage` and `OrganizationInvoicePage` with `presentation="record"` need an actions slot first.
- Messages between a school and an applicant open only when the learner has an active enrollment, as before. Staff are told this on the application. Applicants without one see no link.
- Staff can open a person's invoice only with a grant for that person. Billing staff without one can be written to, but see no invoice name in the conversation.
- A role that only works with billing is not one of the staff roles people can write to.
- Site programs are not a kind yet: no one person belongs to the other side of one.

## References

- [Messaging and collaboration](../../../product/MESSAGING-AND-COLLABORATION.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
