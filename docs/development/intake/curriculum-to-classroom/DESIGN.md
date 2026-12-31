# From curriculum to classroom: design

Status: approved by the product owner on December 31, 2026. Phase 0's attendance by session staff and the first slice of phase 1, the course records and the copy into them, and the staff files with both guides, are built on this design's branch and are not merged. "Today" describes main at `59f880e5`, read from the code and not tested as one journey.

## 1. Summary

A site leader chooses a course from the marketplace or asks for one to be built. A curriculum builder makes it. The site leader sets up a class: staff, dates and rooms. The teacher or facilitator opens each session with everything needed to run it, and may add their own material.

Most of the parts exist. Five things are missing:

1. **One kind of course.** An imported course has learning goals, session plans, planned work and grading rules. A course written in Curriculum Studio cannot have them, because they are only read from the import record.
2. **A curriculum builder.** Writing a course needs a permission that also covers scheduling, staffing and enrollment.
3. **Teaching materials.** A lesson has one plain-text guide for staff. Every file is a learner file.
4. **A link from the course plan to the class's dates.** Nothing records that the class on March 3 is session 4 of the course.
5. **Attendance by the people in the room.** Neither the teacher role nor the room facilitator role can record it.

The central decision: **course records in the database are the course.** The Studio forms and the JSON package are two ways to write them, checked by one set of rules.

## 2. Decisions

Made by the product owner:

| Decision                                                                     | Date        |
| ---------------------------------------------------------------------------- | ----------- |
| Staff and AI agents build courses first. Outside contractors come later      | December 31 |
| Becomuna owns commissioned courses for now                                   | December 31 |
| Room facilitators take attendance                                            | December 31 |
| Site leaders set the schedule. There is no separate scheduler role at launch | December 31 |
| No Spanish for now. Section 13 says what a later rollout needs               | December 31 |
| Teachers may be part-time or casual, so a course must be ready to teach      | December 31 |
| A fully online class may need only a room facilitator                        | December 31 |
| A course carries teaching materials as well as learner materials             | December 31 |
| Whoever may approve courses may approve one they imported themselves         | December 23 |
| Tests set up their data through the real API, not fixtures                   | December 31 |

Proposed here, and in force only if this document is approved:

| Proposal                                                                                | Section |
| --------------------------------------------------------------------------------------- | ------- |
| A teacher adds to a course and may skip or reorder lessons, but does not rewrite it     | 9       |
| A teacher's additions need no approval. The site leader can see and remove them         | 9       |
| Teachers and instructors take attendance on the same terms as facilitators              | 8       |
| "Ready to teach" is a prompt, and never stops a class from starting                     | 7       |
| A class that needs a supervised room is a `facilitated` class, never a `self_paced` one | 6       |

## 3. The journey

| Step | Who                    | What happens                                                                 | Today                                                               |
| ---- | ---------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 1    | Site leader            | Finds a course in the marketplace and gets a license, free or paid           | Works. The license belongs to the whole organization                |
| 2    | Site leader            | Or sends a brief for a new course                                            | Missing                                                             |
| 3    | Becomuna               | Accepts the brief and assigns a builder                                      | Missing                                                             |
| 4    | Builder                | Writes the course in Studio, or imports a package an agent prepared          | Needs catalog authority                                             |
| 5    | Site leader, Becomuna  | The site leader checks it against the brief. Becomuna approves and publishes | Review and publishing work. The check against a brief is missing    |
| 6    | Site leader            | Sets up a class: course version, way of teaching, staff, dates, rooms        | In separate screens. Dates are placed one at a time                 |
| 7    | Teacher or facilitator | Sees the course and the schedule together and says they are ready            | Missing                                                             |
| 8    | Teacher                | Adds notes, files or activities, or skips a lesson                           | "Add a supplement" saves only a title, and no screen shows it later |
| 9    | Teacher or facilitator | Opens today's session, runs it and takes attendance                          | The console works. The guide is not on it and attendance is refused |
| 10   | Teacher or grader      | Scores work, gives feedback, records completion                              | Works                                                               |
| 11   | Teacher or facilitator | Flags what did not work, for the next version                                | Missing                                                             |

