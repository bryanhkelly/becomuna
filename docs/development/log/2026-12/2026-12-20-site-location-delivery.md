# Site settings sections, hybrid delivery and site addresses (0156)

Date: 2026-12-20. Product owner directed, from site settings for Test.01: "why cant i edit the address", "site settings should look like personal settings", "things like rooms is missing", "there should be a hybrid option", and "predesignated online rooms are not standard. there should be at least a mailing address for online with an optional physical address and a physical address required for in person". This is phase 1. Work record: [LAUNCH-STUDIO](../../work/LAUNCH-STUDIO.md).

Status: **implemented and verified on disposable databases, on branch `claude/dazzling-keller-eebth6`. Not merged to main. Migration `0156-site-location-delivery` is not applied to primary.**

## Meaningful changes

- **Migration `0156-site-location-delivery`:**
  - A site teaches in person, hybrid or online. Hybrid is a physical site that also teaches online: `sites.kind` stays `physical` and the new `site_setup_details.online_delivery` is true. Rooms, scheduling and room reservations already treat physical sites as having rooms, so no scheduling function changes.
  - Adds `site_setup_details.mailing_address`.
  - `update_site_setup_details` takes the delivery and the mailing address in place of the kind. An in-person or hybrid site needs a physical address. An online site needs a mailing address and may keep a physical address, which is no longer cleared when the site moves online. A site still moves online only after its in-person rooms are retired.
  - The site profile and Launch Studio's site facts return `delivery` and `mailingAddress`. The assistant's delivery mode "both" is saved as hybrid instead of in person.
  - A new in-person room needs an in-person or hybrid site with a physical address. Existing rooms and virtual spaces are untouched.
  - No existing row changes.
- **API** (OpenAPI and SDK regenerated):
  - `updateSiteSetupDetails` takes `delivery` (`in_person`, `hybrid` or `online`) and `mailingAddress` instead of `kind`.
  - The site profile adds `delivery` and `mailingAddress`.
  - Launch readiness: the site details are incomplete without the physical address (in person and hybrid) or a mailing address (online). Test.01, an online site without a mailing address, now shows "Add a mailing address".
- **Web:**
  - **Site settings** has a section menu like personal settings: Overview, Profile, Location and delivery, Rooms and spaces, Website and brand, Site address (URL), People and access and Close site, at `/organizations/:organizationId/sites/:siteId/settings/:section`.
  - **Location and delivery** edits the delivery and both addresses at any time. The General panel's read-only address is gone.
  - **Rooms and spaces:** Virtual is no longer offered; existing virtual spaces show as "Virtual (legacy)". An online site, or one without a physical address, explains why it can't have rooms and links to Location and delivery.
  - **Launch Studio** site details use the same form.
  - Site creation still offers in person or online. Hybrid is chosen afterwards in Location and delivery or Launch Studio.

## Verification

- **Database:** `migrations:check` (156), `db:verify`, `db:migration-equivalence` and `db:scenarios`.
- **Contracts:** `contracts:check`, `sdk:check`, `foundation:accept`, `architecture:check` and `status:repo`.
- **Code and tests:** typecheck, lint, API tests (362) and web tests (322). Brentwood gates: `brentwood:check`, `brentwood:audit` and `brentwood:pages`. Brentwood `2feb6c9` is pinned; its 1000 stories, unit tests, foundations and package checks pass.
- **Integration:** `site-setup-details` covers the delivery and address rules, hybrid, keeping the physical address online, and audit records. `launch-studio-shared-facts` covers "both" saved as hybrid, the address and mailing address readiness items, and keeping the address online. `organization-journeys` covers the room rule.
- **Browser:** `test:browser` passed with 10 personas, 53 destinations and 163 checks. A platform administrator opens Rooms and spaces at a seeded site without an address, follows the notice to Location and delivery, adds the address, and then creates a room. A delegated site leader sees the site's sections but not Close site, and edits the profile in Profile. Launch Studio's address shows in Location and delivery, which offers Hybrid.

## Remaining work

- Merge to main and apply 0156 to primary, on the product owner's authorization. 0156 must be applied before the API release that uses it.
- Phase 2: compliance documents (certificate of occupancy, insurance, inspections) with expiry and reminders.
- Phase 3: hours and closures, emergency information and policies.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Migration](../../../../packages/database/schema/forward/0156-site-location-delivery.sql)
- [Integration test](../../../../apps/api/tests/integration/site-setup-details.test.ts)
