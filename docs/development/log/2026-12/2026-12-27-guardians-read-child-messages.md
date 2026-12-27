# Guardians read a child's messages with staff

Date: 2026-12-27 UTC. Cycle 3 of [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md). Product owner directed, December 27: "start cycle 3 once cycle 2 is live". The rules are in the [approved proposal](../../intake/product-cohesion/PRIVATE-MESSAGES-PROPOSAL.md).

## Meaningful changes

- **Database.** `0217-child-conversations` adds `communication_threads.guardian_child_id`. The two commands that start a private conversation set it when one person is staff and the other a learner under 18. `list_child_private_threads` and `list_child_private_messages` read by it, and check the guardian's authority and the child's age on every call. Reporting also accepts a guardian who can read the message.
- **API.** `GET /api/v1/dependents/{learnerId}/message-threads` and `.../{threadId}/messages`. Contacts and inbox conversations say `guardiansCanRead`.
- **Web.** The child's page in My Family has Messages with staff. New message, the class composer and the conversation show the notice.

It is release-first: starting a conversation then shares it with guardians, so the notice must already be on screen.

## Verification

- `scenarios/child_conversations.sql`, under the restricted role: who is told, both ways to start, the earlier conversation, another child's address, a revoked guardian, one with authority over conferences only, a guardian who is also staff, an administrator, another organization, leaving the school, and turning 18. A guardian is refused posting, marking read, blocking and opening it as their own.
- `private-messages.test.ts`, through the API: a guardian without a workspace reads the conversation; after the child sends a safety alert, their conversations and notifications are unchanged and its address is not found.
- The browser check has a registrar write to a child after seeing the notice, and the guardian read it without a reply box, at 390 and 1440 pixels.

## Primary application

Applied to `becomuna_v1` at 2026-12-27 21:58:17 UTC, as the product owner directed ("Merge and migrate, then start cycle 4"), while the live API reported `a04e8da`, which carries it.

- One guarded statement checked the last ledger row and the artifact checksum, applied the artifact and recorded it.
- Read back separately: 217 rows with the expected checksums. The app role can run the five reads and none of the four internal functions; the public role can run none. The API stayed ready.

## Remaining work

- Safety alerts are off everywhere until a qualified review. Until then a child's private way to reach staff is the safety report on the support page.
- Conversations that began before this stay closed to guardians, and can still be continued.

## References

- [Private messages and safety alerts](2026-12-27-private-messages-and-safety-alerts.md)
