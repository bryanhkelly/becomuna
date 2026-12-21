# Programs page export and remembered catalog views — 2026-12-21

## Scope

Owner-directed follow-up to the learning catalog cards: Programs renders the canonical Brentwood page export, and Discover, Marketplace, Curriculum and Programs remember the card or list choice. Brentwood designed the contract first (`560217b` on Brentwood main).

## Meaningful changes

- Built and verified against the Brentwood archive from clean `560217b048a8d8c9f2802b4fbc012315c8d21137`. Main meanwhile promoted `97d494da78eae04e33d3b29de16e9184e08d7588`, which contains it, so the merged revision keeps main's pin.
- **Programs** (`overview.tsx`) renders `ProgramsOverviewPage` with the organization's programs, their read state, Create program, the remembered view, the marketplace channel and the setup destinations, instead of assembling `DiscoveryPage`. `page-compositions.json` records the export.
- `useCollectionViewMode(collection)` keeps each collection's card or list choice in this browser (`becomuna.collection-view.*`), falling back to cards when storage is blocked; unit tests cover both.
- Program status `active` shows as Active.
- `/programs/overview`, the design reference's Programs address, renders the Programs overview with the organization's programs (as `/programs` does) instead of reading "overview" as a program id.

## Verification

Local: web typecheck, lint, format, architecture check, `brentwood:check`, `brentwood:test`, installed `brentwood:audit` and `brentwood:pages`, docs check, repository status, web tests and the production build with release artifact check. Canonical `verify` and `browser-regression` run on the verification branch before main.

## Remaining work

- Card descriptions and providers for programs need the visible programs read to return the latest program version's description and the publisher's name. That changes `becomuna_auth.visible_programs`, so it needs an allocated migration and owner authorization before primary.
- Learner Discover lists programs whose status is `published`, a value the programs table does not allow (`draft`, `active`, `retired`), so it never shows programs. Which status learners should see is a product decision.
- Independent acceptance of the integrated revision.

## References

- [Learning catalog cards](2026-12-21-learning-catalog-cards.md)
- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
