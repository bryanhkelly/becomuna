# Write SHCU curriculum packages

## Outcome

One folder per program under `scripts/shcu/curriculum/`, each ready for a person to upload in Curriculum Studio's Import curriculum plan step. Importing creates private drafts. A person opens the files, then approves and publishes each course. This round tests upload, import and use, so it needs no expert content review.

## Audience

The SHCU classes are free community information classes for neighbors, not college courses. Use everyday words and hands-on practice. Do not grade: leave out `grading`, scored assignments and pass marks. A short `formative` quiz that the group does aloud is enough, and take-home ideas are optional. The grading fields below are for programs that need them.

## Package folder

| File               | Purpose                                                                  |
| ------------------ | ------------------------------------------------------------------------ |
| `plan.json`        | The curriculum, in the `curriculum-plan/v1` format.                      |
| `content-map.json` | Which file fills each planned asset, where it came from, and its rights. |
| `content/`         | The files learners open. Commit only files written for SHCU.             |

The checker turns the folder into one zip file, and a person uploads that. Becomuna uses `content-map.json` to match each file to its asset and shows its `rights` text to the person who confirms them. Leave `file` as `null` until a file exists. Keep third-party downloads out of Git and record their URL in `sources.json`.

## Plan format

The schema is strict: an unknown field is refused. The authority is `apps/api/src/modules/programs/curriculum-plan.ts`.

