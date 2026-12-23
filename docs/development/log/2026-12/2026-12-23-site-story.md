# Site Story in Launch Studio

Date: 2026-12-23. Product owner directed: "continue", choosing "Site profile field" for where a site's Site Story lives. WS-06. Follows [the Site Story consent](2026-12-23-site-story-consent.md).

## Meaningful changes

- **0181-site-story.** Adds `site_stories`: a site's purpose and story in its own words, up to 2000 characters.
  - A person who manages the site reads it (`ws06_site_story`) and saves it (`ws06_set_site_story`).
  - Saving the same story again changes nothing, a blank story removes it, and each change is audited (`site_story.saved`).
  - It is private working material. The website studio suggests it only while the site's Site Story consent (0179) permits reuse.
  - It only adds, so it may be applied to primary before the API that uses it.
  - 0180 went to Curriculum Studio's `0180-curriculum-plan-import`, which claimed it first, so this is 0181 and guards that ledger row.
- **API.** `getSiteStory` (GET `/sites/{siteId}/site-story`) and `setSiteStory` (PUT, `{ story }`) return `{ story, updatedAt }`. A story over 2000 characters is refused (400).
- **Brentwood 1d435838.** Launch Studio's site section (`LaunchStudioSetupSection` `siteDetails`) takes an optional `story` (`LaunchSiteStory`). It shows a Site Story panel with "Purpose and site story", "Save site story", and the "Allow website copy suggestions from this Site Story" choice. The exact build was promoted.
- **Web.** `apps/web/src/lib/site-story.ts` holds the story and consent reads and commands that both studios share.
  - Launch Studio's forms mode shows the Site Story panel below the site details.
  - The website studio suggests the site's story, or the website brief's community story when none is saved, only while reuse is granted.

## Verification

- The `site_story` scenario covers:
  - save (trimmed), replay without a change, change, and a refused over-long story;
  - another site refused for the read and the save, another tenant refused, and no direct table access;
  - removal by the organization's administrator;
  - one row left and one audit event per change.
- Rehearsal: on a Neon branch of primary (`rehearse-0180`, `br-red-truth-bed0ky05`), the migration, then numbered 0180, applied after 0179, and the `site_story` and `site_story_consent` scenarios passed. The rename to 0181 changes no SQL.
- `apps/api/tests/integration/website-template-install.test.ts`: none, then saved trimmed, read back, too long (400) and removed. A learner outside the site gets 404.
- The browser regression: in Launch Studio's forms mode, the site leader saves a Site Story and it reads back. The reuse box shows the consent recorded earlier in the website studio.
- `apps/web/tests/website-studio.test.ts`: the site story comes first, then the brief story, and only while reuse is granted.
- Brentwood: the Forms story saves a story and records the consent. Storybook, unit, foundation and package tests pass.

## Remaining work

- Applying 0181 to primary needs the owner's authorization. 0180-curriculum-plan-import is applied, so 0181 is next. The production API must be released from main.
- v2 website revisions do not record which consent their community story relied on.
- Site settings does not show the Site Story. It is edited in Launch Studio, where the operation is known.

## References

- [Site Story consent](2026-12-23-site-story-consent.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
