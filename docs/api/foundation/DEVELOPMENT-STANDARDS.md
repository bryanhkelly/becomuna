# Development standards

These rules apply to every later API change.

- Node 24.22.1 and the existing TypeScript, ESLint, and Prettier settings stay in force.
- One Fastify application serves `/api/v1`. Register a module from `apps/api/src/app.ts`. Do not create a second host.
- A module owns `routes.ts`, `service.ts`, and `repository.ts`. Routes call the service. The service owns decisions. The repository only calls approved SQL functions. Routes do not import a repository or `pg`. Modules do not import another module. Foundation code does not import modules.
- Protected work uses `database.run`. The runtime login is `becomuna_api_runtime`. The transaction sets `LOCAL ROLE becomuna_app` and, after the session is resolved, `set_config('becomuna.actor_person_id', actor, true)`. The actor is the authenticated person, never a represented dependent.
- Writes that require the caller's own authority call `requireSelfContext` first. A delegated context returns 403 `context_required`.
- Commands use the existing `becomuna_auth` functions. New database behavior is a security-definer function in `api_foundation.sql`, compiled into `schema.sql`, and replayed by the next forward migration. Do not edit the `0001-v047` hashes.
- Idempotency keys are client-supplied. The server derives the command ids. A repeated key with the same payload replays. A repeated key with a different payload conflicts. Expected head is concurrency, not idempotency.
- Money and points cross the API as decimal strings.
- Collections return `{ items, nextCursor }`. The cursor is the ordering key of the projection, not a display id.
- Errors return `{ code, message, correlationId, details? }`. Missing authentication is 401 `unauthenticated`. A known denial is 403 `forbidden`. An invisible resource is 404 `not_found`. A stale head is 409 `conflict_revision`.
- Generate the OpenAPI document and SDK. Do not hand-edit `openapi.json` or `packages/sdk/src/generated/schema.ts`.
- Do not import Brentwood from the API or SDK.
- Tests that mutate a database require `BECOMUNA_DISPOSABLE=1` and a `becomuna_test_` name. They refuse `becomuna_v1`, `becomuna_dev`, and `becomuna_integration`.
