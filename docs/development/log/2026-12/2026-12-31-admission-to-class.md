# From application to first class

Admissions, with writing to an applicant. Migration `0288-admission-to-class`, not applied to primary.

## Meaningful changes

- **Applying.** A program without credit had no way to apply on screen. Its page now holds the application, its next step and the classes an admitted person chooses from. It is found when it takes applications, even if its classes are for invited people only. The public program page says Apply.
- **From admitted to enrolled.** Registration did not send the accepted offer, so the person was refused. Now it does, and says "Apply first" where that is needed. Someone admitted still reaches the class after applications close. Enrollment staff can put an admitted person in a class from the application.
- **Smaller fixes on the way.** The birth date from the account counts on the checklist. An offer with an open condition cannot be accepted by joining a class. Wording that assumed a family is now for any applicant.
- **Writing about an application.** Enrollment staff and the applicant write to each other from the application, before any enrollment, and the conversation is listed there. The rules for private messages did not change: an applicant under 18 is reached through the guardian who may handle enrollment.
- **Deferring.** Staff put an offer or an enrollment off to a date, change the date or end it, and see who is expected back. Deferring an enrollment gives up class places; work and grades stay.
- **Waitlist.** A free seat goes to the person who waited longest and tells them until when it is held. An unclaimed seat passes on once. Staff see the line and offer seats themselves.
- **Application progress.** Six steps counted from records, each person once, with where people stopped and who they are. Nothing is predicted or scored.

## Verification

VERIFICATION

## Remaining work

- Nobody has looked at the new screens in a browser yet, and the browser suite has no journey for them.
- A class whose registration is open to everyone still lets people in without an application, also in a program that takes applications. The class page explains the choice; the server does not refuse it.
- On an organization's website the button for a program still says Register. It leads to the page with the application.
- Brentwood's `DiscoveryDetailPage` shows an application only for credit programs, so programs without credit use `ClassRegistrationPage`.
- Scoring, forecasts and transfers between sites were left out on purpose.
- The program, sessions and registrar of the January 18, 2027 start are not set up on primary. The website text says registration is not open yet.

## References

- [Programs and enrollment](../../../product/PROGRAMS-AND-ENROLLMENT.md)
- [Messaging and collaboration](../../../product/MESSAGING-AND-COLLABORATION.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
