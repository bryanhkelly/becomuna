# Internal communications boundaries

Status: implementation candidate, not a released or accepted capability.

Reference: CAN OS `e8a513c`, contextual messaging, native Class and lesson discussions, and Study Groups. Becomuna baseline `c23aeaa`; restoration PR #78.

## Binding design decision

Internal correspondence and collaboration use one message engine. Study Groups own membership, consent, schedule, attendance and lifecycle; they do not own message storage. A Class, lesson, group or session is an authoritative domain context, not a new chat subsystem. Explicit private participants and dynamic instructional/group membership are separate access modes. Organizational scope alone never authorizes reading correspondence. Shared notifications are independent of message read state.

External outreach remains the campaign domain: prospects, audiences, immutable campaign content, frozen recipients, suppressions and delivery outcomes. Transactional communications remain driven by their originating business events. Neither is persisted as a conversation simply because it uses email or SMS. Existing external campaign worker/provider/receipt contracts remain unchanged. Share delivery infrastructure only when consent, recipient resolution, retry, and provider-evidence semantics match; no speculative consolidation or parallel worker.

## Candidate implementation

- `internal-communications-foundation.sql`: extend existing threads, participants and messages; explicit thread kinds, typed lesson/group scope, effective participant validity, lifecycle, same-thread reply foreign key, complete moderation evidence, independent per-person message read records. Legacy threads are not implicitly reclassified.
- Backfill legacy group posts into a single canonical thread per group, preserving IDs, sender, timestamps, body and moderation evidence. Existing Study Groups HTTP/SDK contracts remain compatible. The three restricted group post commands switch to shared records; no dual writes. Group membership, consent and lifecycle remain the owning domain. Group title and closure synchronize the shared thread.
- `contextual-messaging.sql`: Class teacher/learner, teacher/guardian and registrar correspondence, with exact purpose-bound guardian authority pins, current scope and relationship checks, explicit participant validation, independent read receipts and minimal in-app notification payloads.
- `class-discussions.sql`: shared Class/lesson prompts, replies, locking, hiding and role-sensitive projections using explicit thread type and shared moderation columns. Private threads do not become public discussions.
- `internal-inbox.sql`: workspace-scoped internal conversation discovery, history, read acknowledgment, threaded replies and moderation using the owning domain commands.
- `internal-communications-model.json`: authored table-definition overlay aligned with candidate constraints; do not apply without serial migration allocation and compiler verification.
- `contextual-messaging-scenario.sql`: disposable SQL acceptance for migration backfill, sole canonical writes, membership denial, moderation, typed context, reply isolation, private correspondence, independent read receipt, class discussion and role revocation.

## Integration gate

Serial migration owner: allocate the next unused forward migration against current main (manifest last observed at 0052; do not reserve or assume 0053). Reconcile these candidate files with the authored logical model and compile schema.sql using the canonical compiler; make structural DDL fresh/upgrade compatible, preserve all frozen migration checksums, and run canonical migration equivalence. No primary application without separate authorization.

On promotion, replace historical group-post persisted readbacks in the canonical Study Groups SQL scenario, API integration workflow and production browser regression with joins to communication_threads and communication_messages. Preserve their actual assertions and confirm no new rows in the legacy table. Retire legacy storage only after independent migration readback and consumer reconciliation. Register the staged Class contextual creation/lifecycle and common internal inbox routes together, regenerate OpenAPI and SDK, and execute authenticated HTTP/SDK and production UI scenarios on the same revision.

Issue #77 is a separate existing shared native authentication migration blocker. Do not bypass it or install test-only identity fixtures to pass the browser gate.

## Deliberately not enabled

Non-Class group conversations, session chat, internal broadcasts, attachments, edits/versioning, policy management, reporting need concrete canonical authorization and lifecycle contracts before activation. Thread-kind vocabulary does not claim those features are implemented. No external delivery or campaign consolidation has been implemented in this candidate.

## Executed candidate evidence (December 5, 2026)

Database candidate source revision: `0268861e0e4e5d011556ef304cd7fc2c4f348cdd`. Two isolated Neon PostgreSQL 18.7 branches were created from the existing study-group acceptance branch; neither is the primary branch. These are candidate executions, not canonical migration ledger acceptance. The source branch ledger is `0038-db01-candidate-integrity`, with the prerequisite Study Groups commands already present. No ledger records were manufactured.

