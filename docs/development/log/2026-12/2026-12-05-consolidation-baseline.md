# December 5, 2026 — consolidation baseline

## Meaningful changes

Integrated the retained Brentwood candidate, shared application infrastructure, migration 0059 transcript snapshots, narrowed attendance API contract and repaired authenticated API workflows. Historical phase 02 and 03 were accepted at 909cc11 and 44751f9; phase 04 remains separately gated.

## Verification

At source revision 23adc30, CI run 47618263453 passed verify and browser-regression. Browser evidence: 10 personas, 43 distinct destinations, 134 persona-route checks. This is isolated source acceptance, not primary migration, full functional scenario acceptance or deployment.

## Remaining work

Use [active development state](../../STATE.json) and the dated [consolidation checkpoint](../../../engineering/CONSOLIDATION-CHECKPOINT.md). Facilitation attendance, scope semantics, registration, messaging and held URL work need reconciliation; historical candidate and owner decisions remain distinct.

## References

- [Reviewed revision](https://github.com/bryanhkelly/becomuna/commit/23adc30f01cea843098a2c6082ea6af96b84d4c0)
- [CI run](https://github.com/bryanhkelly/becomuna/actions/runs/47618263453)
- [PR #104](https://github.com/bryanhkelly/becomuna/pull/104)
- [Historical documentation snapshot](https://github.com/bryanhkelly/becomuna/tree/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs)
