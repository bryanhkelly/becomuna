# Shared component foundation closure register

The owner directed the current pass to focus on foundations, not
application implementation or integration. All six foundation design
specifications now exist. This is a reviewable design baseline, not
a declaration that all six capabilities are production-ready or that
the existing canonical database has been migrated.

## Design artifacts

- [Cross-component foundations](04-SHARED-COMPONENT-FOUNDATIONS.md)
- [Media and calendar profiles](04-SHARED-MEDIA-CALENDAR-PROFILES.md)
- [Privacy and geographic evidence models](04-SHARED-PRIVACY-GEOGRAPHY-MODELS.md)
- [Discovery and questionnaire contracts](04-SHARED-SEARCH-FORM-CONTRACTS.md)

## Acceptance inventory

Search and discovery: indexed reference SQL and six-kind authorized
pagination scenarios executed on dedicated PostgreSQL 18. Search profile,
tag intersection, cursor/context semantics, type visibility and scale
acceptance specified. New filtering, signed continuations and scale
scenarios remain unexecuted design cases.

Media processing: real controlled image transformation and stored-byte
clearance tests previously passed; private derivative lineage candidate
executed against the dedicated database. Lease reference and versioned
media, caption and streaming profiles specified. Video/audio/streaming
output budgets, codec parameters and artifact completeness require
profile approval and independent evidence in the component pass.
No worker deployment, playback or live provider activation.

Questionnaire: existing survey projection and hidden-answer tests
previously passed; portable definition and further validation cases
staged. Actual Brentwood primitives reviewed at 61f3d0c. Proposed
standalone composition, definition constraints, accessibility and
Storybook scenarios specified. Renderer creation and story execution
are not claimed.

Geography: controlled geocoder and normalization previously verified;
canonical interval and same-area edition FK cases executed in dedicated
PostgreSQL 18. Address revision, source-qualified identity, observation,
edition and relationship contracts specified. Classification reference
test and proposed model extensions require current verification/review.
No live address submission or reporting integration.

Consent/privacy: current-head projection previously verified, enrollment
revocation purpose/authority/replay candidate executed. General decision,
disclosure, hold, retention, subject request and disposition contracts
specified. Retention reference staged; broader lifecycle cases and
policy review remain open. No automatic disposition or broad consent
permission has been enabled.

Calendar: iCalendar export and existing authorized schedule consumer
previously verified. Conservative reconciliation reference and explicit
temporal/recurrence, all-day, binding, checkpoint and conflict contracts
specified. Recurrence/DST and binding cases remain design scenarios.
No connected Google/Microsoft adapter is claimed.

## Decisions and next gate

Review proposed search profile and AND-tag semantics; media envelopes,
output budgets and caption review; form empty-valid distinction and
presentation contract; geography namespaces, approved evidence and
date semantics; privacy policy ownership, permitted basis and retention
rules; calendar recurrence subset and explicit DST resolution.

The serial Phase 04 owner should reconcile proposed logical extensions
against PR #47 and WS-09A PR #45, then approve the foundation baseline
and later implementation scope. Keep unknown historical provenance
unknown. Do not allocate migrations, change applied artifacts, activate
providers, wire application screens or mark formal runtime capability
registry entries complete in this design pass.

Current full CI evidence is separate from design acceptance: the older
indexed-directory branch passed run 47426649199. Subsequent runs exposed
lint/formatting issues; exact final-head verification must be checked
before merge. Candidate database probes are not automatically run by
the canonical migration suite. Record current evidence without
substituting proposed scenarios for executed tests.
