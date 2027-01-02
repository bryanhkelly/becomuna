# Programs and enrollment

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Offer learning across school, after-school, summer and adult programs using one enrollment model.

## Actors

Learners, guardians, registrar, catalog and operation administrators.

## Capabilities

Offering and curriculum publication, deployment, native Class placement, admission, registration, reservations, waitlists, transfer and repeat participation. Summer, after-school and youth enrichment seasons use the same Class registration, consent, capacity and waitlist. A learner or guardian may request a course add, drop or withdrawal; a guardian approves when required; the registrar decides.

## Business rules

Publication is not deployment or open registration. Credit requires eligible school operation and profile; noncredit uses the same Class and enrollment mechanisms. Paid enrollment requires valid entitlement. Capacity and consent are enforced by restricted commands.

**How people get in (0314, December 31, 2026).** Whoever writes the catalog or enrollment chooses one registration policy for each offered program, in Program Studio, when offering it, or later on the program under How people join. Every choice is kept with who made it and why. Credit or noncredit does not decide it.

| Policy             | Who may join a class                          |
| ------------------ | --------------------------------------------- |
| Open registration  | Anyone, while registration is open            |
| Admission required | People who applied and accepted an offer      |
| Approval required  | The same, worded as asking for a place        |
| Invitation only    | People invited by name and email who accepted |

`becomuna_auth.program_entry_refusal` is the one judge. Joining a class, holding a seat, the waitlist, claiming or being offered a seat, a class moved to and a purchase all ask it, for learners, guardians and staff. A scenario fails when a new function enrolls anyone without it. Whoever is already in the program stays in, and people who were in line for a class before the choice keep their turn. A program nobody chose for works as it did before: credit asks for an accepted offer, and other programs follow the audience of each class.

Staff who place someone the policy would not let in must write why. The reason, the policy and who did it are kept in the audit record and shown on the program. Sponsored cohort in Program Studio has no policy of its own yet.

**Invitations.** Enrollment staff invite one person or a list of up to 200, each with a name, an email address, a last day and an optional message. Each gets an email with a private link, sent again up to ten times. Accepting takes an account whose verified address is the invited one; a parent may accept for their child. It opens registration and enrolls nobody. Declining needs no account. Staff see who was invited, who has not answered, who accepted for whom and who joined, and can withdraw an invitation until the person joins. An invited person is not a prospect or a person record until they create an account. A program by invitation is not listed publicly; its own page says that it is by invitation and never who was invited.

**The program page.** A signed-in person sees the same page for every policy: dates, meeting times, place, how to join, then the classes. An application form appears only for admission and approval. A class offers registration only when the person may register, and otherwise says what comes first. Who offers the program, its summary, ages and price come from its live public page; a program without one leaves them out.

**What comes next.** `becomuna_auth.program_next_step` says what a visitor or a signed-in person does next: register, join the waitlist, buy, apply, ask for a place, answer an offer, accept an invitation, or wait. The program page, registration, the public page and the offering contract for websites use its answer.

An application carries its answers, a typed signature and private documents. Answers change only while it is a draft, any change removes the signature, and only the applicant or their guardian signs. Enrollment staff review each document, may start a draft for someone without an account, and end an enrollment once, as withdrawn or transferred: that ends its class places and offers the seats to the waitlist. An unsigned application can still be submitted and is shown as not signed.

A program can also ask its own questions, such as an applicant's testimony, church or the degree they seek. Enrollment staff write them as a short answer, a long answer or a list of choices, and say which are required. Required ones are answered before the application is signed or submitted, and the signature covers them. A question whose words change is asked anew of people who have not applied yet; answers already given stay with the words they answered.

A program can ask for up to five references. The applicant, their guardian or enrollment staff name each person, such as a pastor, and Becomuna emails that person a private link. They need no account and never become a person record. They answer or decline once, for 90 days or until the application is decided. The applicant and their guardian see whether they answered, never what they wrote; only enrollment staff who are not that applicant or their guardian read it. An applicant under 18 cannot ask alone, and nobody can name their own email address. A missing reference shows on the checklist and stops nothing.

