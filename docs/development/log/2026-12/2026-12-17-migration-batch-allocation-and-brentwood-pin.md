# Migration batch allocation and Brentwood pin, December 17, 2026

Owner-directed coordination on main.

## Migration allocation

Every candidate that was still waiting for a number now has one: ids `0105`–`0112` in [the primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md). The next free id is `0113`. Main's existing numbers stand: `0098` LiveKit and `0099` notification feed reserved, with `0100`–`0104` registered. To find the waiting candidates, the definitions in every candidate SQL file were checked against the compiled `schema.sql`. Candidates that are already absorbed by earlier migrations need no id.

## Brentwood pin

Brentwood main now contains the compatibility props from the old unpushed pin `b9a2d5c` (`ace615e`), and Brentwood PRs #59–#64 are integrated at `c6f3a7e`. Becomuna now pins a library build of that exact pushed, clean revision on Node 24.24.0. The installed-package smoke passed, covering the typed consumer and the browser workflow at 320 and 1280 px. `brentwood:check`, `brentwood:test`, `brentwood:audit` (no violations), web typecheck and `build:web` passed here.

## Limitations

- `ciRunId` is null. Brentwood's main CI uploads `candidate-staging` only when the job succeeds, and its visual gate fails until the owner approves the changed views.
- The package version is still `1.0.0-alpha.1`. A bump belongs to the changesets release, which needs owner approval of the pending changesets.
- Merged branches could not be deleted, because the session proxy refuses ref deletion.
