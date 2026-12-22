# Program Studio step 4: Rules (0165)

Date: 2026-12-21. Product owner directed: "finish the entire experience" for Program Studio, keeping the studio's existing step list (Rules, Calendar, Admission, Pricing, Website, Review, Publish), built in studio order, with jurisdiction optional and requirements, notices and opening registration at the end as part of the confirmation; then "Yes, start step 4".

## Meaningful changes

- **Database (`0165-program-rules`, registered after `0164-organization-event-video`, whose ledger row its wrapper guards).**
  - `program_version_settings` gains how attendance is taken (each session, or daily sign-in and sign-out), a minimum share of sessions attended (1-100 percent), minimum hours (up to 10000), whether an assessment is required, the learners each adult may supervise (1-100) and whether curriculum must be approved before classes start. Attendance is null until the step is answered; the step is complete once it is set.
  - `program_version_eligibility_rules`: conditions beyond age (residency, membership, prerequisite, placement, school enrollment, household income), each with a description and how it is checked (the family or learner confirms it, a document, or staff review). At most ten per version, frozen once the version leaves draft.
  - `set_program_rules` for program authors on a draft: locked blueprint fields refuse other values, the expected settings revision is checked, a command replays by id and is audited. `program_configuration_options`, `program_settings_json` and `get_program_configuration` keep their signatures and add the new options, answers and the step's progress.
  - Requirements that follow from these answers and the others (staff screening for programs with minors, approved curriculum for credit) are not decided here. They are derived at Review, the confirmation at the end.
- **API.** `PUT /api/v1/organizations/{organizationId}/program-versions/{programVersionId}/rules` (`setProgramRules`); the settings and configuration reads carry `rules`, the options carry attendance styles, eligibility kinds and how each is checked, and blueprints may default or lock each rules answer. Contracts and SDK regenerated.
- **Brentwood.** Program Studio's Rules step (`ProgramStudioRulesStep`), with stories, promoted.
- **Web.** Saving "What learners earn" moves on to Rules; the Rules step saves through the canonical command and reads back after a reload.

## Verification

- On main at `6c2d9339` (commit `3c6c2a9b`) after `verify` and `browser-regression` passed on that revision; main accepts no other.
- The browser regression saves Rules as the platform administrator and reads it back; steps 5-7 extended the same flow (main `9df6e0f4`).

## Remaining work

- Apply 0165 to primary, which needs the owner's separate authorization.
- Steps 5-10: Calendar, Admission, Pricing, Website, Review (with the derived requirements, notices and acknowledgements) and Publish (publish, open registration and go live).

## References

- [Work record](../../work/PROGRAM-CONFIGURATION.md)
- [Specification](../../intake/program-configuration/SPEC.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Migration](../../../../packages/database/schema/forward/0165-program-rules.sql)
