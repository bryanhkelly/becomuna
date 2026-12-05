# Phase 04 flexible contract review

All 34 previously identified operations have an explicit owner and proposed
disposition in [the executable inventory](04-flexible-contract-inventory.json).
Ten instructional/learning operations are already integrated. The consolidated
candidate covers the remaining 24 operations, including Launch History and
Notification candidates and the verified API-02 SIS consumption slice. A
disposition is not a claim of production acceptance.

## Rules

- Strict: authorization scope and stable transcript identity/credit fields
  have explicit schemas. The legacy learning scope flag is not equivalent to
  instruction or gradebook authority.
- Versioned: preserve published content, rule metadata and evidence against
  actual version pins; use the owner command for authoritative decisions.
- Intentional: extensible content or event-specific evidence is not a
  generic business record and does not confer authority.
- Restricted: retain purpose-specific authorization and exact content
  evidence; never generalize confidential health, support or case details.

The existing contract-alignment test now scans every JSON request and 2xx
response (properties, items and composition branches). It rejects new
unregistered open/empty schema paths or unreviewed narrowing. Current
generated baseline is 316 operations, zero duplicate IDs, 36 operations with
43 intentionally retained or candidate flexible paths. The three guardian
operations no longer have open scope objects; the transcript's nested grade
result remains flexible. The current generator contains no schema references;
the scanner fails closed if references are introduced without resolution.
The register is not a blanket authorization or disclosure audit.

## Implemented acceptance candidate

- Shared guardian flag schema used by create/list/workspace; pre-validation
  rejects non-boolean values before Ajv coercion. Primary preflight found
  zero stored guardian authorities and zero transcript issuances. Preserve
  the historical learning flag from the canonical fixture.
- Typed transcript snapshot, exact corrected grade and credits verified by
  the existing API-02 SIS scenario candidate; health/support/safeguarding
  payload readback and existing foreign-record denial.
- Completion rules and correction-result JSON readback, without claiming
  arbitrary metadata is executable policy.
- Survey question configuration readback from the pinned version, preserving
  existing recipient isolation and owner choice/rating checks.
- Qualification, package, brand, template, revision, preview, publication,
  public form and submission payload checks using the existing launch
  scenario. Public/preview site-story projection removes the explicit
  internal consentId and subjectId fields, while authorized staff history
  retains the original pinned evidence.
- Existing generated artifacts were produced by the canonical generators
  in run 47472012948, with exact generated blob matches; the temporary
  diagnostic workflow change was removed.

## Dependencies and remaining gates

- JOINT-03: enforce the approved guardian-purpose vocabulary and actual
  boolean value types at the restricted database boundary as well; check
  existing scopes and owner authorization/revocation before allocating a
  migration. API pre-validation is not a substitute for DB enforcement.
- API-02/JOINT-03: preserve registrar/learner attendance retrieval handoff
  in [the API-02 dependency register](API-02-JOINT-03-HANDOFF.md). Verify
  health/support self, authorized guardian and explicitly delegated reader
  access independently; case owner and foreign denial alone are insufficient.
- JOINT-03: instruction release event/request replay identity (issue #59).
  Completion policy default effective-date replay still needs owner review
  and exact acceptance; do not infer original caller intent.
- WS-07: typed questionnaire answer coercion and complete per-kind
  vocabulary validation remain open; existing choice/rating owner checks
  and configuration roundtrip do not certify every question kind.
- WS-06/JOINT-03: complete brand, template and form vocabulary validation,
  response-to-definition validation, safe public content allowlists and
  live consent-withdrawal handling. Removing site-story IDs from public
  output does not establish withdrawal enforcement. No live provider
  activation, arbitrary external fetching or application screens.
- Phase 04: exact consolidated CI, canonical generation, serial main
  verification, migration ledger alignment, and final cross-domain
  acceptance. No new migration number allocated by this candidate.

Status values in the machine-readable inventory reflect merged versus
candidate disposition evidence at the time of the review, not proof that
all kind-specific schemas or outstanding joint dependencies are complete.