## 4. Course records

### What is stored where

| The course says                                         | The class says                                   | The program says                  |
| ------------------------------------------------------- | ------------------------------------------------ | --------------------------------- |
| Units, lessons, activities, learner and staff files     | Dates, times, rooms and meeting links            | Price, refunds and funding        |
| Learning goals                                          | Who teaches, supervises, grades and answers      | Term and registration dates       |
| Ways to teach it, planned sessions and their length     | The way of teaching chosen, and each session's   | Credit, certificates and pathways |
| Planned assignments, rubrics, quizzes and grading rules | The grading rules in force, due dates and grades | Admission, age rules and consent  |
| Audience, language, hours, what to know first           | Teacher additions, skipped and moved lessons     |                                   |
| A **recommended** credit value                          | The credit it carries                            | The credit rules                  |

A course never holds a price, a date, a room or a named teacher.

### Records to add

Names are proposals. Each table follows the course version it belongs to: it can change only while that version is a draft that nobody has approved.

| Record                        | Holds                                                                                                                   |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `course_version_details`      | Description, audience, language, estimated minutes, what to know first, recommended credit, whether AI helped write it  |
| `lesson_objectives`           | One learning goal per row, in order, with an optional link to an existing competency version                            |
| `course_delivery_plans`       | One way to teach the course (`onsite`, `online_live`, `self_paced`, `blended` or `facilitated`) and its estimated hours |
| `course_plan_sessions`        | A planned session: title, minutes, order and, in a blended plan, whether it is online or in the room                    |
| `course_plan_session_lessons` | The lessons of a planned session, in order                                                                              |
| `lesson_planned_assignments`  | Title, instructions, points, rubric and grade category                                                                  |
| `lesson_planned_assessments`  | A link from a lesson to an assessment version, with its purpose and grade category                                      |
| `course_grading_plans`        | The recommended grading rules                                                                                           |
| `lesson_staff_files`          | Files for staff: slides with notes, answer keys, demonstrations and printables                                          |
| `question_objectives`         | Which learning goals a question checks                                                                                  |

Changes to existing records:

- `lesson_teacher_guides` gains a kind, `teacher` or `facilitator`, so a lesson can have both guides. Existing guides become `teacher`.
- `lessons` gains `required`, true by default. A class cannot skip a required lesson that its completion or certificate depends on.
- Questions gain an optional explanation, shown to a learner only after their result is released.
- `class_sessions` gains an optional link to the planned session it delivers.

**Quizzes stay in the question bank.** They are written as draft items and forms, which the bank already supports, instead of being created from the import when a course is published. Each course gets a bank automatically, which also ends the need to type a bank ID. Publishing the course publishes them.

**Staff files have their own table on purpose.** Learner reads and downloads find files through an activity. A staff file is never attached to an activity, so a mistake in a learner query cannot expose one. Staff files still need rights, a digest and a place in the published manifest, and a license to the course covers them.

### Moving what exists

Planned work, goals, sessions and grading rules sit in the import record today. The migration copies them into the new records for every imported course, published ones included, keeping their identifiers, because classes already refer to them.

Safety checks, in the same transaction:

1. For every imported course version, compare what the current functions return with what the new ones return. Any difference stops the migration.
2. No published course's content changes, and no existing approval becomes out of date. The digest a reviewer approved is computed the old way for versions approved before the change.
3. An unchanged package still counts as unchanged, so nothing already imported looks different.

The import record stays as evidence of what was uploaded. It is no longer read as the course.

This changes how existing commands behave, so the API is released before the migration is applied to primary, and the manifest entry says so.

### One set of rules

The rules for a course (weights add to 100, a rubric adds up to its points, a self-paced plan has no sessions, answers exist, and so on) move into one validator in the Programs module. The Studio commands, the package check and the import all call it. The database keeps its own constraints. A rule can then not be stricter in one place than in another.

## 5. Making a course

