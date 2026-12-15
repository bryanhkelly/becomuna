# December 15, 2026 — Principal session wrappers

## Meaningful changes

Foundation keeps `withPrincipal` internal to `apps/api/src/foundation/context.ts`. Modules import only `withSessionSql`, `withSessionPrincipal`, `withAttributedPrincipal`, or `withWorkspacePrincipal`.

Launch scoped APIs and workspace/intelligence paths use `withAttributedPrincipal`; `requireLaunchScope` checks resource workspace only (attribution is in the wrapper). Study groups use `withAttributedPrincipal` with class scope asserted once.

Architecture analysis bans module imports of `withPrincipal` and of `requireCommandAttribution` outside `safeguarding-intake-service.ts` scope helpers. `scripts/check-architecture.test.mjs` covers both rules.

Operation-scoped SIS and conference reads that only need workspace plus `requireOperationWorkspace` use `withWorkspacePrincipal`. Personal and delegation flows keep `withSessionPrincipal`.

## Verification

`npm run architecture:test` and `npm run architecture:check` on the product tree (local).

## Remaining work

Full `verify` and `browser-regression` not run in this slice. Some module paths still use `withSessionPrincipal` with scope helpers that call `requireAttributedWorkspace`; that remains intentional where the helper owns attribution.

## References

- [API development standards](../../../api/foundation/DEVELOPMENT-STANDARDS.md)
- [Module template](../../../api/foundation/MODULE-TEMPLATE.md)
