# V0.4.6 — verification additions

These are required database transaction and rejection scenarios, not executed tests. Extend all earlier plans in a clean database using synthetic records.

| ID | Positive scenario | Reject / protect |
|---|---|---|
| V46-01 | Start independent course attempt, complete several formative practices, record scores and feedback; no gradebook item or academic record | Cross-Class attempt, disabled practice, secure-key exposure, implicit grade |
| V46-02 | Approve repeat, consume approval atomically in new enrollment; prior grades and outcome remain intact | Expired/revoked/reused approval, another learner's predecessor, concurrent double consumption |
| V46-03 | Grant restricted assessment access, pin exact items and scores, review result and optionally adopt into authorized academic record | Expired grant, cross-Class response, unauthorized scorer, unreviewed result, formal adoption of practice |
| V46-04 | Submit supplemental completion evidence and apply approved correction to expected current outcome; authorized credential reissue preserves old artifact | Stale expected head, unauthorized review, cross-enrollment evidence, second application |
| V46-05 | Establish obligation, issue invoice, settle partial payments, allocate to lines, refund and derive remaining balance | Mismatched payer/currency, duplicate provider event, payment or refund over-allocation, duplicate receipt |
| V46-06 | Publish funding eligibility, assess application, approve award with exact decisions and eligible deployment; replace budget preserving historical spend | Ineligible award, stale criteria, unauthorized deployment, budget revision resets cap |
| V46-07 | Claim incurred cost under two eligible awards with legitimate cofunding; reconcile disbursement and preserve evidence | Concurrent claims exceed underlying eligible amount, budget/group or award cap, mismatched claim currency/deployment, duplicate settlement |
| V46-08 | Reserve and consume learner benefit, release remaining reservation, reverse approved consumption | Negative available balance, duplicate retry, unauthorized adjustment, excess predecessor release |
| V46-09 | Generate room coverage from rule; qualify substitute, transfer duty with evidence; preserve previous actual duty | Unauthorized substitute, expired eligibility, double/absent coverage, release without accepted handoff |
| V46-10 | Record physical presence, authorized pickup, atomic departure | Conflicting open presence, active custody hold, duplicate release, pairing inferred as attendance |
| V46-11 | Register shared device, apply effective policy, clear context when session ends; restrict unmanaged assessment access | Retired device, incorrect site policy, residual prior learner context |
| V46-12 | Authenticate self; select explicit delegated context; audit real actor and represented person; deny expired/revoked context | Guardian impersonation, cross-account grant, disabled account, idle timeout bypass |
| V46-13 | Issue and consume digest-only verification challenge, enforce attempt limit and recovery revocation | Replay, expired or wrong-purpose challenge, concurrent double consumption, raw credential in logs |

Verify relational constraints and all stated transaction guards, permission boundaries, immutable published evidence and PostgreSQL NULL semantics. Use concurrent sessions for balance, enrollment, correction, pickup, challenge and coverage assertions. No API/UI scope.
