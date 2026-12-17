# Main integration of open pull requests and primary migration through 0096

**Revision:** main `8d2d1f8e` (fast-forward from `7a90fa76`), then this record.

## Meaningful changes

- Owner directed that open pull requests be closed with their good code on main and that development continue on main.
- Merged as authored: #186, #188, #189, #191, #203, #209, #214, #215, #216, #236, #237, #238, #239, #240, #242.
- #207 merged with its migration renumbered to `0096-institutional-administration` (unchanged forward artifact, wrapper requiring the 0095 ledger row, current model pin). The LiveKit reservation from #237 moved to `0097`.
- Ported from branches built on pre-consolidation history: #145 (AI provider toolkit amendment), #131 (lesson design gate), #114 (adult learning compiler checkpoint) and the program requirement rehearsal files from #147. Main already carried newer versions of #147's admission routes and tests.
- #226–#233 were already on main as `761103a0`.
- Dependabot versions applied directly: setup-python v7 (#107), @fastify/cors 11.4.3 (#112), jsdom 31.0.1 (#111), development tools group (#133). ESLint 10 (#109, #110) stays with deferred WS-TOOLCHAIN.
- The website-templates composition renderer (reference release 1.15.0) became the canonical renderer for `becomuna-website-pack/v2` beside the frozen 0.1.0 renderer; see `2026-12-17-canonical-composition-renderer.md`. #174's release payload validation and install dry run were ported; its edits to frozen 0076 were not.
- SHCU production setup script added; see `2026-12-17-shcu-production-setup.md`.
- Integration repairs: formatting, a Stripe test URL lint error, the Classroom Connect browser fixture operation, the activity route policy for the personal calendar event route, the bounded roster query type, the 0095 assertions moved out of the reporting replay of `sessions.sql`, instruction design job limits raised to match the lesson design task, and the adult learning color error.

## Verification

- A local replica of the CI `verify` job (PostgreSQL 18.7, Node 24.22.1; Python 3.13 instead of the pinned 3.11, so `npm run init` was skipped) passed every step through `npm run smoke` at `b927abb6` plus the later instruction-job fix. After the renderer, SHCU and #114 merges it passed through `npm test` and the renderer tests; integration tests were stopped at owner request. `browser-regression` and the PDF steps did not run locally.
- Canonical CI on main is the acceptance record for this revision.
- Primary `becomuna_v1` now records 96 migrations through `0096-institutional-administration`; see the December 17 checkpoint in `docs/api/phases/PRIMARY-MIGRATION-SEQUENCE.md`.

## Remaining work

- SHCU is not yet configured in production: every organization command requires the owner's authenticated session, and publication requires a second SHCU administrator's review.
- v2 template packs cannot be registered until a successor to `ws06_register_installed_template_pack` accepts `becomuna-website-pack/v2`.
- Canonical CI on `aa225cf5` failed this record's section check and a browser regression heading lookup that that became ambiguous because the session page now also renders the plan title inside its classroom presentation region; both were repaired on main.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [SHCU production setup](2026-12-17-shcu-production-setup.md)
- [Canonical composition renderer](2026-12-17-canonical-composition-renderer.md)
- [Development coordination](../../README.md)
