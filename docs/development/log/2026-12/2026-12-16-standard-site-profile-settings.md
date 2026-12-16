# Standard site profile settings — 2026-12-16

## Scope

Owner-directed standard site administration, without a Launch Studio prerequisite. Integration baseline `45d373d8e8cbbbd460adc5d6fc0531e064e8d9d6`. Standard settings UI is independently being verified in PR #195.

## Meaningful changes

- Candidate SQL `packages/database/schema/candidates/site-profile-settings.sql` (commit `dbe30b7aec96e0c0da545aa372f402f420709bc9`) reads the existing site and organization records, including the current friendly URL identities and stored address.
- Updates site display name and timezone only, using the canonical exact-site manager capability and session checks, exact organization/site scope, row lock, optimistic profile revision and expected state, command replay and persisted domain/audit evidence. No new settings store, site type change, lifecycle transition or address-format assumption.
- Disposable scenario in commit `4786553cad4b52bea135c744f564228f9eea29f0`; registered in runner commit `ac9e8d2b4b4a53f14d505d4ebb4535723e08fde0`. Covers readback, identical replay, conflicting replay, stale edit, invalid timezone, mismatched session, cross-organization denial and isolation from a sibling site. Follow-up commits d74a1e0 and 7a55f57 explicitly allow delegated site managers to edit only their assigned site, and exercise sibling-site read/write denial.

## Verification

Implementation only; canonical same-head CI and independent acceptance pending. Candidate functions are installed and rolled back only by a disposable rehearsal. No numbered migration allocated, generated SDK changed, live API enabled or primary database updated.

## Remaining work

Coordinate migration allocation and review, activate the canonical owning API and generate OpenAPI/SDK, then wire the general settings form and Launch Studio to the same commands. Institution-level profile, contact/address editing, branding, policies and operational settings must use their established domain contracts, rather than a generic key/value store. SHCU still requires an authorized production establishment transaction; synthetic fixtures are not production evidence.

## References

- [Ecosystem integration](../../intake/ecosystem-stabilization/EXECUTION-BRIEF.md)
- [SHCU scenario](../../../scenarios/03-SOUTH-HAYWARD-UNIVERSITY.md)
