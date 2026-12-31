# Curriculum packages, plan checks and revisions

Date: 2026-12-31. The product owner directed: "do 3-7 now", for five recommended improvements.

## Meaningful changes

- **One zip file.** The import step takes a plan with its files and `content-map.json`, matches them, shows each file's rights text, and loads them in batches after one confirmation. A plan on its own still works. The zip is read in the browser with no new dependency.
- **Every problem at once.** `checkCurriculumPlan` lists all shape, reference, placement and revision problems before anything is uploaded. The checker script lists them all too, and makes the zip.
- **Published courses can change.** Migration `0284-curriculum-plan-revisions` turns a plan's next revision into a new draft version of the same courses and carries unchanged files over. Classes keep the version they use. A class can move only while nothing is recorded in it.
- **Objectives and sessions.** Staff see them with the lessons of a course and of a class. Learners do not.
- **A link field.** Migration `0283-lesson-links-and-plans` gives an activity an `https` link beside its instructions, in plans and in the lesson form.
- The local plan inventory in the browser (`curriculum-import-preview.ts`) is gone; the server's check replaces it.

## Verification

- `curriculum-plan-usage.test.ts` takes the real example package through all of it on a disposable local PostgreSQL 16: problems listed together, import, links kept, removed and refused, learner use, a second revision with files carried over, discard of that revision, and a started class refused while another moves.
- `curriculum-package.test.tsx` reads the zip the checker makes from the same package, including damaged and mismatched ones.
- The product owner does not want fixtures, so there is no fixture scenario for 0283 and 0284. That test refuses a learner the staff reads. Not covered by a kept test: another organization carrying files, and publishing an older draft after a later revision.
- Not exercised: the browser journey, real storage and malware scanning, primary, or any deployment.
- Merged after release four, with its migrations renumbered `0281` to `0284`. On that merged tree, before the tests moved to the example package, the API integration suite passed (138 tests), as did the full browser suite (10 personas, 60 destinations, 222 persona-route checks) and the unit tests (web 750, API 499). After that, the merged tree passed the API suite again (138) with the database scenarios and the unit tests. The operation evidence check had asked for a refused discard; the usage test now shows that a learner may not discard an import.

## Remaining work

- Release this API and web app, then apply 0282, 0283 and 0284 to primary in order. Each needs the product owner's authorization. Until 0283 is applied, plans with links are refused, and until 0284 is applied, revisions are refused.
- A hand-written course still cannot get a new version once it is published.

## References

- [Curriculum Studio](../../../product/CURRICULUM-STUDIO.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
