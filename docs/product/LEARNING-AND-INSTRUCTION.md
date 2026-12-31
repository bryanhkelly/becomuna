# Learning and instruction

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Deliver native Classes and measure learner activity without confusing telemetry with official evidence.

## Actors

Learners, teachers, instructors, facilitators and program operators.

## Capabilities

Curriculum pinning, class staffing, live occurrences, private learner notes, self-paced study, completion and learning progress. A learner's school community page lists assigned field trips, course-change requests, calendar, conferences, announcements and support.

## Business rules

Self-paced Classes do not create live session occurrences. Published content is pinned. Telemetry is not independently verified contact time; durable completion follows the canonical activity command.

A Class staffing assignment requires a program staff placement covering its validity interval. When a person record hands off to staffing, read the exact person in the resolved organization before preselecting a name. An unavailable or refused read must leave the staff field empty, not retain the unchecked identifier. The draft belongs to that workspace, Class and person selection. An accepted command may link to the assigned person's Teaching record when that record is available to the viewer; the API owns placement eligibility and persisted assignment history. The person profile's current class workload counts distinct planned or active Classes with a current assignment, using the half-open validity interval from the teaching-load read. Historical and upcoming assignments remain individually visible by role; neither increases the current workload.

A teacher who may grade a learner can return submitted work with what to change, or accept work that was never sent, until a time they set. Each reopening accepts one submission. A learner sees what they sent, what the teacher asked and how long they have. A guardian who may see grades sees what a child was assigned and whether it was submitted, never what the child wrote.

An assessment result goes from its scorer to a teacher of the class, who accepts it, returns it with a reason or rejects it. An accepted result is added to the gradebook, then released to the learner; each step can be done on a later visit and by another teacher of the class, and a result is added once. A returned result goes back to its scorer, who corrects the scores and makes it final again. The learner keeps seeing the released grade until the corrected one is released. The points and the reason are shown only to someone who scores that assessment or may read that learner's grades.

Class completion is recorded by a current teacher of the class, or by a registrar or administrator, against the class's completion policy. A policy that requires course completion needs every activity of the adopted course. Only a registrar or administrator chooses the policy or undoes a completion; undoing needs a reason, keeps the original record and waits until any certificate that relies on it is revoked.

Learners of a class can study, hand in work and take quizzes that are still open for fourteen days after its last day, unless staff close it sooner (migration `0313-first-program`). Class messages and discussions stay open those days too, but only when no learner in the class is under 18. The class page says until when. Nobody joins a class that ended.

The page opens with one task when something is overdue or due today, unless the class to go on with already opens it. The Work queue says how many tasks are overdue, due today, upcoming and waiting before it lists them.

My Learning shows a person their own learning at every school: where to go on, open and overdue work, next sessions, program progress, and what they finished and earned. The class to go on with is the one they opened last, and its button opens the lesson, assignment or quiz they left there. A quiz they started opens with its saved answers; one they did not start waits for them to start it. When something is overdue, was sent back or is due today, the page says so first and links to it. Totals count everything; a shorter list says it is shorter. What they opened is kept for them alone and is never evidence of study. Program progress comes only from the program's requirements, and learning time only from what a school confirmed. A school does not see another school's records through it, and a learner who leaves keeps their history.

A class's own teachers see every learner of the class with those who may need them first: a day they chose to look again, late work, two or more missed sessions, or two weeks without activity. Attendance, finished lessons and the grade count only where the teacher may already open them; what is not shared is said, never guessed. From there a teacher sends a private message, writes down what was agreed and when to look again, and gives more time. Teachers of the class read these notes; the learner does not.

What a teacher does differently for a learner is chosen from a fixed list, with extra days. There is no place for a reason, and it holds for that class only.

A lesson plan belongs to the teacher who wrote it. It can be shared with the teachers of the organization, who read, use and copy it; only its author changes or removes it, and sessions that use a removed plan keep it. A session has at most one plan and one note on how it went. The lesson guides of the class's course open for every teacher of the class.

A teacher can ask AI for a draft of any part of a lesson plan while writing it. The draft stands beside their own text and goes into the plan only when they put it there and save. What is written for learners who need more help or are ready for more is never sent, and a text that names a learner is refused.

## Lifecycle

Assign staff, schedule/open and finish live instruction or start/record/end self-paced study; record durable completion against pinned activity.

## Authorization

Class enrollment and authorized instructional staff determine access; private notes remain learner-only.

## Dependencies

Programs, scheduling, Classroom Connect, assessment and attendance.

## Implementation

- [instruction module](../../apps/api/src/modules/instruction)
- [learning module](../../apps/api/src/modules/learning)
- [WS-03 detailed consumer contract](../api/workstreams/ws-03/consumer-contract.md)
- [WS-04 detailed consumer contract](../api/workstreams/ws-04/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [learning-journeys integration scenarios](../../apps/api/tests/integration/learning-journeys.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Validate complete role-specific browser mutations rather than treating route coverage as full learning acceptance. Review [active development state](../development/STATE.json) before assigning work.

## Documents

The Documents page is one list with its groups beside it. Opening a file's name shows where it comes from, its versions and what can be done with it; the record it belongs to is a link.

A document is found in two places: in Documents, and on the record it belongs to. A person's record and a class's staff page each have a Documents section with the files the reader may already open, and an empty section reads the same whether there are none or the reader may open none. Everyone who writes a class's assignments opens each other's files on them, drafts included, and the released files of its curriculum. A document staff uploaded opens for the person who uploaded it, who may add a newer version, and for whoever may open the launch it is a source of. Someone who only sees it in a list of choices cannot open it. Files keep the name they were sent with from migration 0301 on. An unchecked or rejected file is never offered. From migration 0315 on, a person's record and a class also list the certificates and badges issued there, for the staff who issue or withdraw them and hold a grant for that learner; they open the same file the learner has, without the learner's signed badge. A withdrawn one is not listed. Organization documents also name the files of the newest import of each course plan, for those who write the catalog. No rule deletes a stored document after a time; only uploads that were never finished are cleaned up.

Someone who uploaded a Word or plain text document for the organization can ask AI for a summary, its key points, what it asks someone to do, or plainer words. The result is a draft to read against the document and is not kept with it. A document that is evidence about a person, one that names a learner, an applicant or their family, and a PDF are not read.
