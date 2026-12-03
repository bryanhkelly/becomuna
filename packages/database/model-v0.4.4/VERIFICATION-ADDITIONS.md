# V0.4.4 — verification additions

Extend the V0.4.3 verification plan, not replace it. No scenarios executed yet. Use synthetic records in a clean database; no legacy data migration.

| ID | Scenario | Positive verification | Reject / protect |
|---|---|---|---|
| V44-01 | Async study interval | Correlate client events with correct enrollment and interval; count active time from deduplicated intervals | Duplicate client key, cross-enrollment event, negative or excessive active time; telemetry must not create verified time or attendance |
| V44-02 | Private lesson notes | Learner creates and edits note for own adopted lesson; revision protects concurrent edits | Other learners, guardian, teacher and sponsor lack automatic access; unrelated lesson rejected; note body excluded from generic events |
| V44-03 | Verified learning time | Authorized verifier pins evidence; correction supersedes current source; completion pins exact revision | Wrong learner or Class, duplicate underlying contact time, missing evidence, competing heads, unauthorized verifier; voided time excluded from current awards |
| V44-04 | Cohort | Two Classes and two enrollments in same deployment; group membership changes without changing Class rosters | Cross-deployment Class/member, overlapping membership, oversubscription; no implicit enrollment or role grant |
| V44-05 | Assessment scorer | Qualified scoped scorer appointed, score linked to actual scorer, result reviewed without rewriting it | Wrong person, wrong administration, expired/revoked grant, unauthorized moderation; automated scorer does not impersonate a human |
| V44-06 | Professional service demand | Request tutoring before choosing provider; match qualified provider, book, deliver and link engagement | Different operation/learner/capability, unavailable provider, unjustified disclosure of learner context |
| V44-07 | Outcome evidence | Persist one evidence source per row; pin multiple separate rows to outcome; verified contact-time correction leaves historical pin unchanged | Zero or multiple source references on a row; duplicate source/outcome; cross-Class source |
| V44-08 | Interim grades (gap G05) | Preserve independent grade determinations for two reporting periods plus final grade, each with pinned evidence and authorized adoption | Final grade overwrites interim grade; same period has competing current decisions |
| V44-09 | Qualification suitability (gap G07) | One site approved for adult training, conditionally qualified for after-school, not authorized for school; resource shortfall and remediation pinned | Base approval implicitly enables all programs; obsolete prerequisite used |
| V44-10 | Historical reporting (gap G09) | Overlapping partner relationships yield one distinct learner where intended; issued report reproducible after revocation/relationship change | Double counting and identifiable disclosure through small cells or overlapping groups |

The remaining gap register is required input to additional scenario development. These tests are requirements, not implemented scripts or evidence of passing execution.
