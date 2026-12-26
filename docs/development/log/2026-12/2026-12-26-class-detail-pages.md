# Class detail pages for live offerings (0193)

Date: 2026-12-26. Product owner directed: "bind offers to class detail pages in becomuna".

## Meaningful changes

- When a website page is bound to `open-registration`, delivery now adds one detail page per live offering. The offering's entry on that page opens it, and it carries the same facts and Buy or Register action. Draft preview, saved preview and published delivery share this path.
- Class pages are generated at delivery and never stored. No editor step is needed, a closed offering's page disappears with it, and the snapshot digest is unchanged. A site without offerings renders the same bytes as before.
- They are left out of the footer, which lists every page of a site. A page a site authored under the same id wins. Near the page or document bound, authored pages and offers are kept and only the earliest offerings get a page.
- The pinned release's editorial collection features its first item without a link, so the adapter links that title when the item is a class. The bundle bytes are unchanged.
- The adapter digest is part of each installed design pack, so migration `0193-website-design-catalog-class-pages` seeds the 11 packs again and retires those 0192 seeds. It is release-first.

## Verification

- Run locally: lint, formatting and type checks; the renderer, bundle, reference and catalog suites (154 tests); documentation and migration checks; all 193 migrations, the database scenarios and the template install and launch integration tests on a disposable PostgreSQL 16 (CI uses 18).
- In Chromium, every class link opened its own page with a visible action in all 11 designs at 320 and 1280 px, with no horizontal overflow. With 48 offerings and long descriptions a document stays near 0.8 MB of the 1.5 MB bound.
- Output for sites without offerings is byte-identical to the previous adapter across 11 designs and 10 page intents.
- Not run locally: the full integration suite and the application browser regression. The canonical checks cover them.

## Remaining work

- Release the API from main, then apply 0193 with separate owner authorization straight after. 0188 to 0192 are already applied. Between the two, the published packs do not match the adapter, so website design setup fails closed. Primary held no websites when 0192 was applied.
- The owner directed the merge without waiting for `verify`, which was still running on `52223ba`; `browser-regression` had passed there. Read the results on main.
- An editor cannot yet attach an offering to a detail page they wrote themselves.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Renderer README](../../../../packages/website-renderer/README.md)
