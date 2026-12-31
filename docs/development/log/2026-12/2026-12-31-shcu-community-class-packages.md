# SHCU community class packages

Date: 2026-12-31. The product owner asked for a full curriculum for the classes on the SHCU site, and directed that it be community information, not college or deeply technical.

## Meaningful changes

- Five packages under `scripts/shcu/curriculum/`: `shcu-diabetes-management` (8 sessions), `shcu-ai-everyday` (6), `shcu-emergency-preparedness` (6), `shcu-air-health-ambassadors` (6) and `shcu-small-business` (8). Each of the 34 lessons has a reading, a worksheet, activities, a timed facilitator guide, and a short review or a take-home idea. Nothing is graded.
- The brief now states the audience and the no-grading rule. `sources.json` lists every source the lessons use.

## Verification

- `scripts/check-curriculum-package.mjs` accepts all five, with no missing file.
- A temporary integration test, not kept, took all five through import, file loading, approval, publication, class adoption and a learner's activity list on a disposable local PostgreSQL 16 with every migration through 0286. Storage and the malware scanner were test doubles.
- With PostgreSQL's JIT on, the same test failed: loading 16 files passed the API's 8-second statement limit, because `curriculum_plan_placements` is compiled again on each call (about 0.6 seconds, against 5 milliseconds with JIT off). Primary reports that JIT is not available, so it is not affected.
- Facts and links were checked against official sites. Only Ready.gov pages could be opened; the rest were checked through search results.
- Not exercised: the browser upload, real storage, primary, or any deployment. Nothing was uploaded.

## Remaining work

- SHCU confirms titles, lengths and topics. A clinician reviews the diabetes class, session 6 above all.
- A person opens each link and the local rules before a class is taught.

## References

- [SHCU curriculum brief](../../intake/shcu-curriculum/EXECUTION-BRIEF.md)
- [Curriculum Studio](../../../product/CURRICULUM-STUDIO.md)
