# Site Story consent

Date: 2026-12-23. Product owner directed: "Record the consent". WS-06. Follows [the studio previews](2026-12-23-website-studio-previews.md).

## Meaningful changes

- **0179-site-story-consent.** Whether a site's Site Story may be reused as website copy is now a recorded `site_story` consent.
  - Each site has one consent scope, controlled by the organization, with policy `site-story-website-copy/v1`.
  - A person who manages the site grants or revokes reuse. Each decision is appended to that person's own lineage, superseding their previous decision, and is audited.
  - The site's permission is the most recent decision of anyone who manages it.
  - `ws06_site_story_consent` reads it. `ws06_record_site_story_consent` records a decision and replays by command id; a changed replay is a conflict.
  - It only adds, so it may be applied to primary before the API release. Its allocation was committed to main first.
- **API.** `getSiteStoryConsent` (GET `/sites/{siteId}/site-story-consent`) and `recordSiteStoryConsent` (POST, `{ granted, idempotencyKey }`) return `{ granted, consentId, decision, recordedAt }`.
- **Brentwood be0d1196.** When the application supplies `onSiteStoryConsentChange`, Content Consent offers the Site Information checkbox "Allow website copy suggestions from this Site Story", with the command's state, instead of sending the editor back to Launch Studio. The exact build was promoted.
- **Web.** The studio reads the recorded consent and records changes from Content Consent. Each decision's command follows the decision it changes, so returning to an earlier choice records a new decision instead of replaying the old one. The website brief's community story is suggested only while reuse is granted. This replaces the previous rule, which inferred permission from a confirmed brief field.

## Verification

- The `site_story_consent` scenario covers:
  - grant, replay and a changed replay refused;
  - another site refused for the read and the command, and another tenant refused;
  - a revocation by the organization's administrator, then a later grant that supersedes the first;
  - the scope's controller, the decision count, the lineage, and one audit event per decision.
- Rehearsal: on a Neon branch of primary (`rehearse-0179`), 0179 applied after 0178 in one transaction, and the `site_story_consent` and `website_site_brand` scenarios passed.
- `apps/api/tests/integration/website-template-install.test.ts`: none recorded, then grant, replay, changed replay (409), read and revoke. A learner outside the site gets 404 for the read and the command.
- The browser regression: the site leader grants reuse in Content Consent, and the grant reads back after a reload.
- `apps/web/tests/website-studio.test.ts`: the story is suggested only while reuse is granted.
- Brentwood: the studio story records the consent and checks the badge. Storybook, unit and foundation tests pass.
- Locally: web tests (383), typecheck, lint, contract alignment, migrations and schema checks, docs checks, `brentwood:check`, `brentwood:pages` and `brentwood:audit` pass.

## Remaining work

- 0179 is not applied to primary; that needs the owner's authorization. The production API must be released from main to serve the routes.
- Launch Studio's Site Information step (Brentwood `Establishment`) is still not rendered by Becomuna. Its checkbox should record through the same command once it is.
- v2 website revisions do not carry the consent id, so a saved revision does not record which consent its community story relied on.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Website studio previews](2026-12-23-website-studio-previews.md)
