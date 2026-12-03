# Registered verification additions

The following behaviors remain part of the executable scenario inventory:

| ID | Positive behavior | Required rejection or protection |
|---|---|---|
| DB-01 | Adopt assessed results and retain exact score, grade and credit lineage | Wrong person/attempt, formative adoption, missing review, disabled capability |
| DB-02 | Consume one repeat authorization with a later matching enrollment | Wrong learner, duplicate approval, mismatched prior enrollment |
| DB-03 | Record attempts and assessment responses in the administration contract | Second started attempt, expired grant, disallowed gradebook use |
| DB-04 | Allocate payment, reject invalid invoice void, and report a clean voided balance | Another payer, duplicate/over-allocation, outstanding allocation at void |
| DB-05 | Serialize sponsored-benefit consumption and preserve predecessor lineage | Overspend, invalid reversal, concurrent reservation |
| DB-06 | Enforce duty, pickup, presence and staffing scope | Double coverage, invalid pickup, unassigned staff |
| DB-07 | Authenticate, scope represented context and validate actor/session agreement | Missing auth, expired/revoked grant, spoofed actor or stale context |
| DB-08 | Record self-paced and facilitated delivery evidence separately | Session on self-paced class, entitlement as enrollment, invalid participation |

These are verified in the 16 registered SQL scenarios and the separate concurrency checks.
Open deployment, identity-provider, live-provider and cross-tenant acceptance remains outside
the model-only evidence.
