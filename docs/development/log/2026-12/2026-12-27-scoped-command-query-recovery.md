# Scoped administration commands and read-only query recovery

## Meaningful changes

- Bind administration mutation activations to draft identity, isolate stale feedback, and keep unresolved same-payload retry keys within the same mounted form and authenticated epoch. Use the mutation's accepted result as the command receipt.
- Expose typed resource invalidation and opt-in retained data for known transient read failures. Dashboard workspace and highlights adopt the retained-state presentation. Authorization/unknown failures discard data; legacy consumers remain fail-closed on errors.
- Correct falsey SDK response handling.

## Verification

- Targeted current-source tests: 18 passing (administration form, mutation lifecycle, shared query resource and query state), run with `node --import tsx --test` using existing local dependencies and the current SDK source. Exact full-repository checkout was unavailable in this environment. Full canonical CI and independent review remain required.
- Base: `a04e8daa5c9dde99a4749ecdfb331f59213b211d`.

## Remaining work

Exact-revision canonical checks and integration, wider read-only consumer rollout, remaining route/composition consolidation and cross-repository acceptance. No migrations or production changes.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