| Record   | Fields                                                                                                                                 |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Plan     | `schemaVersion`, `packageKey`, `revision`, `title`, `modules`, `lessons`, `assets`, `courses`                                          |
| Module   | `key`, `title`, `lessonKeys` (at least one)                                                                                            |
| Lesson   | `key`, `title`, `objectives` (1 to 50), `assetKeys`, `activities` (1 to 200), optional `teacherGuide`, `assignments` and `assessments` |
| Activity | `key`, `title`, `kind`, `assetKeys` (each must also be in the lesson's `assetKeys`), optional `instructions` and `link`                |
| Asset    | `key`, `title`, `kind`                                                                                                                 |
| Course   | `key`, `title`, `moduleKeys`, `deliveryPlans`, optional `lessonKeys` (a subset), `assetKeys` and `grading`                             |
| Delivery | `key`, `mode`, `sessions`, `requiredAssetKeys`, `optionalAssetKeys` (an asset cannot be in both)                                       |
| Session  | `key`, `title`, `minutes` (1 to 1440), `lessonKeys`                                                                                    |

- `revision` is `1` for a new package. To change a published course, add 1 each time and keep the same `packageKey`.
- `link` is one full `https://` address of at most 2,000 characters.
- Keys use letters, digits, `.`, `_` and `-`, start with a letter or digit, and are at most 128 characters. Titles are at most 300 characters.
- `instructions` is what the learner reads with the activity. `teacherGuide` is for staff only; learners never receive it. Each is plain text of at most 20,000 characters.
- `mode` is `onsite`, `online_live`, `self_paced`, `blended` or `facilitated`. A `self_paced` plan has no sessions.

### Assignments, quizzes and grading

All of these are optional. `example-air-quality` uses each of them once. The authority is `apps/api/src/modules/programs/curriculum-plan-work.ts`.

| Record             | Fields                                                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Assignment         | `key`, `title`, `instructions` (at most 12,000 characters), `points`, optional `gradeCategory` and `rubric`                       |
| Rubric criterion   | `title`, `points`, optional `description`; 1 to 20 criteria whose points add up to the assignment's `points`                      |
| Assessment         | `key`, `title`, `purpose`, `questions` (1 to 99), optional `gradeCategory`                                                        |
| Question           | `key`, `kind`, `prompt`, `points`, `answer`, optional `instructions` (learners read them) and `criteria` (only scorers read them) |
| Course `grading`   | `method`, optional `categories`, `missing`, `missingPercent`, `missingGraceDays`, `ungraded`, `undated` and `bands`               |
| Grading category   | `key` (lowercase letters, digits, hyphens), `name`, optional `weight`, `dropLowest` and `kinds`                                   |
| Grade (in `bands`) | `label` (at most 20 characters, no colon), `minPercent`; one must start at 0                                                      |

| Question `kind`           | `answer`                                             | Scored by |
| ------------------------- | ---------------------------------------------------- | --------- |
| `single_choice`           | The `key` of one of its `choices` (`key`, `text`)    | Becomuna  |
| `multiple_choice`         | A list of every right choice's `key`; all must match | Becomuna  |
| `true_false`              | `true` or `false`                                    | Becomuna  |
| `numeric`                 | A number                                             | Becomuna  |
| `short_text`, `long_text` | A sample answer for the person who scores            | A person  |

- `purpose` is `assessed` when the result counts in the grade, or `formative` for practice.
- `method` is `total_points`, or `weighted_categories` with weights that add up to 100. Only the second uses `weight`.
- Work joins a category in one of two ways: its own `gradeCategory`, or a category that lists its kind in `kinds` (`assignment`, `assessment`, `offline_work`, `participation`, `presentation`, `other`). The checker warns about work that a weighted course would leave out.
- `missing` says how work that was never handed in counts: `block` (no final grade until a teacher decides), `zero`, `percent` (with `missingPercent`) or `exclude`. It is missing `missingGraceDays` after its due date. `ungraded` and `undated` are `block` or `exclude`. A plan that leaves these out gets `block` and 0 days.
- Every lesson with a `gradeCategory` needs that category in every course that teaches the lesson.

What happens to them:

| In the plan | When the course is published                  | In a class                                                                                                     |
| ----------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Assignment  | Stays with the course                         | A teacher adds it as a draft, sets its due date and publishes it. The rubric and category follow by themselves |
| Assessment  | Becomes a published quiz in the question bank | A teacher chooses it, sets the dates and opens it                                                              |
| `grading`   | Stays with the course                         | Fills in the grading form. The person who sets the class's grading rules checks and saves them                 |

Set the class's grading rules before publishing its work: a planned category can only be applied once the class has it.

### Which file goes in which activity

| Activity kind                                            | Asset kinds it can hold                                                        |
| -------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `reading`                                                | `reading`, `guide`, `transcript`, `captions`, `assessment`                     |
| `video`                                                  | `video`, `audio`                                                               |
| `exercise`, `discussion`, `project`, `practice`, `other` | `presentation`, `image`, `guide`, `assessment`, `activity`, `other`, `reading` |

| Asset kind                                     | File types                |
| ---------------------------------------------- | ------------------------- |
| `reading`, `guide`, `transcript`, `assessment` | PDF, TXT, HTML            |
| `activity`, `other`                            | PDF, TXT, HTML, PNG, JPEG |
| `presentation`                                 | PDF, PPTX                 |
| `image`                                        | PNG, JPEG, WebP           |
| `video`                                        | MP4, WebM                 |
| `audio`                                        | MP3, MP4 audio, WebM      |
| `captions`                                     | WebVTT, TXT               |

A file is at most 100 MiB. An upload batch is at most 20 files and 200 MiB; Becomuna splits larger packages by itself.

## Rules that are easy to get wrong

1. **An import is corrected by discarding it.** Until one of its courses is published, a person can discard the import and upload the corrected plan under the same package key; content is then loaded again. After that, upload the corrected plan with the next `revision`: it becomes a new version of the course, and unchanged files come along. Classes that already use the old version keep it. For a trial, use a package key that starts with `example-`.
2. **Every lesson needs an activity**, although the schema lets you omit them. The importer refuses the whole plan otherwise.
3. **Place every asset in an activity that can hold it.** The importer refuses a plan whose required content could never load.
4. **To link to a web page or video, give an activity a `link`.** Say what to do there in its `instructions`; an address inside instructions stays plain text. Use kind `other` when the activity has no file, as the example does.
5. **A YouTube address is not a video asset.** A video asset needs an MP4 or WebM file that SHCU may redistribute.
6. **Make every video optional** unless its file and rights are already in hand. A missing required file blocks the course.
7. **All delivery plans must be ready before a course can be published.** Start with one `onsite` plan and add others only if they will be used.
8. **Files are always visible to learners.** Put session timing and facilitator notes in `teacherGuide`, and answers in a question's `answer` and `criteria`. Learners receive none of these.
9. **Write a quiz as questions, not as a file.** An asset of kind `assessment` is only a handout: nobody can answer it in Becomuna and it gives no score.
10. **A quiz question cannot be edited after publication.** Correct it in the next `revision`. Only a quiz that changed is replaced, and classes keep the one they were given.
11. **Dates, rooms, prices, instructors and capacity do not belong in a plan.** They are set on the class. So are due dates and quiz opening times.

## Catalog

The five SHCU classes are written, in the folders named below, and wait for SHCU's review. The youth programs are not started.

Only the five class subjects, their audiences and the eight-week length of Diabetes Management come from SHCU's reviewed website content (`scripts/shcu/website-content.json`). SHCU has published no curriculum. All other titles, lengths, modules and grade bands below are proposals for SHCU to confirm, as are the after-school and summer programs.

### SHCU classes

| Package key                   | Course and proposed length                                           | Proposed modules                                                                                                                                                                                                  |
| ----------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shcu-diabetes-management`    | Diabetes Management, 8 weekly sessions of 90 minutes                 | 1 Understanding diabetes; 2 Checking blood sugar; 3 Food and meals; 4 Being active; 5 Medicines and your care team; 6 Highs, lows and sick days; 7 Stress and family support; 8 Preventing problems and your plan |
| `shcu-ai-everyday`            | AI for Everyday Life, 6 sessions of 90 minutes                       | 1 What AI is and is not; 2 Asking good questions; 3 Everyday tasks; 4 Checking answers; 5 Privacy and scams; 6 Your own project                                                                                   |
| `shcu-emergency-preparedness` | Emergency Preparedness: Train the Trainer, 6 sessions of 120 minutes | 1 Hazards in South Hayward; 2 Household plans and supplies; 3 Fire and utility safety; 4 Helping neighbors safely; 5 How to teach adults; 6 Practice teaching                                                     |
| `shcu-air-health-ambassadors` | Community Air Health Ambassadors, 6 sessions of 90 minutes           | 1 Air and health; 2 Reading the Air Quality Index; 3 Local pollution sources; 4 Smoke days and cleaner indoor air; 5 Air sensors and what they can show; 6 Talking with neighbors                                 |
| `shcu-small-business`         | Small Business Basics, 8 sessions of 90 minutes                      | 1 Is owning a business a good fit?; 2 Planning; 3 Legal structure and permits; 4 Pricing and sales; 5 Records; 6 Cash flow; 7 Credit and banking; 8 Your one-page plan                                            |

### Youth programs

| Package key         | Courses                                                                                | Proposed modules                                                                                                                                  |
| ------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shcu-after-school` | Grades 3–5 and Grades 6–8, each 8 weekly sessions of 60 minutes                        | 1 Team challenge; 2 Coding a story; 3 Coding a game; 4 Air detectives; 5 Space engineers; 6 Money choices; 7 Community helpers; 8 Family showcase |
| `shcu-summer`       | Grades 3–5 and Grades 6–8, each 4 weeks of five days, 180 minutes of instruction a day | Week 1 Space explorers; Week 2 Coders and creators; Week 3 Healthy air, healthy bodies; Week 4 Young entrepreneurs and showcase                   |

Write separate lessons for each grade band; share a lesson only when it truly suits both. Give each summer day its own lesson and session. Meals, breaks and supervision belong to the program's schedule, not the plan.

## Writing each lesson

- One to three objectives that a facilitator can observe. Prefer "Write a one-page plan" to "Understand planning".
- A short reading, one thing to do, and something the learner takes home. Discussion needs no file.
- Aim for a sixth-grade reading level for adults and the lower grade of the band for youth. Define technical words.
- HTML files need a language, a title, a viewport tag, real headings and text for any image. Do not add scripts. Open each page at phone width, and check that worksheets have room to write.
- A `teacherGuide` for each lesson: timing that adds up to the session length, materials, steps, and how to adapt it.
- One short review quiz or one take-home idea per lesson at most. Ask only what the lesson teaches, and check every answer against the reading.
- Mark anything you could not confirm as an open question in your report. Do not invent local facts, statistics, partners or credentials.

### Subject limits

- **Diabetes.** General education only. A clinician must review the session on highs, lows and sick days before it is taught. Say in every reading that it does not replace medical advice. Give no doses or personal targets. CDC's Prevent T2 is for preventing type 2 diabetes, not managing it, so do not present it as this class.
- **Emergency preparedness.** Do not call the course CERT training or say it certifies anyone. Hands-on fire or rescue practice needs a qualified instructor.
- **Air health.** A low-cost sensor gives an indication, not an official reading.
- **AI.** Learners never enter medical, financial or identity details. Do not depend on one paid product.
- **Food sales.** Food made at home needs county approval before it is sold. Say so wherever an example sells food.
- **Small business.** Tax, legal and permit content points to the official source and is not advice.
- **Youth.** No accounts, photos or personal details from children. A facilitator previews and shows any video. List materials, allergies and tool safety in the teacher guide.

## Sources and rights

Start from `sources.json`. The entries came from web search; `pageRead` says whether anyone opened the page. Before you copy a word, image or file:

1. Open the page and find the reuse terms on it or on the file itself. Record the exact wording and the date in `sources.json`.
2. "Free to download" is not permission to redistribute. If the terms are missing or unclear, link to the source and write your own lesson.
3. Federal material can include other people's photos and logos. Do not reuse agency logos or suggest endorsement.
4. A NonCommercial licence needs SHCU's decision first, and so does ShareAlike if you adapt the work.
5. Write the result in the `rights` field of `content-map.json`. The person who uploads confirms SHCU's right to use each file, so they need this record.

## Acceptance

- The checker passes, lists no required file as missing, and warns about no ungraded work.
- Session minutes and lesson counts match the course description, and every lesson appears in a session of each plan that has sessions.
- Every asset has an origin and a rights statement, and every third-party file has confirmed terms.
- The agent's report lists open questions and proposed facts.

## Upload, by a person

The person needs the registrar role for the whole organization. An administrator can grant it.

1. Make the zip file: `npx tsx scripts/check-curriculum-package.mjs <folder> <name>.zip`.
2. In an organization-wide SHCU workspace, open Curriculum Studio, then Import curriculum plan, and choose the zip file. Becomuna checks it and lists every problem.
3. Confirm the rights and import. The files load by themselves.
4. Open each file, follow its links, read the questions and answers (on the course's Versions tab, choose Write lessons), then approve and publish the course.

Try `example-air-quality` first, preferably outside production, because a published course cannot be deleted.

## Dependencies

The import, review and publish steps already exist; see [Curriculum Studio](../../../product/CURRICULUM-STUDIO.md) and the [ingestion brief](../curriculum-ingestion/README.md). SHCU must confirm the catalog. Expert review of the diabetes and youth content is deferred, not waived: decide on it before real learners use those courses.
