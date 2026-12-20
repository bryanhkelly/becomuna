# Program configuration, blueprints and publication

Proposed intake, drafted 2026-12-20 from the owner's review. Not dispatched; no owner assigned.

## Purpose and scope

Every Becomuna program is configured from one typed, versioned set of settings. An admin starts from a blueprint and finishes in a guided flow modeled on Launch Studio. The settings generate the program's requirements, notices, acknowledgements and the facts on its public web page.

**In scope:** program settings, the blueprint catalog, rules, requirements, notices and acknowledgements, website content and publication, the setup flow, versioning, data mapping and migration.

**Out of scope:** curriculum authoring, class scheduling internals, payment processing and the visual design itself. Brentwood designs the screens before Becomuna adopts them.

**Authorities** follow the capability restoration standard: CAN OS is the functional reference, Becomuna the architecture authority, Brentwood the visual authority.

## Current state

The three codebases model programs three different ways, and none is complete. Reviewed revisions: CAN OS `e8a513c`, Brentwood `402b69d`, Becomuna `49e09fa`.

| Concern             | CAN OS                                                                                                                                         | Brentwood reference                                                                                        | Becomuna                                                                         |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Program kind        | `program_type` enum with 9 values mixing hosting model and season (`src/domain/program-offerings.ts`)                                          | `programProfiles`, 5 presets with a default admission (`apps/reference/program-plan-state.ts`)             | None; `programs` is a title plus unvalidated `configuration` JSON                |
| Audience and age    | Required `gradeRange` only; no adults                                                                                                          | Free-text audience                                                                                         | Optional class `age_classification`: adult\_only, minor\_only, all\_ages         |
| Credential          | `credit_bearing` or `non_credit`; school-year must be credit; enrichment cannot be credit                                                      | Implied by preset                                                                                          | Enrollment `credit_mode`: credit, noncredit, audit                               |
| Delivery            | JSON booleans plus onsite days per week                                                                                                        | In person, Online, Hybrid                                                                                  | onsite, online\_live, self\_paced, blended, facilitated                          |
| Schedule            | Dates; school years and instructional days                                                                                                     | One dated session per class                                                                                | Deployment, cohort and class dates; free-text term names                         |
| Institutional roles | Host, academic provider, credit issuer, accreditation authority                                                                                | Organization only                                                                                          | Operation kind; no program-level roles                                           |
| Requirements        | Launch journey, with requirements rewritten in code by type                                                                                    | None                                                                                                       | `requirements`, `requirement_versions`, adoption stages, evaluations, exceptions |
| Public content      | `program_publications` (title, summary, copied grade range and delivery); academic programs only; jurisdiction review gate; marketing packages | Offering card: title, org, site, delivery, capacity, admission, description, lessons, schedule, instructor | schema.org `Course` from public offering facts                                   |
| Setup flow          | Launch Hub journey                                                                                                                             | 3 steps: Details, Experience, Review                                                                       | Launch Studio pattern for sites; none for programs                               |

**Problems to fix:**

- Three preset lists that do not agree.
- Code branches on labels: `isExtendedLearningType()` decides credit, registration and activation rules.
- Brentwood lists guardian consent as an admission approach; it is a requirement that follows from age.
- Age is optional in Becomuna, grade-only in CAN OS and free text in Brentwood.
- CAN OS cannot publish camps or after-school programs, and copies facts into publication records where they can drift.

## Design principles

1. **Settings, not types.** A program is described by independent settings. No code, rule or query may branch on a blueprint or preset name.
2. **Blueprints only fill defaults.** A blueprint pre-fills settings and is kept as a record of origin. Values are copied into the program version.
3. **Rules are data.** Requirements, notices and acknowledgements come from versioned rules that read settings and jurisdiction. Rules are never hard-coded in services.
4. **Facts come from settings; written content is authored.** Ages, dates, prices, credentials and location on the website are built from settings, never typed into content.
5. **Narrow, never widen.** Program sets the allowed range. Offering, deployment and class may narrow it but never widen it.
6. **One set of facts, two ways in.** The setup flow and program settings save to the same records through the same commands, as in Launch Studio.
7. **Every derived obligation explains itself.** Each requirement or notice records the rule and setting that produced it.
8. **Publish, open registration and go live are separate decisions.** All three codebases already keep them apart.
9. **Evidence over appearance.** Readiness is computed from recorded evidence, not ticked boxes.

