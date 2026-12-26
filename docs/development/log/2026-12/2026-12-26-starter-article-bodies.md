# Starter website article bodies

Date: 2026-12-26. Product owner asked for the remaining template and engine recommendations to be made on main. Launch Studio screens are unchanged.

## Meaningful changes

`compileStudioWebsite` reads page intents and titles from `apps/web/src/lib/launch-starter-copy.json`, the same starter page set as Website Templates. Authored welcome, about, vision, community story and contact text is saved as article body as well as summary, so a saved draft still restores. About no longer repeats its text as a page description.

The production renderer pin remains 1.17.0. This change does not vendor 1.19.0 and does not add a migration.

## Verification

`npm run typecheck -w @becomuna/web` passed. `npm test -w @becomuna/web`: 393/393. Prettier check passed for the changed web files. `npm run docs:check`: 0 errors.

## Remaining work

Adopting reference 1.19.0 requires a coordinator-allocated migration after 0186 and a catalog reinstall. Draft preview still does not bind live offerings, because the existing offerings read requires a published hostname. Tenant media remains unbound.

## References

- `apps/web/src/lib/website-studio.ts`
- `apps/web/src/lib/launch-starter-copy.json`
- [Website Templates public copy renderer](https://github.com/bryanhkelly/website-templates)
