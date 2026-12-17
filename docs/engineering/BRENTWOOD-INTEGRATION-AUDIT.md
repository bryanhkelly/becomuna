# Brentwood application integration audit

## Ownership

Brentwood is the design authority. Becomuna owns authenticated data, route decisions, domain semantics and command outcomes. Use the installed catalog before writing a new visual primitive. The canonical source is the exact archive in `apps/web/vendor/approved-baseline.json`. The version alone is not sufficient.

## Required verification

- `npm run brentwood:check` validates pinned bytes, the lock, package identity, catalog version and zero visual overrides before installation.
- `npm run brentwood:audit` inventories named imports, JSX component use, local layout classes and authored status roles using the installed catalog; deprecated and unknown imports fail.
- `npm run brentwood:test` exercises rejected CSS, inline style and package mismatches.
- The canonical browser regression captures authenticated and anonymous reflow at 320–1440 px, including selected dark, compact, RTL and forced-colors states. Review screenshots as evidence; no pixel approval is inferred.

## Presentation consolidation

Use `Stack`, `Inline`, `Grid`, `Panel`, `RecordFacts` and the canonical `Link` with RouterLink rather than separate visual implementations. Keep application CSS only for genuinely domain-specific layout geometry, not colors, typography, borders, shadows or control styling. Use `QueryState`, `EmptyState`, `Notice`, `Spinner` and Button loading consistently. Use `CollectionState` only as a data-completeness adapter; it delegates all visuals to Brentwood. Use `MutationNotice` for accepted receipts and readback errors; a failed refresh is not a failed write. Prefer `SegmentedControl` for mutually exclusive view filters.

## Reusable presentation patterns to assess with Brentwood

| Pattern                                          | Existing canonical foundation                                 | Remaining need                                                                                                                                                           |
| ------------------------------------------------ | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Bounded collection with partial result and retry | QueryState retained partial, EmptyState, Notice               | Document a composition that distinguishes no result from incomplete results; app adapter exists, no duplicate visual primitive needed.                                   |
| Accepted mutation with failed readback           | SaveStatus, Notice, AsyncOperationStatus                      | Example of combined receipt and recovery with no blind replay. Keep command state in Becomuna.                                                                           |
| Chronological agenda across event sources        | WeeklyAgenda, MonthCalendar, WeekCalendar                     | Adopted: My Calendar uses MonthCalendar and AgendaList, and the workspace calendar uses AgendaList. Week view and a server range read for the workspace calendar remain. |
| Multi-action learning opportunity cards          | EntityCard, LearningActivityList, Panel, Grid                 | Verify card footer and related actions without nested interactive elements; avoid creating a second card framework.                                                      |
| Moderated, threaded discussion                   | ConversationThread, MessageComposer                           | Reply ancestry, unread state, authorized moderation controls and preserved order. Do not replace existing behavior until the design system supports it.                  |
| Credential download and correction history       | LearningCredentialCard, ArtifactPreview, RecordVersionHistory | Document safe artifact availability and supersession patterns; checksum and authorization remain app-owned.                                                              |

These are candidate pattern requests, not claims that Brentwood lacks all underlying components. Validate with Storybook and real consumers before adding exports. Do not copy Brentwood component internals into application source.

The initial migration also replaces learner opportunity cards and discovery grids, attendance and academic transcript states, award collections, restricted report receipt facts, and generic operation forms with these canonical compositions. Safeguarding keeps its exact-request retry and confidentiality semantics.

## Measured audit checkpoint

The installed-package audit in [run 47614436487](https://github.com/bryanhkelly/becomuna/actions/runs/47614436487) scanned 190 source and test files. It counted 40 distinct canonical JSX components and 1,408 authored JSX component uses, with no unknown or deprecated imports. The artifact identified one raw status role in curriculum upload; the subsequent remediation replaces it with canonical Spinner and Notice and gates new raw feedback roles. Remaining local classes are layout composition, not styling of Brentwood internals. Unused local classes and repeated selectors have been removed. Audit results are revision-specific and should be regenerated by CI after every change.