## Configuration settings

Eleven groups of settings describe any program. Audience and credentials are required on every program and are enforced by the database; the rest are validated by a versioned schema.

### 1. Audience (required)

Admins choose who the program serves, then the bands within that audience. Bands are fixed, platform-defined age or grade ranges, so the database still enforces exact ages.

| Field                      | Values                                                                      | Notes                                                                                                                |
| -------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Audience                   | Minors, Adults, Both                                                        | Required. "Both" applies minor safeguards to every minor enrolled                                                    |
| Minor bands (multi-select) | By grade: Pre-K, K-2, 3-5, 6-8, 9-12. By age: 0-4, 5-7, 8-10, 11-13, 14-17  | Required when audience includes minors; the program picks grade or age basis                                         |
| Adult bands (multi-select) | Early adult (18-24), Adult (25-54), Older adult (55-64), Senior adult (65+) | Required when audience includes adults; older adult covers pre-retirement planning before Medicare eligibility at 65 |
| Custom range               | Minimum and maximum age                                                     | For programs no band fits                                                                                            |
| Measured on                | Program start, fixed cutoff date, enrollment date                           | Default: program start                                                                                               |
| Family participation       | None, guardian may attend, guardian must attend                             | Intergenerational programs                                                                                           |
| Other eligibility rules    | Residency, membership, prerequisite, placement, school status, income       | Each rule is a typed record                                                                                          |
| Age exceptions             | Allowed or not; who approves                                                | Example: 16-17 in an adult equivalency class with guardian consent                                                   |

Enrollment is checked against the union of the selected bands, and non-adjacent bands (K-2 and 6-8) are allowed. Grade bands need the learner's grade on record; age bands need a birth date. Public labels such as "Grades 6-8" or "Senior adults" come from the bands.

### 2. Outcomes: credit and certificates (required)

Two yes-or-no questions answer what families and learners ask first; type details say exactly what is awarded. Both may be yes. Both no means enrichment.

| Question                                              | Type detail (multi-select)                                                                                                                                     | Details each type requires                                                                                                                                                                      |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Awards credit? (`isCredit`)                           | Credit type: high school, college, dual credit, continuing education units                                                                                     | Issuer; unit type and amount; approved curriculum for high school and dual credit; contact hours for CEUs (10 hours = 1 CEU)                                                                    |
| Awards a certificate or credential? (`isCertificate`) | Credential type: completion or participation certificate, industry certification preparation, badge or micro-credential, diploma, equivalency exam preparation | Completion rule; external certifying body; issuer and criteria (Open Badges 3.0); school of record and graduation requirement set, and `isCredit` yes, for a diploma; exam name for equivalency |

Each yes needs at least one type, and a type exists only under its flag. The flags are stored as derived columns from the type rows, so the two cannot disagree. Audit remains an enrollment-time choice when `isCredit` is yes.

### 3. Program calendar

The calendar is the dated frame the program runs inside: when it starts and ends and which days are open. Every program has a start date and either an end date or is marked ongoing.

| Field                     | Values                                                   | Notes                                                                          |
| ------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Start date                | Date                                                     | Required                                                                       |
| End                       | End date, or Ongoing                                     | One is required                                                                |
| Review date               | Date                                                     | Required when ongoing; annual by default; re-checks rules, notices and content |
| Calendar source           | Own calendar, or adopt one (site, school year, district) | After-school programs often follow the district calendar                       |
| Terms and sessions        | Named periods: academic year, semester, summer weeks     | Optional for short programs                                                    |
| Closures and special days | Holiday, closure, special, makeup                        | CAN OS day types; inherited from an adopted calendar, with program additions   |
| Registration windows      | Opens, closes, late registration                         | Per term or session                                                            |
| Key dates                 | Orientation, drop deadline, completion                   | Shown on the website and in families' calendars                                |

Season labels such as summer or winter come from calendar dates, never from a type.

### 4. Meeting schedule

The schedule is the repeating pattern of when learners meet, placed on the calendar's open days.

