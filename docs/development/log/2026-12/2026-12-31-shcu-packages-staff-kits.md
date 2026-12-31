# SHCU class packages: staff kits, course details and explained answers

Date: 2026-12-31. The product owner asked that the five SHCU packages take full advantage of the [curriculum to classroom design](https://github.com/bryanhkelly/becomuna/blob/claude/gifted-goldberg-94k7na/docs/development/intake/curriculum-to-classroom/DESIGN.md), which is on its own branch and not merged.

**Do not merge this before that branch.** The importer on main refuses the new fields, so these packages cannot be imported until a release accepts them and migrations for course records, staff files and course details (provisionally `0293` to `0295`) are applied.

## Meaningful changes

- **Staff kits.** Each of the 34 lessons has one printable file in `staffAssetKeys`: the cards, scripts and samples its guide calls for, and the answers. Learners cannot open them. Each guide names its kit. A course waits for its kits before it can be published.
- **Answers.** All 79 quiz questions have an `explanation`. Those that check a goal of their lesson name it in `objectives`.
- **Courses.** Each has its language, a description, whom it is for, what to know first, its minutes, and `aiAssisted: true`.
- **Ownership.** Every rights statement says Becomuna owns the work, as the product owner decided.
- **Corrections.** The distance from a fallen wire is now 30 feet, or 60 on wet ground. The guide for running out of insulin says where to go when no one answers. The guide on look-alike websites no longer says every official site ends in .gov.

Not used, on purpose: grading and scored assignments, because these are community classes; `facilitatorGuide`, because every class has a teacher in the room; `place`, because no plan is blended; `required: false`, because no lesson has been named as one to leave out.

## Verification

Against the design's branch at `7be3edd1`:

- Its package checker accepts all five.
- A temporary test, since removed, took each package through the API on a disposable PostgreSQL 16 with that branch's migrations: import, load, approve, publish, adopt into a class. The teacher opened every kit. The author read every explanation. The learner saw every activity, found no kit or guide in the class reads, and was refused every kit. Storage and the malware scanner were test doubles, and JIT was off.
- An independent review of the new text found ten problems. All are corrected. It recomputed the arithmetic.
- All 34 kits fit a phone's width. A sample was looked at as printed.
- Not exercised: a browser, real storage, CI, and a clinician's review. Most facts rest on search results or general knowledge, not on opened sources.

## Remaining work

- A clinician reviews the diabetes class, session 6 and its kit above all.
- Teachers check the fact cards of the AI class, session 4, and fill in the local contacts the kits leave blank.
- Confirm the fallen-wire distance with PG&E.
- Upload under Becomuna's organization, then license to SHCU.

## References

- [First version of the packages](2026-12-31-shcu-community-class-packages.md)
- [SHCU curriculum brief](../../intake/shcu-curriculum/EXECUTION-BRIEF.md)
