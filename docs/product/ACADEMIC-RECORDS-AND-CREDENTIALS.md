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

A program has a grade point average only after a registrar publishes what each grade is worth, the lowest average for good standing and which attempt counts when a course is taken again: the latest, the highest or all of them. A grade listed without points, such as a pass, is on the record but not in the average. Each class has its own credit value, so a failed class counts even though it earns no credit; until one is set, the credit awarded for the grade counts. Classes with the same course code are attempts at the same course. A term average counts every attempt in that term; the cumulative average leaves replaced attempts out. Only current official final grades count. The average is rounded once, to two decimals, and compared as shown.

A class still without credits, or a grade not on the list, is named and makes the average incomplete. While a program has grade points, no transcript is issued with an incomplete average, and each new transcript keeps the average and the list it used. Later changes never alter one already issued.

Academic standing is a person's decision for one student and term: good standing, warning, probation, suspension or dismissal. The average only suggests one, and only staff see the suggestion. Anything but good standing needs a reason, which the student and a verified guardian can read. A correction replaces the earlier decision and keeps it. Recording a standing does not change enrollment or send a message.

An issued transcript or diploma opens as a PDF made from its permanent record. A replaced transcript is marked; a revoked diploma has no file. Downloading a released copy is recorded like opening it. The API server needs the pinned Chromium to make the files ([runtime configuration](../api/foundation/RUNTIME-CONFIGURATION.md)); without it the download answers 503.

A certificate or badge can say what it shows, how it is earned, its skills and who signs it. Its author sets when awards end: never, a number of months after issue, or one date for everyone. A different person approves those words before anyone is issued it, and issued awards keep the words of their version.

Every award has a public page at `/verify/<code>`, and its certificate and badge carry that link; the certificate also has a QR code. The page gives the title, issuer, dates, statement, signatory and current status without signing in: valid, expired, replaced or not valid. It never gives grades, contact details, the class or site, other awards or the reason an award was withdrawn. An unknown code and a malformed one get the same answer, and lookups share the API's limit for each address.

An award's dates are days at the school that gave it, in the learner's list, on the public page, on LinkedIn's form and on the certificate (migration `0313-first-program`). A certificate published after somebody finished is issued to them when it is published, by the same rules as for later learners; nobody who has it, or had it withdrawn, gets another.

The learner's name is off that page until the learner puts it there. For a minor, only a guardian the school verified for credentials decides; a choice the minor made does not count. When a guardian's authority ends, a name they allowed is hidden. The name also goes when an award is withdrawn or replaced.

An award is issued as soon as a completion that earns it is recorded, in the name of the person who approved it; a program award waits for every class it requires. A corrected completion replaces the award. A withdrawn award is never issued again automatically. Awards drafted before the `credential-verification` migration are still issued one at a time by staff, until a new version is approved. If an award's end date has passed or its named issuer is gone, the completion is still recorded and the skipped award is written to the audit history.

A program award either lists the classes it requires, all of them, or follows the program's pathway: it is earned when the pathway is finished, whichever electives the learner chose. Both are drafted, approved by someone else, issued, corrected and verified the same way. Each issued award pins the completions it rests on. A pathway finished with only waived requirements has no completion to rest on, so nothing is issued.

When a program names a related organization as issuer of its certificate or badge, the program's awards carry that name and say who delivered the program. The delivering organization still holds the record, and the named one gains no access to it. Once their relationship ends, new awards are refused and earlier ones keep their issuer. An outside issuer known only by name cannot issue here.

A learner's certificates and badges page lists their awards from every school, whichever workspace is open, with a link to copy and LinkedIn's own form filled in. A school still sees only what it issued.

## Authorization

Issuer and operation grant, record subject, purpose-bound guardian access and restricted artifacts.

A learner reads their own records. A guardian signed in as themself reads their child's directly, once the school has verified them, for as long as that authority stands and they hold the guardian role there. An authority naming academic records opens report card grades, transcripts, the grade point average and standing, graduation progress and diplomas; one naming credentials opens awards. Each includes its files. The database decides on every read, for one child at one program, and a guardian changes nothing. A relationship a family only declared opens none of them.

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

An award for verified time is issued the same way, once a learner's current verified minutes in its classes reach its minimum. Minutes verified by the learner or by the person who approved the award do not count. A corrected or voided decision invalidates the award, and it is replaced if enough minutes remain. Verified time comes from **Learning hours**: once a session is over, the leader of the site where it took place confirms each learner's minutes for the whole session. A learner who was present is proposed the scheduled length; someone late or there for part of it needs minutes entered; an absence or attendance the learner recorded alone counts for nothing. Changing a proposed or confirmed time needs a reason, and 0 voids it. When attendance is corrected later, the session returns to be confirmed again. Whoever manages the organization running the class can also confirm, and is the only one who can when the session has no single site, such as an online class. Nobody confirms their own time. Publishing an award does not issue it to learners who had already finished; staff issue those. A class award is always issued by the organization that runs the class. Certificates have no Open Badges file.

A manager of the whole organization adds, replaces or removes its certificate logo in organization settings: a PNG or JPEG up to 1 MB and 4,000 pixels a side, used once its stored bytes are verified and cleared by the malware scanner. A completion certificate carries the logo its named issuer had when it was issued. Later changes do not alter it. Badges, the public page and the wallet do not show the logo.

A downloaded badge image is an Open Badges 3.0 file once the service has a signing key ([setup](../api/foundation/RUNTIME-CONFIGURATION.md)). It carries a signed credential that any standard wallet or verifier can check without an account: who issued it, for what, when it ends, and whether it was withdrawn. It says who earned it only when the learner, or a minor's guardian, allows the name: then by name and by a salted hash of the verified email, which wallets use to match a person. Turning the name off changes later downloads, not copies already shared. The service signs for every issuer.

An award file made before the `credential-verification` migration keeps its earlier design, without the link.

Migration 0059 adds new snapshot metadata. Reassess original restoration gaps including transfer, delivery, issuer discovery and browser acceptance. Review [active development state](../development/STATE.json) before assigning work.
