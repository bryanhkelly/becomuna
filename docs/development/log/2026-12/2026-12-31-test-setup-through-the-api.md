# Test setup through the API: marketplace, messaging, family and programs

Date: 2026-12-31. The product owner asked to replace fixtures in the remaining areas, one at a time, "using real APIs and proper dev approaches and standards". Based on main at `646c144a`, after the planned work commits on the same branch. Tests and test documents only: no route, migration or screen changed.

## Meaningful changes

| Suite                     | Raw writes before | After |
| ------------------------- | ----------------- | ----- |
| `launch-workspace`        | 1                 | 0     |
| `marketplace-sites`       | 8                 | 0     |
| `private-messages`        | 20                | 0     |
| `family-materials`        | 15                | 0     |
| `family-tutoring`         | 19                | 1     |
| `program-configuration`   | 15                | 3     |
| `program-record-measures` | 5                 | 1     |

`marketplace-sites` no longer loads `scripts/marketplace-browser-seed.sql`; the browser regression still does.

`support/builders.ts` gained `proposeListing`, `acceptListing`, `revokeRoles`, `createTeenager`, `approveProgram`, `joinClass` and `enrollTeenager`, each made of real requests. `giveOrganizationRole` can give a role at one site.

## What the direct writes were hiding

- `private-messages` left the learner's birth date blank, and an unknown age counts as under 18. With an adult learner the guardian correctly sees nothing, so the learner is now a 15-year-old whose parent approved the account and the program.
- `private-messages` gave safeguarding duties without the adult check or the recorded review that the product requires. Both now happen.
- `program-configuration` changed a program's age rule after publishing an offering of it. The database refuses that once the version itself is published. The program now allows exceptions while it is a draft.

## Missing operations

These writes stay because nothing in the product reaches the state.

- Nothing finishes a launch, so a site never reads as launched (`my-sites`).
- Nothing retires a room. A site with an active classroom cannot move online, so adding a classroom rules that out (`site-setup-details`).
- An organization cannot author its own program blueprint, though programs can start from one (`program-configuration`).
- No role a school can give only reads the catalog (`program-record-measures`).

## Verification

- Each changed suite, and the other suites that use the changed builders, passed on a disposable PostgreSQL 16.
- Every refusal the suites checked is still checked. The age exception refusal now uses a program that was never configured to allow exceptions, rather than one configured to refuse them.
- Not exercised: the remaining integration suites, the scripted browser regression, and CI.

## Remaining work

The largest remaining ceilings are `reference-workflows` (73), `learning-journeys` (26), `launch-workflows` (21), `instruction_delivery.sql` (20), `ai-execution-durable-runtime` (15) and `communications-journeys` (13).

## References

- [Test architecture standard](../../../engineering/TEST-ARCHITECTURE-STANDARD.md)
- [Planned work log](2026-12-31-curriculum-planned-work.md)
