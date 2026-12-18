# December 17, 2026 — Learning and teaching daily agendas

## Meaningful changes

- Teaching Home now prioritizes today's facilitated sessions and room supervision, including overnight overlaps. The full Sessions and room duties destination retains every returned record. Existing session, class schedule, duty and learner-presence actions remain available.
- Learner Home and My Learning show today's learning activities from the canonical account calendar, filtered to the resolved organization and (when selected) operation. This account read is used only in the actor's own context. Delegated contexts retain the scoped class experience without requesting personal calendar data.
- Both use viewer-local civil midnight boundaries, existing Brentwood components, actual server records, scoped queries, and bounded-read/error feedback. No database changes, API changes, design overrides or production fixtures.
- The new learner panel links to Classroom Connect and My Calendar; the account calendar includes both class sessions and authorized tutoring activities and does not expose a class identity for each item. No class identity is inferred.

## Verification

- Web typecheck, focused ESLint, and all 216 web unit/component tests passed locally. The day projection tests cover midnight boundaries, overnight overlap, invalid intervals, chronological order and organization/operation isolation.
- Browser regression adds checks for the teacher home agenda and full-session link and the learner home agenda with a successful actual calendar request. Canonical CI and independent acceptance remain required before integration.

## Release baseline

- Existing main revision `42d2c0411fd4059e8185ec11b1fc4d232a7aee4c` has successful verify and browser-regression jobs on run 50195745461 after rerun. PR #251 was merged; Render reports the corresponding deploy as live.
- In the primary Neon database `becomuna_v1`, 118 ledger entries through 0118 were read independently and matched the corresponding manifest entries exactly. A temporary branch cloned from this primary rehearsed 0119–0123; all 123 ledger entries match the frozen manifest. This is not primary application evidence; production application is separately gated.

## Remaining work

- Canonical verify and browser-regression acceptance on this candidate, integration into main, and post-release readback.
- Separate product-owner approval is required before primary migration application. Direct production HTTP verification is not yet available from this execution environment.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