### Who may do what

| Role                          | Write the course   | Approve and publish | Classes and learners | Money |
| ----------------------------- | ------------------ | ------------------- | -------------------- | ----- |
| **Curriculum builder** (new)  | Only assigned ones | No                  | No                   | No    |
| Whoever has catalog authority | Yes                | Yes, own work too   | As today             | No    |
| Site leader                   | As today           | As today            | Their site           | No    |
| Teacher, facilitator          | No                 | No                  | Their classes        | No    |

- A builder is given a course, or a brief, by name, with a start and an optional end. Access ends with the assignment, and the work stays.
- One database function already decides who may write a course (`may_write_course`). It gains this assignment, so every existing write follows the rule.
- The role carries a new permission, `author_curriculum`, and never the catalog permission.
- The importer accepts a builder only for a package tied to their course or brief.

### Agents

An agent gets no account and no authority. It prepares a package, and a member of staff imports it with their own account and answers for it.

- The package says that AI helped and which sources each lesson used. Reviewers and staff see both on the course page.
- Before approval, the reviewer confirms three things: the answers were checked, every source was opened, and the rights were confirmed. Health and safety subjects also name the qualified person who checked them.
- A builder can finish an agent's draft in Studio without seeing JSON.

A direct connection for agents, with its own limited identity, can come later through the existing AI execution module.

### Curriculum Studio

Studio is the form version of the package. Its screens:

1. **Course**: audience, language, hours, description, what to know first.
2. **Lessons**: goals, activities, learner files, staff files, the teacher's guide and the facilitator's guide.
3. **Work**: assignments with rubrics, and quizzes with answers, explanations and the goals they check.
4. **Ways to teach**: a plan for each, with sessions, lengths and lessons.
5. **Grading**: the recommended rules.
6. **Check**: everything that stops publishing, and advice such as a goal nothing checks, a session longer than its activities, or a source nobody opened.
7. **Versions**: a new draft from the published version, for every course and not only imported ones.

**Export** writes any course version as a package that imports again without a difference. That round trip is also the test that forms and packages mean the same thing.

### Package format

`curriculum-plan/v1` gains optional fields for everything above. Packages written today stay valid. The [SHCU curriculum brief](../shcu-curriculum/EXECUTION-BRIEF.md) is updated with the new fields, the "what is stored where" table, the five ways of teaching, what the checker cannot check, and self-paced and for-credit examples.

### From a book to a course

The package is the only output. A converter needs three things of its own:

1. **Rights first.** Without a recorded right to adapt the book, nothing is copied from it.
2. **A trail.** Each lesson names the chapter and pages it came from.
3. **Saved stages.** Outline, lessons, questions and files are kept separately, so one lesson can be redone without the rest changing. AI output is not expected to be identical twice.

The result is a draft for a person to check. Dates and staff come later, in class set-up.

## 6. Ways of teaching and who is needed

| Way           | What it means                                                    | Has sessions | Needed before dates are set        | Also name                                 |
| ------------- | ---------------------------------------------------------------- | ------------ | ---------------------------------- | ----------------------------------------- |
| `onsite`      | A teacher and learners in one room                               | Yes          | Teacher or instructor              | Grader, if work is scored by hand         |
| `online_live` | Everyone joins online at a set time                              | Yes          | Teacher or facilitator             | Who answers questions between sessions    |
| `blended`     | Some sessions online, some in the room                           | Yes          | Teacher or instructor              | Who is in the room for each session there |
| `facilitated` | Learners in a supervised room follow a remote or prepared lesson | Yes          | Facilitator, approved for the room | Who teaches or grades, if anyone          |
| `self_paced`  | Learners work alone, in their own time                           | No           | Nobody                             | A contact person, and a grader if needed  |

The staffing columns are the proposal. Today any one of a teacher, instructor or facilitator is enough to place dates for every way that has sessions.

