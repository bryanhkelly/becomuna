# December 10, 2026 — Document intelligence and Hadalian recovery

## Scope and ownership

Owner explicitly assigned continuation of WS-KNOWLEDGE-TO-PRODUCT on December 10, 2026, including a mandatory Hadalian document intelligence recovery review. Assignment documents remain in PR #113 (`docs/development/intake/knowledge-to-product/` and `docs/development/work/KNOWLEDGE-TO-PRODUCT.md` at head `40934531b2f4dd847a02c75bb1f68ddc87991003`); STATE.json on main does not yet register the work. Implementation continues on PR #120 (`work/ws-knowledge-to-product-pdf`, based on main `a1330523`). Issue #118 coordinates persistence; no migration was allocated or added.

## Meaningful changes

- Repaired PR #120 canonical verification: the only failures were Prettier corrections in `reference-inventory.ts` and `knowledge-package.ts`, applied exactly as CI reported (`9245991f`, `75fd783f`).
- Added the engine-independent `document-extraction/v1` contract with strict validation of untrusted engine output against an independent page inventory, layout blocks, table grids with spans, figure/caption association, OCR summaries, explicit unit dispositions, bounded limits and metric-independent identity.
- Added deterministic `document-coverage/v1` reconciliation and projection onto the unchanged `pdf-text-extraction/v1` contract.
- Added the `pdf-layout-ocr/v1` engine: Poppler bbox layout and raster inventory plus bounded Tesseract OCR of raster-only pages, and an adapter expressing the existing Poppler page-text engine in the canonical contract.
- Knowledge Package source manifests now pin document extraction, coverage and engine identity when supplied; explicit blank pages are accepted only through verified document lineage. Added `ingestLocalPdfDocumentKnowledge`.
- CI installs `tesseract-ocr` and `tesseract-ocr-eng` beside `poppler-utils` and prints tool versions.
- Recorded the Hadalian recovery classification and Docling status in [document intelligence](../../../engineering/DOCUMENT-INTELLIGENCE.md).

## Verification

PR #120 head `75fd783f` passed both canonical jobs in [run 48515641916](https://github.com/bryanhkelly/becomuna/actions/runs/48515641916), including KP-01 (actual 191-page Poppler extraction, omitted 21–191 rejected), KP-02, KP-03 and PS-01 under `test:pdf`.

Local, Windows, Node 24.22.1 with `npm ci` from the lockfile: `npm run typecheck -w @becomuna/api` passed; ESLint passed for the content-intelligence module and new tests; Prettier applied; `tsx --test tests/*.test.ts` ran 178 tests, 177 passed and one pre-existing media test failed only because FFmpeg is not installed locally. The seven new contract tests passed. Poppler and Tesseract are not installed locally; the real-engine scenarios run in canonical CI.

Document intelligence revision `994b6caf` passed both canonical jobs in [run 48521069379](https://github.com/bryanhkelly/becomuna/actions/runs/48521069379) with Poppler 24.02.0 and Tesseract 5.3.4: DI-01 (191-page layout extraction, page provenance, omitted and renumbered pages rejected, reproducible digest), DI-02 (scanned page OCR, mixed digital/scanned/blank dispositions, OCR-off unreadable blocking, OCR bound and option injection rejected), DI-03 (two engines, unchanged knowledge contract) and DI-04 (OCR lineage pinned, cross-organization grant and forged lineage rejected), alongside KP-01, KP-02, KP-03 and PS-01. These map to intake SI-01, SI-02 and the contract portion of SI-04; SI-03 tables/figures are not claimed.

## Remaining work

- Owner approved integration of PR #120 on December 10, 2026; record the merge revision in the subsequent entry.
- Table and figure extraction: no engine declares them; Docling requires an isolated Python runtime, model artifacts, licensing review and measured fidelity before adoption.
- Word, spreadsheet and image-file engines; Files-sourced byte retrieval and parser sandbox for production execution.
- Native lesson milestone: persisted packages (issue #118 allocation), approved narration provider calls, actual transcript, native assessment, evaluation/correction, Files import, private curriculum draft, human approval, separate release and learner readback. None is claimed here.

## References

- Hadalian `bryanhkelly/hadalian-test` main `bd21767b882c1407f2445d6210ad0d587cb145ee` (reviewed, not modified).
- PR #113, PR #117, PR #120, issue #118.
- Prior entry: [knowledge-to-product candidate](2026-12-09-knowledge-to-product-candidate.md).
