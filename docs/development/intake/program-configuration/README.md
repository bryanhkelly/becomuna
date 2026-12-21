# Program configuration, blueprints and publication — intake entry point

Assignment package for WS-PROGRAM-CONFIGURATION, registered in [STATE.json](../../STATE.json) with its [work record](../../work/PROGRAM-CONFIGURATION.md). The product owner dispatched Phase 1 on 2026-12-20.

Read [SPEC.md](SPEC.md), [AGENTS.md](../../../../AGENTS.md), the [capability restoration standard](../../../engineering/CAPABILITY-RESTORATION-STANDARD.md) and the [programs and enrollment product authority](../../../product/PROGRAMS-AND-ENROLLMENT.md).

## Outcome

Every program is configured from one typed, versioned set of settings, started from a blueprint and finished in a progressive Program Studio flow modeled on Launch Studio. Settings generate requirements, notices, acknowledgements and the facts on the program's public page.

## Sources reviewed

- CAN OS `e8a513c`: `src/domain/program-offerings.ts`, `src/db/schema/organizations.ts`, `src/db/schema/program-publications.ts`, `src/modules/programs/program-launch-service.ts`, `src/domain/marketing-package-v61.ts`.
- Brentwood `402b69d`: `apps/reference/program-create-setup.tsx`, `apps/reference/program-plan-state.ts`, `apps/reference/ecosystem-state.ts`.
- Becomuna `49e09fa`: `packages/database/schema/schema.sql` (programs, offerings, deployments, classes, requirements), `forward/0119-class-age-policy.sql`, `apps/api/src/modules/programs/requirement-adoption.ts`, `apps/web/src/lib/offering-structured-data.ts`.

## Ownership notes

Brentwood designs and exports each Program Studio step first; Becomuna adopts the exports. Reuse existing requirements, consent, blueprint versioning and Launch Studio patterns; no parallel requirements engine or workflow store.

## Decisions

See the Decisions section of [SPEC.md](SPEC.md), settled by the product owner on 2026-12-20.
