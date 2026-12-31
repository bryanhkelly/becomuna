# Database and query baseline

Date: 2026-12-31. Base revision `cc7b5e26c`. Measurement only: no application code changed, no migration written, no production service touched.

> **Correction, same day.** These times come from PostgreSQL 16. Production and CI run 18, which keeps the plans of SQL functions between calls. On 18.7 with the same data most of the slow reads below are much faster, and fix 1 in the ranked list gives nothing. Use the times in [round 1](2026-12-31-database-query-round-1.md). The lists of repeated requests and of lists cut short do not depend on the version.

## Meaningful changes

- Added `scripts/load-performance-volume.sql`. It fills an empty disposable database with one large organization (40 sites, 200 operations, 2,000 classes, 20,000 learners, 400 teachers and a year of attendance, work, grades and messages), 8 small organizations and 40 tiny ones. It refuses a database not named `becomuna_test_…`. `-v scale=0.1` loads a tenth of the large one.
- It turns off seven notification triggers while it loads and turns them back on. With them on, loading class sessions alone had not finished after 6 minutes. Row security, foreign keys, checks and every other trigger stay on.
- This entry records what was measured. **Measured** means timed or counted here. **Inferred** means worked out from code or arithmetic.

### How it was measured

- Real API requests through the normal path: session check, one transaction, `becomuna_app` role, workspace lookup, read, commit. PostgreSQL 16, about 3.2 GB, statement limit 8 seconds.
- Times are the median and 95th percentile (p95) in milliseconds. Quick reads ran 30 times, slower ones 7, and those that reached the limit 3. Trials ran 5 times.
- Other work shared the machine, so small differences mean nothing. Statement and buffer counts are not affected by that.
- "Stopped" means the read hit the 8-second limit and the person got an error.

### Cost of knowing who is asking (measured)

Every signed-in request pays this before its own work.

| Person                                 | Median | p95   | Statements |
| -------------------------------------- | ------ | ----- | ---------- |
| Learner                                | 8      | 9     | 11         |
| Teacher in the large organization      | 8      | 11    | 11         |
| Site leader                            | 10     | 13    | 12         |
| Administrator of 2 operations          | 15     | 16    | 12         |
| Administrator of 200 operations        | 806    | 828   | 14         |
| Administrator of 40 tiny organizations | 2,481  | 2,493 | 51         |

- For 200 operations, about 610 ms is `list_operations` (two full pages of about 300 ms and 20,000 buffers each) and about 155 ms is the API's own work in `projectWorkspace`, which rereads every row for every operation and permission. Alone, that function took 4 ms for 20 operations, 162 ms for 200 and 598 ms for 400.
- Choosing one organization does not help the person with 40: all 40 are still looked up.

### Reads behind the main pages (measured, whole request)

| Read                                           | Person                          | Median  | p95     |
| ---------------------------------------------- | ------------------------------- | ------- | ------- |
| My learning: classes, progress, participation  | learner                         | 9       | 9       |
| Class activities                               | learner                         | 17      | 18      |
| Class list, teacher's own                      | teacher                         | 16      | 18      |
| Class list: programs, one program, one class   | administrator, 200              | 897–942 | 1,346   |
| People list                                    | teacher ("my people")           | 1,726   | 1,751   |
| People list                                    | every office role measured      | stopped | stopped |
| Class enrollments, program enrollments         | learner                         | 194–251 | 253     |
| Enrollments                                    | registrar                       | 36      | 40      |
| Enrollments                                    | administrator, 200              | 1,163   | 1,571   |
| Enrollments                                    | administrator, 2                | 403     | 408     |
| Work queue                                     | learner, teacher, registrar     | 43–127  | 133     |
| Work queue                                     | administrator, 2                | 1,255   | 1,267   |
| Work queue                                     | site leader, administrator      | stopped | stopped |
| Gradebook: columns, one column, current grades | teacher                         | 11–56   | 62      |
| Gradebook grid                                 | teacher                         | 165     | 169     |
| Calendar, own                                  | learner, teacher                | 2,300   | 2,352   |
| Record search                                  | learner                         | 5,424   | 5,459   |
| Record search                                  | teacher                         | 2,537   | 2,554   |
| Record search                                  | registrar and administrators    | stopped | stopped |
| Documents                                      | learner                         | 11      | 17      |
| Documents                                      | teacher, site leader            | 171–205 | 207     |
| Attendance roster                              | registrar                       | 10      | 12      |
| Attendance list                                | registrar                       | 347     | 360     |
| Session attendance                             | site leader                     | 757     | 765     |
| Office day: summary, students                  | registrar                       | 80–85   | 88      |
| Invoices                                       | learner                         | 7       | 8       |
| Invoices                                       | administrator, 200              | 826     | 938     |
| Organization overview                          | site leader                     | 11      | 13      |
| Organization overview                          | administrator, 200              | 829     | 1,340   |
| Site programs                                  | site leader                     | 1,899   | 1,901   |
| Messages                                       | learner                         | stopped | stopped |
| Messages                                       | teacher                         | 922     | 925     |
| Home summary (`/workspaces/me`)                | learner, teacher, administrator | stopped | stopped |
| Learning hours                                 | administrator, 200              | stopped | stopped |

