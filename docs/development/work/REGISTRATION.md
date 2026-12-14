# WS-REGISTRATION: Recover registration consent and readback

Status, dependencies and coordination live in [STATE.json](../STATE.json). Follow [AGENTS.md](../../../AGENTS.md) and inspect existing work before implementation.

## Outcome

Recover #72 and preserve canonical consent, stable retry identity, registration readback, enrollment and placement history. Do not create another registration engine.

## Acceptance

Exercise self and authorized guardian registration, required consent, capacity races, replay, waitlist and enrollment recovery. Verify persisted receipt and correct readback after refresh or interrupted request.

## Integration status

The recovered migrations are on main and are ledger-verified on primary through 0070 as of December 14; this does not close remaining browser and operational acceptance. #72 is reconciled as migration 0061 with API acceptance and the canonical registration page; see the [2026-12-06 log](../log/2026-12/2026-12-06-consolidation-reconciliation.md). Remaining: guardian registration acceptance and browser mutation acceptance of consent, waitlist and enrollment recovery.

Record actual acceptance and remaining limitations in the development log. Do not claim completion from source presence.
