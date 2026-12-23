# Website studio: wireframes, draft preview and Site Story

Date: 2026-12-23. Product owner directed: "make the next set of changes", then "do all of the next steps" (wireframe previews, Site Story consent, live draft preview). WS-06. Follows [the studio and design catalog](2026-12-22-website-studio-and-design-catalog.md).

## Meaningful changes

- **Draft rendering route.** `renderWebsiteDraft` (POST `/sites/{siteId}/website-draft-renderings`) renders an unsaved design-pack draft with the pinned renderer, because the renderer reads its bundle on the server and cannot run in the browser. It takes the template version, brand tokens and content, and returns the title, definition digest and HTML. Nothing is stored, and no media or live offerings are bound. The site is authorized by the 0177 read (`ws06_list_site_websites`), so it needs no new migration. Only a published `becomuna-website-pack/v2` template draws (otherwise 404), and the renderer validates the draft strictly (otherwise 422). The inventory lists its flexible `brandTokens` and `content` as versioned.
- **Choose Wireframe.** The studio's `renderWireframe` draws the chosen design and page at desktop or phone width, in grayscale tokens, from the draft's pages and copy. Empty fields get placeholders. The renderer opens a document on the page whose id is `home`, so the chosen page and home swap ids, and the navigation swaps with them. Design cards are not rendered one by one: that would be eleven requests per change.
- **Live draft preview.** Visual Identity shows the draft in its palette and typography once the draft is valid. Brentwood 95cee1a3 adds an "Unsaved draft" panel to Review & Finish while the draft has unsaved changes, so the editor sees what saving makes before saving. It was promoted as the exact build. Edits settle for 400 ms before the next rendering.
- **Site Story.** When the page is opened from a launch, the studio reads the website brief's `community.story`. It offers the story as a suggestion only when the team confirmed it: a `user_confirmed` value or a recorded decision. Content Consent then shows reuse as permitted, and "Use Site Story suggestion" fills the draft's community story. Nothing is published until the revision is saved, approved and published.

## Verification

- `apps/web/tests/website-studio.test.ts` draws a wireframe of every page for every design, from an empty, a full and a minimal draft. It checks that no brand color appears and that the document opens on the chosen page. It also checks that the draft preview is exactly what the draft saves, and that only a confirmed story is suggested.
- `apps/api/tests/integration/website-template-install.test.ts` renders a draft as the site manager and writes no revision. It is refused for invalid content (422) and for an unknown design (404), and a learner outside the site gets 404.
- The browser regression, as the site leader, checks:
  - the Atlas wireframe's home and contact pages;
  - the Unsaved draft panel and its rendering before saving, and that the panel is gone after saving;
  - that no studio request failed.
- Brentwood: the studio story asserts the Unsaved draft panel before saving and its absence after. Storybook, unit (1059) and foundation (243) tests and the typecheck pass.
- Locally: web tests (383), typecheck, lint, contract alignment, `brentwood:check`, `brentwood:pages` and `brentwood:audit` pass. Integration and browser runs are proven by the `verify` and `browser-regression` jobs on the landed commit.

## Remaining work

- Site Story suggestions rest on the team confirming the brief's community story, not on a recorded `site_story` consent. Launch planning's "Allow website copy suggestions" choice is not persisted yet, and v2 revision content cannot carry the legacy `siteStory` evidence.
- The production API must be redeployed from main to serve the new route.
- Fonts and media choices are still not offered.

## References

- [Website studio and design catalog](2026-12-22-website-studio-and-design-catalog.md)
- [Flexible contract inventory](../../../api/phases/04-flexible-contract-inventory.json)
