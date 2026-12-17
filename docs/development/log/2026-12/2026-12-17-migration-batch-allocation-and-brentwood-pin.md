# Migration batch allocation and Brentwood pin

## Meaningful changes

- Owner-directed batch allocation on main, December 17, 2026. Every candidate that was still waiting for a number now has one: ids `0105`–`0112` in the primary migration sequence. The next free id is `0113`.
  - Main's existing numbers stand: `0098` (LiveKit) and `0099` (notification feed) are reserved, and `0100`–`0104` are registered.
  - The waiting candidates were found by checking the definitions in every candidate SQL file against the compiled `schema.sql`. Candidates that earlier migrations already absorbed need no id.
- Brentwood main now has the compatibility props from the unpushed pin `b9a2d5c` (as `ace615e`) and integrates Brentwood PRs #59–#64 at `c6f3a7e`. Becomuna now pins a library build of that exact pushed, clean revision on Node 24.24.0. This replaces the Node 22 build of `fbaea9d`.

## Verification

- Brentwood's installed-package smoke passed for the typed consumer and the browser workflow at 320 and 1280 px.
- In Becomuna, `brentwood:check`, `brentwood:test`, `brentwood:audit` (no violations), the web typecheck and `build:web` passed.

## Remaining work

- `ciRunId` is null. Brentwood's main CI uploads `candidate-staging` only when the job succeeds, and its visual gate fails until the owner approves the changed views.
- The package version is still `1.0.0-alpha.1`. Bumping it belongs to the changesets release, which needs owner approval of the pending changesets.
- Merged branches could not be deleted because the session proxy refuses ref deletion.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- `apps/web/vendor/provenance.json`
