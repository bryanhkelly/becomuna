# V0.4.7 — verification additions

These are required database transaction and rejection scenarios, not executed tests. Extend all earlier plans in a clean database using synthetic records.

| ID | Positive scenario | Reject / protect |
|---|---|---|
| V47-01 | Pin a finalized assessed result to its own item scores and adopt it for the same person after an accepted review, with the institutional academic-record capability enabled | Score from another attempt, formative adoption, missing review, student record for a different person, capability disabled or a different code |
| V47-02 | Consume one repeat authorization on a new class enrollment whose previous enrollment is the prior one and whose person matches | Another learner, a second open approval, an enrollment that does not point at the prior enrollment, a course attempt consuming the authorization |
| V47-03 | Start one restricted attempt under a non-overlapping access grant; record several formative attempts with no gradebook column | Second started attempt, formative administration on a gradebook item, evaluation of an assessed result without an accepted review, expired overlapping grant |
| V47-04 | Issue an invoice for one obligation to the same payer and issuer; allocate a partial settlement; void and reissue | Second non-void line for the obligation, another payer's obligation, stored paid or overdue state, household as payer |
| V47-05 | Approve claim lines that append cost reservations under an award and cost group; replace the budget and keep the same cap | Reservation above the eligible cost or the award group cap, a new budget version that clears consumption, free-text cost group, claim state paid |
| V47-06 | Record duty for one open primary and one open backup, pinning an eligible decision; move a learner from one open presence to another; release that learner to their own authorized collector | Second open primary, conditional decision authorizing duty, two open presences, another child's pickup authorization |
| V47-07 | Authenticate with a self grant, switch to a finite delegated grant, and write an audit row whose actor, session and represented person agree | Self context citing a delegated grant, delegated grant without purpose or end, shared session without the site's device and policy, audit context from another session |
| V47-08 | Register a self-paced class with a course attempt and no session; register a facilitated class with a session; evaluate `may_participate` from authorization, window, enrollment, entitlement, benefit and capacity | Session on a self-paced class, entitlement or benefit creating an enrollment, registration outside audience or an inactive authorization |

Verify relational constraints and the stated transaction guards, including reservation serialization order (fundable cost, then award) and read-time expiry. Use concurrent sessions for grants, reservations, presence and repeat consumption. No API or UI scope.
