# December 10, 2026 — Word document extraction

## Scope and ownership

WS-KNOWLEDGE-TO-PRODUCT, document intelligence. Adds Word (.docx) sources to the existing extraction contract and Knowledge Package path. No database, route, OpenAPI or SDK change.

## Meaningful changes

- `docx-structure/v1` engine with sections, inherited heading styles, lists, complete table grids, figures with captions and author alt text, footnotes and text boxes.
- Text accounting independent of the structural reader; a lost text run fails extraction.
- `document-extraction/v1` supports section units with null coordinates and figure alt text. `sectioned-text-extraction/v1` projection requires verified document lineage.
- Coverage reports content that was present but not interpreted. This also applies to PDFs whose text pages contain images, which previously carried a warning that coverage did not surface.
- PDF and Word share one rights-first ingestion path, usable for primary and supporting sources.
- `saxes` 6.0.0, already in the lockfile for development, becomes a direct API dependency.

## Verification

- `docx-document.test.ts` DX-01 to DX-08 use invented fixtures and cover structure, table merges, exclusions, accounting failure, unread images, hostile packages, coordinate rules and a two-source package.
- Local run over a private, rights-cleared trainer series: four Word files extracted with matching table and list counts, and two multi-source packages assembled. Its content is not in this repository.
- FFmpeg, Poppler and Tesseract are not installed locally; their tests run in CI.

## Remaining work

- Reading text inside Word images; figures are currently identified only.
- Detecting contradictions between sources and identifying repeated passages.
- Treating rating grids and plan tables as interactive worksheets in production requirements.

## References

- [Document intelligence](../../../engineering/DOCUMENT-INTELLIGENCE.md); [open-source toolkit](../../../engineering/OPEN-SOURCE-TOOLKIT.md).