- Requests use 11 to 16 statements, and 51 for the person with 40 organizations.
- For the administrator, invoices and overview are almost wholly the cost of knowing who is asking.
- **Small organizations pay for the large one.** The administrator of a school with about 120 learners also has the people list and record search stopped, even with the large organization at a tenth of its size (7.8 seconds each).
- With the limit lifted, learner messages took 41 seconds, the site leader's work queue 125 seconds, and the Home summary was still running at 170.

### Why the slow ones are slow

Plans were read with `EXPLAIN (ANALYZE, BUFFERS)` detail from `auto_explain` through the real API.

- **Permission functions run once per row (measured).** Across 742 role assignments, `actor_covers` took 2,623 ms. The same body written as `plpgsql`, whose plan is kept, took 106 ms.
- **Whole-platform reads.** The people list checks every person and every role assignment (measured). Messages checks every class discussion on the platform for a person with no workspace, and the Home summary pairs student records with every operation (both inferred from code).
- **Learner search (measured).** 4.77 of 4.79 seconds is inside `my_people`.
- **Calendar (measured).** It keeps 11,005 events from all organizations, then looks up class enrollments 11,002 times. About half its time was PostgreSQL compiling the query (JIT): 2,300 ms with it, 1,134 without.
- **Gradebook grid (measured).** It reads 186,082 evaluations to find one class.
- **Learner enrollments (measured).** 64,100 of about 64,103 rows are read and discarded.
- **Site programs (measured).** 176,000 buffers to return 5 rows, all in `can_see_deployment`.
- **Notifications (measured).** With 550,000 notifications, saving one attendance row adds 77 ms and one class session 71 ms, because the triggers search notifications by a value inside their payload with no index.

### Trials in the disposable database (measured, then removed)

**Trial A** rewrote 16 permission functions from `sql` to `plpgsql` with the same body.

| Request                             | Before  | After |
| ----------------------------------- | ------- | ----- |
| Identity, administrator of 200      | 806     | 168   |
| Identity, 40 organizations          | 2,481   | 164   |
| People list, registrar              | stopped | 572   |
| People list, administrator of 200   | stopped | 764   |
| People list, administrator of 2     | stopped | 878   |
| Record search, registrar            | stopped | 748   |
| Record search, administrator of 200 | stopped | 949   |
| Work queue, administrator of 2      | 1,255   | 181   |
| Enrollments, administrator of 200   | 1,163   | 316   |
| Enrollments, administrator of 2     | 403     | 47    |
| Site programs, site leader          | 1,899   | 174   |
| Session attendance, site leader     | 757     | 257   |

"After" also had JIT off. With JIT off in both, four checks still show the gain: identity 790 to 168, site programs 1,905 to 174, administrator of 2's work queue 976 to 181, and enrollments 406 to 47. For the others, how much is JIT was not separated. It did **not** help learner search (4.8 seconds), teacher people (1.6), teacher messages (0.9) or calendar. Learner messages, learning hours and the work queue of a site leader or an administrator of 200 were still stopped. The Home summary was not tried.

**Trial B** added indexes on top of Trial A, with JIT off.

| Index                             | Result                                                                    |
| --------------------------------- | ------------------------------------------------------------------------- |
| `class_enrollments(person_id)`    | Calendar 1,139 to 281. No change to learner enrollments, search or people |
| `evaluations(class_id)`           | Gradebook grid 107 to 30                                                  |
| `calendar_events(starts_at)`      | No change                                                                 |
| `class_enrollments(operation_id)` | No change to administrator enrollments                                    |

### Unindexed foreign keys

This revision has 1,880 foreign keys, 618 without a full index.

