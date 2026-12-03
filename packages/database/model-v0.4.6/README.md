# V0.4.6 — priority capability candidate

Current full merged model: 391 tables, 2,864 columns, 1,022 ordinary and 79 composite foreign keys. Twenty additions and 36 changes relative to V0.4.5. See delta and validation.

- G03/G04: common formative/assessed instrument mode, actual course attempts, repeat approval, supplemental outcome correction, exact score pins, scoped access and optional official assessment adoption.
- G11: financial obligations and net line allocation; provider-account identity; versioned funding eligibility, award pins, authorized deployment, cumulative spending limits and distinct claimable cost.
- G15: canonical scheduled supervision with explicit substitutes and duty handoffs, eligibility evidence, physical presence and managed/shared device policy.
- G17: actual authenticated actor independent of represented subject; explicit session context, short-lived digest-only challenges and audit context.

Decisions: practice uses shared assessment machinery and does not enter Gradebook implicitly; repeat course attempts are not additional enrollments. Financial obligation balance is derived from settled net allocations, not a paid flag. A cost can be cofunded only within its underlying eligible amount. Shared-device registration does not authenticate a person. Guardian authority is not impersonation. Session authorization checks expiry on read. These remain candidate modeling decisions subject to consumer and physical verification.

Older Markdown dictionaries are historical; current JSON is authoritative. No SQL executed, no physical schema deployed, no business transactions verified. See the coverage gap register and cumulative verification plans.
