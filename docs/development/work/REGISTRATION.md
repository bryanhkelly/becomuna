# WS-REGISTRATION: Recover registration consent and readback

Status, dependencies and coordination live in [STATE.json](../STATE.json). Follow [AGENTS.md](../../../AGENTS.md) and inspect existing work before implementation.

## Outcome

Recover #72 and preserve canonical consent, stable retry identity, registration readback, enrollment and placement history. Do not create another registration engine.

## Acceptance

Exercise self and authorized guardian registration, required consent, capacity races, replay, waitlist and enrollment recovery. Verify persisted receipt and correct readback after refresh or interrupted request.

## Integration status

The recovered migrations are on main and are ledger-verified on primary through 0070 as of December 14; this does not close remaining browser and operational acceptance. #72 is reconciled as migration 0061 with API acceptance and the canonical registration page; see the [2026-12-06 log](../log/2026-12/2026-12-06-consolidation-reconciliation.md). On 2026-12-21 the product owner assigned guardian registration acceptance. Two pieces were added; see the [2026-12-21 log](../log/2026-12/2026-12-21-guardian-registration-acceptance.md):

- the API scenario in `programs-enrollment.test.ts`;
- the guardian flow in the browser regression, on `registration_guardian_browser.sql`.

Remaining: independent acceptance once both run green on main.

Record actual acceptance and remaining limitations in the development log. Do not claim completion from source presence.