- **For reads, two matter:** `class_enrollments.person_id` and `evaluations.class_id`.
- **For deletes and updates, almost none.** No foreign key cascades, and the API code deletes nothing directly. About 45 tables are deleted from by database functions. The only one that an unindexed key points at is `person_contacts`, from `auth_challenges(person_id, contact_id)`. No function found by a text search changes a primary key.
- This covers the reads measured here. A page that was not measured could need another.

### Requests repeated per item (read in code)

Paths are under `apps/web/src` unless they start with `packages`.

| Place                                                                               | Repeats                                                 |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `pages/classes.tsx:96`, `:132`                                                      | one per program, then one per class, 6 at a time        |
| `lib/person-names.ts:16`                                                            | up to 20 pages of the directory on each page with names |
| `components/record-selectors.tsx:308`                                               | up to 60 programs                                       |
| `components/class-score-grid.tsx:105`                                               | one per gradebook column, 6 at a time                   |
| `pages/learner-work-page.tsx:184`                                                   | 2 to 4 per class, 10 classes at a time                  |
| `components/program-requirements/program-progress.tsx:77`                           | about 4 per enrollment                                  |
| `components/class-assignments-panel.tsx:503`                                        | one per assignment                                      |
| `pages/staff-class-workspace-page.tsx:673`                                          | one per rubric                                          |
| `components/family/child-classes.tsx:40`                                            | one per class                                           |
| `lib/conference-queries.ts:124`                                                     | one per class taught, up to 200 at once                 |
| `lib/use-messages.ts:99`                                                            | one per class, all at once                              |
| `lib/session-people-queries.ts:37`                                                  | up to 10 sessions                                       |
| `lib/learning-requirement-queries.ts:160`                                           | one per class, one after another                        |
| `pages/my-people-page.tsx:296`                                                      | one per organization, two when searching                |
| `pages/student-services-page.tsx:269`                                               | one per room block                                      |
| `pages/instruction-reports.tsx:228`, `components/classroom-evidence-report.tsx:175` | one per session, 4 at a time                            |
| `pages/study-group-guardian-page.tsx:108`                                           | one per child                                           |
| `components/study-groups-panel.tsx:733`                                             | per session                                             |
| `components/student-record-requests.tsx:36`                                         | one per student record                                  |
| `components/launch-evidence.tsx:40`                                                 | one per source, when opened                             |
| `packages/sdk/src/index.ts:215` (`loadMyLearning`)                                  | two or more per class, one after another                |

Saves also repeat in `components/assessment-item-authoring.tsx:61` and `:98`, `components/appointment-create.tsx:196`, `components/invite-families-drawer.tsx:154`, `pages/internal-messages-page.tsx:210` and `lib/conversation-read-receipt.ts:41`.

- **Class list, administrator of 200 (inferred):** 4 + 200 + 2,000 requests at about 0.9 seconds, 6 at a time, is about 5½ minutes.
- **`loadMyLearning` (measured, before its replacement):** 3 classes took 10 requests and 130 ms; 23 classes took 70 requests and 905 ms. No web page calls it, only tests, so replacing it speeds up no page today.

### Lists cut short without saying so (read in code)

A large organization can reach these:

