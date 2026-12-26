# Main CI: formatting and classroom duty eligibility

Date: 2026-12-26. Follows the renderer pin and the Classroom Connect browser seed.

## Meaningful changes

- Prettier was applied to the five files `verify` reported on main `f30b1d9`: the Classroom Connect log, the scenario coverage matrix, two renderer reference tests, and the browser regression script. Behavior is unchanged.
- The Classroom Connect browser seed now records a current eligible staffing decision for the primary and backup supervision assignments. Duty check-in requires that decision; without it the browser regression received 422 `staff eligibility unavailable`.

## Verification

- `prettier --check` passed.
- The formatted renderer reference tests passed.
- A disposable database migrated through 0189, seeded, and accepted the classroom seed, with both supervision assignments eligible.

## Remaining work

- Canonical `verify` and `browser-regression` on the pull request revision.

## References

- [Classroom Connect browser slices](2026-12-26-classroom-connect-sm-sc-02-08.md)
- [Preview site offerings](2026-12-26-preview-site-offerings.md)
