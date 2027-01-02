# Client addresses behind Render, and quieter health checks

## Meaningful changes

- **Each visitor has their own sign-in limit again.** The API trusted one proxy on Render, but requests pass three, so every visitor appeared under one of a few internal addresses and shared its limits. The default on Render is now three. This corrects the count assumed on 2026-12-22. `TRUST_PROXY` stays unset.
- The host asks `/api/v1/health/ready` about every five seconds, and each answer wrote two log lines that buried the rest. Health requests now log only warnings and errors. The five-minute request summary still counts them.

## Verification

- The count comes from the live log: requests sent to the live API from outside showed `forwardedHops` 3 and an internal address.
- Unit tests cover the client address behind three proxies, a client that claims another address, and which requests are logged.
- In the live log after release, outside requests show public addresses, and a request that claimed `203.0.113.9` was logged under its real one.

## Remaining work

- None.

## References

- [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md)
