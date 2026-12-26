# Academic records and credentials

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Issue authoritative institutional records and distinct learning recognition.

## Actors

Registrar, authorized issuer, learner and represented guardian.

## Capabilities

Official grades, report cards, transcripts, certificates, badges and typed learning credentials. Credential delivery authorizes a verified recipient to receive an issued transcript or diploma, then revoke that release and read its access history.

## Business rules

Transcript issuance requires an enabled institutional capability and adopted official grades. Version-2 snapshots pin identity and credit provenance; old snapshots remain immutable. Corrections supersede rather than rewrite. Recognition must not imply official credit.

## Lifecycle

Adopt official evidence, issue immutable record, read/deliver authorized artifact, correct or supersede with lineage. A credential release is authorized to one recipient for a stated purpose and expiry, then revoked or downloaded with an access record. A diploma remains issued until a registrar revokes it with a reason.

## Authorization

Issuer and operation grant, record subject, purpose-bound guardian access and restricted artifacts.

## Dependencies

Assessment, programs, SIS and file services.

## Implementation

- [sis module](../../apps/api/src/modules/sis)
- [learning module](../../apps/api/src/modules/learning)
- [programs module](../../apps/api/src/modules/programs)
- [files module](../../apps/api/src/modules/files)
- [WS-05 detailed consumer contract](../api/workstreams/ws-05/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [reference-workflows integration scenarios](../../apps/api/tests/integration/reference-workflows.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Migration 0059 adds new snapshot metadata. Reassess original restoration gaps including transfer, delivery, issuer discovery and browser acceptance. Review [active development state](../development/STATE.json) before assigning work.
