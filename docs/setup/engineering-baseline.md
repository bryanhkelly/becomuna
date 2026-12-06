# Engineering baseline

**Historical engineering foundation.** The health-only host, dependency and deployment descriptions below record initial setup, not the current application. Use [build and release guidance](BUILD-RELEASE-DEPLOYMENT.md) and the [consolidation checkpoint](../engineering/CONSOLIDATION-CHECKPOINT.md) for subsequent evidence. Current package manifests and runtime configuration govern actual versions and dependencies.

## Toolchain

The workspace pins Node 24.22.1 and npm 11.19.1 in the local/runtime metadata and GitHub Actions. Python 3.11.18 is pinned for the imported compiler and verification scripts. That patch is available on the current GitHub-hosted Ubuntu image. Dependency versions are exact and `package-lock.json` is the only install resolution.

## Boundaries

The monorepo uses npm workspaces and ESM. Backend code cannot import the Brentwood package because the dependency exists only in `apps/web`. Becomuna owns the canonical database tree, while contracts and SDK packages consume the API contract rather than implementation internals.

## HTTP baseline

The API is a strict TypeScript Fastify 5 host. Setup operations are:

- `GET /api/v1/health/live`
- `GET /api/v1/health/ready`

The host validates environment configuration, emits redacted structured logs, propagates or creates a request correlation ID, and maps invalid requests and unexpected failures consistently. Readiness currently reports no external dependencies because the setup host intentionally has none; database readiness must be added only when a real required dependency is integrated.

## Contract and SDK

The OpenAPI source is code-first from Fastify route schemas. `contracts:check` regenerates the document in memory and compares bytes. `openapi-typescript` derives SDK request/response types from that document, and `sdk:check` performs a byte comparison against a fresh generation.

The smoke command starts the built API on an ephemeral setup port and calls both real health operations through the generated SDK.

## Environment

Names and non-secret examples are in `.env.example`. Real credentials belong in GitHub secrets or an approved secret manager. Builds and setup smoke do not require credentials.

`db:migrate` requires both an explicit migration connection and a second confirmation variable. It invokes `psql` with `ON_ERROR_STOP=1` and the canonical append-only migration. It provides no destructive reset or rollback automation.

## Deployment

No production host, worker, queue, or deployment target is selected. The Fastify process is container- and process-manager agnostic. Hosting, scaling, observability backend, and production database connection strategy remain deployment decisions.

## Verification

Becomuna run [47118632068](https://github.com/bryanhkelly/becomuna/actions/runs/47118632068)
is green after migration reconciliation. It completed fresh installation,
lint, format, typecheck, deterministic generation, PostgreSQL 18.7 catalog comparison,
16 registered database scenarios plus concurrency, initial migration and history verification,
synthetic seed, package builds, OpenAPI/SDK drift, API tests and live generated-SDK smoke.
