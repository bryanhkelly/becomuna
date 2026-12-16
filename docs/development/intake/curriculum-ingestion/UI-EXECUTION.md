# Curriculum Studio ingestion experience

Coordinate with the existing curriculum ingestion intake and issue #178. Main is the durable integration baseline. Use approved Brentwood components, shared scoped SDK and existing Files workflow; no competing authoring model or fake successful import.

## Implemented preparation slice

The current Curriculum Studio page gains a plan-first panel, reusing the existing private upload/verification/quarantine activation flow. Select a JSON manifest, inspect its inventory locally, and upload/activate the manifest. The existing content rights form accepts the activated asset. The local preview is deliberately not authoritative plan validation, a persisted curriculum or a publication decision. New native operations remain unavailable pending allocation and registration. UI unit checks cover the inventory projection; actual browser/upload acceptance requires the canonical runtime and managed storage.

## Complete experience and acceptance

1. **Import curriculum**: select the managed manifest, confirm its package identity and revision, inspect courses, modules, lessons, activities, delivery plans and required/optional assets; run server-side validation and surface exact reference errors and conflicts. Present existing package/revision and replay state. Confirm instruction rights through the native rights workflow. Create private native drafts through the allocated import command, not individual course-author commands. Show only actual persisted counts and import receipt.
2. **Curriculum inventory**: retrieve the persisted import by scoped identity, not a browser-only object. Display course and module composition, lesson/activity placements, asset counts, missing required items, optional items, revision and delivery plan. Preserve native course version links. No hardcoded portfolio size or content type list beyond the canonical contract.
3. **Load content**: select one or many files, match each to a planned key, upload using existing Files activation, collect actual digest/asset/grant identifiers, assemble the exact revision-pinned batch manifest, preview and submit through the canonical fulfillment API. Apply existing execution limits (20 assets, 200 MiB per verified batch). Support retry, conflict and partial upload recovery; a failed batch must not display native placement success. Companion assets require their own accepted native relationships.
4. **Readiness and review**: refresh authoritative inventory and delivery-specific blockers after each mutation. Distinguish planned, uploaded, activated, byte-verified, rights-cleared, linked, editorially approved and released. Show publication guard status. Review and release stay independent. Incomplete drafts must not be visible to learners. Existing Class version pins remain immutable.
5. **Export and correction**: export exact supported package revision with stable identifiers; provide actionable failure feedback and versioned correction rather than overwriting published records. No claim that this slice supports later revisions or export yet.

## Gates

Coordinate API route and generated SDK registration, DB migration and independent acceptance with WS-00, and authoritative Brentwood reference workflow with ecosystem integration owner. Execute the small synthetic import (two courses reusing a lesson and reading) before any licensed curriculum. Verify with actual browser, API, managed Files and restricted database runtime. Preserve author permissions and do not upload proprietary materials or approve their use without authorization. No direct protected DB access or primary migration without separate authorization.