A live public program page lists where the program can be joined now: each running offering whose registration is open to anyone, with who runs it and the sites that deliver it. An organization with several sites says which when it offers the program; with one site, that site counts. Someone without an account creates one and returns to the same offering. Someone who enrolled themself is offered the learner pages without a school giving them a role.

**Before someone applies (0303, December 31, 2026).** `/public/programs` lists every program with a live page, in every organization, with search and pages. A program page also offers what comes before applying: a question, a tick to hear about the program by email, and sign-up for the next six public events that belong to it, none of which needs an account. The form is there only when an organization has someone who handles enrollment to read it. A link to an offering opened without signing in goes to the program's page when it has one; Apply and Join still go to sign-in.

The person becomes a prospect of the organization, once for each email address, and each request is kept under them. Enrollment staff are told, and work from Enrollment, Inquiries: who is still to join, not answered, or due today; what they asked and where they came from; and what was said, how it stands and when to contact them next. A message from a published website joins the same list. Reading needs `write_enrollment` or `read_academic_record`; recording needs `write_enrollment`. That someone applied or enrolled is read from their verified email address or account, never typed in. Someone whose question nobody has answered stays under not answered when they go on to apply or enroll.

Email goes only to those who asked for it: one when the program opens and one a week before it closes, both with a link that stops them for that organization. Someone who writes gets at most one confirmation a day.

**Where people came from.** A link's `utm_source`, `utm_medium` and `utm_campaign`, or else the name of the site before it, is kept in the browser tab and sent with a visit, a question, a sign-up and the first opening of an offering after signing in. A visit is a daily count with no visitor in it, and at most 50 sources a day are told apart. Enrollment shows visits, people who asked, applied and enrolled for each program and source, and makes links that name their source.

A learner, or a guardian with enrollment authority, may record a program requirement as met only by citing a current class outcome of that learner that meets it (the same course or competency match the automatic reconciliation applies); waiving or cancelling a requirement stays a registrar decision. Requesting information keeps an application's submission time, and cancelling its last open request returns it to review. Applicants, registrars, learners and guardians are notified of submissions, decisions, offer responses and changes, information requests and requirement changes (migration 0173).

A program that takes applications is found and applied to whether or not it carries credit, as long as its organization keeps registration open; its classes may stay for invited people only. Once staff close registration, the database accepts no new or unsent application from an applicant or guardian; one sent back with a question can still be answered, and enrollment staff can still send one for somebody, which is recorded. Someone already admitted still opens the program and chooses a class. The accepted offer travels with the registration, so an admitted learner is not refused. An offer with an open condition cannot be accepted, not even by joining a class.

**Dates.** Enrollment staff may set when a running program takes applications and when a class takes registrations, on the institution's clock. A date only counts there: dates saved in Program Studio refuse nothing. Without dates nothing is limited. Outside them the database refuses a new application, registration or place in line and says why; learners read the closing time before they start. After closing, an offered or held seat keeps its own deadline, a sent application goes on, one sent back with a question can still be answered, and an unsent one is closed unless staff send it. Enrollment staff can still enroll somebody directly, and the class history shows that it was after closing, without a name. Before opening nobody is enrolled, staff included. The same holds for a class closed by its switch, and its program stays on public lists and websites as closed until the class ends or is cancelled.

**When and where a class meets** (migration `0313-first-program`). The registration page, the program's page and the public page show the first and last day, the weekly times on the clock of the place, the number of sessions and the site. The street address shows only to people who joined the class; everybody else reads the town, because a site can be somebody's home.

Enrollment staff and an applicant write to each other from the application, once it is submitted, and the conversation is listed there. The rules for private messages stay as they are: an applicant under 18 is reached through a guardian who may handle enrollment.

An offer or an enrollment can be deferred to a later date. Deferring an offer moves its answer date; deferring an enrollment pauses it, ends its class places and offers those seats to the waitlist. Staff see who is expected back and when. Joining a class, or ending the deferral, makes the enrollment active again. The reason is for staff; the learner and their guardian see the date.

