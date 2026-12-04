# Resource and meeting alignment

Resource resolution is a pure foundation operation, not a remote fetcher.
Recognized provider identity and presentation candidates do not convey rights.
Keep private launch URLs separate from descriptors and out of logs, public
metadata, event payloads and browser-visible list responses. Actual remote
resolution requires an allowlisted provider adapter, per-hop egress policy,
bounded transport and authorized account selection.

## Canonical persistence boundary

Use organization-owned external resources with immutable resolved versions,
separate protected access references, and explicit purpose-specific grants.
Do not represent remote links as uploaded assets. Native recordings imported
as bytes use assets, document versions and existing media rights/consent.
Publication must pin approved external resource versions, never a mutable URL.
Existing Go Links and curriculum references retain their domain meaning.

Use provider account connections scoped to an organization, with credential
references rather than credentials. Match provider and account when recording
external identities and callbacks. Link-only resources must not falsely imply
an authenticated provider account.

Associate virtual meetings with calendar events, not only Class Sessions.
Calendar events already support instruction, conferences, tutoring, meetings
and community events. A meeting may be associated with multiple local events
only through explicit rights and scoped authorization. A recurring meeting
identity is distinct from an actual provider occurrence. Each local Class
Session retains its enrollment, run, device and attendance boundaries.

Use provider observations separately from session_attendance and verified
learning time. Provider events follow the payment_provider_events pattern:
account-scoped event identity, verified receipt, payload digest and idempotent
application. No inference of learner identity from names or arbitrary emails.
A recording requires consent, retention and usage rights before publication.

## Implementation order

Migration 0029 belongs to the gradebook workstream; campaign dispatch and
receipts occupy 0030 and 0031 on the active successor branch. Do not reuse
those numbers or change a frozen predecessor artifact. The resource and
meeting persistence candidate is sequenced after those migrations.

First implement organization-owned resource identities and version records,
provider connections, event/meeting associations and restricted commands.
Then align publication and authorized launch, run/participant evidence and
delivery mode constraints with real consumers. Do not use a generic
polymorphic target identifier in place of actual foreign keys.

Review class_sessions_mode before altering it: current schedule command
inherits class delivery_mode and room requirements depend on the occurrence
mode. Review session_delivery_runs facilitator responsibility and existing
guarded pairing commands. Preserve the current instructional, attendance,
authorization and reporting regression scenarios.

The initial pure resolver and link-only meeting provider introduce no new
routes, database writes or live credentials. Embedded participation,
connected-account metadata and native media remain capability-specific
extensions rather than claims of enabled functionality.
