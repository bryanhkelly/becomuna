# Gradebook and learning records: execution brief

Status: proposed, December 28, 2026. No code, migration or primary change is part of this brief. Findings come from reading main at `02139a8c`; nothing was run.

## Product owner direction

Stated December 28, 2026:

1. Church and community organizations are the first customers.
2. Becomuna is the central account authority; learners may join programs at several sites.
3. Gradebook and records serve both grades 6-12 and adult learners.
4. No customer will issue high school transcripts or diplomas in the next year, but the foundation must be built right for them.
5. The issuer is configurable.
6. The treatment of missing work is undecided; optimize for flexibility.
7. Skip issuer approval for now and assume the happy path.
8. A learner's name appears on the public verification page only if the learner allows it; a guardian decides for a minor.
9. The site leader is the probable confirmer of learning hours.

Everything below that is not in this list is a proposed design for owner review.

## Shape

One gradebook, two record paths:

- **Learning record:** completions, verified hours, CEUs, certificates and badges. Available to every learner, across all their sites.
- **Academic record:** official grades, credits, GPA, transcripts and diplomas. Used only where the institutional academic record capability is enabled.

A grade in a noncredit class never becomes official academic credit by itself.

## Configurable issuer

Today Program Studio may name the organization or an accepted related organization as issuer (`program_issuer_organizations`), or an outside issuer by name only. Award drafting and issuing ignore that choice: `create_deployment_award_draft` and `issue_deployment_award` always use the organization operating the program. An advertised issuer can therefore differ from the one on the certificate.

Proposed rules:

- Each program outcome names its issuer. If it names none, the organization's default issuer applies; without a default, the operating organization does.
- The award uses the resolved issuer. The issuer and the delivering organization or site are both recorded and shown when they differ.
- The issuer may be the operating organization or any organization `program_issuer_organizations` already offers: one with a current accepted relationship. No separate approval step is built now.
- If that relationship ends, new awards in that name stop. Earlier ones stay valid unless revoked.
- An outside issuer known only by name may be described on the program page. Becomuna cannot issue in its name.
- Becomuna is not a built-in issuer. It may be one only as an organization under these same rules.
- Issued records keep the issuer they were issued with. Changing configuration never rewrites them.
- Credits, transcripts and diplomas keep their stricter rule: the issuer is the operating institution (`credit_awards_issuer_operator`). Relaxing that needs a separate owner decision.

## Flexible grading policy

Today the period calculation accepts one policy: total points, missing blocks, excused is excluded. Extend the existing versioned grading policies; do not hard-code a replacement.

| Setting         | Choices                                                                       | Proposed default |
| --------------- | ----------------------------------------------------------------------------- | ---------------- |
| Missing work    | Teacher must decide; count as zero; count as a set minimum percent; leave out | Teacher decides  |
| When it applies | At the due date, or after a grace period in days                              | At the due date  |
| Ungraded work   | Block finalizing; leave out with a visible notice                             | Block            |
| Excused work    | Leave out                                                                     | Leave out        |
| Undated work    | Teacher assigns it to a grading period; leave out                             | Teacher assigns  |
| Result shown    | Percent and letter; pass or fail; completion only                             | Set per program  |
| Calculation     | Total points now; weighted categories in slice 4                              | Total points     |

- The organization sets defaults; a program and then a class may override them. The organization may lock a setting.
- A teacher may excuse one learner's item or override its treatment, with a reason and history.
- Automatic zero affects the calculation and is labelled as such. It does not write a teacher's score, and later work replaces it.
- A finalized grade pins the policy version it used. Policy changes apply to later finalizations only.

## Slices

### 1. Gradebook basics

- Record scored, missing, excused, ungraded and feedback-only results for any gradebook item, with or without an online submission. Today `grade_submission` requires a submission.
- Add gradebook items for offline work, participation and presentations. Today items come only from published assignments and adopted assessments.
- Apply the policy settings above.
- Calculate grades for noncredit as well as credit enrollments. Today `period_grade_evidence` accepts only `credit_mode='credit'`. The official-grade guard keeps its credit-only rule.
- Show learners and authorized guardians a current grade from released work only, labelled as not final. Staff see the full calculation.

