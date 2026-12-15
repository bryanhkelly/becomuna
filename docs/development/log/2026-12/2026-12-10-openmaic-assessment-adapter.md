# December 10, 2026 — OpenMAIC assessment adapter

## Scope and ownership

Owner approved the OpenMAIC adoption spike for WS-KNOWLEDGE-TO-PRODUCT under intake Section 17 (PR #113): open-source components are replaceable toolkit engines behind Becomuna-owned contracts, accepted by OS-01. Reviewed upstream THU-MAIC/OpenMAIC main `1d9af305e03dd5580a33be0e2c637c058803bc71`; consumed the published `@openmaic/generation` 0.3.37 package (MIT). No paid provider call, external source transmission, migration or deployment.

## Meaningful changes

- Added exact dependency `@openmaic/generation@0.3.37` to `@becomuna/api`.
- Added `instruction/openmaic-assessment.ts`: generates native `instruction-spec/v1` assessment items from a validated draft design and Knowledge Package through an injected AiProvider-shaped provider, with per-objective outlines, strict JSON, exact counts, single-answer validation, rationale requirement, request evidence digests and final `validateInstruction`.
- Missing, broken or version-drifted OpenMAIC returns `unavailable`; repaired, short, malformed or unsupported output returns `failed` with findings.
- Recorded rules and adopted engines in [open-source toolkit engines](../../../engineering/OPEN-SOURCE-TOOLKIT.md).

## Verification

Local Windows, Node 24.22.1, installed lockfile: API typecheck, ESLint for the instruction module and new test, `architecture:check` and Prettier passed. `tests/openmaic-assessment.test.ts`: three OS-01 tests passed using the real installed package with a controlled provider (authored replies, not live generation quality). Full API unit suite: 181 tests, 180 passed; the one failure requires FFmpeg, which is installed only in CI. `npm run security:audit` (high gate) passed; one low KaTeX advisory recorded. Canonical CI on the integration revision is required before merge.

PL-01 (`tests/pdf/pdf-to-lesson.test.ts`, CI-only because it needs Poppler and Tesseract) composes a mixed typed and scanned PDF through extraction, OCR, verified coverage and package lineage, the pinned OpenMAIC prompt path with a key-point-echo controlled provider, and `producePrivateLessonCandidate`; the candidate remains private, not release-ready and missing actual narration.

## Remaining work

- Live quality evaluation of OpenMAIC-generated assessment against source fidelity and instructional review requires an authorized provider, budget and source transmission approval.
- Evaluate OpenMAIC outline and slide generation, `@openmaic/dsl` as an interchange format and `@openmaic/exporter` for private artifacts, under the same adapter rules.
- Native assessment persistence, Files import, private curriculum draft, approval, release and learner readback remain for the native lesson milestone.

## References

- PR #113 Section 17 and OS-01; PR #120; issue #118.
- https://github.com/THU-MAIC/OpenMAIC
