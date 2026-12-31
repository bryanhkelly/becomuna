# Curriculum Studio: external curriculum planning and ingestion

Status: owner-directed product requirements, December 15, 2026. This describes the target, not production acceptance. Existing native course authoring remains supported.

## Purpose

External planning is a first-class workflow. Publishers may design curricula in their own tools and upload the plan independently of instructional content. Native planning is optional; no AI provider or external authoring tool is required. Becomuna validates, reconciles, manages, licenses and delivers the imported curriculum through its native records.

A curriculum package may be plan-only, partially populated or complete. All planned courses, units, lessons, session plans and asset requirements must be visible to authorized authors in a private workspace. Planned items are not available learner content and must not count as completed production or approved publication.

## Actors

Curriculum publishers, authors, independent reviewers, site operators, instructors and enrolled learners. External tooling is optional and cannot confer native authority.

## Capabilities

Plan import, preview, private scaffolding, incremental fulfillment, revision, export, delivery readiness, independent approval and native adoption.

## Lifecycle

- Use versioned portable JSON; human-authored YAML/Markdown may compile to it outside the platform. Separate curriculum plan, content batches and source evidence. Stable publisher-scoped keys identify records; native UUIDs are resolved server-side, never trusted from unvalidated input.
- Validate without mutation; preview additions, changes, conflicts, missing files, dependencies and rights. Scaffold draft native records and persist import mapping. Fulfill existing requirements incrementally with verified content. Revise by expected revision with history and conflict reporting; export a portable plan and manifest later.
- Import retries and same-key/same-digest replays do not duplicate records. Conflicting revisions fail closed. Preserve native author edits, teacher supplements, prior releases, class adoptions and learner records. Explicit review is required for reconciliation.
- Require rights for every source and asset, exact approved asset revisions, independent editorial review and separate publication. External processing requires separately authorized rights. No invented file URLs, direct browser/database writes, automatic publication or implied professional credential.

## Business rules

A portfolio can compose multiple courses from shared knowledge and approved instructional material. Reconcile the existing course-version/unit/lesson/activity model and blueprint/track relationships before introducing any new persistent identity. Shared content may be referenced by different native course versions; released versions are immutable. Changes propagate through explicit new revisions, not silent updates.

Use the five existing Class delivery modes: onsite, online_live, self_paced, blended, facilitated. Seminars, workshops and practicums are instructional patterns, not new delivery enums. A delivery plan specifies preparation, live instruction, activities, assessments and follow-up; self-paced has no live occurrences. Required assets vary by delivery plan. Optional missing media does not block a ready delivery; required missing or unapproved content does. Microlearning discovery is a separately reconciled capability.

## Studio experiences

Provide import preview and results; portfolio and course composition; module/lesson editor; asset inventory with planned specifications and fulfillment status; source/rights/approval evidence; conflict resolution; delivery-specific readiness; and explicit release/adoption. Distinguish source availability, draft, accepted candidate, approved and published. Use Brentwood only and canonical SDK reads/mutations. Learners must never see missing media as playable or be enrolled in unavailable delivery.

## Dependencies

Programs owns native authoring/import, content intelligence owns extraction and knowledge packages, Knowledge-to-Product owns production/evaluation, AI execution owns routing and accounting, Files owns bytes, commerce owns rights/distribution, and learning/instruction owns delivery. Reuse curriculum_imports, curriculum_external_refs, content_manifests, assets, rights grants and production requirements/candidates; coordinate schema changes before allocation. Complete the existing native lesson import bridge jointly rather than duplicate it.

## Authorization

Use the existing scoped identity, content rights and release authorities. Import is not approval; review is not publication. Preview is private and cannot resolve unauthorized native assets.

## Implementation

Migration `0180-curriculum-plan-import` and four Programs operations implement an import, in an organization-wide workspace with organization catalog authority:

