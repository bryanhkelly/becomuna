# December 18, 2026 — Commerce: structured data for public offerings

WS-COMMERCE, owner-directed (continuing the recommended commerce updates). No migration.

## Meaningful changes

- **Web:**
  - `offering-structured-data.ts` maps the public offering contract to schema.org JSON-LD.
  - Each offering becomes a `Course` with a dated `CourseInstance` and one `Offer` per price: price, currency, free or paid, and valid through the earlier of the price end and the registration close. It links to the offering's Becomuna discover page.
- **Public website page:**
  - The page renders the JSON-LD once for every published site, whether the site's renderer embeds the offerings or the page lists them.
  - It shares the existing offerings query, so there is no second request.
- **Safety:**
  - Offerings whose action is not their own `/discover/<deployment>` path are left out.
  - The serialized JSON escapes `<` and the line and paragraph separators, so organization-authored text cannot close the script element.

## Verification

- `offering-structured-data.test.ts` (3/3) covers the full mapping, leaving out offerings with a foreign destination, and script-safe serialization that still parses back.
- `public-website.test.ts` passed. Web typecheck and eslint passed.

## Remaining work

- Search engines see the data only after rendering the page's script; no server-side rendering adds it to the initial HTML.
- Availability (sold out) is not published. The public contract has no seat state yet.
- No rich-result validation against a live published site.

## References

- [Commerce work record](../../work/COMMERCE.md)
- `apps/web/src/lib/offering-structured-data.ts`
