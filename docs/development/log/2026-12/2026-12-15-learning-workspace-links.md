# Discovery and registration workspace handoff

## Meaningful changes

WS-ECOSYSTEM-STABILIZATION on Becomuna main baseline `78c4183f0ec7c3fe74c91ce3f583706c3104ab56`. Discovery links carry the selected institution and operation through sign-in. A confirmed switch uses the session controls in place. Sign-in and invitation acceptance no longer send stale workspace headers. Session expiry clears the previous selection.

## Verification

Local web tests cover link generation, ambiguous selections, unavailable choices, sequential switches and participants without staff roles. The Vite production build used a placeholder API origin. Brentwood package checks and the installed audit passed.

## Remaining work

Verify the actual published action, live session transition and registration readback with isolated personas. No deployment, migration, independent acceptance or SHCU cutover is claimed.

## References

- [Work specification](../../work/ECOSYSTEM-STABILIZATION.md)
- [SC-03](../../../scenarios/03-SOUTH-HAYWARD-UNIVERSITY.md)