- **An online course taken in a room is `facilitated`.** It then has dates, a room, a supervisor and attendance. A self-paced class refuses sessions, and that stays.
- **A blended session can be online or in the room.** Today a session must match its class, so this needs a change to that rule. The course plan gives the default and the class can change it.
- **A facilitator does not grade written work.** Set-up asks for a grader when the course has work a person must score, and warns if there is none.
- **Every class names someone who answers learners' questions**, with an expected reply time. Learners see it on the class page.

## 7. Class set-up

One guided step for the site leader. It creates nothing until the last screen, and uses the existing commands.

1. **Course.** Choose a published course the organization may use, and one of its ways to teach.
2. **Class.** Title, capacity, age rule and registration, from the program's settings.
3. **Staff.** The roles from section 6. This comes before dates, because dates cannot be placed without staff.
4. **Dates.** A start date and weekdays. The number of sessions and their length come from the course plan.
5. **Rooms and links.**
6. **Preview.** Every date with its planned session, and any clash, closure or missing staff.
7. **Confirm.** Everything is created, or nothing is.

The calendar workstream is finishing repeating dates (its migration `0298`, not on main yet). This step uses that work. Still needed on top:

- a number of sessions instead of an end date, and length from each planned session
- different times on different weekdays
- several sessions in one day, for summer programs
- room bookings in the preview
- the link from each date to its planned session

**Ready to teach.** Staff see the course and the schedule together and choose Ready or ask a question. The site leader sees who has not answered. It never blocks the class.

**When a day is cancelled**, its lessons stay with it. The site leader or teacher is offered "Move the remaining lessons along", with a preview. It never happens by itself.

**A substitute** is given one session, not the class. They see that session, its materials, its roster and what the last session covered, from the day before until the attendance deadline. Declared availability already has a table, and choosing a substitute can use it.

## 8. Teaching a session

### Today's session

One page for the teacher, facilitator or substitute, opened from Home and the calendar:

- the time, room or link, and who is expected
- the plan: lessons, timing and materials to prepare
- the right guide: the facilitator's for a facilitator, otherwise the teacher's, and whichever exists if there is only one
- staff files and learner files, clearly separated
- the teacher's own additions
- attendance
- who to call for help
- "Something didn't work", which sends a note to the course's builder

It extends the existing session console. It must work on a phone.

### Attendance

**It was blocked.** Recording session attendance needed a place on the session's staff and a grant for each learner that no teaching role carried. A test fixture hid this by giving a test person a made-up role. Building the fix found four more gaps: a room facilitator could not open or finish a session, a teacher's link to a session opened an empty page, the office could not correct a session it was not on the staff of, and a new school had no calendar to schedule its first class session in.

The rule: a teacher, instructor or facilitator **on the staff of that session** may record attendance for the learners enrolled in it, with no grant per learner. It ends when their assignment ends. This follows the owner's December 28 decision for reading submitted work.

- It covers that session's attendance only, not a school's official daily attendance, which stays with the office.
- An assistant, tutor or grader does not record it.
- Corrections keep the earlier entry. The deadline is 96 hours after the session ends. After it, only a registrar, administrator or site leader corrects it.
- Room presence, supervision and pickup rules do not change. A `facilitated` class still needs its approved facilitator checked in. No entry needs a reason. Today's version still asks for one until it is combined with Classroom Connect.
- Completion stays with a teacher, registrar or administrator.

## 9. What a teacher can change

| A teacher can, for their own class             | A teacher cannot                                  |
| ---------------------------------------------- | ------------------------------------------------- |
| Add a note, link, file or activity to a lesson | Change or delete the course's own content         |
| Mark an addition for learners or for staff     | Skip a required lesson that completion depends on |
| Skip a lesson, or move one to another session  | Change the published quiz questions or answers    |
| Add assignments, as today                      | Change another teacher's class                    |

- Additions sit beside the lesson and are marked "From your teacher".
- They belong to the class's organization, not to the course's owner.
- The site leader can see and remove them. No approval is needed.
- An uploaded file is scanned and needs the same rights statement as any other.
- A teacher can copy their additions into their next class of the same course.
- The existing supplement tables already have versions, states and content. They are used, not replaced. Supplements move from catalog authority to the class's own teachers. Those saved so far hold only a title, and stay.

