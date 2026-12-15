# Launch Studio M3 — Scenario A disposable integration slice

## Revision

`cursor/launch-studio-m2-m3-completion-a00f` (same PR as M2 platform install).

## Meaningful changes

- Added `apps/api/tests/integration/launch-versioned-website.test.ts` (`API-E2E-09`): disposable journey using the **committed** operator-approved release under `packages/website-renderer/releases/candidate-portfolio-v0.1.0` (not runtime synthesis from `fixtures.json`). Covers platform install, launch `website_brand` brief through approval, `createWebsiteRevisionFromBrief`, renderer preview, independent approval, publication, decision protection, republish, and history.
- Shared harness: `apps/api/tests/integration/support/disposable-launch-harness.ts` and `pinned-template-release.ts`.

## Scenario ledger mapping (partial)

| Gate  | Covered in this test |
| ----- | -------------------- |
| W-A04 | Approved brief compile via from-brief; generation readiness via workspace gates |
| W-A05 | Preview grant + `renderedWebsite` projection for installed pack |
| W-A06 | Independent approval, publish, live hostname readback, second publication retained in history |
| W-A08 | Decision-protected `hero.headline` edit rejected; non-protected `hero.summary` amend + recompile |

Not claimed: W-A01 multi-tenant parity, W-A07 stale/concurrent denial matrix, W-A09 media generation, browser acceptance.

## Verification

- Intended: `BECOMUNA_DISPOSABLE=1` on the canonical `verify` job, including `launch-versioned-website.test.ts` and `packages/website-renderer/release.test.mjs` pinned portfolio case.

## Remaining work

- Expand Scenario A to W-A01 two-institution parity, W-A07 concurrency denials, and browser regression on production build.
- Wire any remaining web authoring paths only through existing versioned components.

## References

- [PR #174](https://github.com/bryanhkelly/becomuna/pull/174)
- [MILESTONES.md](../../intake/launch-studio/MILESTONES.md) W-A01–W-A08
- `packages/website-renderer/releases/candidate-portfolio-v0.1.0/`
- `apps/api/tests/integration/launch-versioned-website.test.ts`