A free seat is offered to the person who has waited longest, by staff or as soon as a place ends, for a number of days. They are told, and told until when. A seat nobody claims in time passes to the next person, once. Someone who must take an earlier class of the program first keeps their place in line and is passed over until then.

Application progress counts each person once, by the application started in the chosen days that came furthest, along six steps: started, sent, admitted, accepted the offer, joined a class, took part in class. Taking part means attendance or study was recorded. It shows where people stopped and lists them for follow-up. People who joined without an application are given as a separate number. It predicts nothing.

A program's author arranges its pathway on the program's Requirements tab: courses everyone completes, sections where a learner chooses some, and which requirements come first. Any class of the program that teaches the same course version counts. While no learner has a requirement it can be moved or removed; after that it stays as the learner was given it. Requirements added later reach enrolled learners only when enrollment staff give them, and classes already finished count.

A class whose requirement waits for an earlier one can be joined, by any route including the waiting list, once the learner has met the earlier one or holds a place in its class. Staff let someone go ahead by waiving the earlier requirement. Moving between classes is never held back.

One evaluator, `becomuna_auth.program_pathway_items`, says where a learner stands. The learner, their family, enrollment staff and the certificate all use its answer; no page counts for itself. A requirement counts when it is waived or its class is completed; a grade in an unfinished class does not finish it. `listMyProgramPathways` is the learner's read. Days are the operation's, not the browser's.

Enrollment staff see everyone in a program on its Learner progress tab: on track, past due (a due date or the last day of their class has passed), stalled (nothing under way and nothing finished for 30 days), not started, finished or left.

Two more answers come before stalled: paused (staff put the enrollment off, with the day they are expected back) and behind their plan. Someone who planned what comes next, or whose earlier learning was recognized in the last 30 days, is not stalled.

**Earlier learning.** A learner, whoever enrolls for them, or enrollment staff ask that a requirement counts because of learning done elsewhere. They say what was learned and where and add files, or choose a class already finished, or learning already recognized, in another program or version of the organization. Enrollment staff decide with a reason the learner reads, from the Earlier learning queue in Enrollment. Counting it needs a file, such a class or recognition, or papers staff say they saw. Nobody decides about themselves or their own family. The requirement then reads Recognized, with where it was learned, never Completed. It writes no class outcome, grade, credit or academic record; [academic recognition](ACADEMIC-RECORDS-AND-CREDENTIALS.md) is separate. It opens the classes that wait for that requirement and counts toward finishing the program. The certificate still needs at least one class completed in the program. A recognition stays with the person when they leave and return, and stops counting when staff end it or the class behind it is taken back. Neither happens while a certificate rests on it.

**Plans.** The learner, whoever enrolls for them, and enrollment staff keep one day for each requirement still to do, in an order the pathway allows. It is not a registration or a due date, and progress never counts it.

**Drafts from AI.** In Program Studio a program author can ask for a draft of the description of a new program and of the page's headline, summary, highlights, what people will learn and what they need. It is made from the saved answers of the studio, the text on the page and their note, and lists figures they did not give. It fills the page only when they put it there; saving, review and publishing are unchanged. Applications are never sent: what one still misses comes from its checklist.

## Lifecycle

Publish curriculum/offering, deploy with authorization, open registration, reserve/claim or waitlist, enroll, transfer or withdraw with lineage.

## Authorization

Self, purpose-authorized guardian or scoped enrollment grant; no guardian authority inferred from shared organization.

## Dependencies

Identity, commerce, learning and SIS.

## Implementation

- [programs module](../../apps/api/src/modules/programs)
- [WS-02 detailed consumer contract](../api/workstreams/ws-02/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [programs-enrollment integration scenarios](../../apps/api/tests/integration/programs-enrollment.test.ts), the [program pathway chain](../../apps/api/tests/integration/program-pathways.test.ts), the [earlier learning chain](../../apps/api/tests/integration/prior-learning.test.ts), the [registration policy and invitation chain](../../apps/api/tests/integration/registration-policies.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Registration consent and readback PR #72 remain reconciliation work; verify each school and noncredit scenario. Review [active development state](../development/STATE.json) before assigning work.
