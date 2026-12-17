# SHCU production setup script

## Meaningful changes

Implementation `6de7107d86f29c714c6aa8fb624477acd4874eba` on `claude/exciting-curie-wzv43f` (`b927abb6`). `scripts/shcu-production-setup.mjs` sets up South Hayward Community University through canonical APIs with the generated SDK. Each command runs as the signed-in person whose bearer session is in `BECOMUNA_SESSION_TOKEN`. The script never prints the token and does not access the database directly. `--apply` (owner) accepts platform-operator assignment `0ec835cc-…`. It then checks that `adult-learning` is published as `805b5e1e-65dd-f3d9-b4ad-6d17a79b652f` and refuses an organization with the same name under a different id. It then creates or reads back the organization, Pacific settings, the `community_learning` operation, the physical site and route identity `shcu/family-life-complex`. Last, it publishes the brand (`#31065c`/`#f6c444`), creates the website and creates a draft revision. Organization, operation and site ids are fixed UUIDv5 constants. The revision idempotency key is a digest of the template, brand and content, so changed content creates a new revision and an unchanged rerun replays.

Approval is not run by the owner. `ws06_approve_website_revision` refuses a reviewer who created the revision, and it requires an evidence document version owned by the organization. `--approve` therefore runs with a second SHCU administrator's session. It takes `SHCU_WEBSITE_ID`, `SHCU_REVISION_ID` and `SHCU_REVIEW_EVIDENCE_VERSION_ID`. The owner's next `--apply` publishes the approved revision. `--dry-run` prints the planned requests and sends none.

`scripts/shcu/website-content.json` maps the SHCU static site (revision `e763ee7b`) and its editorial drafts onto the v1 slots `identity`, `about`, `programs`, `audiences`, `contact` and `actions`, and records its sources. It describes free, noncredit community education in Hayward and lists the five announced offerings with their source delivery descriptions. It states that registration is through Becomuna and is not yet open. GTCDC appears as the community partner and the published contact for class questions; the GTCDC registration copy error is not reproduced. The content includes no schedules, instructors, curricula, credentials, year or media. The shield mark is a placeholder and the external photographs are unverified, so the revision attaches no media. `actions` is empty because no Becomuna registration path exists yet.

## Verification

`apps/api/tests/integration/shcu-setup.test.ts` drives the script's exported functions through the real Fastify app and the source SDK. The disposable database `becomuna_test_shcu_setup` was migrated with the existing runner on a local PostgreSQL 18 container. The synthetic `outsider` persona had a pending `platform_operator` assignment. With `BECOMUNA_DISPOSABLE=1 BECOMUNA_ADMIN_URL=postgresql://postgres:postgres@127.0.0.1:5433/postgres`, the test passed, with these results:

- A non-operator (`teacher-a`) is denied at role acceptance and nothing is written. A dry run writes nothing.
- The owner run accepts the assignment. It creates the organization (`organization_administrator` granted by `establish_organization`), settings, operation, site, route, brand, website and draft revision, and stops at `awaiting_independent_review`.
- The author's own approval is denied (404). A second SHCU administrator approves with an organization-owned evidence version, and the approval replay returns the same review.
- The owner rerun publishes. Publication history returns the exact reviewed content on `adult-learning`.
- A further rerun returns the identical result with unchanged row counts.

`npm run lint` and `npm run typecheck` pass, and the new files pass Prettier.

## Remaining work

Not rehearsed: production itself, the owner's real session, and the canonical Files upload and staff invitation. The test seeds the reviewer assignment and evidence document with SQL, as `launch-workflows` does. Production publication needs a second SHCU administrator invited through the product, and a review evidence document uploaded to SHCU through Files. A public URL needs a website domain that is requested, verified and activated. Until then, `/public/websites/{hostname}` cannot resolve. The site is reachable in the workspace at `/o/shcu/family-life-complex`. The v1 legacy renderer displays identity, about, programs, audiences and contact, and ignores `actions`. Classes, offerings and the Becomuna registration path remain separate work.

## References

- [SC-03 South Hayward University](../../../scenarios/03-SOUTH-HAYWARD-UNIVERSITY.md)
- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
- [Development coordination](../../README.md)
