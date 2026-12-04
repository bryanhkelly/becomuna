# WS-06 handoff

## Branch and scope

- Branch: `ws-06-task-slice`
- Pull request: #12
- Migration candidate: `0010-ws06-launch`
- API module: `apps/api/src/modules/launch`

The branch owns the complete bounded Launch Studio lifecycle without screens. Site/team ownership remains WS-01, enrollment remains WS-02, delivery remains WS-03, communication execution remains WS-07, and entitlement remains WS-08.

## Implemented contracts

Task and requirement/evidence contracts are reusable by WS-07 and WS-08. Qualification, operating authorization, publication and enrollment remain distinct decisions. Brand and website revisions are immutable after publication. Preview uses a revocable purpose token. Public resolution reads only active publication snapshots. Go Link resolution accepts only relative, active and unexpired destinations.

Seven website template metadata contracts are installed by migration. The API returns content/metadata only; Brentwood or application rendering is outside WS-06.

## Verification

Formatting, compilation, architecture, generated contract/SDK, deterministic schema compilation, fresh migration, migration equivalence and API-E2E-08 pass. WS06-02 and WS06-03 pass through the same journey; WS06-04 has verified the community path and retains a combined-integration school seam. See the scenario register for exact readback and concrete limitations.

No primary `becomuna_v1` migration or live provider action is performed by this branch. WS-00 controls primary advancement and coordinated combined-main acceptance. First scheduled session remains blocked on WS-03 activation of its existing delivery routes; WS-06 neither duplicates that module nor creates a bypass.

The full `test:integration` invocation passed API-E2E-08 and WS-01, then failed in pre-existing WS-02/reference assertions that expect LF from `psql`; this Windows execution returns CRLF. The downstream WS-03 first-session route remains unregistered at the combined baseline. These limitations are separate from the green WS-06 journey and do not weaken its authorization or persistence assertions.
