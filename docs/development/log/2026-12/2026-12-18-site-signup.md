# Site sign-up: anyone can create a site

Date: 2026-12-18. Product-owner directed: a new user can sign up and create a site, and any signed-in user can create one, following the CAN OS `/site/new` approach (CAN OS `6d76c493`, November 20, refined through `3a2550e0`, November 28: `src/routes/site.new.tsx`, `src/modules/identity/school-setup-signup.server.ts`). Capability `CAP-002`.

Status: **implemented and verified on disposable databases, merged to main from PR 256 with migration `0144-site-signup` allocated there (product owner directed); applied to primary on December 18 ([log](2026-12-18-primary-0144.md)).**

## Meaningful changes

- **Migration `0144-site-signup`** (only adds a table and functions, so it may be applied before the API release):
  - `site_signups` (forward-owned) holds a pending sign-up: email, name, site name, optional organization name, time zone, in person or online, and an HMAC of the emailed code (never the code). It expires after 10 minutes and allows 5 wrong codes. On redemption it records the account, organization and site it created. No application-role table access.
  - `request_site_signup` records a request only for an email with no native credential, native identity or pending invitation, at most 5 per email an hour, and revokes the email's earlier pending requests. It returns false otherwise, without saying why.
  - `complete_site_signup` redeems the code once. In one transaction it creates the person, active account, self grant, verified email contact, private access code (365 days, as invitation acceptance does) and native identity, then the organization, its `organization_administrator` assignment, an operation (kind `other`, named after the site) and the site with its operation and owner links. A wrong code counts an attempt and creates nothing.
  - `establish_own_site` lets any signed-in actor create a site in a new organization they administer. Retrying with the same identifiers returns the same site; different details for the same identifiers are a conflict. One person can found at most 10 organizations a day.
  - `found_site` is the shared creation step, callable only by those two functions. The new assignment and links are effective from the transaction start, so the session opened in the same transaction already has the new workspace.
- **API** (OpenAPI and SDK regenerated):
  - `POST /api/v1/site-signups` (`requestSiteSignup`, public): always answers 202 with a challenge id and emails a code only when the email can sign up. Rate limited per email and per address like email-code sign-in.
  - `POST /api/v1/site-signups/{challengeId}/completion` (`completeSiteSignup`, public): code plus a new password. Answers 201 with a session whose workspace is the new organization, plus the organization, operation and site ids.
  - `POST /api/v1/me/sites` (`createOwnSite`, signed in): needs no existing authority.
  - The account email for a site sign-up reads "Your code to create your Becomuna site".
- **Operation access**: `requestSiteSignup` and `completeSiteSignup` are listed as public bootstrap operations in `scripts/operation-access.mjs`, because the account does not exist until the emailed code is redeemed. `createOwnSite` requires a bearer session.
- **Web**:
  - `/site/new`, public and signed in. A new person enters site name, optional organization name, in person or online, first and last name and email, then the code and a password. A signed-in person enters only the site details. Both land on the new site's Launch Studio page (`/organizations/:organizationId/sites/:siteId/launch`) with the new organization selected. The time zone is the browser's and can be changed in site settings.
  - "New to Becomuna? Create a site" on the sign-in page, **Create a site** in the workspace navigation for everyone, and on the Organizations page.
  - `/site/new` is classified `restricted` for activity: visits are not collected.
- **Brentwood pages** (product owner directed after main added the page composition rule):
  - `/site/new` renders `AccountAccessPage` (`site-registration`) for a new person and `SiteCreationPage` when signed in. It is recorded `canonical` in `apps/web/page-compositions.json`.
  - Both exports were extended or added in Brentwood `1d90230` (branch `claude/awesome-euler-xrnui9` on main `42d9a9f`). That local library build is pinned in `apps/web/vendor`.
  - The sign-in page now renders `AccountAccessPage`, email only:
    - Email and password are the main way in. "Email me a code instead" and "Forgot password?" are offered beneath.
    - "Have an invitation code? Accept an invitation" (`?access=invitation`, dropped once signed in) and "New to Becomuna? Create a site" are separate entry points.
    - The address the person opened is kept for after sign-in.
    - The labels "Private access code" and "Sign in to your workspace" are now "Password" and "Sign in to Becomuna". An invited person's field is "Choose a password".

