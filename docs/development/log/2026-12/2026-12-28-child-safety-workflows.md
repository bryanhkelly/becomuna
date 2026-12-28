# Child pickup, lifting custody holds and overdue safeguarding reports

Date: 2026-12-28 UTC. Product owner directed, December 28: "Let's work on safety", naming these three gaps. CAN OS was the functional reference (`pickup.functions.ts`, `GuardianPickupPanel.tsx`, `safeguarding-overdue.server.ts`).

Status: implemented and verified on disposable databases. The migration is an unregistered candidate, so nothing here is live.

## Meaningful changes

- **Database.** `candidates/child-safety-workflows.sql`, with its model addition in `child-safety-workflows-model.json`.
  - `pickup_authorizations` gains `relationship` and `revoked_by`; `custody_holds` gains `operation_id`; `custody_hold_releases` is new, without direct table access.
  - `authorize_pickup_collector`, `revoke_pickup_collector` and `my_pickup_collectors` for guardians. A named adult becomes a person with no account and no role.
  - `list_custody_holds`, `request_custody_hold_release` and `decide_custody_hold_release` for the safeguarding team. A table constraint, not only the command, refuses an approval by the person who asked.
  - `issue_safeguarding_overdue_notices`, for the two reminder roles only.
  - The room's collector read also returns the relationship. Recording a hold also stores its program.
- **API.** `/api/v1/me/pickup-collectors`, `GET /api/v1/student-custody-holds` and `.../releases`. The overdue check runs first in the email pass and in `calendar-reminders`, in its own transaction. If it fails in the email pass, email still goes out and the pass then reports the failure.
- **Web.** Who may collect a child, on My Family; Custody holds, linked from Student services; overdue notices. The room release panel named the wrong place to add a collector; it now says guardians do it in My Family.

Telling managers about a report nobody has taken up goes further than CAN OS, which told only the reviewers.

## Verification

The candidate was registered in a scratch copy as `0223-child-safety-workflows` to compile, install and test it. That id belongs to other work; the copy was not committed.

- Fresh installation, historical upgrade and the compiled catalog match, and every existing scenario passes.
- `candidates/child-safety-workflows-scenario.sql`, under the restricted role: who may add, stop, list, ask and approve, including another guardian, a former guardian, a guardian without custody, the child, staff, an administrator and another organization; repeats and changed repeats; a hold that has not started; each stage of an overdue report, a guardian who also manages, and a team with nobody left.
- `child-safety.test.ts`, through the API and SDK with the shared harness and no direct writes. It does not cover overdue notices, because no caller can file a report or make one hours old; the SQL scenario does. `reference-workflows`, `instruction-delivery`, `communications-journeys`, `organization-journeys` and `private-messages` pass on the same schema.
- The production web build against the API: a guardian adds an adult and themself, a hold appears, one person asks to lift it, another approves at 390 pixels, and the guardian stops the adult.
- The browser regression passes: 10 personas, 188 persona-route checks.

On this branch, before registration, two tests fail because they need the migration: `child-safety.test.ts` and the SDK's `email titles and purposes in SQL match the SDK vocabulary`. The integration tests that read release collectors or run the email pass need it too.

## Remaining work

- Allocate an id on main after `0223`, register the candidate and run both CI jobs. It goes to primary before the API release, because the API calls its functions.
- No role the product can assign carries `write_safeguarding`, `read_safeguarding` or `read_custody_status`, and nothing in the product turns on the `safeguarding_intake` capability. Until the owner decides who holds these, nobody can receive a report or place or lift a hold outside test data.
- No screen or command makes a staff member eligible to supervise a room (`staffing_eligibility_decisions`), so room release is not usable outside test data either.
- Overdue notices depend on the email pass, which runs only where email is configured and the service is awake.
- Nobody is notified when a lift is requested; the team sees it on the Custody holds page.
- Staff cannot stop a collector a guardian added. They can place a custody hold.

## References

- [Private messages and safety alerts](2026-12-27-private-messages-and-safety-alerts.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
