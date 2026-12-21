# Learner journeys and their notifications (0173, unregistered)

Date: 2026-12-21. Product owner directed: burn down the learner, family and registrar journey items and the notification items from the December 21 product review.

## Meaningful changes

- **Applications across opportunities.** `GET /api/v1/me/applications` (`listMyAdmissionApplications`) lists the person's own applications and those of dependents they hold enrollment authority for, naming the opportunity and the applicant and counting open information requests. It never returns decision reasons. My Learning has an Applications section, and the Family hub has an Applications disclosure (`?section=applications`).
- **Program enrollments without a class.** `GET /api/v1/me/program-enrollments` lists program enrollments whether or not a class placement exists, naming the learner. Program progress on My Learning and the Family hub is built on it, so guardians see whose enrollment each panel shows and an enrollment with no class says so.
- **Requirement titles and self-service.** `GET /api/v1/enrollments/{id}/requirements` returns each requirement's authored title for the learner, guardians and enrollment staff (learners could not read the catalog, so every row said "Program requirement"). `GET /api/v1/enrollments/{id}/outcome-options` lists the learner's current class outcomes with the open requirements each one meets. A learner or guardian may now "Record … as met" with a matching outcome.
- **Security fix.** `transition_learner_requirement_assignment` previously let a learner mark any requirement met with any outcome of their own. Non-staff must now cite an outcome that meets that requirement, and waiving or cancelling stays staff-only.
- **Admissions edge cases.**
  - `POST /api/v1/applications/{id}/submission` submits a draft by its id, so drafts created under older random keys can be submitted again. The applicant record uses it.
  - Requesting information keeps `submitted_at`. Cancelling the last open request returns a draft to `under_review` and restores a cleared submission time from the latest request.
  - `GET /api/v1/operations/{op}/applications/{id}` reads one queue row, and the registrar drawer resolves deep links to applications that are not on the visible page. An applicant-and-opportunity link reads that opportunity's queue.
- **Scorers without directory access.** `GET /api/v1/classes/{id}/role-candidates` lists the Class's own staff with role assignments covering the Class. Class assessments and result governance use it in place of the organization directory, which teachers often cannot read.
- **Notifications.** Seven triggers send workflow notifications:
  - application submitted (to enrollment staff);
  - decision recorded (to the applicant and enrollment guardians);
  - offer accepted or declined (to staff);
  - offer expired or withdrawn (to the applicant and guardians);
  - information requested (to the applicant and guardians);
  - requirement met, waived, removed or expired (to the learner and guardians);
  - scorer appointed (to the scorer, except when the scorer appointed themself);
  - assessment opened to a learner (to the learner).

  The notification class, email purpose and email title vocabularies are extended in 0173 and in the SDK (`packages/sdk/src/notifications.ts`). Web presentation links each notification to its page.

- **One-click unsubscribe (commit `7ef4a228`).** Optional notification emails and digests now include an unsubscribe link in the body as well as the List-Unsubscribe headers. The link opens a public `/unsubscribe/notifications/:token` page that records the choice.
- **Personal appointments for people without a staff workspace** were already done by 0155: appointments belong to a person, and their organization link is optional. No change was needed.

## Verification

Revision: branch `work/journeys-notifications` on main `9df6e0f4`. The unsubscribe commit and the 0173 allocation entry reach main first; the 0173 commit is the one that adds this entry.

The slice was verified while registered as 0166 against the `0165-program-rules` ledger row. Main then allocated 0166 and 0167 to Program Studio, 0168–0171 are claimed for native video follow-ups and 0172 for Program Studio publication. The SQL was renamed to 0173 and parked as `candidates/learner-journey-notifications-0173.sql` until 0168–0172 are registered.

While registered:

- `npm run migrations:check` and `compile_schema.py --check` passed.
- API build, `contracts:generate` and `sdk:generate` ran. SDK, API and web typechecks passed, and so did `npm run lint`, Prettier and `npm run brentwood:pages`.
- SDK tests passed, including the notification vocabulary and producer agreement test.
- Web tests: 351 of 351 pass.
- API unit tests pass, except the FFmpeg media derivative test: FFmpeg is not installed on this machine.

Unregistered, the SDK test that compares the SDK vocabulary with the SQL fails by design: the SDK names events that no registered migration produces yet. Registration restores it.

Added, but they need PostgreSQL and the registered migration, so they run in canonical CI:

- the canonical scenario `scenarios/learner_journey_notifications.sql`, to be registered in `run_scenarios.py` with the migration. It covers:
  - learner reads, and their denial to an unrelated person;
  - a non-matching outcome refused, and a learner waiver refused;
  - a matching outcome accepted;
  - a cancelled information request returning the application to review with its submission time;
  - notification rows and execute privileges.
- `programs-enrollment` integration assertions for:
  - the applications read, and its denial to an unrelated person;
  - the single registrar read, and its denial;
  - resubmission by id;
  - the submitted and decided notifications.

## Registration (remaining)

Once 0168–0172 are registered on main:

1. Move the candidate to `forward/0173-learner-journey-notifications.sql`.
2. Merge into its `notification_class`, `notification_email_purpose` and `notification_email_title` every event that 0166–0172 add.
3. Write the wrapper guarding the `0172-program-publication` ledger row and register 0173 in the manifest with its checksums.
4. Recompile `schema.sql`.
5. Add the seven triggers to `verify_schema.py`.
6. Register the scenario in `run_scenarios.py`.
7. Update `STATE.json` and the next manifest id.
8. Run `migrations:check`, `db:verify` and the SDK tests. Canonical `verify` and `browser-regression` are the merge gate.

## Limitations and remaining work

- 0173 is not applied to primary; that needs separate owner authorization. It changes how existing commands behave (requirement transitions and information requests), so release the API before applying it to primary.
- A real email send through a verified sender is owner work:
  - verify the sending domain at the provider, with SPF, DKIM and DMARC;
  - set `BECOMUNA_API_ORIGIN` and the sender environment variables;
  - schedule the notification worker;
  - mark the sender identity verified;
  - perform one observed live send.
- No browser regression yet covers the new sections.
- Independent acceptance of these journeys is pending.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Migration](../../../../packages/database/schema/candidates/learner-journey-notifications-0173.sql)
- [Programs and enrollment](../../../product/PROGRAMS-AND-ENROLLMENT.md)
- [Messaging and collaboration](../../../product/MESSAGING-AND-COLLABORATION.md)
