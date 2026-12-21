# Program configuration Phase 1 cleanup (0162)

Date: 2026-12-21. Product owner directed: "Start the cleanup", choosing, the same day, the grade on record with an age fallback, an age exception for one learner in one class, and issuers from the organization and its relationships. An independent review of Phase 1 found no authorization hole and the enrollment gaps fixed here.

## Meaningful changes

- **Database (`0162-program-configuration-cleanup`).**
  - A grade-band program reads the learner's academic placement grade with the program's operator on the measured date. A learner placed in a selected band is eligible at any age; a minors program refuses one placed outside its bands. Without a grade on record, the band's ages are checked from the birth date, and a minors program refuses anyone 18 or older (the Grades 9-12 band's ages reach 19).
  - `program_age_exceptions`: one learner in one class of a program that allows exceptions. Enrollment staff or organization administrators request one with a reason; people who manage the class's site or the organization approve or decline it, and may revoke an approval. An approved exception admits the learner to that class while the program still allows exceptions. One open request or approval per learner and class; each command checks the expected revision, replays by command id and is audited.
  - A credential's issuer organization must be the program's organization or one it has an accepted, current relationship with, on every path (a trigger); `list_program_issuers` lists them.
  - The Workforce certificate blueprint is at revision 2: adults, with older teens admitted only by exception. Revision 1 is retired.
- **API.** `GET /program-issuers`, `GET` and `POST /program-age-exceptions` and `POST /program-age-exceptions/{exceptionId}/decision` under the organization. The outcomes check matches the database's limits (at most 1000 units and 10000 contact hours), and an adult audience refuses a grouping for minors.
- **Web.** The enrollments page shows an age exceptions panel: request one for a class and learner with a reason, and approve, decline or revoke after a confirmation. Program Studio offers the issuing organizations on "What learners earn", with "someone else" named in words; unit fields take at most two decimals within the limits; changing the program's name or description starts a new create command.
- **Brentwood** `d0deafa6`: optional `issuers` on Program Studio's outcomes step, promoted.

## Verification

- Local: schema compile check, `migrations:check` (162 agree), `docs:check`, API and web typecheck and lint, contracts and SDK current, web unit tests (302 pass, six for program configuration), `brentwood:check` and `brentwood:pages`.
- The `verify` job on the first integrated revision failed only on the partial unique index missing from the logical model; it is now declared. The new scenario (`program_configuration_cleanup.sql`) and the integration test's issuer and exception sections run in CI.
- Brentwood: typecheck, lint, format, docs, page contracts, foundations, unit tests, build, `test:publish`, `test:package`, and the eight Program Studio stories.

## Remaining work

- Apply 0162 to primary, which needs the owner's separate authorization.
- Programs still have no start date, so "program start" measures age at the later of enrollment and class start until Phase 4.
- The site leader still sees Create program on the programs page; the product owner set that aside.

## References

- [Work record](../../work/PROGRAM-CONFIGURATION.md)
- [Phase 1 log](2026-12-20-program-configuration-phase-1.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Migration](../../../../packages/database/schema/forward/0162-program-configuration-cleanup.sql)

## Browser check (December 21)

On the product owner's request ("Check the panel"), the browser regression now runs the panel end to end with the production build on a disposable database ([fixture](../../../../packages/database/schema/fixtures/program_age_exception_browser.sql)): Harbor's registrar requests an exception for a 30-year-old in a grades 6-8 Class; the registrar cannot decide it and enrolling is still refused; the site leader of the Class's site, who sees no request form, approves it; enrolling then succeeds. Screenshots at 390 and 1440 px are kept with the run. Two fixes came from it: class search read "Search classs" in every class picker, and a site's managers were shown the request form although only enrollment staff and organization-wide administrators may request. The registrar enrolls through the canonical enrollment command (the API behind the page's Enroll in Class form): refused with 422 before the exception and on a request alone, accepted after approval.