### 2. Issuers and verified hours

- Implement the issuer rules above for certificates and badges.
- Learning hours are the time a learner spent in class or another verified learning activity. They are not staff office hours.
- Create verified time in the existing `verified_learning_time` table, which nothing in the product writes. Propose minutes from the attendance the teacher takes. The leader of the site delivering the class confirms them, adjusts them with a reason, or voids them, for a whole session at once. Never count the same session twice.
- A site leader confirms only their own site's sessions. For a class with no site, such as an online class, an administrator of the operating organization confirms.
- Calculate CEUs from verified hours using the program's published contact hours. The program outcome already fixes 1 CEU at 10 contact hours.
- Attendance reported by the learner alone is not verified time.
- Do not describe CEUs as accredited unless the issuer has recorded that accreditation.

### 3. Certificates people can trust

- Set expiry per award: none, a fixed date, or a period after issue. `expires_at` exists, but issuing does not set it.
- Provide a public verification page using the existing `verification_code`, with a link and QR code on the certificate. Show the award title, issuer, delivering organization, issue and expiry dates and current status.
- Show the learner's name publicly only if the learner allows it. For a minor, the default is no name and an authorized guardian decides. Never show grades, contact details, site affiliations or other awards.
- Rate-limit lookups and give the same answer for unknown and malformed codes.
- Give the learner one learning record across sites. Each organization still sees only its own records; the learner chooses what to share.
- Let the issuer set its logo, signatory name and title.

### 4. Richer grading

Weighted categories, dropped scores, late rules and rubrics, using the existing `weight`, `category` and `rubric_version_id` fields.

### Deferred: grades 6-12 official records

Not scheduled. Needs a new owner assignment: enabling official records with approval, course catalog and credit values, transfer credit, GPA, transcript PDF, graduation plans, then diplomas. Portable badges to the Open Badges 3.0 standard may follow slice 3 independently.

Before a school relies on graduation decisions, confirm by test that an empty or unpublished requirement set cannot make a student eligible; from source reading, an empty set appears to.

## Foundations to keep for grades 6-12

Slices 1 to 4 must not close these off:

- Grades stay tied to a class, term and grading period, with the policy version pinned.
- Corrections supersede and keep history.
- Policy settings can be locked by a school.
- Issuer, operator and delivering site stay separate facts.
- Course versions stay linkable to `academic_course_specifications` for credit values.
- Guardians see a minor's released results under existing authority rules.

## Constraints

- Slices 1 to 3 change the database. The coordinator allocates each migration; this brief claims none. Nothing here authorizes primary application.
- New or widened pages start in Brentwood.
- Changes to how existing grade commands behave follow the release-first rule.
- Learner sign-up, joining programs and following sites belong to [learner accounts and site relationships](../learner-accounts-and-sites/README.md).

## Acceptance

- A teacher records a paper test, excuses one learner and finalizes the class.
- The same missing item gives the expected result under each of the four missing-work choices. Changing the policy leaves finalized grades unchanged.
- A noncredit adult receives a pass or completion result and no official academic grade.
- A church delivers a program with a related national body as issuer. The certificate shows both. Issuing in the name of an unrelated organization is refused.
- Hours the site leader confirms from attendance earn a certificate with the correct CEUs. Voiding an hour is reflected in eligibility, and a repeated confirmation adds nothing. A leader of another site cannot confirm them.
- A signed-out employer verifies a certificate and sees only the permitted fields. Expired and revoked awards say so.
- A learner with awards from two unrelated organizations sees both; neither organization sees the other's.

## Deferred

Issuer approval: letting a named issuer approve, limit or withdraw use of its name. Until then, any organization with an accepted relationship can be named as issuer without agreeing to each use. Revisit before unrelated or loosely related organizations use the platform together.
