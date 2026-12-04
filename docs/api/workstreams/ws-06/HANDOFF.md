# WS-06 handoff

## Phase 03 status (2026-12-04)

Integrated on `main` as `0015-ws06-launch` (branch-era documents called it `0010-ws06-launch`); the artifact SHA-256 is `48f9fab1cd670ceb4a34231e01e12aecee246b639acd20fb91f2193389df1204`. `registerLaunchRoutes` is registered in `apps/api/src/app.ts` and the 39 launch operations are in the 265-operation OpenAPI document.

- Evidence: `launch-workflows.test.ts` passed in exact-head [verify 47300476087](https://github.com/bryanhkelly/becomuna/actions/runs/47300476087) at `909cc11`. Primary `becomuna_v1` is through `0009`; `0015` is verified on disposable PostgreSQL and isolated Neon `br-odd-paper-bezg6tnb` only.
- Correction: the scenario-register statement that `registerInstructionDeliveryRoutes` was not activated is obsolete; WS-03 delivery is integrated (`0014-instruction-delivery`).
- School and first-session evidence: the launch journey reaches the first active learner enrollment but does not schedule a first session, and no formal-school launch journey exists in the committed suites. Both are open combined-acceptance gaps, not completed claims.
- Remaining external items are unchanged: domain ownership verification, provider-backed communication execution (WS-07) and rendering (Brentwood/application).

## Branch and scope

- Branch: `ws-06-task-slice`
- Pull request: #12
- Coordinator migration: `0015-ws06-launch`
- API module: `apps/api/src/modules/launch`

The branch owns the complete bounded Launch Studio lifecycle without screens. Site/team ownership remains WS-01, enrollment remains WS-02, delivery remains WS-03, communication execution remains WS-07, and entitlement remains WS-08.

## Implemented contracts

Task and requirement/evidence contracts are reusable by WS-07 and WS-08. Qualification, operating authorization, publication and enrollment remain distinct decisions. Brand and website revisions are immutable after publication. Preview uses a revocable purpose token. Public resolution reads only active publication snapshots. Go Link resolution accepts only relative, active and unexpired destinations.

Seven website template metadata contracts are installed by migration. The API returns content/metadata only; Brentwood or application rendering is outside WS-06.

## Verification

The original branch passed formatting, compilation, architecture, generated contract/SDK, deterministic schema compilation, fresh migration, migration equivalence, and the bounded WS-06 journey. WS06-02 and WS06-03 passed through that journey; combined WS-00 acceptance remains the authority for final API-E2E-08 status. The coordinator must rerun the exact combined source, including the retained school and first-session seams. See the scenario register for exact readback and concrete limitations.

No primary `becomuna_v1` migration or live provider action is performed by this branch. WS-00 controls primary advancement and coordinated combined-main acceptance. Domain-name requests remain `pending` until independent provider ownership evidence exists; the API never fabricates a verified domain or public resolver result.

The branch evidence includes the bounded launch, publication, and enrollment path. Exact combined-main first-session acceptance and all downstream integration tests remain coordinator gates, not claims of this domain branch.
