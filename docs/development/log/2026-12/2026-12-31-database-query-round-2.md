# Database and query fixes, round 2

Date: 2026-12-31. Follows [round 1](2026-12-31-database-query-round-1.md). Migrations `0287-workspace-items-by-grant`, `0288-work-queue-learning-hours` and `0289-learning-hours-list`. The numbers are the next free ones on this branch and change at integration. Not applied to primary.

## Meaningful changes

Three pages stopped at the 8-second limit at the generated volume, because they asked a permission or an hours question for every record on the platform or in the organization. They now find the few records in question first and ask the same questions of those. No permission function changed.

- **Home summary.** Starts from the person and from the people named in their own access grants. Each record is still decided by `effective_grant` or `can_read_student_record`.
- **Work queue.** The learning hours that wait for a leader are found for all sessions together. The right to confirm is asked once for each operation and site. Two new functions do this, and only other functions may call them. Two partial indexes find corrected attendance and current hours.
- **Learning hours page.** Uses the same two functions, and reads hours from the newest session until the page is full.

Measured on PostgreSQL 18.7. "Database only" is one run of the old function with the limit lifted. The other columns are whole requests through the API, median of 5, in milliseconds.

| Read           | Person                          | Before, database only | Before  | After |
| -------------- | ------------------------------- | --------------------- | ------- | ----- |
| Home summary   | learner                         | 224 s                 | stopped | 10    |
| Home summary   | teacher                         | 246 s                 | stopped | 3     |
| Home summary   | administrator of 200 operations | 230 s                 | stopped | 22    |
| Work queue     | site leader                     | 8.4 s                 | stopped | 755   |
| Work queue     | administrator of 200 operations | 25 s                  | stopped | 2,753 |
| Work queue     | administrator of a small school | not measured          | 214     | 134   |
| Learning hours | administrator of 200 operations | 30 s                  | stopped | 753   |

At a tenth of the volume, before and after: Home 1,380 to 5 for a learner, 1,463 to 4 for a teacher and 1,394 to 6 for the administrator; work queue 228 to 58 for a site leader and 2,397 to 319 for the administrator; learning hours 6,075 to 278.

The generated volume has no confirmed hours. With all 1.4 million of them confirmed, which is what a well-run year looks like, the administrator's work queue takes 3,320 ms and the learning hours page 3,804, because both must read everything to find that nothing waits.

The organization page's two lists now have an integration test with 106 operations and 106 sites: a full page, then the rest, nothing missing or repeated, and nothing for someone outside.

## Verification

Old and new were run side by side in one transaction and compared row by row, with duplicates, order and refusals. The people compared are the seven roles at 15 kinds of place (among them suspended and retired organizations, a site, a closed site, a class and a network), the same roles expired, not yet started and revoked, someone with no role, an inactive person, someone with an ended and a live role, no one, malformed and unknown identities, and the eight generated people. The records include grants of every kind and state, learners with several enrollments, corrected attendance, and hours confirmed, voided, replaced and tied.

| Read           | Data                                             | Comparisons | Rows   | Differences |
| -------------- | ------------------------------------------------ | ----------- | ------ | ----------- |
| Home summary   | special cases and a tenth of the volume          | 1,206       | 10,060 | 0           |
| Home summary   | full volume, all eight people                    | 8           | 431    | 0           |
| Work queue     | special cases, fewer generated sessions          | 1,876       | 9,424  | 0           |
| Work queue     | special cases and a tenth of the volume          | 196         | 7,051  | 0           |
| Work queue     | full volume, six people                          | 24          | 50,957 | 0           |
| Learning hours | administrators, site leaders and others, by page | 3,543       | 6,802  | 0           |
| Learning hours | the other 83 people, who may confirm nothing     | 747         | 0      | 0           |
| Learning hours | full volume, first page                          | 16          | 262    | 0           |

That is 7,616 comparisons and no differences. The hours of 1,008 sessions were also compared with `session_learning_time`, with no differences. The other 83 people were compared in three workspaces, not in all thirteen. To check the comparison itself, each new function was broken on purpose once; the differences were found each time.

- On PostgreSQL 18.7, all passing: `db:verify`, `db:apply` and `db:scenarios` after each migration, and `reference-workflows`, `organization-journeys`, `organization-structure`, `family-tutoring` and `instruction-delivery`.
- Also passing: typecheck, lint on changed files, 507 API and 761 web unit tests, `migrations:check`, `architecture:check`, `features:check`, `brentwood:check` and `brentwood:pages`.
- `docs:check` reports one error: `STATE.json` still names 0286 as the next migration id. The integrator owns that file and the final numbers.
- Not run: the full integration suite and the browser suite. Nobody has looked at the pages in a browser. No numbers come from production.

## Remaining work

- Someone who may read student records across a whole organization gets each record once for every operation of it on the home summary, as before. With 2,000 such grants and 200 operations that is 400,000 lines and 55 seconds. No generated person holds such grants. Listing each record once would fix it, but changes what is returned, so it was left for a decision.
- An organization administrator's work queue lists every waiting session on its own line, up to 48,000 here. Reading their marks is most of the 2.8 seconds that remain.
- Learner messages and record search were left as they are.

## References

- [Baseline](2026-12-31-database-query-baseline.md)
- [Round 1](2026-12-31-database-query-round-1.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
