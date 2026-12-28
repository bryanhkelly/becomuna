# Child pickup, lifting custody holds and overdue safeguarding reports

Date: 2026-12-28 UTC. Product owner directed, December 28: "Let's work on safety", naming these three gaps. CAN OS was the functional reference (`pickup.functions.ts`, `GuardianPickupPanel.tsx`, `safeguarding-overdue.server.ts`).

Status: implemented and verified on disposable databases. The migration is registered as `0224-child-safety-workflows` and not applied to primary, so nothing here is live.

## Meaningful changes

- **Database.** Migration `0224-child-safety-workflows`.
  - `pickup_authorizations` gains `relationship` and `revoked_by`; `custody_holds` gains `operation_id`; `custody_hold_releases` is new, without direct table access.
  - `authorize_pickup_collector`, `revoke_pickup_collector` and `my_pickup_collectors` for guardians. A named adult becomes a person with no account and no role.
  - `list_custody_holds`, `request_custody_hold_release` and `decide_custody_hold_release` for the safeguarding team. A table constraint, not only the command, refuses an approval by the person who asked.
  - `issue_safeguarding_overdue_notices`, for the two reminder roles only.
  - The room's collector read also returns the relationship. Recording a hold also stores its program.
- **API.** `/api/v1/me/pickup-collectors`, `GET /api/v1/student-custody-holds` and `.../releases`. The overdue check runs first in the email pass and in `calendar-reminders`, in its own transaction. If it fails in the email pass, email still goes out and the pass then reports the failure.
- **Web.** Who may collect a child, on My Family; Custody holds, linked from Student services; overdue notices. The room release panel named the wrong place to add a collector; it now says guardians do it in My Family.

Telling managers about a report nobody has taken up goes further than CAN OS, which told only the reviewers.

## Verification

Before an id was allocated, the migration was registered only in a scratch copy to compile, install and test it.

- Fresh installation, historical upgrade and the compiled catalog match, and every existing scenario passes.
- `scenarios/child_safety_workflows.sql`, under the restricted role: who may add, stop, list, ask and approve, including another guardian, a former guardian, a guardian without custody, the child, staff, an administrator and another organization; repeats and changed repeats; a hold that has not started; each stage of an overdue report, a guardian who also manages, and a team with nobody left.
- `child-safety.test.ts`, through the API and SDK with the shared harness and no direct writes. It does not cover overdue notices, because no caller can file a report or make one hours old; the SQL scenario does. `reference-workflows`, `instruction-delivery`, `communications-journeys`, `organization-journeys` and `private-messages` pass on the same schema.
- The production web build against the API: a guardian adds an adult and themself, a hold appears, one person asks to lift it, another approves at 390 pixels, and the guardian stops the adult.
- The browser regression passes: 10 personas, 188 persona-route checks.

## Remaining work

- Apply `0224` to primary, with separate owner authorization, before the API release, because the API calls its functions. `0223` goes to primary first, after its own API release.
- No role the product can assign carries `write_safeguarding`, `read_safeguarding` or `read_custody_status`, and nothing in the product turns on the `safeguarding_intake` capability. Until the owner decides who holds these, nobody can receive a report or place or lift a hold outside test data.
- No screen or command makes a staff member eligible to supervise a room (`staffing_eligibility_decisions`), so room release is not usable outside test data either.
- Overdue notices depend on the email pass, which runs only where email is configured and the service is awake.
- Staff cannot stop a collector a guardian added. They can place a custody hold.

## References

- [Safety, health and support notices](2026-12-28-safety-and-health-notices.md)
- [Private messages and safety alerts](2026-12-27-private-messages-and-safety-alerts.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
