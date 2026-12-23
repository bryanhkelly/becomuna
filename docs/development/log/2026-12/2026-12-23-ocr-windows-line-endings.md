# OCR output with Windows line endings

Date: 2026-12-23. Product owner directed, after a local run of the knowledge-to-product engine on Windows.

## Meaningful changes

- **Tesseract output is read on Windows.** Tesseract on Windows ends every TSV row with CRLF. `parseTesseractTsv` split on LF only, so the header never matched and every page that needed OCR was recorded as `failed` with `ocr_engine_failed`. It now accepts both endings. Linux output parses as before.
- The parser test reads the same synthetic table with CRLF and expects an identical result.

## Verification

- The new assertion fails without the change and passes with it.
- On Windows with Poppler 26.09.0 and Tesseract 5.5.6, the `document-intelligence` and `pdf-to-lesson` tests under `apps/api/tests/pdf` pass; three of them failed before the change.
- Not run on Windows: the PDF renderer test, which needs a Playwright browser. CI runs it on Linux.

## Remaining work

- A reviewer cannot accept one low-confidence OCR page. `CoveragePolicy.minOcrConfidence` applies to the whole document.
- The issue register raises no release issue when a source carries no rights notice and no permission is recorded.

## References

- [Knowledge production persistence](../../../engineering/KNOWLEDGE-PRODUCTION-PERSISTENCE.md)
- [Knowledge-to-product work record](../../work/KNOWLEDGE-TO-PRODUCT.md)
