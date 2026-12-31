# No more warning about changes nobody made

Date: 2026-12-31. Base revision `7f360d272`; fixed in `b06169bcb`.

## Meaningful changes

- A form counted as edited when its contents differed from what its starting values would be now. A starting value can move on under an open form: the current minute, or a refreshed record. Leaving the page then asked to discard changes nobody made, on any page with such a form.
- A form now compares with what it opened with, or last saved. `operationDraftEdited` in `apps/web/src/lib/operation-draft.ts` holds the rule for `OperationForm` and `usePageForm`. A recovered draft still counts as unsaved.
- The gradebook browser journey had been given a retry that hid this. The retry is gone.

## Verification

- The gradebook step, repeated on its own, failed about once in twelve before the fix and none in fifty after it.
- A unit test covers a starting time that moves on, an edit, and going back to the first value after a save.

## Remaining work

- Which form on the gradebook page moved was not traced; the rule is fixed for all of them.

## References

- `scripts/gradebook-browser-journey.mjs`, `apps/web/tests/unsaved-changes.test.tsx`
