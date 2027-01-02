# LiveKit callback refusals say why

## Meaningful changes

- LiveKit's first test event to the live API was refused, and nothing recorded why. A refused callback now logs one fixed reason: another API key, a secret that does not match, an expired signature, an unreadable signature or an unusable body. The caller still gets only the 401, and no key, header or payload is logged.
- A correctly signed event that names no room is now ignored like any other event that is not about a Becomuna room. It was refused before.
- Each logged request carries `forwardedHops`, the number of addresses the proxies passed on. The live API logs an internal address for outside clients, so the one hop trusted by default on Render is too few; for a client that sends no `X-Forwarded-For` itself, this number is the one `TRUST_PROXY` needs.

- The signature is checked before the key it names, so the first wording blamed the secret for another key as well. The log now compares the named key and tells the two apart.

## Verification

- Unit tests cover the other-key and wrong-secret reasons and the signed event without a room.
- Live test events on 2027-01-02 were refused because the signature did not match. Whether another key signed them is not known yet.

## Remaining work

- Send another LiveKit test event.

## References

- [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md)
