# Site settings and unfinished setup shortcuts (0154)

Date: 2026-12-20. Product owner directed: "test.01 is a site. i expect to be able to go to site/settings to modify. or if i go to site/new it should take me back to the "unfinished" launch studio experience". Work record: [LAUNCH-STUDIO](../../work/LAUNCH-STUDIO.md).

Status: **implemented and verified on disposable databases, on branch `claude/dazzling-keller-eebth6`. Merged to main. Migration `0154-my-sites` is applied to primary ([log](2026-12-20-primary-0154.md)).**

## Meaningful changes

- **Migration `0154-my-sites`** (only adds a function): `my_sites` lists the draft and active sites the signed-in person can manage, in every organization where they hold a role. Each site comes with its organization, current operation, open launch and whether a launch was ever completed. Sites with an open launch come first, then sites never launched, then the rest, most recently started first. The person must act for themselves.
- **API** (OpenAPI and SDK regenerated): `GET /api/v1/me/sites` (`listMySites`).
- **Web:**
  - **`/site/new`:** a signed-in person with unfinished setup (a launch still open, or never started) returns to Launch Studio. It opens directly when the site is in the selected workspace. Otherwise the page offers "Continue setting up …" or "Create another site". `/site/new?another=1` always shows the form. The signed-out sign-up is unchanged.
  - **`/site/settings`:** opens the settings of the workspace's site, or a site in the workspace's organization. Otherwise it lists the person's sites, each with Open settings. With no site it goes to `/site/new`.
  - **Menu:** Site settings, for people who manage their organization.
  - **No silent switches:** neither page switches the workspace unless the person chooses a site in another organization. The browser regression found that switching automatically pulled a platform administrator into another organization.

## Verification

- **Database:** `db:migrate` on a fresh database, `db:migration-equivalence`, `db:scenarios`, `migrations:check` and `db:verify`.
- **Contracts:** `contracts:check`, `sdk:check`, `foundation:accept` and `architecture:check`.
- **Code and tests:** typecheck, lint, and API and web `npm test`. Brentwood gates: `brentwood:check`, `brentwood:audit` and `brentwood:pages`.
- **Integration:** the new `my-sites` scenario covers the list, an open launch, a second organization's site and its order, a completed launch, another person's isolation and a missing session.
- **Browser:** `test:browser` passed with 10 personas, 53 destinations and 163 checks. The site leader returns to Launch Studio from `/site/new`, opens the form with `?another=1`, and reaches site settings from `/site/settings`.

## Remaining work

- Confirm the deploy.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Integration test](../../../../apps/api/tests/integration/my-sites.test.ts)
- [Migration](../../../../packages/database/schema/forward/0154-my-sites.sql)
