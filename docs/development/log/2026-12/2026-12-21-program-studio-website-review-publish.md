# Program Studio steps 8-10: Website, Review and Publish (0172)

Date: 2026-12-21. Completes the product owner's assignment to finish Program Studio ("finish the entire experience"), after [steps 5-7](2026-12-21-program-studio-calendar-admission-pricing.md). As the owner directed, jurisdiction is optional, and the rules, requirements and notices that follow from the answers come at the end, as part of the confirmation.

## Meaningful changes

- **Website (step 8).**
  - `program_version_settings` gains the page's headline, summary and up to six highlights.
  - `program_version_page_sections` (at most eight) and `program_version_page_questions` (at most twelve) hold the rest of the page; both are frozen once the version leaves draft.
  - `set_program_page` saves the step.
  - Facts are not typed again: ages, dates, schedule, place, delivery, price and credit come from the earlier answers and are shown beside the page and in its preview.
  - Claims that need evidence (credit, certification alignment, funding approval) are listed with what would verify them.
- **Review (step 9).**
  - `program_review_json` derives what the organization must do, what families must provide and what families will see and acknowledge, each with its reason ("Because the program serves minors").
  - Obligations come from the audience, rules, outcomes, admission, pricing and delivery answers. They also include the organization's published requirements, plus a chosen jurisdiction's published requirements; the jurisdiction is optional.
  - `confirm_program_review` records who confirmed which settings revision. Any later change makes the review stale.
- **Publish (step 10).** Three separate actions:
  - `publish_configured_program` needs the review confirmed for the current answers. It publishes the version, makes the program active and creates the available offering families register through.
  - `set_program_registration` opens or closes registration.
  - `set_program_page_live` puts the page live or takes it down.
  - Each change is recorded in `program_version_releases` with who made it and when, and is audited.
  - `public_program_page` and `GET /api/v1/public/programs/{programId}` read a live page and its facts.
- **Web.** Promotes Brentwood `bd1250a3` (the three steps). The Website step shows the facts from the answers and the claims that need evidence; Review shows every answer and what follows from it, with an optional jurisdiction and confirmation; Publish takes each action as its own command and shows when it was done. The browser regression publishes, opens registration and puts the page live.
- **API.** `PUT …/page`, `GET` and `PUT …/review`, `POST …/publication`, `PUT …/registration` and `PUT …/page-state` under `program-versions/{programVersionId}`, plus the public read. Settings gain `page` and `review`, and the configuration gains `release` and the last three steps' progress.

## Verification

On main at `d441fda6` after `verify` and `browser-regression` passed on that revision (run 50989716909). The browser regression saves the page, confirms the review, publishes, opens registration and puts the page live; the integration test covers the page limits, review currency, publication, stale revisions, the public page and isolation; the database scenario checks frozen answers, obligations and privileges. Earlier runs found and fixed: the registration and page actions disappeared once the version left draft, the scenario read tables as the application role, the integration test expected seven steps, and the public page was undeclared in the access registry.

## Remaining work

- Classes still open their own registration windows within their operations; the program's open registration is the organization's statement that families may register.
- No signed-in or public web route renders the live program page yet; the API read exists.
- Requirement exceptions and claim verification have no commands yet; claims are shown as needing evidence.
- 0172 is applied to primary ([log](2026-12-22-primary-0172.md)); the API release that serves these steps is not yet deployed.
- Land the Brentwood branches (`program-studio-rules`, `program-studio-steps-5-7`, `program-studio-steps-8-10`) on Brentwood main.

## References

- [Work record](../../work/PROGRAM-CONFIGURATION.md)
- [Specification](../../intake/program-configuration/SPEC.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Migration](../../../../packages/database/schema/forward/0172-program-publication.sql)
