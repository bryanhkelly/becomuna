# WS-PROGRAM-CONFIGURATION: Program configuration, blueprints and publication

Status, dependencies and coordination live in [STATE.json](../STATE.json). Follow [AGENTS.md](../../../AGENTS.md), the [intake package](../intake/program-configuration/README.md) and its [specification](../intake/program-configuration/SPEC.md), the [programs and enrollment product authority](../../product/PROGRAMS-AND-ENROLLMENT.md) and the [capability restoration standard](../../engineering/CAPABILITY-RESTORATION-STANDARD.md).

## Outcome

Every program is configured from one typed, versioned set of settings, started from a blueprint and finished in Program Studio. Settings, never preset names, decide who may enroll, what learners earn and, in later phases, the program's requirements, notices and public page.

## Current state at main `9ae401cc`

- `programs` and `program_versions` exist; a program is created only by `publish_offering`, already published, with `configuration` holding a single `creditEligible` flag.
- Classes may carry an `age_classification` (0119), enforced on every enrollment path by a trigger on `class_enrollments`.
- Class enrollments carry `credit_mode` (credit, noncredit, audit) with no program-level limit.
- `deployment_blueprints` versions site setup; there are no program blueprints.
- Brentwood's reference app has a three-step create-program flow with five profiles that disagree with CAN OS's nine program types.

## Phase 1 (dispatched 2026-12-20)

Audience, credentials and blueprints, with Program Studio steps 1 to 3.

1. **Database (0160-program-configuration).** Program blueprints and versions with the starting catalog; a typed settings record per program version with audience, bands, derived age range and the credit and certificate answers; credential rows with each type's required details; band and credential catalogs as platform constants. Enrollment in a class of a configured program needs a recorded birth date and an age inside the selected bands, and credit or audit enrollment needs a credit program, on every path. A class's age designation may narrow its program's audience, never widen it.
2. **API and SDK.** Configuration options, the blueprint catalog, create a program from a blueprint or blank, change its audience and outcomes while it is a draft, and read its configuration with step progress. Locked blueprint fields refuse changes. Commands replay by idempotency key and are audited.
3. **Brentwood.** A Program Studio page export with steps 1 to 3 (start from, who it's for, what learners earn) and the later steps shown as upcoming, with stories and tests, promoted to Becomuna.
4. **Web.** `/programs/new` and `/programs/:programId/studio` render the Brentwood page with real data and commands; the programs page's Create program opens it.

### Progress (2026-12-20)

All four slices are implemented: 0160 with its scenario, the six routes with an integration test, the Brentwood `ProgramStudioPage` (Brentwood main `32aa87c1`, promoted) and the two web routes. See the [development log](../log/2026-12/2026-12-20-program-configuration-phase-1.md). 0160 was applied to primary on 2026-12-21 at 03:35 UTC on the owner's authorization ([log](../log/2026-12/2026-12-21-primary-0160.md)).

### Cleanup (2026-12-21)

On the product owner's answers of December 21, `0162-program-configuration-cleanup` adds approvable age exceptions (one learner, one class), grade on record with an age fallback, the minors age cap, and credential issuers limited to the organization and its relationships, with the API, the age exceptions panel on the enrollments page and the issuer choice in Program Studio (Brentwood main `d0deafa6`). See the [cleanup log](../log/2026-12/2026-12-21-program-configuration-cleanup.md). 0162 is not applied to primary.

Existing programs made by `publish_offering` have no settings and keep today's rules until Phase 4 migrates them.

## Remaining Program Studio steps (assigned 2026-12-21)

The product owner assigned the rest of Program Studio: "finish the entire experience". The studio keeps its existing step list and is built in studio order, one step per slice (Brentwood, database, API and SDK, web), each saving through its own command and advancing to the next step:

| Step         | What is set                                                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| 4. Rules     | Attendance, completion, eligibility beyond age, staffing ratio and curriculum approval                                       |
| 5. Calendar  | Start, end or ongoing, terms, closures, key dates, meeting pattern, delivery and site                                        |
| 6. Admission | Admission method, commitment, capacity, waitlist, family enrollment and registration windows                                 |
| 7. Pricing   | Price model, refund policy and funding sources                                                                               |
| 8. Website   | Written content with a live preview; facts come from settings                                                                |
| 9. Review    | Every answer, with the derived requirements, notices and acknowledgements and their reasons; claims verification; exceptions |
| 10. Publish  | Publish, open registration and go live as separate actions                                                                   |

Jurisdiction is optional: rules that need one apply only when the program has one. Requirements, notices and opening registration come at the end as part of the confirmation. Institutional roles sit with the issuer on step 3; paused and closed states, birthday transitions and the CAN OS migration are not studio steps and follow later.

### Step 4: Rules

On main with `0165-program-rules`. See the [step 4 log](../log/2026-12/2026-12-21-program-studio-rules.md).

### Steps 5-7: Calendar, Admission and Pricing

`0166-program-calendar` and `0167-program-admission-pricing` are allocated. A program follows its own calendar or one of its organization's academic years. See the [steps 5-7 log](../log/2026-12/2026-12-21-program-studio-calendar-admission-pricing.md).

### Steps 8-10: Website, Review and Publish

`0172-program-publication` is allocated. The page's facts come from the earlier answers; the review derives what the organization must do, what families must provide and what they acknowledge, each with its reason, and records who confirmed which revision; publishing, opening registration and putting the page live are separate commands. Requirement exceptions and claim verification have no commands yet. See the [steps 8-10 log](../log/2026-12/2026-12-21-program-studio-website-review-publish.md).

## Acceptance

Phase 1 is accepted when a program without ages cannot be saved, credit without an issuer is refused and an under-18 enrollment without a birth date is refused on every path, each shown by executed scenarios on a disposable database, with both canonical CI jobs green on the integrated revision.

## Later phases

Phases 2 to 4 of the specification (rules and obligations, website content and publication, remaining settings and lifecycle) are not dispatched.
