# Template installation execution brief

## Outcome and scope

Use the existing Becomuna canonical template registry and WS-06 website publication and media contracts. Accept a versioned data-only release from [website-templates](https://github.com/bryanhkelly/website-templates), validated against the accepted canonical renderer contract. Design packs are independent of institution type, named pages and content. Preserve all seven historical template identities and immutable existing version references; new portfolio size is determined separately. No per-pack database schema migration or application deployment for definitions using already-supported renderer capabilities.

## Installation mechanism

Implement a controlled operator job (CLI or existing job mechanism, not new public mutation surface by default). Support dry run, explicit release identity, approved source, exact manifest and file SHA-256 checksums, provenance and approval evidence. Bound archive size and file counts, reject traversal, symlinks, unsafe assets, unknown components and arbitrary code. Validate schema, supported renderer versions and all references before staging. Use existing asset storage and authoritative protected transaction model; no direct browser database access or parallel registry. Coordinate numbered migrations only if an actual registry extension is required. Stage verified assets; atomically register immutable identity/version and activate only after validation and smoke rendering. Replaying identical digest is a no-op; conflicting digest for an existing identity/version fails. Make failures retry-safe, handle staged orphan cleanup, record actor, timestamps, source revision and exact installed digest. Require explicit authorized activation; allow deactivation for new selections without deleting pinned versions or changing published content. Rollback selection by changing available versions, not mutating an installed version.

## Acceptance

Discover existing registry and delivery paths and develop independent validation/negative fixtures while awaiting renderer. After exact accepted renderer artifact and owner-approved portfolio release, run full installation on isolated targets; verify persisted registry readback, dynamic discovery through existing APIs and SDK, two distinct packs producing real preview output, same version replay, conflict rejection, invalid package, incompatible renderer, denied actor, mid-install failure and recovery, withdrawal for new selection and unchanged previously published revision. Prove no template-specific GPT prompt, code commit or deployment required for compatible pack installation. Use approved CI, canonical generation checks and independent review. Do not install on primary or publish live without separate explicit authorization.

## Handoff

Record exact installed release and contract versions, acceptance results and operations runbook in permanent documentation. Notify coordinator of accepted upstream work; Launch Studio remains paused until owner reissues its revised assignment. Retire this package only after accepted completion.

## Registry-driven extension requirement (2026-12-15)

Discover pack and composition entries from the approved manifest and resolve their exact immutable identities. No fixed seven/eleven/nineteen count or page intent list as business restriction. File/byte/node limits are operational safeguards; a curated portfolio under 20 is not an installer or registry lifetime cap. Version any manifest/schema changes and preserve existing v1 release verification. Prove an unfamiliar compatible pack and reusable page composition can be installed and discovered by data only, without a deployment or migration, and prior publications remain unchanged. Coordinate with WS-WEBSITE-RENDERER; do not activate unaccepted artifacts.
