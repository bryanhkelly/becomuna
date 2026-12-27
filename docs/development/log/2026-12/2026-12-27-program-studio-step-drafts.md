# Program Studio keeps answers typed around a save

Date: 2026-12-27 UTC. Base revision: `13596f2`. Product owner assigned: Program Studio could lose answers typed right after saving a step.

## Meaningful changes

- **Cause.** Saving a step opened the next one before the settings were read back, and every step's draft was keyed on the shared settings revision. When the new revision arrived, whatever had been typed in the next step was replaced by saved values.
- **Moving on.** The eight saving steps, audience to review, now read the settings back first and then open the next step. The saved step stays pending until then, and the next step starts from the revision it will be checked against. Someone who opens another step during the save is not moved. If the settings cannot be read back, the studio does not move on.
- **Unsaved answers.** The drafts from audience to website restart for another program version or when that step's own saved answers change, not when only the revision changes. If another author changed the same step, their answers still replace the draft, so they are not overwritten under a newer expected revision.
- **Review.** The confirmation stays keyed on the exact revision: any later change clears the tick.
- The shared `useAdministrationForm` and `useSdkMutation` are unchanged. Creating a program and the publish actions hold no draft across a revision change.

No API, schema, migration, Brentwood or browser test change.

## Verification

- `apps/web/tests/program-studio-step.test.tsx` covers the order of saving, reading back and moving on, the expected revision the next step sends, answers typed in another step during a save, another author's change to the same step, and a failed readback. Putting back either old behavior (moving on before the read, or keying drafts on the revision) fails it.
- All 412 web unit tests, web typecheck, lint, format, architecture, foundation, documentation and Brentwood checks passed locally.
- The unmodified `npm run test:browser` passed locally against the production build and a disposable database: 10 personas, 121 destinations, 561 checks. Local versions were PostgreSQL 16, Node 22 and the preinstalled Chromium, not the pinned ones CI uses.
- With the configuration read delayed by 1.5 seconds, the Program Studio part of the same journey timed out at the "Save rules" step (line 4195) on the original code and reached Review on this change. The delay was injected from outside the repository.

## Remaining work

- Pass `verify` and `browser-regression` in CI, then release.
- Saving a second step while the first save is still in flight sends the old revision. The server refuses it and the answers stay in the form to save again.

## References

- [Steps 5-7](2026-12-21-program-studio-calendar-admission-pricing.md)
- [Program configuration](../../work/PROGRAM-CONFIGURATION.md)
