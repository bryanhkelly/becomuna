# Test setup through the API: marketplace, messaging, family, programs, launch and learning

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
| `launch-workflows`        | 21                | 5     |
| `learning-journeys`       | 26                | 0     |

`marketplace-sites` no longer loads `scripts/marketplace-browser-seed.sql`; the browser regression still does.

`support/builders.ts` gained `proposeListing`, `acceptListing`, `revokeRoles`, `createTeenager`, `approveProgram`, `joinClass` and `enrollTeenager`, each made of real requests. `giveOrganizationRole` can give a role at one site. `recordAdult` files the birth date that finance and safeguarding roles require.

`support/stripe.ts` holds the Stripe stand-in, the signed events and the payment worker that `commerce-hosted-checkout` had to itself. `launch-workflows` now pays through hosted checkout and a signed event, and its refunds settle the same way.

`learning-journeys` starts from a school that signs up and is approved, a 15-year-old whose parent approves the account and the program, and a teacher the school appoints. Its helper `support/returns-and-keys-journey.ts` no longer changes rows either: the teacher brings due times forward and the test waits about two seconds for them to pass, the school replaces the guardian's authority, and the teacher is offboarded and appointed again. `support/reminder-pass.ts` runs the scheduled pass under the worker's own login, where the suite used to call one database function. `builders.ts` gained `replaceGuardianAuthority`.

## What the direct writes were hiding

- `private-messages` left the learner's birth date blank, and an unknown age counts as under 18. With an adult learner the guardian correctly sees nothing, so the learner is now a 15-year-old whose parent approved the account and the program.
- `private-messages` gave safeguarding duties without the adult check or the recorded review that the product requires. Both now happen.
- `program-configuration` changed a program's age rule after publishing an offering of it. The database refuses that once the version itself is published. The program now allows exceptions while it is a draft.
- `launch-workflows` gave finance roles without the adult check, and opened registration with a closing date. No operation sets a closing date, so the public offering now shows none.
- `launch-workflows` checked that finance can't allocate a payment the provider has not confirmed. Payments are only ever recorded from a confirmed event, so the product cannot reach that state. `commerce-lifecycle`, which writes ledger rows on purpose, now checks the refusal, for a person's purchase rather than an organization's. `launch-workflows` checks that a forged event is refused and changes nothing.
- `learning-journeys` gave a teacher catalog authority and the platform operator role. The school now writes the questions, and the installation's operator searches accounts.
- `learning-journeys` turned one learner from a child into an adult by editing a birth date. The child is now refused, the parent may decide for them, and an adult classmate shares and withdraws their own details, which the child then sees and stops seeing.
- `learning-journeys` gave the guardian the gradebook only. A school that confirms a parent must include enrollment, which also opens the child's circle, so the school narrows the authority before the test checks that a gradebook-only guardian is refused.

## Missing operations

These writes stay because nothing in the product reaches the state. `launch-workflows` also moves an abandoned upload a day into the past, which no operation should do. Two others, finishing a launch and retiring a room, were [built the same day](2026-12-31-finish-launch-and-retire-room.md).

- An organization cannot author its own program blueprint, though programs can start from one (`program-configuration`).
- Finance couldn't request a refund of an organization's purchase, only of a person's (`launch-workflows`). [Refunding an organization's curriculum purchase](2026-12-31-curriculum-purchase-refunds.md) adds it.
- Nothing records a person's consent to marketing or audience follow-up, which capturing website interest and adding a prospect both require (`launch-workflows`).
- A launch interest event needs a community event that has none, and every operation that schedules one creates it (`launch-workflows`).
- A question bank is created only by publishing a course that was imported with a quiz, and no operation lists banks. Adding a question needs the bank's id, so no client can find where to add one (`learning-journeys` reads the id back).
- No role a school can give only reads the catalog (`program-record-measures`).

## Verification

- Each changed suite, and the other suites that use the changed builders, passed on a disposable PostgreSQL 16.
- Every refusal the suites checked is still checked. The age exception refusal now uses a program that was never configured to allow exceptions, rather than one configured to refuse them.
- Not exercised: the remaining integration suites, the scripted browser regression, and CI.

## Remaining work

The largest remaining ceilings are `reference-workflows` (73), `instruction_delivery.sql` (20), `ai-execution-durable-runtime` (15) and `communications-journeys` (13).

## References

- [Test architecture standard](../../../engineering/TEST-ARCHITECTURE-STANDARD.md)
- [Planned work log](2026-12-31-curriculum-planned-work.md)
