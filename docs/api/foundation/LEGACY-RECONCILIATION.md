# Legacy reconciliation

## CAN OS

The repository `bryanhkelly/can-os` was readable. Two revisions were compared from GitHub history without copying that tree into Becomuna.

| Revision       | Commit                                     | What it is                                                                                                                               |
| -------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Pre-OpenAPI    | `cfd7346d5ab1e11a6f2714f52e4a227874dce862` | 2026-11-28 08:53 America/Los_Angeles. Parent of the first commit whose message and tree introduce OpenAPI. Its tree has no OpenAPI path. |
| OpenAPI client | `f31dfc8de22c1f06840193359126b632c355c6c4` | Generates a typed client from the executable document and adds a second browser projection.                                              |
| Final anchor   | `e8a513cded5e3140551f92e2ef464444b49f3324` | 2026-12-02 04:08 America/Los_Angeles. Retires FullFlow and keeps school operations on main.                                              |

Kept from that history: one HTTP API, code-first OpenAPI, `openapi-fetch`, opaque sessions, and native Classes for both credit and noncredit work.

Not restored: FullFlow, Sections, Class Versions, a separate noncredit gradebook, a browser SDK beside the server SDK, and direct table access from clients.

## Current Becomuna repository

The canonical schema, migration ledger, authorization functions, and command functions in `packages/database` remain the business rules. The API calls those functions. It does not reimplement grading, booking, or invoice math.

## Deployed Neon database

On December 3, 2026 at 7:36 AM Pacific Time, isolated branch `api-foundation-0002-verify` (`br-wispy-silence-bewrqjpq`) was created from `br-quiet-surf-bedh51zp`. Its `becomuna_v1` already matched `0001-v047`. The runner skipped that baseline and applied only `0002-api-foundation`, recording schema `0a500e5bd29a`. A second run skipped both versions. The 16 scenario files and four concurrency races passed on that branch’s `becomuna_test_core`. The same forward migration was then applied to primary `becomuna_v1`. No baseline DDL was replayed and no database was reset. HTTP reference workflows were verified locally against this migration because the Neon runtime login is project-scoped and the harness must not change its password. Live identity-provider acceptance remains open.

## Brentwood

The web app consumes the immutable tarball `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`, package `@becomuna/brentwood` `1.0.0-alpha.1`, source `c47d407dab84e714c7955c5b8bf28b51920da61a`, recorded in `docs/setup/source-lock.json`. The API and SDK do not import it. No screen work starts in this foundation.
