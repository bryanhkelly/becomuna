# Accessibility and operation evidence in CI

Date: 2026-12-28. Issue #95.

## Meaningful changes

- The browser regression checks every inspected page against WCAG 2.2 A and AA.
- The button that ends a guardian's access to a child is now announced with its visible words first, so voice control can press it by name. This was the one real problem found, on every page about a child.
- The integration run records which operations the API really answered, and CI refuses a new operation without an accepted and a refused request.

## Verification

- The first complete run found that button on 15 pages, and two buttons measured halfway through a color change. The check now waits for such changes to finish. Every other inspected page passed, in the dark, compact, right-to-left and forced-color layouts too.
- The check was shown to catch a missing label, an unnamed button and pale text.
- All 49 integration files ran with the recorder: 770 of 952 operations were answered successfully.

## Remaining work

- 182 of 952 operations have no accepted request in the integration run, mostly student records, learning awards and study groups; 637 have no refused one. They are listed in `scripts/operation-evidence-gaps.json`.
- Reporting lifecycle acceptance and the Brentwood promotion procedure (#95).

## References

- [Test architecture](../../../engineering/TEST-ARCHITECTURE-STANDARD.md)
