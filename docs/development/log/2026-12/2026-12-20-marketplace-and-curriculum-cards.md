# December 20, 2026 — Marketplace and curriculum cards

The product owner directed, with a screenshot of the Brentwood reference Discover page: "add a new section called marketplace / kinda like discover / for curriculum and programs they should have the card interface of the programs/curriculum available / there should also be the ability to "create" curriculum / each card should go to the curriculum detail screen". Answers given in the session:

- the marketplace covers curriculum only, for now;
- curriculum and programs show a marketing channel as their second row, named "Available curriculums";
- the organization's own curriculum needs new reads ([organization curriculum reads](2026-12-20-organization-curriculum-reads.md)).

It follows the [site administration menu](2026-12-20-site-administration-menu.md).

## Meaningful changes

- **Marketplace** (`/marketplace`, Brentwood `DiscoveryPage`):
  - curriculum listings offered to the selected organization, as cards, from `listCurriculumMarketplace`;
  - search, a publisher filter, a free or paid filter and sorting;
  - each card opens `/marketplace/:listingId` (Brentwood `CourseProfilePage`) with its publisher, distributor, version, price and license end;
  - the existing purchase request, offered only to people with `write_finance`;
  - in the navigation for organization managers and for `write_catalog`, `write_finance` or `read_finance`, matching the authority the read requires, and last in the site administration menu.
- **Available curriculums:** a Brentwood `DiscoveryCollection` of up to six marketplace listings, with a link to the marketplace. It is the second row of Programs and Curriculum.
- **Programs** (`/programs`) is now a `DiscoveryPage`:
  - the organization's programs as cards;
  - Available curriculums;
  - the program administration destinations as cards.
  - Each program opens `/programs/:programId` (Brentwood `ProgramProfilePage`) with its offering versions. Programs have no single-record read, so the page uses the bounded program and offering lists.
- **Curriculum** (`/curriculum`) is now a `DiscoveryPage`:
  - the organization's curriculum as cards, with search;
  - Available curriculums;
  - "Create curriculum", which opens Curriculum Studio, now at `/curriculum/new`.
  - Each card opens `/curriculum/:courseId` (Brentwood `CourseProfilePage`) with versions, units and the Classes that adopted it.
- Page compositions record the five new and changed pages; all use existing Brentwood exports.

## Verification

- `apps/web` typecheck, ESLint and unit tests passed; `brentwood:pages` and `brentwood:check` passed.
- The development build was checked in Chromium as an organization administrator, with the API stubbed to the new contracts:
  - Marketplace, Programs, Curriculum and their detail pages each have one heading and highlight their own menu item;
  - a marketplace card, a program card and a curriculum card each open their detail page;
  - "Open Curriculum Studio" opens `/curriculum/new`;
  - no page scrolls sideways at 390 or 1440 pixels wide, and there were no page errors.
- The curriculum cards and detail depend on the new reads, verified as described in their own entry.

## Remaining work

- The browser regression and canonical CI have not run on this change.
- The curriculum pages work only once the organization curriculum reads are applied to the database the API uses.
- The marketplace listing page finds its listing in the marketplace list; a single-listing read would avoid loading the list.
- Programs and offerings are read from bounded lists filtered to the organization's own programs.
- Brentwood's `shelf` arrangement widened the whole page at 390 pixels when used inside `DiscoveryPage`, so Available curriculums uses the default arrangement. That is to be fixed in Brentwood.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Page compositions](../../../../apps/web/page-compositions.json)
