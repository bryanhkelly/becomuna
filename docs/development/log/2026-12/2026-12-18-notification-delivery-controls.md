# Notification delivery controls and missing work (0139)

WS-COMMUNICATIONS acted on the product owner's December 18 direction to "do all of the recommendations" from the digests review. This slice covers the missing-work command, campaign quiet hours, one-click unsubscribe, a separate transactional sender and a staff view of a person's notification email. The work is migration `0139-notification-delivery-controls`; its wrapper guards the `0138-notification-digests` ledger row. It was later applied to primary on December 18 ([primary application log](2026-12-18-primary-0138-0143.md)). It replaces `claim_campaign_delivery`, so release the API before applying it. Base revision: main `c5263c6` plus the `0135`–`0138` allocations.

## Meaningful changes

**Database** (`0139-notification-delivery-controls`, no tables).

- `staff_outstanding_work(class, limit, after)`: past-due assigned work with nothing submitted, and whether it is already recorded missing. Only the class's teachers, instructors and graders may read it.
- `record_missing_work(session, digest, evaluation, revision, expected_head, reason)`:
  - writes a finalized, released revision with the `missing` disposition, so the existing grade producer sends "Missing work" to the learner and their gradebook guardians;
  - refuses work that is not yet due or was submitted, a stale head (serialization failure), work already recorded missing, and a correction without a reason.
- `claim_campaign_delivery` keeps its rules and skips a delivery whose recipient is a known person in their quiet hours; it is claimed after the window.
- One-click unsubscribe:
  - `notification_unsubscribe_token` returns the first attempt id, only for optional notification email (activity and needs-attention) and for summaries. Mandatory email has none.
  - `unsubscribe_notification_email(token)` turns off exactly the choice that sent the message: needs-attention email turns off `alerts`, activity email its category's purpose, and a summary deletes the schedule and turns off its categories. It records `notification.email.unsubscribed` and is idempotent.
- `notification_email_status(person)` returns `usable`, `none` or `blocked` (suppressed after a bounce or complaint).
- `organization_person_notification_deliveries(organization, person)` returns the 50 latest notification email deliveries. Only a manager over one of the person's role scopes may read it.

**API.**

- `GET /api/v1/classes/{classId}/outstanding-work` (`listStaffOutstandingWork`) and `POST /api/v1/classes/{classId}/evaluations/{evaluationId}/missing-work` (`recordMissingWork`) in the learning module.
- `GET /api/v1/organizations/{organizationId}/people/{personId}/notification-deliveries` (`listOrganizationPersonNotificationDeliveries`) in the organization module. A person outside the actor's authority reads as not found.
- `POST /api/v1/public/notification-unsubscribes/{token}` (`unsubscribeFromNotificationEmail`) is public and registered in the PLAT-01 `operation_access`. Both public unsubscribe routes accept and ignore form and multipart bodies, as RFC 8058 clients send them.
- The notification worker sends security, emergency and transactional email from `COMMUNICATIONS_TRANSACTIONAL_SENDER` when it is set. With `BECOMUNA_API_ORIGIN` set, optional notification email, summaries and campaign email carry `List-Unsubscribe` with `List-Unsubscribe-Post: List-Unsubscribe=One-Click` ([runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md)).

**Web.**

- The staff class workspace's Gradebook tab has an Outstanding work panel with a confirmed "Record missing" action.
- The person record's Access tab shows Notification email to managers: whether the address can receive email, and the latest deliveries with their state and reason.

## Verification

All of the following ran on local disposable PostgreSQL 16:

- `migrations:check`, `db:verify` and `db:scenarios` passed. The new `notification_delivery_controls.sql` covers:
  - no token on transactional email;
  - the activity token turning off only its category, idempotently, with unknown and null tokens changing nothing;
  - the needs-attention token turning off alerts;
  - email status after a suppression;
  - a non-manager refused the delivery readback;
  - privileges.
- Integration tests passed: `reference-workflows` (20 of 20; REF-04b records missing work, reads the notification back and refuses a stale head), `communications-journeys` (the digest journey unsubscribes in one click twice with a form body; an unknown token returns 404) and `organization-journeys` (16 of 16, delivery readback and a foreign person's 404).
- Unit tests passed: API notification email (9), SDK notifications (15) and web (245).
- API and web typecheck, lint and `foundation:check` passed.

Both canonical CI jobs run on the landing revision.

## Remaining work

- Applied to primary on December 18 on the product owner's authorization ([primary application log](2026-12-18-primary-0138-0143.md)). Release the API to use it.
- Set `BECOMUNA_API_ORIGIN` and `COMMUNICATIONS_TRANSACTIONAL_SENDER` in the deployed runtime, and publish SPF, DKIM and DMARC records for a separate sending subdomain per sender. These need the Resend account and the DNS owner.
- Schedule the dispatch worker in the deployed runtime.

## References

- [WS-COMMUNICATIONS](../../work/COMMUNICATIONS.md)
- [Notification channel standard](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md)
