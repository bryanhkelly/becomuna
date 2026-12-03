# Development standards

These rules apply to every later API change.

- Node 24.22.1 and the existing TypeScript, ESLint, and Prettier settings stay in force.
- One Fastify application serves `/api/v1`. Register a module from `apps/api/src/app.ts`. Do not create a second host.
- A module owns `routes.ts`, `service.ts`, and `repository.ts`. Routes call the service. The service owns decisions. The repository only calls approved SQL functions. Routes do not import a repository or `pg`. Modules do not import another module. Foundation code does not import modules.
- Protected work uses `database.run`. The runtime login is `becomuna_api_runtime`. The transaction sets `LOCAL ROLE becomuna_app` and, after the session is resolved, `set_config('becomuna.actor_person_id', actor, true)`. The actor is the authenticated person. Selecting a represented person does not change the actor.
- A session separates the authenticated actor, the represented person, and the workspace. The workspace is an organization, operation, and site derived from the actor’s role assignments. One organization is resolved. More than one returns `selection_required` until `X-Becomuna-Organization` names an organization the actor already holds. That header is not an actor override.
- Commands that the database attributes to the authenticated person call `requireCommandAttribution`. The open context must be that person’s own context, and the other person is named as the subject of the operation. A parent books a conference for a child in the parent’s own context; guardian authority authorizes the child. Representation never becomes impersonation. A command attempted while the open context represents someone else returns 403 `context_required`.
- Commands use the existing `becomuna_auth` functions. Foundation behavior stays in `api_foundation.sql` and `0002-api-foundation`. Later commands, including programs enrollment, are new security-definer functions in a forward file such as `programs_enrollment.sql`, compiled into `schema.sql`, and applied by the next migration (`0003-programs-enrollment`) in the same transaction as its ledger row. `0001-v047` applies the immutable historical schema artifact and records that artifact’s hashes. Do not edit `0001` or `0002` or their hashes. The runner verifies checksums before SQL, skips a matching migration, and rejects a mismatch before execution.
- Idempotency keys are client-supplied. The server derives the command ids. A repeated key with the same payload replays. A repeated key with a different payload conflicts. Expected head is concurrency, not idempotency.
- Money and points cross the API as decimal strings.
- Collections return `{ items, nextCursor }`. The cursor is the ordering key of the projection, not a display id.
- Errors return `{ code, message, correlationId, details? }`. Missing authentication is 401 `unauthenticated`. A known denial is 403 `forbidden`. An invisible resource is 404 `not_found`. A stale head is 409 `conflict_revision`.
- Generate the OpenAPI document and SDK. Do not hand-edit `openapi.json` or `packages/sdk/src/generated/schema.ts`.
- Do not import Brentwood from the API or SDK.
- Tests that mutate a database require `BECOMUNA_DISPOSABLE=1` and a `becomuna_test_` name. They refuse `becomuna_v1`, `becomuna_dev`, and `becomuna_integration`.
