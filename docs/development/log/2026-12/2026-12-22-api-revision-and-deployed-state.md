# API revision on liveness and deployed state (2026-12-22)

## Changes

- `GET /api/v1/health/live` adds `revision` when the host supplies a valid commit (`BECOMUNA_REVISION`, else Render's `RENDER_GIT_COMMIT`); otherwise the response is unchanged.
- `npm run deploy:verify` reads it and fails when the live API runs a revision other than the one being verified; an API that does not report one is noted, not failed.
- STATE.json `deployedApi` records what was observable before this: route probes of the live API on 2026-12-22 at 13:25 UTC show the 0171 and 0172 routes but not the 0173 routes, so it does not run current main.

## Evidence

Health tests pass (5), including revision parsing; API typecheck and lint are clean; OpenAPI and SDK regenerated.

## Limitations

The live API reports its revision only after a release that includes this change. Why the deployed API trails main (Render auto-deploy or a failed build) is the owner's to check in Render. 0173 changes how existing commands behave, so the API that includes it should be released before 0173 is applied to primary.
