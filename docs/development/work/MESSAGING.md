# WS-MESSAGING: Reconcile internal messaging

Status, dependencies and coordination live in [STATE.json](../STATE.json). Follow [AGENTS.md](../../../AGENTS.md) and inspect existing work before implementation.

## Outcome

Reconcile diagnostic PR #84 against migration 0056 and the single communication engine. Preserve Class, lesson and Study Group context and distinct membership/read-state authorization. Recover missing consumer and reporting wiring selectively.

## Acceptance

Verify contextual threads, ordered replies, read state, moderation, revoked access, study group integration and tenant denial. Isolate COM and REF fixtures rather than using suite order to conceal interference.

Record actual acceptance and remaining limitations in the development log. Do not claim completion from source presence.