| Field          | Values                                                                       | Notes                                               |
| -------------- | ---------------------------------------------------------------------------- | --------------------------------------------------- |
| Pattern        | Recurring weekly, daily, intensive block, one-time, self-paced (no meetings) | Required                                            |
| Days and times | Days of week, start and end time, time zone                                  | Program default; classes may override               |
| Time of day    | School day, after school, evening, weekend                                   | Derived from times; used by filters and rules       |
| Session length | Minutes                                                                      | Session count is computed from calendar and pattern |

Sessions are generated from the schedule on the calendar's open days, skipping closures. A calendar change regenerates future sessions only.

### 5. Delivery

Becomuna's values (onsite, online\_live, self\_paced, blended, facilitated), plus onsite days per week for hybrid programs and whether onsite time is supervised.

### 6. Enrollment model

- Admission: direct registration, application review, invitation or sponsored cohort.
- Commitment: full session or drop-in.
- Capacity, waitlist and sibling or family enrollment.
- Guardian consent is not an admission choice; it comes from the audience rules.

### 7. Pricing and funding

Free, tuition, per session, subscription or sponsored; refund policy; eligible funding sources such as ESAs, 21st CCLC grants and workforce funds.

### 8. Institutional roles

Host organization, academic provider, credit issuer, school of record and accreditation authority, carried over from CAN OS. The hosting model and faith orientation stay on the Site; rules can read them.

### 9. Curriculum and staffing

Curriculum slots with pinned versions, and the curriculum approval each credential needs. Required staff roles and the ratio policy that applies.

### 10. Completion

Seat time or attendance threshold, assessment requirement, and attendance style (daily sign-in and sign-out or per session).

### 11. Lifecycle

Target opening date and program state (see Lifecycle, versioning and change).

## Blueprints and catalog

A blueprint is a versioned preset that fills in program settings and brings its own requirements, notices and suggested structure. One catalog replaces CAN OS's 9 types and Brentwood's 5 profiles.

**Each field in a blueprint is one of three kinds:**

- **Defaulted:** pre-filled; the admin may change it.
- **Locked:** set by the network; a site cannot change it.
- **Open:** the admin must fill it in.

**Contents:** setting values with their field kind, adopted requirement and notice versions, suggested sessions and curriculum slots, and starter website content.

**Ownership:** the network publishes blueprints. An organization may publish a narrower copy. Publishing uses the same draft, published, retired versioning as `deployment_blueprints`.

**Provenance:** the program version records the blueprint version it started from. A new blueprint version never changes a live program; the admin may choose to adopt it, which creates a new program version.

### Starting catalog

| Blueprint                         | Source                           | Audience and bands                      | Credit          | Certificate                        | End                      | Admission   |
| --------------------------------- | -------------------------------- | --------------------------------------- | --------------- | ---------------------------------- | ------------------------ | ----------- |
| Community workshop                | Brentwood                        | Adults: all bands                       | No              | No                                 | Fixed                    | Direct      |
| Structured learning series        | Brentwood                        | Adults: all bands                       | No              | Completion certificate             | Fixed                    | Direct      |
| Certificate program               | Brentwood                        | Adults: early adult, adult              | CEUs (optional) | Certificate                        | Fixed or ongoing         | Application |
| Youth enrichment                  | Brentwood                        | Minors: choose bands                    | No              | No                                 | Fixed                    | Direct      |
| Academic program                  | Brentwood                        | Minors: choose grade bands              | High school     | No                                 | Fixed                    | Application |
| Summer camp                       | CAN OS `summer_enrichment`       | Minors: choose bands                    | No              | No                                 | Fixed                    | Direct      |
| Summer academic session           | CAN OS `summer_program`          | Minors: grades 6-8, 9-12                | High school     | No                                 | Fixed                    | Application |
| After-school enrichment           | CAN OS `after_school_enrichment` | Minors: choose bands                    | No              | No                                 | Fixed, district calendar | Direct      |
| Full school                       | CAN OS `full_school`             | Minors: choose grade bands              | High school     | Diploma                            | Fixed                    | Application |
| Microschool                       | CAN OS `microschool`             | Minors: choose grade bands              | High school     | No                                 | Fixed                    | Application |
| Homeschool community              | CAN OS `homeschool_cohort`       | Minors: choose bands                    | Optional        | No                                 | Fixed or ongoing         | Invitation  |
| High school extension             | CAN OS `high_school_extension`   | Minors: grades 9-12                     | High school     | No                                 | Fixed                    | Application |
| Hybrid program                    | CAN OS `hybrid_program`          | Choose audience                         | Optional        | No                                 | Fixed                    | Application |
| Older and senior adult enrichment | New                              | Adults: older adult, senior adult       | No              | No                                 | Ongoing                  | Direct      |
| Retirement readiness              | New                              | Adults: older adult                     | No              | Completion certificate             | Fixed                    | Direct      |
| Adult continuing education        | New                              | Adults: all bands                       | CEUs            | Completion certificate             | Fixed                    | Direct      |
| Workforce certificate             | New                              | Both: 14-17 with exception rule, adults | No              | Industry certification preparation | Fixed                    | Application |
| Dual credit                       | New                              | Minors: grades 9-12                     | Dual credit     | No                                 | Fixed                    | Application |

