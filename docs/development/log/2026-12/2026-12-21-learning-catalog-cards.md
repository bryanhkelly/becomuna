# Learning catalog cards and list view — 2026-12-21

## Scope

Owner-directed: Curriculum and Programs are presented as cards like Discover; Discover, Marketplace, Curriculum and Programs cards are one size; each collection can switch to a list. Brentwood designed the contract first (`95e81db`, `db5182d` on Brentwood main).

## Meaningful changes

- Promoted the Brentwood archive built from clean `db5182d1c6be0be47153904d6beedc703088300d` (package smoke passed; `apps/web/vendor`, approved pin and lockfile integrity updated).
- **Discover** (`discovery-page.tsx`): deployed Classes are `OpportunityCard`s opening their Classes; published programs are unlinked `ProgramCard`s, since learners have no program page. Both offer the list view; the Panels with raw record ids are gone.
- **Marketplace** (`marketplace-page.tsx`, `marketplace-cards.tsx`): listings are `CurriculumCard`s with a `MarketplaceListingTable` list view. The Available curriculums row on Curriculum and Programs uses the same card.
- **Curriculum** (`curriculum-collection-page.tsx`) and **Programs** (`overview.tsx`): `CurriculumCard` and `ProgramCard` with status tones (`curriculumStatus`, `programStatus`) and list views. Collections use bounded tracks, so cards keep one width.
- `useCollectionViewMode` keeps the card or list choice while the page is open.

## Verification

Local: web typecheck, lint, format, architecture check, `brentwood:check`, `brentwood:test`, installed `brentwood:audit` and `brentwood:pages`, web tests and production build. Canonical `verify` and `browser-regression` run on the verification branch before main.

## Remaining work

- The curriculum and program APIs return no description, provider or subject, so those card lines stay blank until the reads add them.
- The view choice is not remembered between visits.
- Independent acceptance of the integrated revision.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Page compositions](../../../../apps/web/page-compositions.json)
