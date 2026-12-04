# PLAT-03 consumer contracts

PR #17 merged at `00d5cae`; migration `0020-file-platform` applied to primary Neon. Learning consumer acceptance passed with controlled providers in CI run 47344322234. PR #24 merged at `455e917` after CI run 47349229505; migration `0021-curriculum-file-delivery` applied to primary. Institutional and curriculum consumer journeys passed with controlled providers. Live provider activation remains open.

| Consumer               | Existing persistence                                                              | Existing authority                                                     | Integration boundary                                                                                                                                                                     |
| ---------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Curriculum activity    | activity_assets                                                                   | require_operation_actor / write_catalog                                | Verified: activated assets feed authoring, rights review, publication and class adoption; enrolled learner download checks manifest, rights, license, withdrawal and explicit workspace. |
| Assignment             | assignments, assignment_revisions, assignment_revision_assets                     | require_learning_staff, class workspace                                | Verified: authorized draft assignment attachment is revision-pinned; published learner resource listing uses the shared file contract.                                                   |
| Learner submission     | submission_assets, submission_revisions                                           | submit_assignment checks authenticated recipient and active enrollment | Verified: recipient-bound activated IDs are attached within the existing submission transaction; teacher readback and download are scoped.                                               |
| Institutional evidence | documents, document_versions, requirement_evidence, qualification_review_evidence | ws06_evaluate_requirement and ws06_submit_qualification_evidence       | Verified: immutable uploaded document version is pinned in requirement evaluation and qualification evidence; replay and unrelated tenant denial are covered.                            |
| Brand/site media       | brand_assets, website_revision_assets                                             | launch/publication authority                                           | Attach authorized activated asset to draft revision and preserve publication/version pin.                                                                                                |

## Blocking correctness constraints

- Existing register_content_asset accepts a declared key/digest without provider verification. Do not treat old registrations as verified. Migration 0020 guards the new private upload namespace; migration 0021 delivers only activated private assets. Legacy registration remains a compatibility path, not verified upload.
- The submission command writes an already-submitted revision. Attaching later would mutate submitted evidence, so the association must be transactional with submission creation.
- Do not give a learner write_catalog. Recipient-bound upload authorization is a separate policy over the same upload lifecycle, not a second storage implementation.
- Existing curriculum publication must serialize draft attachment edits with publication and manifest creation. The owner must lock the version before publication reads or perform the associations in the initial authoring transaction.
- Catalog author upload receipt and owner-only download are not a general learner/guardian delivery contract. Curriculum learner delivery now has its own enrollment-bound authorization; guardian delivery remains separate. Reads must resolve their exact consuming revision, applicable publication or enrollment state, and current rights before signing.
- Verified bytes are not scan clearance. No actual scanner, live provider conditional-write guarantee or R2 acceptance is established yet.
- The canonical migration, generated SDK and independent readback are complete for the verified learning consumers.

## Further acceptance requirements

Use canonical HTTP and generated SDK to initiate, transfer, verify, activate, associate, read back, download and independently inspect actual persisted records. Negative journeys must include missing bytes, wrong digest, foreign actor/operation, changed replay payload, expired/cancelled intent, scanner failure and revoked authority. Prove publication or submission immutability and concurrent replay in the existing PostgreSQL acceptance suite. Controlled-provider results establish HTTP/SDK and database integration, not live provider acceptance. Further consumer cutovers require their own evidence.

## Brand, website and maintenance acceptance

PR #27 verified atomic brand and website media association, changed replay
rejection and immutable version pins. PR #29 verified exact revision delivery
through public and token-bound preview reads, with no-store responses, pending
domain denial, revoked token denial and withdrawn publication denial. Previously
issued signed URLs can remain valid for up to 60 seconds. PR #31 verified the
bounded maintenance worker with a dedicated database identity and controlled
storage deletion and absence responses, including repeat execution and
protection of activated files. These results do not establish live R2 or scanner
acceptance. See HANDOFF.md for migration and deployment disposition.
