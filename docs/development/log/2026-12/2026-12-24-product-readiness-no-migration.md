# Product readiness: no-migration improvements

## Scope

The product owner requested product-readiness work without database changes and
explicitly excluded new API-to-UI integration or persisted readback and deployment
diagnostics or observability. This independent slice uses the existing canonical
API and Brentwood interfaces.

## Meaningful changes

- Daily attendance can traverse authorized cursor windows beyond the first 500
  records. The state and history filters survive reload, and the summary is
  explicit that local filtering applies to the current window. The old
  developer handoff notice is removed; canonical errors remain visible.
- Programs use the canonical record-address builder. Program and curriculum
  record tabs are URL choices, and bounded detail projections are labelled
  rather than presented as complete counts.
- The program overview groups offering versions in one pass and suppresses
  offering counts when the offering collection was incomplete. Catalog
  pagination is isolated by workspace and known program/publisher names
  replace raw identifiers.
- Reporting week labels retain their UTC period date. Activity collection drains
  accepted batches on the existing interval and attempts a flush when the page
  becomes hidden; rejected or backpressured work retains its existing policy.
- Added focused record-address, grouping and activity queue tests, plus a
  browser check of attendance deep links and filter persistence at 320 pixels.

## Verification

- Base: `29f7f5990966ad12c0b150c50392ea383f91b783`. The exact base passed
  both canonical jobs ([51591861377](https://github.com/bryanhkelly/becomuna/actions/runs/51591861377)).
- The production Render API reports a live deploy of the base revision; its
  automatic release is gated on checks. This is deploy metadata, not proof of
  every production workflow.
- The proposed change requires both canonical jobs before main promotion.
  The first browser attempt exercised an attendance navigation destination
  without establishing its operation-level authorization. The regression
  now selects the authorized registrar's operation and asserts the actual
  daily-attendance response before exercising the filters.
- No database schema, migration, grant, API or generated contract change.
  Attendance does not have server-side learner or date filtering; a filter
  only narrows the current bounded window. Existing activity identifier
  governance is unchanged.

## Remaining work

Communications still requires a verified notification sender, an explicit
restricted communications-worker target, scheduling and signed-receipt
configuration. Do not substitute the ordinary API database login or send
unverified production mail.

## References

- [Canonical CI for the base](https://github.com/bryanhkelly/becomuna/actions/runs/51591861377)
- [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md)