### Corrections and new versions

- **A wrong fact.** The builder or publisher posts a correction on the lesson. Every class using that version sees it at once. The version itself does not change.
- **A dangerous or unlawful file.** Withdrawing one file has to be added. Withdrawing a whole version exists, but needs settling first: the screen says classes already using it keep it, while the access check refuses its files to their learners. The proposal is that classes keep it, unless the publisher marks the withdrawal as urgent.
- **A better version.** Today a class can move only while nothing is recorded in it. Later, a teacher can preview the change and take it for sessions not yet held. Lessons already taught keep their version, so grades keep their meaning. This is the hardest part of the design and is last.

## 10. Commissioning a course

A brief is a record with versions, not a message.

| State               | Who acts                | What it needs                                                                          |
| ------------------- | ----------------------- | -------------------------------------------------------------------------------------- |
| Draft               | Site leader             | Subject, audience, goals, ways of teaching, sessions and length, language, date needed |
| Sent                | Becomuna                | Accept, decline with a reason, or ask a question                                       |
| Building            | Builder                 | A builder is assigned, and the course is linked to the brief                           |
| With the requester  | Site leader             | Accept it, or list the changes needed against the brief                                |
| Approved, published | Becomuna                | The normal review and publishing                                                       |
| Cancelled           | Site leader or Becomuna | A reason. The draft stays with Becomuna                                                |

- The requester can preview the draft course, answers and guides included, but not edit it.
- Accepting the course does not publish it. They are separate steps by separate organizations.
- Payment is outside this step at first. Briefs can carry a price once contractors build courses.
- The existing professional service request is for a service to a class or a learner. It is not reused.

### Ownership

Becomuna owns commissioned courses for now. In practice:

- The course's publisher is a Becomuna organization, and its builders work there.
- The site's organization gets a license through the existing marketplace. At no charge, the existing order flow already allows a zero amount.
- Courses an organization writes itself still belong to that organization.
- The owner is recorded on the course, so a later change of policy affects new courses only. Transferring an existing course would be a separate feature.
- Before contractors start, a written agreement has to say that Becomuna owns the work and may adapt and resell it. That needs a lawyer, not code.

Two checks belong in the first phase that touches this:

- **Quizzes across organizations.** A class can use any published quiz whose ID is known, whoever owns it. It should need a license to a course that contains it.
- **A Becomuna organization on primary.** I did not check whether one exists with catalog authority.

## 11. Rules that hold throughout

- Learners never receive guides, staff files, answers, scoring notes, additions marked for staff or briefs. Each has a test as a learner, a guardian, a teacher of another class and a member of another organization.
- Every new read and write goes through the API, the shared transaction and row security, with a refused case tested for each.
- A published version never changes.
- No page mentions a date, room or person as part of a course.
- Consent, age and pickup rules for minors stay with the class and program.
- Tests create their data through the real API and shared builders. No new fixtures. The `instruction_delivery.sql` fixture that hid the attendance problem is gone; its setup now goes through the API.
- Every new screen is designed and exported in Brentwood first.

## 12. Order of work

Each phase is usable by itself, with its own migration, tests and log entry. Nothing here holds up the first program: courses can be imported, published and taught today.

| Phase | What                                                                                                               | Done when                                                                                                      |
| ----- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| 0     | Attendance by session staff. The guide on the class and session pages. "Add a supplement" hidden until phase 5     | A facilitator and a teacher with only their own roles record attendance through the API. Others are refused    |
| 1     | Course records, the copy of existing plans, one validator, staff files and both guides                             | Every imported course reads the same before and after. A learner cannot reach a staff file by any route        |
| 2     | Curriculum builder role, all Studio forms, question banks, versions for every course, export and the updated brief | A builder makes a course by form that matches the same course imported, and export then import changes nothing |
| 3     | Class set-up, planned sessions linked to dates, online or in-room sessions, the contact person, Ready to teach     | A site leader goes from a published course to a scheduled, staffed class in one step. A clash creates nothing  |
| 4     | Today's session, substitutes and lesson feedback                                                                   | Someone who has never seen the course runs a session from a phone                                              |
| 5     | Teacher additions, skipped and moved lessons, and corrections                                                      | One class changes and another class of the same course does not                                                |
| 6     | Briefs, preview for the requester and the free license                                                             | A site leader's brief becomes a published course in a class, across two organizations                          |
| 7     | Trial of one short book, and new versions for running classes                                                      | A book with cleared rights becomes a taught class. A class takes an update without changing a grade            |

