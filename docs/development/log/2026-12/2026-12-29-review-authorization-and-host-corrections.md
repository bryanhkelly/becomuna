# Harden guardian messaging and hosted page delivery; stage privileged-role eligibility

Base revision: `2b8987b016ba124e43932253bea3513b7fb2b848`.

## Meaningful changes

- Revalidate the dependent relationship and authority while reading a child's messages. Do not retain stale protected thread or message results after failed reads; bind the report form to its original conversation.
- Normalize hosted search to the renderer's 160-character query limit. Keep generated detail pages out of global footer navigation and identify a page's inquiry form explicitly. Reject malformed explicit selectors even when just one public form exists. With multiple published public forms, do not choose the first arbitrarily.
- Owner-authorized WS-00 coordination hold for next migration 0243. Add unregistered SQL and scenario candidates requiring positive consistent organization-local adult birth-date evidence for new safeguarding, health, support and finance assignments, without broadening helper execution. Preserve existing replay and audit behavior. This is record-based eligibility, not external identity verification.

## Verification

Nine focused host-page and inquiry-bridge tests passed using source copied from the exact base revision. Both required GitHub jobs passed on the initial candidate `bdc6cf9f1a26b7e51c628121ee484a74f006a87e` ([run 52542090150](https://github.com/bryanhkelly/becomuna/actions/runs/52542090150)). Main advanced; the reconciled candidate includes its changes without touching overlapping files. The role scenario passed on an isolated PostgreSQL 19 catalog and is now wired into PostgreSQL 18 fresh and historical-chain acceptance within a rollback transaction. Its results remain pending on the new revision. The new SQL scenario and web interaction require full acceptance; PostgreSQL 18 acceptance, generated schema equivalence, integration tests and exact revision CI have not yet been verified.

## Remaining work

- Register the migration only after the predecessor/sequence, isolated PostgreSQL 18 scenario, full regression and independent acceptance gates. Assess existing privileged assignments and legitimate adult onboarding without recorded birth dates; no production application is authorized by this reservation.
- Test revocation, route switching, and failed read behavior in the integrated guardian browser journey.
- Coordinate the renderer metadata, independent package verification and exact promotion with Website Templates. Published pins are unchanged.
- Complete study-group policy presentation, host workflow acceptance and the remaining cross-repository release verification separately.

## References

- Owner-authorized coordination: https://github.com/bryanhkelly/becomuna/issues/119#issuecomment-8188621236
- Base revision: https://github.com/bryanhkelly/becomuna/commit/2b8987b016ba124e43932253bea3513b7fb2b848
