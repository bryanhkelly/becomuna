# A website lists its programs as its previews do

The product owner asked for a check before launching the first website and directed "Build the four fixes".

## Meaningful changes

- **Same programs as the preview.** Migration 0323 makes the published website read the list its previews read. Before, a program that takes applications or requests showed in the preview and was missing once published, and a program by invitation could show.
- **The right button.** Renderer 1.26.0 shows Register, Buy, Apply, Ask for a place, Join the waitlist or See details from each program's own rule. The public offerings answer carries `entry`; its `action` keeps only the path. 0324 trusts that release and 0325 installs its eleven designs.
- **Closed stays listed.** A program whose date passed, or whose open registration staff closed, stays announced as closed until its class ends or is cancelled. One not open yet shows its opening date. Its link leads to the program's page, also while registration is off.
- **Public wording.** The studio writes no placeholder notice or description, leaves out a blank Leadership page and adds a home card only with a headline or welcome. The renderer leaves blank sections out and names a home page Home.
- **Schema model.** It now names the raised hands table and the shown results column that 0322 added, and its check names the guest email index of 0320; the compiled schema check had failed on main without them. The compiler leaves a column to the migration that adds it, as it does for tables.
- **Migration numbers.** The product owner directed "Website fixes go first", so the unregistered calendar scheduling revision moved from 0323 to 0326.

## Verification

Run locally, with no change to primary.

- `website_program_listing.sql` publishes a website with nine programs and finds the published list equal to the preview: six listed, with the steps apply, ask for a place, register, closed (twice) and wait until open; invitation, never opened and ended are left out.
- All database scenarios, the migration equivalence check, the unit tests and 36 API integration tests over websites, registration, admission and programs passed. Typecheck, lint, format, documentation, migration, feature and architecture checks passed.
- Website Templates: 220 tests and 4,554 browser page views passed for the release.
- In a browser a site made, approved and published a website with six programs; each showed its own button, and each button opened that program's page signed out, the closed one included.
- The full browser regression passed its website, program, admission and pathway journeys. It then stopped in the join-and-share journey: "Leave classroom" stays inert behind the class window that `eef54218b` introduced, which this change does not touch. The minor accounts journey after it did not run.

## Remaining work

- 0323, 0324 and 0325 are not applied to primary and wait for the owner. All three follow the API release.
- A website published from renderer 1.25.0 stops opening until it is saved and published again. None was published on primary when this was written.
- A program whose own page is not live asks a visitor to sign in, as before.
- Sessions on the public calendar, pictures, restoring an earlier version and choosing programs per site are not part of this.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
