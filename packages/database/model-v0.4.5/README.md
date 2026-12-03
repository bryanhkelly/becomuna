# V0.4.5 — priority capability candidate

Full merged logical model and reviewable delta against V0.4.4; 371 tables, 2,602 columns, 895 ordinary and 37 composite FK references. Fourteen new definitions and 25 revised definitions. Prior versions are historical; use current JSON as canonical candidate. The Markdown domain dictionaries from V0.4.3 are not current.

## Scope

- G05: general LMS grade checkpoints; optional formal adoption; exact grade and credential artifact pins.
- G07: base and specific program-fit qualification, prospective facility, verified resource needs/fulfillment and distinct operating authorization.
- G08: explicit person-purpose access and actual disclosure evidence; ordinary guardian and learner access separate.
- G09: immutable source facts, historical attribution and deduplicated report lineage.
- G16: versioned track choice/delivery policy, typed release reviews, supplemental tasks and rights-aware withdrawal.

Decisions: grade outcomes require an explicit checkpoint when kind is grade; other outcomes retain existing key. One final checkpoint per Class and one interim checkpoint per mapped academic period. A qualified but not yet established facility is a proposal, not a site. Individual grants require role and purpose; do not imply representation. Cross-observation deduplication keys share compatible internal namespaces and remain restricted. Track selection is per adopted course within a Class. These are proposed design decisions, not verified business execution.

See [validation](VALIDATION.md), [verification additions](VERIFICATION-ADDITIONS.md) and [coverage gaps](../coverage/COVERAGE-GAPS.md). No SQL executed, no schema deployed. Do not lock until semantic coverage and physical checks are proven.