"Choose bands" means the blueprint sets the audience and the admin must pick at least one band. CAN OS's church-hosted academy is a hosting model on the Site, not a blueprint; any blueprint can run on a church-hosted site.

## Rules, requirements, notices and acknowledgements

A versioned rules table turns settings into four kinds of obligation, each with its own audience and effect. Admins can add obligations but cannot remove derived or locked ones; they request an audited exception instead.

```mermaid
flowchart LR
  B[Blueprint defaults] --> R
  S[Program settings] --> R
  T[Site attributes] --> R
  J[Jurisdiction profile] --> R
  N[Network policy] --> R
  R[Versioned rules<br/>condition to effect, each with a reason]
  R --> O[Operator requirements<br/>block publish and go-live]
  R --> P[Participant requirements<br/>block enrollment stages]
  R --> A[Notices and acknowledgements<br/>signed at registration]
  R --> W[Public page facts<br/>built from settings]
```

No service decides obligations on its own; changing a setting re-runs the rules and shows the difference before saving.

### Kinds

| Kind                    | Who acts             | Effect                                                                                                  | Examples                                                                                                |
| ----------------------- | -------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Operator requirement    | Admin or staff       | Blocks publishing, opening registration or going live                                                   | Staff background checks, licensing or exemption on file, credit issuer agreement, insurance, ratio plan |
| Participant requirement | Learner or guardian  | Blocks an enrollment stage: before\_application, submission, decision, start, participation, completion | Birth date, guardian consent, health form, prerequisite or placement result                             |
| Notice                  | Shown to a reader    | None; the system records which version was shown, where                                                 | No credit awarded; license-exempt program; faith-based content                                          |
| Acknowledgement         | Admin or participant | Records agreement to a versioned text with its digest                                                   | Refund policy, media release, operator responsibility for supervising minors                            |

### Rule shape

Each rule version holds:

- **Condition** over settings, Site attributes and jurisdiction, written in a small declarative expression language.
- **Effect:** adopt requirement or notice version X, at stage Y, for audience Z (operator, participant, public page).
- **Owner:** network, jurisdiction profile or organization.
- **Reason text** shown to admins, such as "Because learners under 18 may enroll."

### Example rules

| Condition                                                       | Adds                                                                        |
| --------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Audience includes minors                                        | Guardian consent (submission); pickup policy and staff screening (operator) |
| A selected band includes ages under 13, with online delivery    | Parental consent for data collection (COPPA)                                |
| isCredit is yes                                                 | Issuer agreement and approved curriculum (operator); transcript notice      |
| isCredit is no                                                  | "No credit awarded" notice on the public page and at registration           |
| Onsite, minors, and the jurisdiction profile requires licensing | Licensing or exemption evidence (operator); exemption notice if exempt      |
| Faith orientation is faith-based                                | Faith-based content notice; funding-eligibility check                       |
| Price is not free                                               | Refund policy acknowledgement                                               |

### Provenance and exceptions

Every adopted obligation stores where it came from: blueprint, rule (with the triggering field), jurisdiction, network policy or manual addition. Waivers use `requirement_exceptions` with approver and reason. Participant acknowledgements reuse the registration consent record (`consentVersion`, `consentText`, `consentDigest`).

