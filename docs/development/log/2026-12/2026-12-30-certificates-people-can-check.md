# Certificates and badges people can check

Assignment: product owner, December 30: work on certificates and badges, aligned with best practices and approaches like Coursera's. This is slice 3 of the [gradebook and learning records brief](../../intake/gradebook-and-learning-records/EXECUTION-BRIEF.md).

Base revision: `c82318f`, main with `0253-study-group-policy-text`.

## Meaningful changes

- Migration `0254-credential-verification`: an award version holds its statement, skills, signatory and end; issuing sets the end date; anyone can check a code; the learner, or a minor's verified guardian, decides whether the check names them.
- The certificate is a landscape page with a QR code and the badge carries the link. Both were redrawn.
- A public page at `/verify/<code>` says whether the award still counts.
- A learner's wallet lists awards from every school, with a public link, LinkedIn's form filled in and the name choice. Before, a learner without an organization workspace was refused their own awards.
- A guardian shows or hides a child's name from the child's record.
- Staff write the statement, end and signatory in the draft form. The approver reads them in the list. A revision starts from the version it revises.
- Brentwood `50f73295` widens the wallet and administration pages. It is on the Brentwood branch `claude/great-albattani-082n0m`, not on Brentwood main.

## Verification

Run locally on this change merged with the base revision:

- Database: schema apply, all scenarios including the new one, reporting candidates, and fresh against upgraded catalogs.
- API: 110 integration tests with an accepted and a refused request for every operation, real PDF tests, unit tests. The new HTTP journey runs from draft to withdrawal.
- Web: unit tests, typecheck, lint, format, architecture, page compositions, Brentwood, bundle and release checks. The full browser suite passed: 55 destinations, 206 checks, with a new credential journey for a teacher, registrar, learner, guardian and signed-out visitor at 390 and 1440 pixels, and no blocking accessibility findings.
- Brentwood: 1,148 Storybook tests and its other checks passed. Its size budgets fail, as they did before this change.

`verify` and `browser-regression` have not run in CI on this revision.

## Limitations

- The number 0254 is provisional. Main reserves 0254 and 0255 for the website renderer, so the coordinator allocates this one on main, as 0256 if that pair lands first. It has not reached primary, and primary application needs the product owner's authorization.
- Until it is applied, the wallet works as before for a person in a school workspace; checking a code, choosing a name and saving a statement do not.
- An award file made before 0254 keeps its earlier design, without the link.
- The browser suite has no file storage, so no certificate is downloaded there.

## Remaining work

Take the Brentwood commit to Brentwood main before this pin reaches main. A delivering organization separate from the issuer and an issuer logo (slices 2 and 3), Open Badges 3.0 files and issuing on completion are not built.

## References

- [Migration](../../../../packages/database/schema/forward/0254-credential-verification.sql) and [scenario](../../../../packages/database/schema/scenarios/credential_verification.sql)
- [API journey](../../../../apps/api/tests/integration/credential-verification.test.ts)
- [Browser journey](../../../../scripts/credential-browser-journey.mjs)
- [Product rules](../../../product/ACADEMIC-RECORDS-AND-CREDENTIALS.md)