| Place                                                                          | Limit                                                                                                                                       |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/session.tsx:160`                                                          | 99 operations in the workspace switcher                                                                                                     |
| `pages/organization-page.tsx:131`, `:145`                                      | 25 operations, 25 sites                                                                                                                     |
| `lib/person-names.ts:46`                                                       | 990 current and 990 former people                                                                                                           |
| `components/attendance-correction-form.tsx:53`                                 | 500 on the roster; a later learner looks as if they never arrived                                                                           |
| `pages/assessment-scoring-page.tsx:53`                                         | 99 responses                                                                                                                                |
| `components/person-record/person-gradebook-sharing.tsx:49`                     | 990 role assignments                                                                                                                        |
| `components/official-records-setting.tsx:48`                                   | 990 operations                                                                                                                              |
| `components/organization-alerts.tsx:41`, `components/program-offerings.tsx:90` | 99 sites                                                                                                                                    |
| `components/organization-surveys.tsx:476`, `:205`                              | 99 places, 99 questions                                                                                                                     |
| `lib/record-choice-queries.ts:30`                                              | 495 choices, in `pages/campaigns-page.tsx:178`, `pages/professional-services-page.tsx:97` and `components/assessment-form-authoring.tsx:45` |
| `lib/use-messages.ts:46`, `:92`, `:143`, `:170`                                | 1,000 items                                                                                                                                 |
| `components/private-messages.tsx:288`                                          | 1,000 reported messages                                                                                                                     |
| `components/curriculum-listing-proposal.tsx:107`                               | 99 offerings                                                                                                                                |
| `pages/platform-accounts-page.tsx:66`                                          | 50 matches                                                                                                                                  |
| `lib/conference-queries.ts:122`                                                | 200 classes                                                                                                                                 |
| `pages/student-services-page.tsx:263`, `:286`                                  | pickup rooms                                                                                                                                |
| `components/submission-comments.tsx:61`                                        | 200 comments                                                                                                                                |
| `components/classroom-supervision-panel.tsx:369`                               | 990 people                                                                                                                                  |

About 20 more have a silent limit that one family, learner or class is unlikely to reach.

## Verification

- The generator loaded without errors at a tenth of the size (82 seconds) and at full size (512 seconds). All triggers were on again afterwards.
- After the trials, the indexes were dropped and the permission functions matched the untouched copy.
- Passed: `docs:check` and formatting of this file.
- Not run: the API, browser and scenario suites, since no application code changed. The rewritten permission functions were compared for speed only, not for the same answers.
- `pg_stat_statements` could not be used: it needs a restart of the shared test server.

### Not measured

- Production, including whether JIT is on there and which PostgreSQL version it runs. Both change the size of the gain.
- Many people at once, connection waiting, locks, and time in the browser.
- How long the stopped reads really take, except where stated.
- Guardians, conferences, supervision and other areas the generator does not fill. The spread of the data is made up.

## Remaining work

Ranked by effect for the effort:

| Fix                                                                                                                                  | Evidence                                                           | Size                           | Risk                                                                    | Migration             |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ | ------------------------------ | ----------------------------------------------------------------------- | --------------------- |
| 1. Keep the plans of the 16 permission functions (`plpgsql`, same body)                                                              | Trial A                                                            | Small                          | High care: every permission passes through them. Prove the same answers | Yes                   |
| 2. Make `projectWorkspace` read its rows once                                                                                        | About 155 of the 168 ms left for an administrator of 200           | Very small                     | Low; it has clear inputs and outputs                                    | No                    |
| 3. Index `class_enrollments(person_id)` and `evaluations(class_id)`                                                                  | Calendar 1,139 to 281; gradebook grid 107 to 30                    | Very small, 6 MB               | Low                                                                     | Yes                   |
| 4. Turn JIT off for the API's connections, after checking production                                                                 | Calendar 2,300 to 1,134                                            | Very small                     | Low; compare the heavy reports                                          | No, if set by the API |
| 5. Rewrite the reads that start from the whole platform: Home summary, messages, work queue and learning hours, `my_people` (search) | Stopped or 1.6 to 4.8 seconds even after 1, except Home, not tried | Medium to large, one at a time | Medium: they decide what people may see                                 | Yes                   |
| 6. One class list read that returns programs, classes and registration together                                                      | About 2,204 requests (inferred)                                    | Medium                         | Low to medium                                                           | Probably              |
| 7. Say when a list is cut short, starting with the switcher, organization page and attendance correction                             | Table above                                                        | Small each                     | Low                                                                     | No                    |
| 8. Give notifications a key the two triggers can look up                                                                             | 71 to 77 ms added per saved row                                    | Small                          | Low                                                                     | Yes                   |
| 9. Ask for names by id rather than reading the directory                                                                             | Up to 20 requests per page visit                                   | Medium                         | Low                                                                     | Probably              |

The numbers do **not** support these common suggestions:

- **Index every foreign key.** Two of 618 helped a measured read. The rest would slow every save.
- **An index on event start times.** No change.
- **Fewer statements per request.** Ordinary people use 11 or 12 in 8 to 10 ms.
- **Replacing `loadMyLearning` for page speed.** No page uses it.
- **Refreshing less after a save.** The work list is reread only where it is on screen. This matters only where that read is slow, and the fix is the read.
- **Stored summaries for reporting.** Nothing measured needs them yet. The slow reads lose their time to permission checks and to rows they discard.
- **Work on invoices, overview, attendance roster, class grades or My learning.** They take 7 to 62 ms, apart from the cost of knowing who is asking.

## References

- [API development standards](../../../api/foundation/DEVELOPMENT-STANDARDS.md)
- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- `scripts/load-performance-volume.sql`