### Text ownership and presentation

- Notice and acknowledgement wording is legal text, owned and versioned by the network, specific to jurisdiction and translatable. Site admins choose among approved versions; they do not edit wording.
- Remove duplicates, and show all participant acknowledgements on one review-and-sign page at registration.

## Website content and publication

The public program page combines facts read from settings with written content that has its own versions. Publishing requires every claim the settings make to be verified first.

### Facts from settings (never typed)

Ages, schedule and dates, price and funding, delivery, location, credentials and issuer, capacity, seats left and registration status. The publication is tied to a program version and reads facts from it at render time. CAN OS's practice of copying grade range and delivery into the publication record is not carried over.

### Written content

| Field                              | Limits and notes                                       |
| ---------------------------------- | ------------------------------------------------------ |
| Summary                            | Up to 300 characters; used in cards and search results |
| Description                        | Rich text                                              |
| Learning outcomes                  | List; Brentwood already collects these at creation     |
| Hero image and gallery             | Image rights and alt text recorded                     |
| A typical day or session           | Rich text                                              |
| What to bring                      | List                                                   |
| Instructor and facilitator bios    | Linked from staff profiles                             |
| Location details and accessibility | Directions, parking, access features                   |
| Frequently asked questions         | Question and answer pairs                              |
| Contact                            | Person or role and channel                             |
| Call to action                     | Label and target (register, apply, express interest)   |
| SEO                                | Title, description, URL slug                           |
| Translations                       | Per language, versioned with the content               |

### Two levels of page

The program page holds shared content. Each offering or deployment ("Summer 2027, Week 1") gets a listing that adds its dates, price and seats and may override wording.

### Notices on the public page

Rules whose audience includes the public page place their notices there: no credit awarded, license-exempt program, faith-based content, refund policy summary.

### Claims that need verification

Settings that make a claim must be verified before publishing: credit, accreditation, certificate, licensed status and named credential issuers. This generalizes CAN OS's jurisdiction review gate to every program type, and keeps its publish reason and content-reviewed attestation.

### Structured data

- Certificate and workforce programs: schema.org `EducationalOccupationalProgram`, including credential awarded, prerequisites, time to complete, application deadline and financial aid.
- Other programs: extend the existing `Course` and `CourseInstance` output with age range, delivery mode and location.
- Every value comes from settings.

### AI-drafted content

Gloo drafts written content from recorded sources, as CAN OS's marketing suggestions do. Free-form narrative is never copied automatically, and a person accepts or edits each field before saving. This is Launch Studio's AI-enhanced mode.

### Campaigns

Program content feeds Becomuna campaigns and marketing packages (email, flyer, social, handout, QR card), so every channel draws from one source.

## Progressive setup flow

Program Studio is a ten-step guided flow built on Launch Studio's pattern, extending Brentwood's three-step create-program flow. Audience comes first because it drives the most obligations.

| Step                        | What is set                                                                                             | Exit condition                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| 1. Start from               | Blueprint, or blank                                                                                     | Blueprint version chosen                              |
| 2. Who it's for             | Audience (minors, adults, both), bands, measured-on date, other eligibility rules, family participation | Audience and at least one band set                    |
| 3. What learners earn       | Credit and certificate questions, type details, issuers, units                                          | Both questions answered; each yes has a type          |
| 4. When and where           | Calendar (start, end or ongoing, source, terms, closures), meeting schedule, delivery, site             | Start date, end or ongoing, pattern and site set      |
| 5. Enrollment and pricing   | Admission, commitment, capacity, waitlist, price, refund, funding                                       | Admission and price set                               |
| 6. Who's responsible        | Host, academic provider, credit issuer, school of record, accreditation authority                       | Roles every credential needs are filled               |
| 7. Curriculum and staffing  | Curriculum slots, approvals, staff roles, ratio policy                                                  | Required approvals requested                          |
| 8. Website content          | Written content, with a live preview built from settings                                                | Summary and description written                       |
| 9. Requirements and notices | Generated list in three groups: you must do; families must provide; families will see and acknowledge   | Reviewed; exceptions requested                        |
| 10. Ready                   | Readiness checklist against the target opening date                                                     | Separate actions: publish, open registration, go live |