- `importCurriculumPlan` reads an activated `curriculum-plan/v1` upload whose instruction rights are granted, validates all of it, and creates its courses, units, lessons and activities as drafts in one transaction. The same file replays; a different plan with the same package key conflicts. A lesson's optional `teacherGuide` and an activity's optional `instructions` are written into the drafts in the same transaction; a replay leaves later edits alone. A plan is refused when content it requires could never load.
- `loadCurriculumPlanContent` links a batch of up to 20 planned files (200 MiB in all) to every activity the plan places them in, all or nothing, after checking stored bytes and rights. A file loads when its kind and stored type can be delivered and every planned activity can hold that kind.
- `getCurriculumPlanImport` and `listCurriculumPlanImports` read back courses, delivery requirements and the state of each planned item: planned, loaded, rights not current, or missing from a lesson. Loaded is not editorial approval.

An imported course is reviewed and published with its import, for the exact content shown. The course's own page does the same from Record a review and Publish.

Migration `0182-curriculum-plan-release` adds readiness, review and publication:

- A course is **ready** when every delivery plan's required content is loaded, placed in its lessons and rights-current, and the rights to the plan are current. Missing optional content does not block it. The read lists what blocks each course.
- `discardCurriculumPlanImport` (migration `0281-curriculum-import-discard`) corrects a mistake: while every course of an import is a draft, it deletes those drafts and frees the package key, so a corrected plan can be imported. The import record, uploaded files and rights stay. It is refused once a course is published or while anything else uses a draft.
- `reviewCurriculumPlanCourse` approves or rejects a draft course. The review names a digest of the course's structure and files, so loading more content makes it out of date. Only a ready course can be approved. Anyone with organization catalog authority may review, including the person who imported the plan (product owner, December 23).
- `createCurriculumPlanFileDownload` opens a loaded file for any of those reviewers, not only its uploader.
- `publishCurriculum` publishes an imported course only when it is ready and its latest review approves its current content; a database trigger enforces this. An ordinary review does not count. A published course does not change: content loaded later reaches only the plan's remaining drafts.

Migration `0284-curriculum-plan-revisions` changes published courses:

- The plan's next revision, under the same package key, becomes a new draft version of the same courses once at least one course of the revision before is published. Until then, discard and correct instead. Revisions cannot be skipped.
- Files that did not change are carried over with their rights. Files named in `replacedAssetKeys` are loaded again.
- A published version never changes, and publishing a newer one moves no class. A class can adopt a newer version of the course it uses only while nothing is recorded in it: no attempts, activity, completions, lesson notes, gradebook items, supplements or session activities.
- Discarding a revision leaves earlier versions alone. A draft of an older revision cannot be published once a later one is imported. The course takes the title of its newest published version.

`checkCurriculumPlan` lists everything an import would refuse, all at once, before any file is uploaded, and says whether the plan is new, a revision or already imported.

Migration `0283-lesson-links-and-plans` lets an activity hold an `https` link beside its instructions. Learners see both. Staff who can read a course's lessons also see their objectives and the plan's sessions; learners do not.

Migration `0285-curriculum-planned-work` lets a plan hold assignments with rubrics, assessments with questions and answer keys, and recommended grading rules:

- An import puts its assessments as drafts, and publishing the course publishes them, in one item bank per package, owned by the organization. Unchanged questions and assessments are reused by the next revision; a changed one is a new version.
- `getCoursePlannedWork` shows authors all of it with the answers. `getClassPlannedWork` shows a class's teachers and graders, and the staff who set its grading rules, the same work without questions or answers, and what the class already has.
- `addClassPlannedAssignments` creates drafts in the class. Publishing one with its planned points puts the planned rubric on it, once. The planned grading category follows for assignments and for assessments when the class's grading rules have it.
- Planned grading rules only fill in the grading form. A person saves them.

Migration `0310-course-staff-files` (not applied to primary) lets a lesson hold what its staff need:

