# WS-TEMPLATE-INSTALL: Governed template installation

Read [STATE.json](../STATE.json), [AGENTS.md](../../../AGENTS.md) and the [execution brief](../intake/template-install/EXECUTION-BRIEF.md).

## Outcome

Install immutable approved JSON design packs from the website-templates repository into the existing Becomuna registry through a governed repeatable job. Existing versions and public websites remain pinned.

## Dependencies

The accepted canonical renderer contract and approved template artifact are required for end-to-end activation. Review existing registry, publication and file contracts and prepare isolated negative tests independently.

## Acceptance

Prove validated artifact provenance, digest integrity, compatibility, authorized installation, duplicate/replay behavior, atomic registry activation, failure recovery, version retirement and unchanged published sites. No schema migration or deployment per compatible new pack. No primary target installation without separate authorization. Record exact CI, isolated readback and artifact evidence, update durable documentation and retire this package only after acceptance.
