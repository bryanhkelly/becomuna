# Database and query fixes, round 1

Date: 2026-12-31. Follows the [baseline](2026-12-31-database-query-baseline.md). Migration `0286-read-lookup-indexes`, reserved as `0292`, not applied to primary.

## Meaningful changes

### The database version changes the baseline

Production and CI run PostgreSQL 18; the baseline was measured on 16. Version 18 keeps the plan of an SQL function between calls, and version 16 plans it again each time. The same data was loaded into a private 18.7 server and measured again. Times are medians in milliseconds, whole request. "Stopped" is the 8-second limit. Both columns use the released API, except that 18.7 has the faster `projectWorkspace` below, which matters only for the administrator of 200 operations.

| Read                            | Person                            | 16      | 18.7    |
| ------------------------------- | --------------------------------- | ------- | ------- |
| Record search                   | learner                           | 5,424   | 134     |
| Record search                   | registrar                         | stopped | 968     |
| Record search                   | administrator of 200 operations   | stopped | 1,146   |
| Record search                   | administrator of a small school   | stopped | 1,249   |
| People list                     | registrar                         | stopped | 752     |
| People list                     | site leader                       | stopped | 922     |
| People list                     | administrator of 200 operations   | stopped | 794     |
| People list                     | administrator of a small school   | stopped | 1,110   |
| My people                       | teacher                           | 1,726   | 236     |
| Site programs                   | site leader                       | 1,899   | 200     |
| Session attendance              | site leader                       | 757     | 233     |
| Messages                        | learner                           | stopped | 1,038   |
| Calendar                        | learner                           | 2,298   | 1,556   |
| Knowing who is asking           | administrator of 40 organizations | 2,481   | 177     |
| Home summary (`/workspaces/me`) | learner, teacher, administrator   | stopped | stopped |
| Work queue                      | site leader, administrator of 200 | stopped | stopped |
| Learning hours                  | administrator of 200 operations   | stopped | stopped |

The last three are the ones left for round 2 with the strongest case.

### Fix 1, permission functions: not made

The 16 functions rewritten in `plpgsql` were compared with the originals on 18.7, at full size and at a tenth of it. In 39 reads at full size none was faster by more than noise, and some were up to 11% slower. There is nothing to gain for a change that every permission depends on, so the functions stay exactly as they were. The planned comparison of old and new answers was not run, because no new function is kept.

### Fix 2, describing the workspace in one pass

`projectWorkspace` read all of a person's rows again for each row. It now groups them once. Measured on 18.7 for an administrator of 200 operations, best of 10: knowing who is asking went from 216 to 20 ms, programs from 231 to 31, invoices from 212 to 23. The best is given because other work was running. A unit test compares the organizations with the earlier code over 300 generated sets of rows, order included, and another refuses a return to rereading.

### Fix 3, two indexes

On 18.7, median of 5. A person's calendar goes from 1,546 to 399 ms for a learner and from 1,559 to 362 for a teacher, from `class_enrollments(person_id)`. The gradebook grid goes from 70 to 29 ms, from `evaluations(class_id)`. The other 21 reads measured beside them did not get slower.

### Fix 4, query compilation (JIT) off for the API

The API sets `jit = off` for each of its transactions, in the statement that already opens them, so it adds no request and changes nothing for other users of the database. The 18.7 build used here has no compiler, so this was measured on 16, with both indexes in place: calendar 1,545 to 309 ms for a learner and 1,546 to 285 for a teacher; five other reads gained 1 to 170 ms. On 18.7 the calendar's estimated cost is 1.4 billion, far above production's threshold of 100,000, so at this volume production would compile it too.

### Fix 7, lists cut short

- **Workspace switcher.** Offers every operation the person may work in, not the first 99, with a search box above 10. After an operation was chosen, the switcher listed only that one and could not be used to change it; it now keeps the others. If a page of the list fails, the last line says that some operations are not listed.
- **Organization page.** Operations and sites read every page, up to 1,980 each, where they stopped at 25. Beyond that, or if a page cannot be followed, the table says that more exist. The operation choice for a new site has the same full list.
- **Attendance correction.** Looks through the roster until it finds the learner, where it stopped at 500 and said that no arrival was recorded. If a roster still cannot be read to its end, it says so.

## Verification

- On PostgreSQL 18.7, all passing: `db:verify`, `db:apply`, `db:scenarios`, and 13 integration files: `reference-workflows` (which now also checks that JIT is off in a request), `session-security`, `account-session-administration`, `organization-structure`, `organization-journeys`, `gradebook`, `gradebook-published-work`, `attendance-letters`, `learning-journeys`, `communications-journeys`, `family-tutoring`, `launch-workflows` and `study-groups`.
- Also passing: typecheck, lint on changed files, 507 API and 761 web unit tests, `migrations:check`, `architecture:check`, `features:check`, `brentwood:check` and `brentwood:pages`.
- `docs:check` reports one error: `STATE.json` still names 0286 as the next migration id. The integrator owns that file and the final number.
- The three longer lists are proven by unit tests only; no integration test has more than one page of operations, sites or learners.

- Not run: the full integration suite and the browser suite. Nobody has looked at the three screens in a browser.
- The synthetic data has the limits listed in the baseline. No numbers come from production.

## Remaining work

- Round 2, one read at a time: Home summary first, then the work queue and learning hours, then learner messages (1.0 second) and record search (1.0 to 1.2 seconds for office staff). Search no longer needs a rewrite for learners.
- Production is nearly empty, so none of these gains will be visible there today.

## References

- [Baseline](2026-12-31-database-query-baseline.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
