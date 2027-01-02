# Check levels

The owner asked for levels of checking, because a small fix waited 40 minutes for checks that ran one after another.

## Meaningful changes

- **Four levels.** `none`, `quick`, `standard` and `extensive`. The changed files choose one, and the owner may choose another in the commit message or by hand.
- **`none` for now.** The owner then set pushes to `none` unless a commit asks for more, while integrations are tested. Pull requests still get the level their files call for.
- **Side by side.** The one long job is now ten that run together, with the API workflows in four parts. Every command that ran before still runs at `extensive`.
- **One result.** `verify` passes only when every job of the level passed. A failed, cancelled or unexpectedly skipped job fails it.

## Verification

- `check-level.test.mjs` covers the choice by files, by commit and by hand, and refuses an unknown level. The rule in `verify` was run against passing, failing and skipped results.
- The first run on GitHub is the proof of the jobs themselves.

## Remaining work

- Nothing runs `extensive` on a timetable, so what a lower level skipped stays unproven until someone runs it.

## References

- [Check levels](../../../setup/BUILD-RELEASE-DEPLOYMENT.md#check-levels)
