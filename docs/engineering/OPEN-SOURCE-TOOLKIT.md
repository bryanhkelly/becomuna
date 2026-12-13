# Open-source toolkit engines

Owner decision (December 10, 2026): every open-source component is a replaceable toolkit engine behind Becomuna-owned contracts. Swapping, removing or breaking one must not change the canonical database, API, OpenAPI contract, generated SDK, Knowledge Package, production requirement, generation specification, evaluation or native curriculum, assessment and Files contracts.

## Rules

- Consume pinned published packages through one adapter inside the owning module. Upstream types never appear outside the adapter, in schema, routes, OpenAPI or the SDK.
- Validate adapter output against the Becomuna contract before persistence. Missing, broken or version-drifted engines and invalid output yield explicit unavailable or failed findings, never fallback, truncation or repaired success.
- Model calls use the injected AiProvider contract under existing restricted execution, budgets and rights; an engine never selects providers, destinations or permissions.
- Record exact package version, code license, model or bundled-component licenses and audit findings. Authenticated UI remains Brentwood-only.

## Adopted engines

| Engine                                                    | Version                            | License                                                                                            | Adapter                                                             | Becomuna contract                                                | Removal or failure                                            |
| --------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------- |
| Poppler (`pdfinfo`, `pdftotext`, `pdfimages`, `pdftoppm`) | Runtime package; CI Ubuntu 24.02.0 | GPL-2.0/3.0 executables, invoked as separate processes                                             | `content-intelligence/pdf-extraction.ts`, `pdf-document-engines.ts` | `document-extraction/v1`, `pdf-text-extraction/v1`               | Extraction fails; no partial coverage                         |
| `saxes`                                                   | 6.0.0 (exact)                      | ISC; transitive `xmlchars` 2.2.0 is MIT                                                            | `content-intelligence/docx-document-engine.ts`                      |
| Tesseract OCR                                             | Runtime package; CI 5.3.4          | Apache-2.0                                                                                         | `content-intelligence/pdf-document-engines.ts`                      | `document-extraction/v1` OCR units                               | Unit `failed` or `unreadable`; coverage blocks                |
| `@openmaic/generation`                                    | 0.3.37 (exact)                     | MIT; transitive KaTeX 0.16.38 has a low-severity advisory (below the repository `high` audit gate) | `instruction/openmaic-assessment.ts`                                | `instruction-spec/v1` assessment items via `validateInstruction` | `unavailable` (missing or version drift) or `failed` findings |

## OpenMAIC adapter behavior

The adapter builds one quiz outline per objective from the draft's teaching knowledge blocks, so every generated item carries a known objective and source blocks. It requires strict JSON from the model (upstream JSON repair of truncated output is treated as failure), exact question counts (upstream accepts an empty quiz), single-answer choices with letter identifiers and a rationale, and then validates the merged design with `validateInstruction`. It records each request's prompt and response digests, provider, model and reference. Upstream prompt templates are pinned by package version, not Becomuna-authored. The application-level OpenMAIC 50,000-character PDF truncation is not used; Knowledge Package blocks are the input.
