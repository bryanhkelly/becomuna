# December 20, 2026 — Program configuration Phase 1

The product owner assigned [program configuration](../../work/PROGRAM-CONFIGURATION.md) Phase 1: who a program is for, what learners earn and the blueprints a program starts from, set up in a Program Studio of its own. The owner's decisions are recorded in the [specification](../../intake/program-configuration/SPEC.md#decisions).

## Meaningful changes

- **Database, `0160-program-configuration`.** Platform band and credential catalogs; `program_blueprints` and versions with 18 published platform blueprints; one typed settings record per program version (audience, grade or age bands, custom range, derived age range, when age is measured, family participation, age exceptions, the credit and certificate answers) and its credential rows with each type's required details. Triggers derive the age range, keep answers and credential rows consistent (a diploma needs credit, CEUs are hours ÷ 10) and freeze settings once a version leaves draft. On every enrollment path, a class of a configured program needs a recorded birth date and an age inside the bands, measured at program start, a cutoff date or the enrollment date; credit or audit enrollment needs a credit program; and a class's age designation may narrow its program's audience, never widen it. Commands are `SECURITY DEFINER` functions for program authors (`manage_organization` or `write_catalog`, organization-wide), with replay and audit receipts.
- **API and SDK.** Six routes under `/api/v1/organizations/{organizationId}`: configuration options, program blueprints, create a configured program, read a program's configuration with step progress, and change a draft's audience and outcomes. Locked blueprint fields, stale revisions and incomplete credentials are refused with readable messages. OpenAPI and the SDK are regenerated.
- **Brentwood.** `ProgramStudioPage` (Brentwood main `32aa87c1`) was promoted into `apps/web/vendor`; main has since pinned later Brentwood revisions that include it.
- **Web.** `/programs/new` chooses a starting point and says who the program is for, then creates the draft program and continues at `/programs/:programId/studio`, which saves who it's for and what learners earn. The programs page's Create program opens it. Mapping and checks live in `lib/program-configuration.ts`.

## Verification

- Neon branch `rehearsal-0160-program-configuration` (from primary at 0159): the forward artifact applied in one transaction, seeded 18 blueprints, and the trigger checks passed (rolled back). It also reproduced the fault below and confirmed the fix.
- CI run 50700009140 (`verify/program-configuration`): `browser-regression` passed; in `verify`, `db:apply` and the scenarios passed, and the integration test failed: the options read was refused because `program_configuration_options()` ran with the caller's rights over catalogs not granted to `becomuna_app`. It is now `SECURITY DEFINER`, and the scenario reads the options as `becomuna_app`.
- Locally: schema compile check, `migrations:check`, `docs:check`, `contracts:check`, `sdk:check`, API typecheck, web typecheck, lint, the web tests (333 pass, including the new `program-configuration.test.ts`), the web production build and `brentwood:check`, `brentwood:test`, `brentwood:audit` and `brentwood:pages`.

## Remaining work

- Programs made by `publish_offering` have no settings and keep today's rules until Phase 4 migrates them; their studio is read only.
- Grade bands are checked by age; a learner's grade on record is not checked.
- Age exceptions can be allowed but not yet approved; that site administration task is later work.
- Credential issuers are typed names, not chosen organizations.
- Studio steps 4 to 10 are listed, not built.
- 0160 was applied to primary on 2026-12-21 ([log](2026-12-21-primary-0160.md)).

## References

- Work record: [program configuration](../../work/PROGRAM-CONFIGURATION.md)
- Specification: [program configuration intake](../../intake/program-configuration/SPEC.md)
- Migration allocation: [primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- Forward artifact: [0160-program-configuration.sql](../../../../packages/database/schema/forward/0160-program-configuration.sql)
- Web page: [program-studio-page.tsx](../../../../apps/web/src/pages/program-studio-page.tsx)
