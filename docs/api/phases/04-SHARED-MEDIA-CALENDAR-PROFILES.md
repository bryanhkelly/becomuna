# Shared media and calendar foundation profiles

Status: proposed platform defaults for independent component acceptance.
This is not an implementation directive or a claim of deployed support.
These profiles supplement 04-SHARED-COMPONENT-FOUNDATIONS.md.
Versioned profiles must be approved before production use; changes to
limits, codec configuration, recurrence semantics or interoperability
behavior require a new profile revision. Existing verified image processing
is preserved. No route, workflow, storage service, live provider or migration
is activated by this specification.

## Media transformation catalog

All jobs pin the source asset ID, exact SHA-256, source MIME/size, processing
purpose and profile revision. Runtime resource limits are distinct from
encoding settings. No user-supplied executable flags, filesystem locations,
remote URLs, filter expressions or manifest references are accepted.

| Profile | Output contract | Proposed initial envelope |
| --- | --- | --- |
| ffmpeg-thumbnail-v1 | PNG, alpha preserved when applicable | Existing 32–1024 px maximum dimension, no enlargement; source 10 MiB and 16 MP |
| video-mp4-v1 | MP4, H.264 video, AAC-LC audio if present, yuv420p, fast start | Source 100 MiB; 30 min; output at most 1920×1080 and 30 fps; preserve aspect ratio and avoid enlargement |
| audio-m4a-v1 | M4A, AAC-LC, mono or stereo | Source 100 MiB; 30 min; output up to 48 kHz and 128 kb/s; no audio track synthesis |
| captions-vtt-v1 | UTF-8 WebVTT, language-tagged | At most 1 MiB, 10,000 cues; explicit source and review status |
| stream-hls-v1 | HLS VOD master/media playlists and fMP4 segments | 360p/720p/1080p rungs where source permits; 30 fps maximum; nominal 6 s segments; no enlargement |

The video and audio size limits reuse the current file-upload ceiling; they
are conservative launch candidates, not established product limits. A
separate versioned large-file ingestion design may extend them later. A
30-minute input is not a guarantee that all encoded output fits the same
byte budget. Set an independent verified output and aggregate segment byte
budget before admitting a job; reject rather than truncate a source.
Use exact duration, frame count, dimensions, stream count and sample-rate
limits in preflight. Image limits remain as implemented. Reject unsupported
or ambiguous streams; do not silently discard alternate audio tracks
without an explicitly selected transformation. No animated-image support
is asserted by the thumbnail profile. Rotation metadata must be resolved
into the actual display orientation before validating output dimensions.

### Artifact manifest and readiness

For each resulting object record role, ordinal, MIME, byte count, SHA-256,
profile revision, duration/dimensions as applicable, storage asset ID and
clearance evidence. All objects are private until separately authorized.
An adaptive package pins its immutable manifest and every representation,
initialization segment and media segment. Segment references are relative
package IDs, never arbitrary URLs or local paths. Verify segment ordering,
duration, decode compatibility and completeness; reject path traversal,
foreign objects, duplicate roles/ordinals and manifests referencing missing
or uncleared assets. Manifest visibility requires all children to be ready.
Do not mutate an existing published package; create a new revision.

Caption cues must have valid start/end, nonnegative ordered starts,
end > start, bounded length and timestamps within the source duration.
Overlapping cues may be valid for multiple speakers; preserve track and cue
identity rather than silently merging. Reject unsafe active content and
unsupported markup. Distinguish machine-generated, supplied, and reviewed
caption provenance; approval is separate from technical validity.
No automatic transcription, translation or speaker identification is
established by this format contract.

Media job generation, lease and attempts are operational evidence; they
do not replace the immutable source/derivative lineage. A job cannot reach
succeeded merely because FFmpeg exits successfully. The final transition
requires verified output metadata, complete artifacts, matching digests,
scan clearance and an atomic current lease/state check. A failed/cancelled
job cannot publish partial output. Playback/streaming authorization,
retention, rights expiry and delivery remain independent decisions.

### Independent acceptance scenarios

| Scenario | Expected foundation outcome |
| --- | --- |
| Source below rung resolution | Omit higher representations; no upscaling |
| Duration exceeds profile | Reject whole job before conversion |
| Unexpected stream or unsupported codec | Explicit unsupported/invalid result |
| Missing initialization or segment asset | Package incomplete, no readiness |
| Incorrect digest or source scope | Reject artifact lineage |
| Caption cue beyond duration | Reject track |
| Unreviewed generated captions | Technically valid but not reviewed |
| Lease expired during verification | Reject success transition |
| Output budget exhausted | Fail closed; no partial publication |

Video, audio, captions and package verification remain unexecuted design
scenarios. Do not label these profiles implemented based on the existing
real thumbnail test.

## Calendar temporal representation and recurrence

Canonical occurrences are the only scheduling facts consumed by attendance,
delivery and reporting. Recurrence definitions are generators of candidate
occurrences, not parallel sessions or attendance records.

### Temporal forms

- Timed: local start/end (or explicit duration convention), IANA timezone,
  resolved UTC start/end, resolution policy and timezone-data revision.
  UTC instants are the scheduling facts once the occurrence is committed.
- All-day: start local date and exclusive end local date, with calendar
  timezone; no fabricated midnight UTC timestamps. Preserve date semantics
  when exporting or importing. Existing calendar_events uses timed instants;
  all-day storage requires an approved model extension, not coercion.
