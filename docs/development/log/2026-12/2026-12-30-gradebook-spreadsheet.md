# Gradebook scores in a spreadsheet

Date: 2026-12-30. Slice 4 of the [gradebook brief](../../intake/gradebook-and-learning-records/EXECUTION-BRIEF.md), on the gradebook branch after `116c23f6`. Web only: no migration, API or contract change.

## Meaningful changes

- **Download.** The score grid saves a CSV file with one row for each learner, their current grade, and a column for each piece of work graded by points in the chosen category. Column headings and the Learner ID column carry the ids the file is matched by.
- **Bring back.** A chosen file is read in the browser and never uploaded. Scores that differ from the recorded ones fill the grid; the teacher checks them and saves through the existing command, with its reason for corrections, conflict checks and all-or-nothing save. Comma, semicolon and tab separated files are read.
- **What is left alone.** Empty cells change nothing. Scores for submitted work, assessments, and missing or excused results are left out and counted, as are rows and columns that match nothing here. A wrong score stays in the grid with its message. A file with no usable headings, or with a learner or piece of work twice, is refused.
- One save takes 200 scores. The rest are counted, and choosing the file again loads them.

## Verification

- Web unit tests (626) passed, with new tests for the round trip, separators, refused files and the save limit.
- The gradebook browser journey passed in Chromium with accessibility checks at 390 and 1440 pixels, on PostgreSQL 16 and Node 22 with the gradebook candidates registered in a scratch copy. A teacher downloads scores, is refused a wrong file, brings one changed score back and saves it, and the database holds it. The rest of the browser regression was not run.
- One journey run failed before this step: a click missed a link that moved while the table above it refreshed. The journey now opens it by keyboard, and passed three runs in a row.

## Limitations

- A file downloaded earlier can carry an old score. The grid shows it as a change, and a reason is required.
- Scores with a decimal comma are shown as wrong rather than converted.
- New work and learners cannot be added from a file.

## Remaining work

- Pass `verify` and `browser-regression` on the integration revision, with the gradebook migrations registered.

## References

- [Work record](../../work/GRADEBOOK.md)
- [Rubrics candidate](2026-12-30-gradebook-rubrics-candidate.md)
