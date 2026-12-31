# From application to first class

Admissions, with writing to an applicant. Migration `0291-admission-to-class`, not applied to primary.

## Meaningful changes

- **Applying.** A program without credit had no way to apply on screen. Its page now holds the application, its next step and the classes an admitted person chooses from. It is found when it takes applications, even if its classes are for invited people only. The public program page says Apply.
- **From admitted to enrolled.** Registration did not send the accepted offer, so the person was refused. Now it does, and says "Apply first" where that is needed. Someone admitted still reaches the class after applications close. Enrollment staff can put an admitted person in a class from the application.
- **Smaller fixes on the way.** The birth date from the account counts on the checklist. An offer with an open condition cannot be accepted by joining a class. Wording that assumed a family is now for any applicant.
- **Writing about an application.** Enrollment staff and the applicant write to each other from the application, before any enrollment, and the conversation is listed there. The rules for private messages did not change: an applicant under 18 is reached through the guardian who may handle enrollment.
- **Deferring.** Staff put an offer or an enrollment off to a date, change the date or end it, and see who is expected back. Deferring an enrollment gives up class places; work and grades stay.
- **Waitlist.** A free seat goes to the person who waited longest and tells them until when it is held. An unclaimed seat passes on once. Staff see the line and offer seats themselves.
- **Application progress.** Six steps counted from records, each person once, with where people stopped and who they are. Nothing is predicted or scored.

- **Closed means closed.** Once staff close registration, the database refuses a new or unsent application from the applicant or a guardian. One sent back with a question is still answered, and enrollment staff can still send one for somebody, which is recorded.
- **Classes in order.** The order of a program's classes also holds for a place staff give, a waitlist place and a held seat, with the reason in plain words. A free seat passes over someone who must take an earlier class first; that person keeps the place in line and staff see why.

## Order of release

The standing rule puts the API release first, because existing commands change. Read against the released code, not run: applied before the release, no released request should fail, but the released program page would list a program that takes applications with no way to apply, and seat offers and the new refusals would show only general words.

## Verification

- `admission-to-class.test.ts` walks one adult program through the API as the restricted role: site and program set up, public page, account, application, message and reply, decision, an open condition, offer, class, deferral, waitlist, a lapsed seat, first study session and the counts. Every new operation has an accepted and a refused request. Only the moment a seat hold runs out is set directly in the database.
- `program-pathways.test.ts` covers the order of classes for a staff placement, a waitlist place, a seat offer and a claim.
- `admission_to_class.sql` covers applications after closing, by applicant and by staff, and what needs a child: only the guardian with enrollment authority is written to, and both hear about a seat.
- Passed: formatting and lint on changed files, typecheck, `db:verify`, `db:apply`, `architecture:check`, `features:check`, `brentwood:check`, `brentwood:pages`, `migrations:check`, 793 web, 78 SDK and 507 API unit tests, the web build, and twelve existing integration files that touch the same functions, one at a time.
- With the new API on a database without this migration, seven of those files were run again before the later releases were merged in. All passed but one, which expects a program that takes applications to be listed before a class opens; that needs the migration.
- Not run: the whole integration suite, the whole scenario runner and the browser suite.

## Remaining work

- Nobody has looked at the new screens in a browser yet, and the browser suite has no journey for them.
- A class whose registration is open to everyone still lets people in without an application, also in a program that takes applications. The class page explains the choice; the server does not refuse it.
- On an organization's website the button for a program still says Register. It leads to the page with the application.
- Brentwood's `DiscoveryDetailPage` shows an application only for credit programs, so programs without credit use `ClassRegistrationPage`.
- **Deadlines are next.** The database already refuses class registration and waitlist places after a window's closing time, but no route or screen sets that time. A program's registration dates are saved in Program Studio and refuse nothing.
- Scoring, forecasts and transfers between sites were left out on purpose.
- The program, sessions and registrar of the January 18, 2027 start are not set up on primary. The website text says registration is not open yet.

## References

- [Programs and enrollment](../../../product/PROGRAMS-AND-ENROLLMENT.md)
- [Messaging and collaboration](../../../product/MESSAGING-AND-COLLABORATION.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