- Recurring: series ID, immutable revision, local anchor, recurrence
  rule, timezone, explicit end condition, resolution policy and exclusions/
  overrides. Existing schedule_templates and period IDs stay authoritative
  for timetable-generated occurrences.

Initial recurrence capability: daily, weekly (selected weekdays), monthly
(day-of-month or ordinal weekday). Positive integer interval, explicit
week start, count OR inclusive local-until bound (not both), finite
expansion window and at most 500 occurrences per evaluation. A nonexistent
monthly day is skipped, never silently clamped. Weekly weekdays are
deduplicated and ordered consistently. Count measures rule-generated
occurrences before exclusions, while a nonexistent local time requires an
explicit resolution decision before inclusion. No yearly, arbitrary RRULE,
infinite expansion or unsupported provider rule approximation in this
initial profile. Preserve unsupported incoming rules as review-required
evidence, not an apparently equivalent local recurrence.

### DST, exceptions and revisions

Wall-clock scheduling preserves local intended time across offset changes.
For a nonexistent local time, mark unresolved by default; explicit skip
or a documented forward-shift policy may be chosen in a new series
revision. For an ambiguous local time, require a selected earlier/later
offset; default unresolved. Do not pick an offset based on the server
timezone. If an end is expressed as local time, resolve each endpoint and
require end > start; if elapsed duration is used, compute end from the
resolved start and positive duration. Do not confuse the two conventions.
Persist timezone-data version or resolution provenance, local identity,
offset and UTC instants; preserve already committed occurrences across
timezone-rule updates until explicit review.

Occurrence identity is stable across rescheduling: canonical occurrence ID
and original local occurrence key, with series ID and generator revision.
An override can change start/end/title or cancel that occurrence without
changing identity or creating a second session. Retain cancellation
tombstones and original schedule evidence. Series changes apply through
a new revision with an explicit effective boundary, never retrospectively
overwriting attendance or completed sessions. An occurrence with dependent
business records requires domain review rather than silent removal.

### Provider-neutral binding and checkpoint model

Proposed logical entities (names are conceptual, not allocated tables):

- Calendar connection: canonical calendar ID, owning principal and scope,
  provider code, opaque account/calendar identity, direction, consent and
  granted-scope state, secure credential reference, connection revision,
  disconnect/revocation evidence. No access tokens in event records.
- Calendar event binding: connection ID, canonical occurrence ID, opaque
  external ID, last acknowledged canonical revision and opaque remote
  version, external state, observation/acknowledgement instant.
  Unique per connection and canonical occurrence, and per connection and
  remote ID. Provider identifiers are never global canonical IDs.
- Synchronization checkpoint: connection and revision, stream scope,
  opaque cursor, recorded time, full/incremental mode, continuation state.
  Advance only when all preceding observations are accepted or durably
  recorded for review. Expired cursor triggers controlled rescan without
  inferring deletion from absent records.
- Conflict evidence: binding, compared baseline, current canonical revision,
  observed remote version/state, conflict category, review disposition,
  actor/time and intended reconciliation command identity. Do not store
  secret links, attendee lists or unnecessary provider payloads.
- Outbound intent: connection revision, canonical occurrence revision,
  expected remote version, requested operation and stable idempotency
  identity. Late or replayed acknowledgements cannot mutate a newer
  binding or a disconnected connection.

Provider adapters must declare support for conditional update, stable
occurrence identity, cancellation tombstones, delta paging, all-day dates,
recurrence exception mapping, timezone identifiers and disconnect behavior.
When a provider cannot preserve a semantic, reject or flag for review;
do not silently downgrade. Google and Microsoft adapters will be evaluated
during the later implementation pass against current provider documentation
and controlled accounts. No provider-specific capability is asserted here.

### Independent acceptance scenarios

| Scenario | Expected foundation outcome |
| --- | --- |
| Los Angeles 2026-03-08 02:30 local | Nonexistent; unresolved without policy |
| Los Angeles 2026-11-01 01:30 local | Ambiguous; explicit earlier/later selection |
| Monthly recurrence on the 31st in February | Skip invalid calendar date |
| Weekly 09:00 across DST | Preserve 09:00 wall-clock intent |
| All-day event spanning DST | Preserve dates, not a fixed 24-hour duration |
| Rescheduled occurrence | Preserve identity and original local key |
| Canonical and remote both changed | Conflict; no overwrite |
| Remote page incomplete | Unknown, not a cancellation |
| Provider cursor expired | Controlled rescan; no inferred deletion |
| Disconnected connection | No outbound operation or late writeback |

Calendar recurrence, all-day persistence and provider binding scenarios
are design acceptance cases, not executed assertions. Existing calendar
export and reconciliation reference tests remain the independent executable
evidence. No new calendar screens or provider integration are needed
for this foundation specification.

## Closure and decisions

The profile catalog and recurrence policy are proposed platform defaults
rather than requirements explicitly selected by the owner. Review source
size/duration/bitrate limits, accessible caption policy, recurrence coverage
and timezone-resolution defaults before production activation. The
foundation acceptance owner must distinguish reviewed specifications,
independent executed tests, canonical schema candidates and later
implementation. Do not create numbered migrations or competing operational
stores in this document-only slice.