### Behavior

- **Collapse defaulted steps.** A step the blueprint filled shows a summary with an Edit link. Locked fields show why they are locked.
- **Consequences panel.** A side panel lists obligations as settings change, with each reason: "Because learners under 18 may enroll: 4 requirements added."
- **Forms and AI modes.** The toggle lives in the studio. AI mode proposes structured values that a person accepts or edits.
- **Progress from records.** Each step's progress comes from saved program records, not a separate draft store. A drafts table only holds unsaved progress.
- **Two ways in.** Program settings lists every studio item and saves through the same commands.
- **Order is a default, not a gate.** Steps can be visited in any order; only exit conditions block the Ready step.
- **Brentwood first.** Each step is designed and exported in Brentwood, then adopted in Becomuna.

## Lifecycle, versioning and change

Every change to audience, credentials or price creates a new program version, and existing enrollments stay tied to the version they joined under.

### Program states

Draft, launching, ready, active, paused, closed, retired. This adds CAN OS's launching, ready and paused to Becomuna's draft, active and retired. Paused stops new registration without affecting current learners.

### Change handling

- Before saving, show the effect: obligations added and removed, enrollments affected, website facts that change.
- Narrowing the age range or removing a credential after enrollment needs an explicit decision for each affected enrollment.
- Removing a credential that learners enrolled for is a commitment change; require a reason and notify affected learners.
- Rule or notice text changes create new versions. Already-recorded acknowledgements keep the version that was signed.

### Age changes during a program

- A scheduled check runs on each learner's birthday.
- **At 18:** guardian authority and record access end, pickup requirements drop, consent moves to the learner, and FERPA rights transfer for credit records.
- **At 13 (online programs):** COPPA parental-consent rules stop applying.
- Each transition is recorded as a lifecycle event with notifications to the learner and former guardian.

## Data model mapping to Becomuna

Most of the model extends existing Becomuna tables; nine tables are new. Table names below are proposals.

| Concept                      | Existing Becomuna                                                                          | Proposed change                                                                                                                                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Program settings             | `program_versions.configuration` (unvalidated JSON)                                        | Validate against a versioned JSON Schema; record schema version                                                                                                                                                            |
| Audience                     | `classes.age_classification`, enrollment age trigger                                       | New `program_version_audience` columns: audience, selected bands, derived min and max age, measured-on rule; band definitions are platform constants; class designation derived and narrowed only; trigger reads the range |
| Other eligibility            | None                                                                                       | New `program_version_eligibility_rules` rows                                                                                                                                                                               |
| Credentials                  | `class_enrollments.credit_mode`                                                            | New `program_version_credentials` rows (type, issuer, units) with derived is\_credit and is\_certificate columns; enrollment credit mode limited to allowed kinds                                                          |
| Institutional roles          | None at program level                                                                      | Columns on `program_versions`, carried from CAN OS                                                                                                                                                                         |
| Blueprints                   | `deployment_blueprints` and versions (site setup)                                          | New `program_blueprints` and versions, same pattern; `program_versions.blueprint_version_id` for provenance                                                                                                                |
| Rules                        | None                                                                                       | New `obligation_rules` and versions: condition, effect, owner, reason                                                                                                                                                      |
| Requirements                 | `requirements`, `requirement_versions`, adoption stages, evaluations, evidence, exceptions | Reuse; adoptions gain a provenance column (rule, blueprint, manual)                                                                                                                                                        |
| Notices and acknowledgements | Registration consent fields; `consent_scopes`                                              | New `notice_versions`; reuse consent records for acknowledgements; record notice display events                                                                                                                            |
| Website content              | Public offering contract; schema.org output                                                | New `program_content_versions`; publication pins program and content versions                                                                                                                                              |
| Schedule                     | Deployment, cohort, class dates; academic years and terms                                  | New program calendar records (start, end or ongoing, review date, adopted calendar, closures) and meeting schedule records; sessions generated from both; academic-year programs reference `academic_years`                |
| Program states               | draft, active, retired                                                                     | Add launching, ready, paused, closed                                                                                                                                                                                       |
| Studio drafts                | Launch Studio drafts pattern                                                               | Reuse for unsaved progress only                                                                                                                                                                                            |

