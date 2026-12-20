# December 20, 2026 — Screens for unused API operations, joined into one product

The product owner asked for web screens, with no API or database change, for existing API operations that no screen used. The screens follow the Brentwood reference and CAN OS (`e8a513c`). The owner then added that this is one product, not a collection of screens. Six agents each built one area on their own branch. This entry records how the branches were combined and the decisions made during integration.

## Meaningful changes

- **Combined branches.**
  - Admissions: [log](2026-12-20-admissions-screens.md).
  - Curriculum supplier and distribution: [log](2026-12-20-supplier-screens.md).
  - Student support: [log](2026-12-20-support-screens.md).
  - Learning requirements: [log](2026-12-20-requirements-screens.md).
  - Assessment authoring: [log](2026-12-20-assessments-screens.md).
  - Smaller items: [log](2026-12-20-smaller-screens.md).
  - Two merge conflicts kept both sides: the person record Learning tab imports, and the programs work record.
- **No orphan pages.** Each capability lives in a hub people already use:
  - **Program progress:** a My Learning section (`/learning?section=programs`) and a Family disclosure (`/family?section=programs`).
  - **Staff program enrollment:** opens in place on the person record's Learning tab (`?enrollment=`).
  - **Applicant application and offer:** in the learning opportunity page's Admission panel. Brentwood `4eb5ae7` added an optional `admission.workspace` slot to `DiscoveryDetailPage` for this, and Becomuna pins that archive. The separate application page and its route are removed. The home dashboard's **View application** opens `/discover/:deploymentId?personId=`.
  - The interim routes `/learning/programs`, `/family/programs`, `/organizations/:organizationId/people/:personId/programs/:enrollmentId` and `/discover/:deploymentId/application` never reached main.
- **Study group posts.** Posts are messages in the group's own conversation thread (`create_study_group_post` writes `communication_messages`, 0056). The separate posts board showed every message twice and was removed. The group Discussion already posts and lets facilitators hide a message with a reason.
- **Professional profile.** Settings' **Edit professional profile** opens the profile's Edit tab (`?tab=edit`). A saved profile opens as its record, titled with the person's name.
- **Browser regression.** New steps:
  - the teacher opens the Class Assessments tab;
  - the learner and guardian reach Program progress from My Learning and Family;
  - the saved professional profile is checked by its name.

## Verification

- **Static checks:** web `tsc`, `eslint apps/web --max-warnings 0` and `prettier --check apps/web docs scripts` pass.
- **Unit tests:** 316 web unit tests pass.
- **Repository checks:** `architecture:check` (19 debt entries, unchanged), `brentwood:check`, `brentwood:test`, `brentwood:pages`, installed `brentwood:audit` (no violations) and `docs:check` pass.
- **Browser regression, local on PostgreSQL 18:**
  - Before the Brentwood pin: 10 personas, 52 destinations, 152 persona-route checks.
  - Main `9a1c44a0` in the same environment: 49 destinations, 149 checks.
- **Brentwood `4eb5ae7`:**
  - typecheck, lint and format pass;
  - the full `check` passes up to `test:size`, which already fails on Brentwood main;
  - `test:package`, `build-storybook` and the Learning opportunity stories (6) pass.

## Remaining work

- **API gaps** listed in each area log. Common ones:
  - no list reads for distribution rights, recruitment lists, gradebook grants, support plans, assessment item banks and results;
  - no notifications for admissions, support, requirements or assessments;
  - learners and guardians reach program enrollments only through class placements.
- **Browser scenarios needing seeded data:** supplier and distributor, support coordinator, program enrollment with requirements, and admission review through offer. No synthetic persona holds that data today.
- **Brentwood follow-ups:**
  - a sections slot on `FamilyPage`; program progress currently uses its report-links slot;
  - a link slot on `StudentServicesPage` for the support caseload.

## References

- Brentwood log: `docs/development/log/2026-12/2026-12-20-discovery-admission-workspace.md` on Brentwood `claude/laughing-allen-ecveot`.
