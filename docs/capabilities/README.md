# Capability registry scaffold

**Traceability baseline.** The Phase 03 snapshot below is not a live feature-completeness report. Revalidate statuses against the assigned integration revision, canonical registry and executable evidence. See the [consolidation checkpoint](../engineering/CONSOLIDATION-CHECKPOINT.md) for branch disposition; use the existing capability registry and scenario gap register rather than parallel capability inventories.

`registry.csv` is the umbrella traceability register. It uses stable capability IDs and source mappings. Phase 03 reconciled statuses to `main` at `909cc11`: operation IDs come from the generated OpenAPI document, and a status is promoted only where a committed integration test or database scenario exercises the capability. An endpoint that exists but has no committed HTTP assertion stays `implemented`. The per-workstream capability matrices under `docs/api/workstreams/` carry the child capability detail.

`npm run features:check` joins each API operation to the web pages that can call it, its request evidence and the capability ids here (`-- --json` prints the whole join). An operation no page calls is listed with its reason in [`scripts/operation-screen-gaps.json`](../../scripts/operation-screen-gaps.json); a new operation arrives with its screen or a reason, and an entry whose screen now exists must be removed.

Status vocabulary: `identified`, `mapped`, `accepted`, `implemented`, `executed`, `verified`, `retired`, and `blocked`. A mapped capability is not implemented; `verified` requires relevant executable evidence.

Primary source references:

- Historical CAN OS reference revision `e8a513cded5e3140551f92e2ef464444b49f3324`
- Database source `42d994c0d4cab9b2deacb8e3a7b39b8b82a51784`
- Historical Brentwood candidate `c47d407dab84e714c7955c5b8bf28b51920da61a`; use [package evidence](../setup/brentwood-dependency.md) and the approved vendor pin for installed identity.
- Imported database coverage materials and API handoff under `packages/database`

The setup deliberately excludes Sections, Class Versions, and separate noncredit enrollment/gradebook architecture. Native Classes and scored/graded noncredit learning remain supported concepts subject to accepted model and API evidence.