- `br-rapid-fire-bet3l9ce`: executed 69 statements of the original migration and authenticated synthetic actor scenario in one transaction. Independently read back seven canonical messages, two matching legacy posts, one explicit read receipt, two notifications and denied direct runtime table grants. Subsequently executed unified inbox SQL, scope/revocation/hidden-message denial tests, and one threaded reply each in private, Class discussion and Study Group conversations, with group moderation. Verified all existing groups had a thread after creating the group lifecycle trigger.
- `br-empty-dream-bemavr4q`: executed all 88 statements of the reconciled candidate scenario in one transaction, with fresh synthetic fixture IDs (prefix `d3200000`). Independent persisted readback: eight canonical messages, two of two matching legacy posts, one nested reply, two explicit read receipts, zero groups without threads, and denied direct runtime message insert/read-receipt select grants. The candidate checks include replay mismatch, relationship revocation, workspace scope, group membership, read-state independence, moderation, cross-thread reply rejection, and historical backfill. The isolated migration ledger was intentionally unchanged. Fixture SQL used restricted role commands; no authenticated HTTP/SDK/browser acceptance is claimed.

## Application and API staging

The existing Study Groups and guardian forms had 43 strict index-signature TypeScript diagnostics; the implicated accesses were corrected in the restoration branch. Study Groups now consumes a shared Brentwood-composed MessageThreadPanel through its existing generated SDK. The common inbox repository, service and Fastify route sources are staged, and the redundant unactivated Class-specific message endpoints were removed in favor of the common thread API. The common inbox is not activated on main; see integration workspace evidence below. The canonical verify/browser gates and migration promotion are still required.

CI run [47532469929](https://github.com/bryanhkelly/becomuna/actions/runs/47532469929) was in progress at the time of this evidence. Earlier runs reported strict TypeScript/formatting errors and the pre-existing native authentication migration issue #77. No changes to primary, main, approved Brentwood package or verification gates.

## Expanded correspondence and integration evidence

- Candidate source revision `768b260b00f631f3e8b32afd8ef5f177ebd2bdbc`: all 93 SQL statements executed on isolated PostgreSQL 18 branch `br-silent-cloud-bes5c656`, with synthetic fixture prefix `d3300000`. Independent readback returned 12 canonical messages (six private, two Class discussion, four Study Group), two nested replies and two read receipts. Two guardian-pinned threads retained revoked authority records while a second authority remained active. Runtime direct message insert and receipt select remained denied. No primary migration or ledger modification.
- Integration workspace [PR #84](https://github.com/bryanhkelly/becomuna/pull/84), based on the restoration branch, contains the real Fastify registration and generated OpenAPI/SDK artifacts for ten operations. [Generation run 47551033487](https://github.com/bryanhkelly/becomuna/actions/runs/47551033487) passed both generator checks; generated commit `acfa28d0727d5b13248d2f0386e798922a0f6a90`. The temporary branch-only generator job was removed, restoring the exact main CI workflow.
- Integration workspace provides the SDK-backed Messages inbox, contextual recipient/guardian-authority selection, Class/lesson discussion creation, replies, read acknowledgment, moderation and lock/unlock. Learner, instructor, guardian and Class-management surfaces link to it. Existing Study Group post API remains a compatibility consumer of canonical message storage.
- [Run 47551533189](https://github.com/bryanhkelly/becomuna/actions/runs/47551533189) passed approved Brentwood/zero-overrides checks, clean standalone web build, production web and API build, and lint. Verify stopped on formatter differences (subsequently corrected); authenticated browser bootstrap stopped at existing issue #77. Canonical authenticated correspondence and Study Group SDK history assertions and canonical browser persistence readback are staged in PR #84, not executed yet.
- Promotion remains a serial-owner operation: allocate migration and reconcile model/compiler, port Study Group SQL readbacks, incorporate the integration workspace, and prove both unchanged verification gates on the same revision. Positive lesson-specific acceptance, general non-Class conversations, session chat, broadcasts, attachments/versioning and reporting remain open. Do not merge or apply to primary before acceptance.
