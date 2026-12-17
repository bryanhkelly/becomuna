# Settings uses the Brentwood account and organization pages

## Meaningful changes

WS-PRODUCT-COHESION at `43a17a4066f95efcfb40bde9bbe7cd570031efbb`. Personal settings render Brentwood `AccountSettingsDirectory`, `AccountPageNavigation`, `AccountIdentityCard`, `AccountAppearancePreview` and `SettingsList`. `/me/settings` is the directory. Profile, sign-in and security, appearance and notifications are detail sections. Organization and family destinations stay inside that directory when the actor can open them. Workspace navigation does not gain a second settings list. Sign-out stays in the account menu.

Organization settings render Brentwood `InstitutionalSettingsPage`. Migration `0094-organization-settings` adds `organizations.contact_email` and `organizations.settings_timezone`. `GET` and `PUT /api/v1/organizations/{organizationId}/settings` read and save them for an organization manager. The email is trimmed and lowercased, and the time zone is Pacific, Central or Eastern. The saved state waits for the command. The page still lists the organization's sites. A person who cannot manage the organization sees the profile and sites without the save form.

The pinned Brentwood archive is local commit `b9a2d5c243dd0d48bfa4c22239430c1062315abf`, built from Brentwood main `4b96fdc93ffab5f3d3bf9efad4a364a4c5e290ce` plus the settings save confirmation and retained `loading`, `error` and `eyebrow` props. Those commits are not on GitHub. The previous archive `43da2de` did not export the settings components. SHA-256 `ada5a5767a6802ca2a17f404041a42d688dc713adfa83c2b7eff88d0e69cce85`. `ciRunId` is null.

## Verification

`apps/web` and `@becomuna/api` typecheck passed. Focused `tsx --test` passed the institutional, authentication, workspace-route and settings-catalog tests. `compile_schema.py --check`, `repository-status` and `check-brentwood` passed. The first browser regression reached the appearance section and stopped because the page title and the appearance panel are both headings named Appearance. The regression now waits for the level-1 page title. Migration `0094` was not applied to a database in this session.

## Remaining work

Publish the Brentwood commits and replace this local archive with a design-system consumer artifact. Run browser regression for the account sections, the organization save, and the website and launch labels. Do not apply `0094` to the primary database as routine work.

## References

- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Brentwood dependency evidence](../../../setup/brentwood-dependency.md)
- `packages/database/schema/forward/0094-organization-settings.sql`
