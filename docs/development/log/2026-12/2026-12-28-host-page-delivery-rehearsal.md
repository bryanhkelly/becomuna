# Authorized host page delivery rehearsal

Owner-authorized candidate preparation only; existing production renderer and Brentwood pins are unchanged.

## Meaningful changes

- Extract canonical published and preview source readers from the launch service. Revision, offerings, time zone and (for the published host candidate) events are read in one read-only serializable transaction, preventing mixed-revision projections during republication.
- Assemble one host page from an authorized source, using the candidate's exact binder/render dependency, current offering and schedule data, publication-bound inquiry token and authorized media identity. Preserve the authored revision and generated offering detail links. Validate public addresses, keep preview grants out of links and canonical metadata, resolve publication on every request before cache access, and prepare script-free CSP and no-store headers.
- Keep public media authorization separate from rendering. Preview does not expose public asset routes or live inquiry actions. No HTTP route, package pin, registry version, schema or migration changes.

## Verification

- Eight focused host delivery, form replay and media/schedule tests passed.
- One exact offline host page rehearsal against the verified upstream `reference-1.24.0` manifest `eccd22d10a08a552e9d093def8c8b889a039edd5af799ffe859349383ab7b094` passed: canonical home, cache hit, public search, real schedule input, inquiry form, token-free preview and offering detail action. Reproduce with `BECOMUNA_HOST_CANDIDATE_ROOT` set to the independently verified extracted candidate and `node --import tsx --test apps/api/tests/host-page-candidate-rehearsal.test.ts`.
- This is offline synthetic input and does not imply independent release, browser or persisted database acceptance.

## Remaining work

- Approved exact contract binder and artifact promotion, trusted route/origin configuration, scoped preview session transport, actual media geometry/placement authorization, SIS inquiry endpoint rate/body/content controls, and persisted end-to-end acceptance are required before activation. Candidate generated offering details currently appear in reference footer navigation; preserve approved footer behavior during promotion. Existing approved renderer remains the production path.
- Full suite and production migration/deploy are not part of this candidate change.

## References

- [Host delivery](../../../../apps/api/src/modules/launch/host-page-delivery.ts)
- [Launch service](../../../../apps/api/src/modules/launch/service.ts)
- [Boundary tests](../../../../apps/api/tests/host-page-delivery.test.ts)
- [Exact candidate rehearsal](../../../../apps/api/tests/host-page-candidate-rehearsal.test.ts)
- [Prior operational host handoff](2026-12-28-host-inquiry-candidate.md)
