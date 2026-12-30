# Academic records and credentials

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Issue authoritative institutional records and distinct learning recognition.

## Actors

Registrar, authorized issuer, learner and verified guardian.

## Capabilities

Official grades, report cards, transcripts, certificates, badges and typed learning credentials. Credential delivery authorizes a verified recipient to receive an issued transcript or diploma, then revoke that release and read its access history.

## Business rules

Transcript issuance requires an enabled institutional capability and adopted official grades. Version-2 snapshots pin identity and credit provenance; old snapshots remain immutable. Corrections supersede rather than rewrite. Recognition must not imply official credit.

The person-centered Learning record distinguishes documented academic standing, actual class credit modes and issued recognition. A credit-bearing class is not itself an accreditation claim. Adult and minor learners may each learn for credit or noncredit and receive badges, certificates or other recognition. Revoked and expired awards remain historical records, not current recognition. Access follows the scoped read and command contracts; permission to read a record is not permission to modify it.

## Lifecycle

Adopt official evidence, issue immutable record, read/deliver authorized artifact, correct or supersede with lineage. A credential release is authorized to one recipient for a stated purpose and expiry, then revoked or downloaded with an access record. A diploma remains issued until a registrar revokes it with a reason.

A program keeps official records only after an organization manager turns them on with who reviewed it; turning them on gives registrars the permission to read and issue academic records, and it stays on once records exist. A registrar publishes one list of graduation requirements for each program at a time: credits in a subject, credits in total, or something staff confirm with a note, such as service hours or work at another school. The student, those acting for them and records staff see progress against that list. Approval needs a published list with every requirement met, and keeps the credits it rested on. An empty, draft or retired list never makes a student eligible.

An issued transcript or diploma opens as a PDF made from its permanent record. A replaced transcript is marked; a revoked diploma has no file. Downloading a released copy is recorded like opening it. The API server needs the pinned Chromium to make the files ([runtime configuration](../api/foundation/RUNTIME-CONFIGURATION.md)); without it the download answers 503.

## Authorization

Issuer and operation grant, record subject, purpose-bound guardian access and restricted artifacts.

A learner reads their own records. A guardian signed in as themself reads their child's directly, once the school has verified them, for as long as that authority stands and they hold the guardian role there. An authority naming academic records opens report card grades, transcripts, graduation progress and diplomas; one naming credentials opens awards. Each includes its files. The database decides on every read, for one child at one program, and a guardian changes nothing. A relationship a family only declared opens none of them.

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
