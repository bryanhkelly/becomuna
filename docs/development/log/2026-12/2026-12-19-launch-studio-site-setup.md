# Launch Studio forms and shared site details (0148)

Date: 2026-12-19. Product owner directed: Launch Studio returns to the CAN OS form-based setup (CAN OS `6d76c493`, November 20: `src/domain/school-configuration.ts`, `EstablishSiteProfileUnified.tsx`). Launch Studio and site settings are two ways to edit the same site facts. A toggle inside Launch Studio switches to the AI-enhanced Gloo version, some facts are collected only by the assistant, and `/site/new` still lands on Launch Studio. Work record: [LAUNCH-STUDIO](../../work/LAUNCH-STUDIO.md).

Status: **implemented and verified on disposable databases, on branch `claude/dazzling-keller-eebth6`. Migration `0148-launch-studio-site-setup` is registered and not applied to primary. Brentwood is pinned to its branch commit `f5b124ba`, not yet on Brentwood main.**

## Meaningful changes

- **Migration `0148-launch-studio-site-setup`** (only adds a table and functions, and replaces one read function compatibly):
  - `site_setup_details` (forward-owned, one row per site) holds the description, community served, public contact email and phone, and current website. Each is checked in the database. No application-role table access.
  - `get_site_profile_settings` also returns `details`.
  - `update_site_setup_details` saves in person or online, the address and the details in one command. It checks the expected profile revision and status, replays an identical retry and rejects different details for the same id. It edits only draft or active sites, and refuses to make a site online while it has in-person spaces that aren't retired. It emits `site.profile.updated` and audits the prior values.
- **API** (OpenAPI and SDK regenerated): `getSiteProfile` gains `details`. New `POST /api/v1/organizations/{organizationId}/sites/{siteId}/setup-details` (`updateSiteSetupDetails`).
- **Web**:
  - `useSiteSetupDetails` (`apps/web/src/lib/site-setup-details.ts`) is the one hook for the shared form. It uses the same query as site settings.
  - Site settings shows a Site details panel. The address moved from the profile form into it.
  - Launch Studio opens in forms mode, with sections Site details, Website and brand, Your team, Programs and classes, and Opening readiness. Sections other than site details link to the page that owns them. The toggle sets `?mode=` and is remembered in local storage. The assistant version is unchanged apart from carrying `mode=assistant`.
- **Brentwood** `f5b124ba` (branch `claude/dazzling-keller-eebth6`): `LaunchStudioPage` forms and assistant variants, `SiteSetupDetailsDraft`, and `SiteSettingsPage.setupDetailsForm`. See Brentwood's log of the same date.

## Verification

- **Database:** `db:apply`, `db:migrate` on a fresh database, `db:migration-equivalence`, `db:scenarios`, `migrations:check` and `db:verify`.
- **Contracts:** `contracts:check`, `sdk:check`, `foundation:accept` and `architecture:check`.
- **Docs and status:** `docs:check` and `status:repo`.
- **Code and tests:** `typecheck`, lint, format and `npm test`. Brentwood gates: `brentwood:check`, `brentwood:test`, `brentwood:pages` and `brentwood:audit`.
- **Integration:** `site-setup-details` (save, readback, replay, conflicts, validation, the online guard, audit, no direct table access and cross-founder denial), `site-signup` and `organization-journeys`.
- **Browser:** `test:browser` passed with 10 personas, 48 destinations and 142 checks. The site leader journey now saves site details in Launch Studio forms mode, reads them back from the API and site settings, and switches to the assistant with the toggle.

## Remaining work

- Applying 0148 to primary needs separate owner authorization.
- Becomuna main should pin a Brentwood commit on Brentwood main. That needs the Brentwood change merged to main first; Brentwood's size budgets already fail on its main.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Integration test](../../../../apps/api/tests/integration/site-setup-details.test.ts)
- [Migration](../../../../packages/database/schema/forward/0148-launch-studio-site-setup.sql)
- [Launch Studio page](../../../../apps/web/src/pages/launch-studio-page.tsx)