Phase 3 depends on the calendar workstream's repeating dates reaching main. Phases 1 and 2 do not, so they can start first. Phase 0 can start at once.

**Before the first program**, do phase 0 and one full practice run with a real course, teacher, schedule and learner.

### Risks

| Risk                                            | What limits it                                                                                |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------- |
| The copy changes a course somebody already uses | The before-and-after comparison stops the migration                                           |
| Forms and packages drift apart                  | One validator, and the export and import round trip in the tests                              |
| A staff file reaches a learner                  | A separate table, and tests on every learner route                                            |
| Two workstreams change scheduling at once       | The calendar workstream owns scheduling commands. This work adds only the link and calls them |
| AI writes something wrong or unsafe             | A named person confirms answers, sources and rights before approval                           |
| Too much at once                                | Each phase is released and used before the next                                               |

## 13. Spanish, later

### Where things stand

- People can already choose a Spanish regional format. It changes dates and numbers. The text stays English.
- There is no translation library. English text is written directly in about 450 web files, very roughly 4,000 phrases, and more in Brentwood, API messages, emails and the public website designs.
- A few places always format dates or money the American way, and pages declare English to screen readers.
- Surveys already carry a language. Courses, guides and quizzes do not.

### What to do when you decide

| Stage                    | What people get                                                                  | Work                                                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Courses in Spanish    | A Spanish course in an English application. Enough for a class taught in Spanish | A Spanish course is its own course, linked to the English one. Needs a Spanish-speaking teacher and reviewer, and captions for videos          |
| 2. Learners and families | Sign-up, class pages, quizzes, messages, notices and emails in Spanish           | A translation library in the web application and Brentwood, text moved into message files, emails by the reader's language, the public website |
| 3. Legal and safety text | Consent, policies, health and pickup text in Spanish                             | A qualified human translator and a legal check. Consent records must say which language was shown                                              |
| 4. Staff screens         | The whole application                                                            | The rest of the text. Can wait, or never happen                                                                                                |

Stage 2 should not open without stage 3 for anything a family signs. Someone must also answer learners in Spanish.

**Why a separate linked course, not a language switch inside one course:** each language is reviewed, corrected and published by itself, quizzes keep their own answers, and a class has one clear version. Lessons keep the same keys in both, so progress and learning goals can still be compared.

### What to do now, at little cost

1. Record the language on every course, class and quiz from phase 1. Default: English.
2. Mark course content with its language, so screen readers and browsers handle it properly.
3. In new screens, use the shared date and number helpers and write whole sentences, not joined pieces.
4. Give errors a code as well as text, so the text can be translated.
5. Do not add the translation library yet. It pays off only when text is being translated.

## 14. Later, not in this design

Pay and paid preparation time, a separate scheduler role, contractors and their payment, state standards, standard exchange formats for other learning platforms, and analytics on lessons. Time limits on quizzes and per-learner extra time are worth their own design.

## 15. Answers from the product owner

Given on December 31, 2026, with the approval of this design.

1. **Becomuna owns the five SHCU courses the agents wrote**, with a free license to SHCU.
2. **A facilitator or teacher corrects attendance for four days** (96 hours) after the session ends. A Friday class can be corrected until the same time on Tuesday. After that the office corrects it.
3. **Attendance entries need no reason**, facilitated sessions included.
4. **A room facilitator may run the sessions and classes they are assigned to.**
5. **A learner is promised a reply within two working days**, which a site can change.
