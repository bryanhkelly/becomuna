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
- A program award names the related organization its program chose as issuer, and who delivered the program, on the certificate, public page and wallet. It is refused once that relationship ends. Class awards are unchanged.
- Recording a completion issues every published award it earns, at the product owner's direction (December 30). The approver of the award is recorded as issuing it. Awards drafted earlier stay manual.
- An organization's manager sets a certificate logo in organization settings. New certificates carry the named issuer's logo, and issued ones keep theirs.
- A downloaded badge is an Open Badges 3.0 file: a signed VC-JWT baked into the SVG, with public addresses for its key, issuer and withdrawal status. It names the learner only when allowed.
- Verified time issues the awards it earns, by the same rules as staff issuing them. Learning hours, below, records that time.
- **Learning hours** (`/learning-hours`, linked from Site settings and the Work queue) records verified time. The leader of a session's site, or whoever manages the organization running the class, confirms, adjusts or voids a whole session from the attendance the teacher took. A repeat adds nothing, a change needs a reason, and a corrected attendance brings the session back.
- A name a guardian allowed is hidden once that guardian's authority ends.
- Brentwood `50f73295` widens the wallet and administration pages. It is on Brentwood main through `32bb464`.

## Verification

Run locally on this change merged with the base revision:

- Database: schema apply, all scenarios including the new one, reporting candidates, and fresh against upgraded catalogs.
- API: 110 integration tests with an accepted and a refused request for every operation, real PDF tests, unit tests. The new HTTP journey runs from draft to withdrawal.
- Web: unit tests, typecheck, lint, format, architecture, page compositions, Brentwood, bundle and release checks. The full browser suite passed: 55 destinations, 206 checks, with a new credential journey for a teacher, registrar, learner, guardian and signed-out visitor at 390 and 1440 pixels, and no blocking accessibility findings.
- Brentwood: 1,148 Storybook tests and its other checks passed. Its size budgets fail, as they did before this change.

The named issuer, automatic awards, the guardian rule, the logo, Open Badges and awards for verified time were added after those runs. Their database scenario, this change's own HTTP journey, the typecheck and the pre-push checks ran on them; the other integration tests and the browser suite did not.

For the logo, the HTTP journey uploads a picture, refuses a file that is not one, issues a certificate, removes the logo and finds a picture in the certificate made afterwards. A sample certificate was inspected by eye. The settings panel has no test and was not opened in a browser, and a named partner's logo has no scenario of its own.

For Open Badges, the HTTP journey earns a badge, checks its signature and status as a signed-out stranger, allows the name, then withdraws the badge and sees that in its status. The format follows the specification's source (1EdTech/openbadges-specification, December 22, 2026). 1EdTech's validator has not checked a badge: it needs a public address, and it could not be built here. No badge was imported into an outside wallet. The unit tests in `open-badge.test.ts` were written but not run locally.

For learning hours, the instruction HTTP journey confirms, repeats, changes and voids a session's time, and refuses its teacher, another site's leader and another organization's manager. In a browser, a site leader found a session in the Work queue and confirmed it at desktop and phone widths; that check is not in the browser suite. Not tested: a session confirmed again after its attendance was corrected, an online class, and an award issued from time confirmed on this page (the scenario covers awards from verified time by writing it directly).

`verify` and `browser-regression` have not run in CI on this revision.

## Limitations

- The number 0254 is a stand-in. 0261 is expected for this migration, which is renumbered once the ones before it are on main. It has not reached primary, and primary application needs the product owner's authorization.
- Until it is applied, the wallet works as before for a person in a school workspace; checking a code, choosing a name and saving a statement do not. The logo panel in organization settings shows an error.
- CEUs are not calculated from verified time.
- An award file made before 0254 keeps its earlier design, without the link.
- The browser suite has no file storage, so no certificate is downloaded there.

## Remaining work

Set the signing key where the API runs, then check a real badge with 1EdTech's public validator. CEUs from verified time (slice 2) and Open Badges files for certificates are not built.

## References

- [Migration](../../../../packages/database/schema/forward/0254-credential-verification.sql) and [scenario](../../../../packages/database/schema/scenarios/credential_verification.sql)
- [API journey](../../../../apps/api/tests/integration/credential-verification.test.ts)
- [Browser journey](../../../../scripts/credential-browser-journey.mjs)
- [Product rules](../../../product/ACADEMIC-RECORDS-AND-CREDENTIALS.md)
