# SHCU curriculum packages

Status: the five SHCU classes are written and wait for SHCU's review. They use staff files, course details and answer explanations, which need the curriculum-to-classroom release; see [the log](../../log/2026-12/2026-12-31-shcu-packages-staff-kits.md). The youth programs are proposed, not dispatched. A test of whether an agent can write curriculum for South Hayward Community University (SHCU) that Becomuna can import.

## Prompt for the agent

> Read `docs/development/intake/shcu-curriculum/EXECUTION-BRIEF.md`. Write the package named **[package key]** from its catalog. Start by copying `scripts/shcu/curriculum/example-air-quality`. Use `sources.json` for source material and confirm each source's reuse terms before you copy from it. Finish when `npx tsx scripts/check-curriculum-package.mjs scripts/shcu/curriculum/[package key]` passes with no required file missing, and report open questions. Do not upload anything.

Give one agent one package. The packages do not depend on each other.

## What is here

- [Execution brief](EXECUTION-BRIEF.md): the format, the rules, the catalog of packages and the acceptance checks.
- [Sources](sources.json): documents and videos found so far, with what is known about reuse.
- [Worked example](../../../../scripts/shcu/curriculum/example-air-quality/plan.json): a small package that passes the checker.
- [Checker](../../../../scripts/check-curriculum-package.mjs): runs the importer's own validator, lists every problem, and makes the zip file to upload.
