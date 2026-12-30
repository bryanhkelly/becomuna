# Gradebook extra credit

Date: 2026-12-30. Slice 4 of the [gradebook brief](../../intake/gradebook-and-learning-records/EXECUTION-BRIEF.md), on the gradebook branch after `0d559525`. It extends the unregistered categories candidate (id 0258), so grades are defined once before that migration goes live.

## Meaningful changes

- **Adding up.** `gradebook_items.extra_credit` marks work whose earned points are added while its possible points are not. A grade may pass 100%. Extra credit joins its category, is never one of the dropped scores, and dropping still picks the scores that leave the best percentage.
- **Not doing it costs nothing.** Extra credit with nothing handed in, or marked missing, is left out of missing work, automatic missing results, waiting counts and the blockers of a final grade. Handed in and not yet scored, it waits like other work.
- **Teachers** tick Extra credit beside any piece of graded work. Each change is audited. The score grid names it in the column heading.
- **Learners and guardians** see it beside the points of a released result. A final grade records which work was extra credit.
- API: `setGradebookItemExtraCredit`, and `extraCredit` on gradebook items and released results.

## Verification

- The categories and rubrics scenarios passed, with the gradebook basics scenario unchanged. Dropping is again compared with an exhaustive search, now with extra credit present. Then the full ordered database scenarios passed.
- API integration (22, in the gradebook, learning journeys and family self-service files), API unit (459) and web unit (626) tests, type checks and lint passed.
- The gradebook browser journey passed in Chromium on PostgreSQL 16 and Node 22, with the candidates registered in a scratch copy: a missing essay stops counting when ticked and counts again when unticked. The rest of the browser regression was not run.

## Limitations

- In a weighted grade, extra credit counts only once its category has other graded work. The Graded work section says so.
- A final grade already recorded keeps its result until it is corrected.
- An assignment is marked after it is published, from Graded work, not while it is written.

## Remaining work

- Register the migration, with the new column in the logical model, and pass `verify` and `browser-regression` on the integration revision.

## References

- [Work record](../../work/GRADEBOOK.md)
- [Categories candidate](2026-12-30-gradebook-categories-candidate.md)
