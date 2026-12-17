# December 17, 2026 — Coordination reset

Source reviewed: main `5df2701774c04beea8a76dc95159982e4c2dc4e9`. The product owner directed a controlled engineering reset while implementation agents are paused: reconcile coordination records, inventory branches and establish a shared baseline before feature work resumes.

## Meaningful changes

- STATE.json gains a `baseline` record (main revision, CI result, primary ledger) as the shared starting point for every agent.
- Every work record's `pullRequests` list is cleared. All 34 referenced PRs, and deferred #99, are closed; none were open. Closed history stays in Git and this entry.
- Every active and queued note is restated against verified facts: what is on main and primary, what remains, and what must not be rebuilt. Stale "primary pending" and "awaits 0071/0072" claims are removed. Owners and specifications are unchanged.
- Corrected undated stale primary claims in the Classroom Connect, Session Activity and Calendar work records, and added ledger evidence to the primary migration sequence.
- Removed the `WorkspaceShell` `eyebrow` from seven pages (overview, enrollments, curriculum, classes, completion, catalog, deployments). It showed internal phase codes such as "APP-02 / Catalog". Brentwood's header boundary check forbids that prop, and Brentwood main drops it from `WorkspaceShell`. The prop is optional, so this works with the current pinned archive and prepares the next promotion.
- STATE.json names the integration coordinator: the product owner holds authority over migration numbering and primary application, OpenAPI/SDK generation, shell/identity/authorization, the Brentwood pin, the shared renderer and cross-repository merges. A delegate acts only when named there.
- Removed 122 obsolete branches after archiving the 39 that never merged directly as `archive/<branch>` tags (run by the owner; four branches remain: main, this session branch and the two #174 branches).
- Recorded the one piece of closed-PR work not yet on main: the Launch Studio template install route, service and integration tests from #174 (see Remaining work).

## Verification

- GitHub: zero open PRs. Of the PRs STATE referenced, 25 merged and 9 closed unmerged (#114, #165, #173, #226, #228–#233); each closed one has a recovery comment naming its main commit (`761103a0`, `8d2d1f8e`, `0c375a56`) or its successor.
- Canonical CI on `5df2701`: `verify` and `browser-regression` both succeeded.
- Primary `becomuna_v1` (Neon `br-quiet-surf-bedh51zp`), read-only: 106 ledger rows through `0106-notification-feed`, last applied 14:09:42 UTC. The digest of all version, schema and model checksums equals the digest computed from main's manifest (`744c85eb10df43d9564842f1b90ef24e`).
- Branch inventory against full (unshallowed) history, 124 non-main branches:
  - 83 have tips already contained in main.
  - 5 closed-unmerged branches are absorbed: merging them into main changes nothing (#131, #145, #152, #155, #170).
  - 19 had their PR squash-merged with no commits after the merge.
  - 13 closed-unmerged branches (#114, #147, #165, #166, #173, #175, #226, #228–#233) have recovery comments naming the main commit or successor that carries their content.
  - #140 was superseded by merged #141, and all its files are on main.
  - `dependabot/npm_and_yarn/eslint/js-10.0.1` (#109) is a declined toolchain bump under deferred WS-TOOLCHAIN.
  - `cursor/launch-studio-m2-m3-completion-a00f` (#174) and `claude/clever-euler-r6p0z4` (no PR; it merges #174 and #175) contain unrecovered work; #174's recovery comment confirms only part was ported. Eleven files are absent from main: `website-template-install.test.ts`, `launch-versioned-website.test.ts`, two integration support harnesses, the candidate portfolio v0.1.0 release fixtures and two M2/M3 log entries.
- Post-cleanup readback: 4 remote branches; 39 `archive/` tags, each at the verified tip; main and both preserved branches unchanged.

## Remaining work

- Recover the #174 install route, service and tests onto main with a successor migration after 0106 (never edit frozen 0076). Preserve `cursor/launch-studio-m2-m3-completion-a00f` until then.
- The product owner confirmed authorizing the application of `0098`–`0106` to primary. The ledger matches; catalog and privilege readback for that application are not recorded.
- Brentwood CI is red (architecture violations and bundle budgets); Website Templates CI and open PR, and SHCU integration and deployment smoke tests, are not verified here. The cross-repository release checkpoint needs those heads.
- Becomuna still passes `eyebrow` to `PageHeader` on about ten screens. Brentwood still accepts it there, but the same rule disfavors it.
- Ledger and CI evidence are not feature acceptance; each workstream's acceptance remains as stated in its record.

## References

- [STATE.json](../../STATE.json)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Baseline recovery](2026-12-17-baseline-recovery.md)
- [Stabilization work](../../work/ECOSYSTEM-STABILIZATION.md)
