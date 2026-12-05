# Internal communications boundaries

Status: implementation candidate, not a released or accepted capability.

Reference: CAN OS `e8a513c`, contextual messaging, native Class and lesson discussions, and Study Groups. Becomuna baseline `c23aeaa`; restoration PR #78.

## Binding design decision

Internal correspondence and collaboration use one message engine. Study Groups own membership, consent, schedule, attendance and lifecycle; they do not own message storage. A Class, lesson, group or session is an authoritative domain context, not a new chat subsystem. Explicit private participants and dynamic instructional/group membership are separate access modes. Organizational scope alone never authorizes reading correspondence. Shared notifications are independent of message read state.

External outreach remains the campaign domain: prospects, audiences, immutable campaign content, frozen recipients, suppressions and delivery outcomes. Transactional communications remain driven by their originating business events. Neither is persisted as a conversation simply because it uses email or SMS. Existing external campaign worker/provider/receipt contracts remain unchanged. Share delivery infrastructure only when consent, recipient resolution, retry, and provider-evidence semantics match; no speculative consolidation or parallel worker.

## Candidate implementation

- `internal-communications-foundation.sql`: extend existing threads, participants and messages; explicit thread kinds, typed lesson/group scope, effective participant validity, lifecycle, same-thread reply foreign key, complete moderation evidence, independent per-person message read records. Legacy threads are not implicitly reclassified.
- Backfill legacy group posts into a single canonical thread per group, preserving IDs, sender, timestamps, body and moderation evidence. Existing Study Groups HTTP/SDK contracts remain compatible. The three restricted group post commands switch to shared records; no dual writes. Group membership, consent and lifecycle remain the owning domain. Group title and closure synchronize the shared thread.
- `contextual-messaging.sql`: Class teacher/learner correspondence only, current scope and relationship checks, explicit participant validation, independent read receipts and minimal in-app notification payloads.
- `class-discussions.sql`: shared Class/lesson prompts, replies, locking, hiding and role-sensitive projections using explicit thread type and shared moderation columns. Private threads do not become public discussions.
- `contextual-messaging-scenario.sql`: disposable SQL acceptance for migration backfill, sole canonical writes, membership denial, moderation, typed context, reply isolation, private correspondence, independent read receipt, class discussion and role revocation.

## Integration gate

Serial migration owner: allocate the next unused forward migration against current main (manifest last observed at 0052; do not reserve or assume 0053). Reconcile these candidate files with the authored logical model and compile schema.sql using the canonical compiler; make structural DDL fresh/upgrade compatible, preserve all frozen migration checksums, and run canonical migration equivalence. No primary application without separate authorization.

On promotion, replace historical group-post persisted readbacks in the canonical Study Groups SQL scenario, API integration workflow and production browser regression with joins to communication_threads and communication_messages. Preserve their actual assertions and confirm no new rows in the legacy table. Retire legacy storage only after independent migration readback and consumer reconciliation. Register the staged class-messaging routes, regenerate OpenAPI and SDK, and execute authenticated HTTP/SDK and production UI scenarios on the same revision.

Issue #77 is a separate existing shared native authentication migration blocker. Do not bypass it or install test-only identity fixtures to pass the browser gate.

## Deliberately not enabled

General cross-role inbox, guardian/registrar relationships, non-Class group conversations, session chat, internal broadcasts, attachments, edits/versioning, policy management, domain-neutral unread APIs and reporting need concrete canonical authorization and lifecycle contracts before activation. Thread-kind vocabulary does not claim those features are implemented. No external delivery or campaign consolidation has been implemented in this candidate.
