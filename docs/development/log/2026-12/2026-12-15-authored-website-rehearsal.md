# Authored website rehearsal

## Meaningful changes

Extend the existing manifest-verified reference bundle rehearsal to accept an optional reviewed authored website/brand pair. Preserve exact upstream synthetic evidence as a prerequisite. Reuse the trusted renderer, website validator, shell validator and static path resolver; report draft digests and per-pack/page/viewport results. Add regression coverage to the existing public renderer CI step. No new renderer, runtime registry, database migration or publication path.

## Verification

Baseline source c805e26a7b24135f93875ed39dd60f3eb136ff38. SHCU draft 00f91302d62c77b309428242d49b9ebfae97afad maps the existing 19 page paths. Candidate test uses a small isolated executable fixture with manifest verification, positive cases and deliberate shell failures; real SHCU bundle evidence is pending the independently reviewed release. Exact canonical CI is required before integration.

## Remaining work

Website Templates reference CI remains blocked before job steps. Obtain reviewed immutable bundle and upstream evidence, execute authored rehearsal, inspect failures, then complete actual renderer adoption and authorized media/action binding. No primary migration or cutover.

## References

- [SHCU draft](https://github.com/bryanhkelly/shcu/blob/main/docs/development/work/shcu-editorial-draft.json)
- [Renderer contract](../../../../packages/website-renderer/README.md)
