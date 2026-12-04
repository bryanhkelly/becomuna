# PLAT-03 consumer contracts

Evidence inspected on main at 5224ed6. Candidate operations are not deployed.

| Consumer               | Existing persistence                                                              | Existing authority                                                     | Integration boundary                                                                                                                                                           |
| ---------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Curriculum activity    | activity_assets                                                                   | require_operation_actor / write_catalog                                | Existing authorCurriculum already accepts assetId. Cut over registerContentAsset to activated uploads, preserve rights grant and publication checks.                           |
| Assignment             | assignments, assignment_revisions                                                 | require_learning_staff, class workspace                                | No assignment-specific asset relation exists in the logical model. Allocate a revision-pinned assignment asset relationship; do not encode authorization in instructions text. |
| Learner submission     | submission_assets, submission_revisions                                           | submit_assignment checks authenticated recipient and active enrollment | Bind upload intent to recipient and actor; consume activated IDs in the existing submitAssignment transaction before committing immutable submission revision.                 |
| Institutional evidence | documents, document_versions, requirement_evidence, qualification_review_evidence | ws06_evaluate_requirement and ws06_submit_qualification_evidence       | Existing commands accept documentVersionId. Use newly created immutable version, then existing evidence commands. Broaden uploader authority only through the relevant domain. |
| Brand/site media       | brand_assets, website_revision_assets                                             | launch/publication authority                                           | Attach authorized activated asset to draft revision and preserve publication/version pin.                                                                                      |

## Blocking correctness constraints

- Existing register_content_asset accepts a declared key/digest without provider verification. Do not treat old registrations as verified. New controlled storage namespace must be protected from this path during coordinated cutover.
- The submission command writes an already-submitted revision. Attaching later would mutate submitted evidence, so the association must be transactional with submission creation.
- Do not give a learner write_catalog. Recipient-bound upload authorization is a separate policy over the same upload lifecycle, not a second storage implementation.
- Existing curriculum publication must serialize draft attachment edits with publication and manifest creation. The owner must lock the version before publication reads or perform the associations in the initial authoring transaction.
- Catalog author upload receipt and owner-only download are not a general learner/guardian delivery contract. Reads must resolve their exact consuming revision, applicable publication or enrollment state, and current rights before signing.
- Verified bytes are not scan clearance. No actual scanner, live provider conditional-write guarantee or R2 acceptance is established yet.
- The canonical migration, generated SDK and independent readback are pending WS-00 coordination.

## Acceptance evidence required

Use canonical HTTP and generated SDK to initiate, transfer, verify, activate, associate, read back, download and independently inspect actual persisted records. Negative journeys must include missing bytes, wrong digest, foreign actor/operation, changed replay payload, expired/cancelled intent, scanner failure and revoked authority. Prove publication or submission immutability and concurrent replay in the existing PostgreSQL acceptance suite. No fixture result constitutes provider or database acceptance.