All mutations go through canonical commands with audit, domain events and idempotency. Contracts and the SDK are regenerated with each route change.

## Migration from CAN OS and Brentwood

Each CAN OS program type and Brentwood profile maps to a blueprint plus settings; nothing keeps a type column.

| Source                                               | Becomuna result                                                                                                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| CAN OS `programs.type`                               | Blueprint provenance only; settings filled from the mapped blueprint                                                                       |
| CAN OS `gradeRange`                                  | Audience minors with the matching grade bands; an admin confirms before activation                                                         |
| CAN OS credit mode and `creditIssuingOrganizationId` | isCredit yes with a high school credit type and issuer, or isCredit no                                                                     |
| CAN OS `deliveryModel`                               | Delivery setting plus onsite days per week                                                                                                 |
| CAN OS host, provider, accreditation organizations   | Institutional role columns                                                                                                                 |
| CAN OS `program_publications`                        | Written content version; copied grade range and delivery dropped in favor of settings                                                      |
| CAN OS launch journey requirements                   | Requirement adoptions produced by rules; the code that renames `teacher-readiness` to `enrichment-session-readiness` is replaced by a rule |
| CAN OS `isExtendedLearningType()` callers            | Rules reading schedule pattern and credential kind                                                                                         |
| CAN OS `resolveProgramCreditMode()`                  | Validation rules: credit needs an issuer; a no-credit program has no issuer                                                                |
| Brentwood `programProfiles`                          | Blueprints in the starting catalog                                                                                                         |
| Brentwood `admission` "guardian"                     | Admission "direct" plus the guardian-consent rule from audience                                                                            |
| Brentwood free-text audience                         | Audience settings; the text becomes website copy                                                                                           |

CAN OS's rule that school-year programs must carry credit is not carried over. It blocked noncredit adult and online programs; the requirement now belongs only to blueprints that lock it.

## Phasing and acceptance

Four phases, ordered by legal and safety risk. Each phase closes only with executed scenarios on a disposable database and both canonical CI jobs green on the integrated revision.

1. **Audience, credentials and blueprints.** Required age range and credential rows, blueprint tables, the starting catalog, validation rules, Brentwood steps 1-3.
   - Accept when: a program without ages cannot be saved; credit without an issuer is refused; under-18 enrollment without a birth date is refused on every path.
2. **Rules and obligations.** Rules table, requirement adoption with provenance, notices, acknowledgements, consequences panel, studio step 9.
   - Accept when: each example rule adds its obligations; a locked obligation cannot be removed; exceptions are audited; the combined acknowledgement page records each version signed.
3. **Website content and publication.** Content versions, live preview, claims verification, structured data, step 8 and 10.
   - Accept when: a published page shows facts that match settings after a settings change; an unverified credit claim blocks publishing; a camp publishes.
4. **Remaining settings and lifecycle.** Schedule pattern, enrollment, pricing, roles, curriculum and staffing, completion, paused state, birthday transitions, CAN OS migration.
   - Accept when: a learner turning 18 loses guardian access the same day; each CAN OS type migrates to its blueprint with no type column left.

**Cross-cutting tests:** generate random combinations of settings; each must either fail validation with a named rule or produce a complete set of obligations and a renderable public page.

## Open decisions

- [ ] Default age reference date: program start (proposed), fixed cutoff, or enrollment date?
- [ ] Can one program offer credit and noncredit tracks at once? Proposed: yes, as two credential rows.
- [ ] Which settings must the network lock by default (credit, minors on church sites, new jurisdictions)?
- [ ] Rule condition language: a small expression format in JSON, or a library such as JSON Logic?
- [ ] Who approves age exceptions: site admin, registrar, or network?
- [ ] Should older adults get a named audience flag for reporting, or only a minimum age?
- [ ] Does Program Studio live inside Launch Studio as a section, or as its own studio linked from it?
- [ ] Which jurisdiction profiles must be verified before phase 2 rules can go live?

* [ ] Should networks ever be allowed to override the platform's band thresholds? Proposed: not in the first release.
* [ ] Should CEUs count as credit (proposed) or as a certificate type?
* [ ] Which calendars can a program adopt: site, school year, district, or a network calendar?
