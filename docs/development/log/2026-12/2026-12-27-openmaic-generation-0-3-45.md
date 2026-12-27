# December 27, 2026 — OpenMAIC generation 0.3.45

Product owner directed, December 27: "prepare the OpenMAIC 0.3.45 upgrade". Replaces Dependabot pull request #279, which raised the package without the adapter's version lock and so failed both CI jobs.

## Meaningful changes

- `@openmaic/generation` 0.3.37 to 0.3.45 (exact), with `@openmaic/dsl` 0.13.1 to 0.14.1 as its dependency. `OPENMAIC_GENERATION_VERSION` moves with it, so the adapter accepts the installed version and still reports any other as `unavailable`.
- No adapter logic changes. Evidence digests of new generations name engine 0.3.45.
- `package-lock.json` records the exact versions of `jose`, `playwright`, `vite` and `@types/jsdom` that the manifests ask for; the Dependabot merges had left ranges there. Installed versions are the same.

## Verification

- **Upstream review.** The published packages were compared file by file. The `quiz-content` prompt templates and the quiz generation code are identical. Changes are in slide, video, interactive, 3D and project-planning generation, and the shared JSON parser was refactored to also return the text it parsed.
- **Behavior.** Both versions were run side by side on 60 quiz cases: four outlines with 15 model replies each, including fenced, truncated, empty, malformed and wrong-type replies. Prompts, results and failure reports were identical.
- The replies were authored, not produced by a live model. No provider was called.

## Remaining work

- Nothing in the API calls the adapter yet; only its tests do. Live quality evaluation stays as recorded in the [adapter log](2026-12-10-openmaic-assessment-adapter.md).

## References

- [Open-source toolkit engines](../../../engineering/OPEN-SOURCE-TOOLKIT.md)
