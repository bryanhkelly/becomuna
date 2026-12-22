# API revision on liveness and deployed state

Date: 2026-12-22. Product owner directed: "do 9,11,12" (11: record the deployed API revision so the release-before-migration rule can be checked).

## Meaningful changes

- `GET /api/v1/health/live` adds `revision` when the host supplies a valid commit (`BECOMUNA_REVISION`, else Render's `RENDER_GIT_COMMIT`); otherwise the response is unchanged.
- `npm run deploy:verify` reads it and fails when the live API runs a revision other than the one being verified; an API that does not report one is noted, not failed.
- STATE.json `deployedApi` records what was observable before this: route probes of `https://becomuna.onrender.com` on 2026-12-22 at 13:25 UTC show the 0171 appointment video and 0172 program publication routes but not the 0173 learner journey routes, so it does not run current main.

## Verification

Health tests pass (5), including revision parsing; API typecheck and lint are clean; OpenAPI and SDK regenerated; `docs:check` passes.

## Remaining work

- The live API reports its revision only after a release that includes this change.
- Why the deployed API trails main (Render auto-deploy or a failed build) is the owner's to check in Render.
- The primary ledger shows `0173-learner-journey-notifications` applied at 13:13 UTC on 2026-12-22, while the live API did not yet serve 0173. 0173 changes how existing commands behave, so the API that includes it should be released promptly; its application is recorded by the session that applied it.

## References

- [Build, release and deployment](../../../setup/BUILD-RELEASE-DEPLOYMENT.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
