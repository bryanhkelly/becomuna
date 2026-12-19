# Launch Studio shared facts, progress and site settings setup (0151)

Date: 2026-12-19. Product owner directed: "Make all of the recommended changes. Additionally if I go to site/settings I should have the ability to modify any of the items". Work record: [LAUNCH-STUDIO](../../work/LAUNCH-STUDIO.md).

Status: **implemented and verified on disposable databases, on branch `claude/dazzling-keller-eebth6`. Brentwood is pinned to Brentwood main `baa5869f`. Migration `0151-launch-studio-shared-facts` is registered and not applied to primary.**

## Meaningful changes

- **Migration `0151-launch-studio-shared-facts`** (adds functions and one column with a default, and replaces two functions compatibly):
  - **Shared facts:** `launch_write_brief` saves accepted answers in Your site (site name, description, community served, public contact email and phone) and Delivery (in person or online) to the site's records. It uses the same rules as the site details form. A value the records would refuse stays in the brief only, and so does online while in-person learning spaces exist. Each save emits `site.profile.updated` and audits the prior values with source `launch_brief`.
  - **Site facts:** `launch_site_facts` reads the site's saved facts for the brief, which shows them for questions not yet answered.
  - **Progress:** `launch_setup_progress` counts websites and published websites, invitations sent and accepted, and programs and classes.
  - **In-person spaces:** `get_site_profile_settings` also returns `inPersonSpaces`.
  - **Saved mode:** `account_preferences.launch_studio_mode` (`forms` or `assistant`, default `forms`), with `my_launch_studio_mode` and `set_my_launch_studio_mode`.
- **API** (OpenAPI and SDK regenerated):
  - New `GET …/launches/{launchId}/setup-progress` (`getLaunchSetupProgress`).
  - New `GET` and `PUT /api/v1/me/launch-studio-mode`.
  - `getSiteProfile` gains `inPersonSpaces`.
  - The launch overview and the workspace's operate readiness add the blocker `site_details_incomplete` until the site has a description and public contact.
- **Web:**
  - **Launch Studio:** the mode follows the account preference, and a toggle saves it. When the assistant is unavailable, Launch Studio uses forms and says why. Every forms section's status and summary come from the site's records. Destination links carry a `return` link back. Site details guard the online choice while in-person spaces exist, and the country is chosen from a list.
  - **Site settings:** a Set up and launch panel lists website and brand, team, programs and classes, and launch answers and readiness, each with its progress and a link to where it is changed. Site details stay inline.
  - **Return links:** website and brand, people and programs show "Return to Launch Studio" when opened from it. Only a Launch Studio path is accepted (`apps/web/src/lib/launch-setup.ts`).
- **Brentwood** `baa5869f` (main): section summaries, `assistantAvailable`, a country list and an online block on the shared form, `SiteSettingsPage.setupItems`, and `returnToLaunchHref` on programs, website and people. See Brentwood's log of the same date.

## Verification

- **Database:** `db:migrate` on a fresh database, `db:migration-equivalence`, `db:scenarios`, `migrations:check` and `db:verify`. `db:apply` fails on index differences for `person_list_members`, `person_lists` and `person_tags`. That failure comes from 0149 and also happens on main without this change.
- **Contracts:** `contracts:check`, `sdk:check`, `foundation:accept` and `architecture:check`.
- **Docs and status:** `docs:check` and `status:repo`.
- **Code and tests:** typecheck, lint, and API and web `npm test`. Brentwood gates: `brentwood:check`, `brentwood:test`, `brentwood:pages` and `brentwood:audit`.
- **Integration:**
  - The new `launch-studio-shared-facts` scenario covers the mode preference, progress, the blocker, the brief overlay, saves from revisions and accepted suggestions, refused values, the online change and audit.
  - Also passing: `launch-conversation` (its brief now shows the saved site name), `launch-workflows`, `launch-workspace`, `site-setup-details`, `account-self-service`, `organization-journeys` and `site-signup`.
- **Browser:** `test:browser` passed with 10 personas, 49 destinations and 149 checks, after merging main. The site leader journey:
  - picks the country from the list;
  - sees the Set up and launch panel in site settings;
  - opens Programs from Launch Studio and returns through the link;
  - sees Launch Studio stay on forms because CI has no assistant.

## Remaining work

- Apply 0151 to primary (needs owner authorization), then merge and deploy.
- Programs are organization-wide; there is no site-scoped programs page yet.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Integration test](../../../../apps/api/tests/integration/launch-studio-shared-facts.test.ts)
- [Migration](../../../../packages/database/schema/forward/0151-launch-studio-shared-facts.sql)