- `facilitatorGuide` is a second guide, for whoever runs the room when the teacher is online or away. `staffAssetKeys` names planned files for staff. No activity holds them, a delivery plan can require them, and they load with the other files.
- One file is for staff or for learners. The plan check refuses a key used both ways, and the database refuses a staff file as an activity, assignment, supplement, document, material, website, brand, presentation or knowledge file, and the reverse.
- The review digest and the published manifest cover them, so a license to the course does too. A course without them keeps the digest and approval it had.
- `listCourseLessonContent` shows authors and current staff of a class that uses the course both guides and the staff files. `createCourseStaffFileDownload` opens one, under the conditions a learner's file has. Everyone else gets not found.

Migration `0311-course-details` (not applied to primary) lets a course say more about itself:

- A course has a language, English unless the plan says otherwise, and optional `details`: description, audience, what to know first, estimated minutes, recommended credit and whether AI helped write it. A class takes the language of its course.
- A lesson with `required: false` may be left out. A delivery plan can estimate its minutes, and a blended session can say whether it is online or in the room.
- A question can hold an `explanation` and name the `objectives` it checks. `listMyAssessmentResults` gives a learner the explanation with a released result, never the answer key.

Migration `0313-documents-and-course-versions` (not applied to primary) gives a published course written by hand its next version:

- On the course, Start a new version opens its units, lessons and activities as they are. The author renames, removes and adds. Every lesson and activity that stays keeps its guides, instructions, links, files, objectives, planned work and session plans.
- The result is a draft that is written, reviewed and published like any other. The version before it does not change, and no class moves.
- An imported course is refused: its next version comes from the next revision of its plan.

Curriculum Studio's Import curriculum plan step takes one zip file with the plan, `content-map.json` and the files, or a plan on its own. It checks the package, shows every problem, asks once for the rights, then imports the plan and loads the files in batches. A file can still be loaded by hand later.

## Acceptance

Follow the [ingestion execution brief](../development/intake/curriculum-ingestion/README.md) and existing scenario register. Require actual persisted readback, tenant isolation, replay, immutable release and native learner outcomes before acceptance.

## Limitations

- A proposed design for curriculum builders, staff-only files, commissioning and class set-up waits for approval: [from curriculum to classroom](../development/intake/curriculum-to-classroom/DESIGN.md).
- A course imported before that check, whose plan requires content that cannot be loaded, stays unpublishable until it is discarded and corrected.
- Until migration `0282-class-curriculum-order` is applied, a class lists its activities by id. The learner page restores lesson and activity order, but not unit order.
- Readiness covers a whole course. A course with several delivery plans is not published for one of them alone.
- Export is not implemented.
- A new version starts from the course's newest version once it is published, and one draft at a time. A course without a code cannot have one.
- A course written by hand still cannot have staff files, or a description, audience and expected minutes, without a package.
- Program requirements that name a course version keep that version when a newer one is published.
- A class that has started cannot move to a newer version.
- A package zip is at most 4 GB and 2,000 files.
- Readings, guides, transcripts and assessments load as PDF, text or HTML. Videos load as MP4 or WebM, audio as MP3, MP4 or WebM, images as PNG, JPEG or WebP, presentations as PDF or PowerPoint, and captions as WebVTT or plain text. A reading activity can hold a reading, guide, transcript, captions or assessment. A video activity can hold a video or audio file. Exercise, discussion, project, practice and other activities can hold a presentation, image, guide, assessment, activity, other file or reading.
- Goals, sessions, planned work and grading rules are records of the course version (migration `0309-course-records`, not applied to primary), written by an import. There is no form for them yet, so a course written by hand still cannot have them.
- No primary migration or publishing is authorized by this document.

See [learning and instruction](LEARNING-AND-INSTRUCTION.md), [knowledge production persistence](../engineering/KNOWLEDGE-PRODUCTION-PERSISTENCE.md), and [application implementation](../application/APP-02-IMPLEMENTATION.md).