## Verification

All on local disposable PostgreSQL 18 (`postgres:18`) with `BECOMUNA_DISPOSABLE=1`:

- `compile_schema.py --check` and `migrations:check` pass; `verify_schema.py` passes (473 tables).
- `db:migrate` applies `0144-site-signup` on a fresh database; `db:migration-equivalence` reports that the fresh installation, historical upgrade and compiled catalog match.
- New `apps/api/tests/integration/site-signup.test.ts` runs the API over HTTP as `becomuna_api_runtime`:
  - An unknown time zone is refused (422).
  - A request answers 202 with only a challenge id and emails a code. A wrong code is refused (401), a short password is refused (400), and nothing exists before redemption.
  - Redemption answers 201 with `manage_organization` in the new organization's workspace. The code is single-use. The site reads back with its name, time zone, kind and operation, and the organization with its name. No programs or classes exist.
  - The founder signs in with the new password. A repeat request for that email answers the same and sends no code.
  - Signed in, `createOwnSite` creates an online site in a second organization. A retry returns the same site. Changed details for the same ids are 409.
  - A second founder cannot read the first founder's site, and an anonymous `createOwnSite` is 401.
- Existing `organization-journeys`, `session-security` and `account-security-devices` integration suites pass alongside it.
- `npm run typecheck`, `npm run lint`, `npm run format`, `contracts:check`, `sdk:check` and `npm test` (356 tests) pass.
- Browser walk-through (Vite dev server and the API against a disposable database, Chromium): sign-in page → Create a site → details → emailed code and password → the Launch Studio page of "Harbor Learning Center" in organization "Harbor Community Church", signed in as its administrator; then, signed in, Create a site → "Harbor Online Academy", online → its Launch Studio page with that organization selected. There were no page errors. The database read back `physical` and `virtual` sites.

## Remaining work

- `0144` is allocated on main and was applied to primary on December 18 ([log](2026-12-18-primary-0144.md)).
- With the Brentwood pin, `brentwood:check`, `brentwood:test`, `brentwood:pages` and `brentwood:audit` pass, along with `typecheck`, `lint`, `format`, `npm test`, `architecture:check`, `foundation:accept`, `docs:check` and `contracts:check`. The production web build passes `release:artifact:check`.
  - The full browser regression passes locally: 10 personas, 186 persona-route checks.
  - Its sign-in steps now use the new labels.
  - A new anonymous check opens **Create a site** from the sign-in page, chooses Online and checks the layout at 390 px.
- On PR 256's first revision, `browser-regression` passed and `verify` failed at `foundation:accept` because the two public operations were undeclared. The fix is above, and `foundation:accept`, `architecture:check`, `smoke` and `release:artifact:check` now pass locally. The second revision's `browser-regression` failed at the invited-registrar directory check, which also fails intermittently on main (`ce942dcb`). The check could match the person in the unfiltered rows before the filtered read started, so it now waits for the filtered `person-directory` response. The full browser regression passes locally (10 personas, 185 persona-route checks). The Netlify and Cloudflare preview checks fail on every recent PR, not only this one. The walk-through above used the dev server, not the production build. The browser regression opens the sign-up page but does not complete a sign-up.
- Privacy, terms and help pages were added afterwards ([log](2026-12-18-public-documents.md)).
- Sign-up codes use the same account email delivery as sign-in codes, which the product owner confirmed works in production. Abuse limits are per email, per address and 10 organizations per person a day; there is no CAPTCHA or review queue.
- Becomuna's Launch Studio entry page is the handoff. The CAN OS five-step journey (delivery, network, programs, readiness) is not part of this change, and the site's in-person or online choice cannot yet be changed after creation.
- The new person is not added to the organization's People directory beyond their administrator role, which matches `establish_organization`.

## References

- [Identity and organizations](../../../product/IDENTITY-AND-ORGANIZATIONS.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Integration test](../../../../apps/api/tests/integration/site-signup.test.ts)
- [Migration](../../../../packages/database/schema/forward/0144-site-signup.sql)
