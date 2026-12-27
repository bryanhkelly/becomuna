# The API sends queued email

Date: 2026-12-27 UTC. Product owner directed, December 27: "Send from the API", in place of a separately scheduled worker.

## Meaningful changes

- Queued email had never been sent on primary: nothing ran the dispatch command and its login did not exist. Only account codes and security notices, which the API submits directly, went out.
- The API process now runs the same dispatch pass (`email-loop.ts`, `dispatch-pass.ts`). A successful write starts a pass within seconds; otherwise it checks every 15 minutes, so the database can still sleep. Shutdown finishes the message being sent and claims no other.
- It uses settings the API already has: `AUTH_EMAIL_FROM`, `RESEND_API_KEY`, the web origin and Render's own URL. See [runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md#queued-email-sent-by-the-api).
- Migration `0199-api-queued-email` adds the role `becomuna_api_email`, which the API login takes for a sending transaction without inheriting it. It holds the 21 functions a pass calls, no tables and no provider receipts. The rule of 0030 that this login never holds the communications worker role stands, and `becomuna_app` still cannot claim or read deliveries. It also marks email queued before then as suppressed: on primary, five sign-in alerts up to a week old.
- The standalone command remains and runs the same pass.

## Verification

- API: all 406 unit tests pass, with new ones for the settings, waking, retrying and stopping. The communications journey sends a guest email through the API login on disposable PostgreSQL 16, and the same pass is refused under `becomuna_app`.
- Database: all scenarios pass, and fresh, upgraded and compiled schemas match.
- The built server ran against a database upgraded from 0197. It started sending, stayed ready and stopped cleanly. With the role withheld it stayed ready and logged one warning.
- An earlier draft granted the communications worker role itself. The migration check refused it, because 0030 forbids that, so the migration uses its own role.
- The first merged version of `0199` failed on a server without the API login, which stopped `browser-regression` on main `e9415aec`. The artifact was corrected on the belief that no lasting database had it, but primary had received the first version minutes earlier ([log](2026-12-27-primary-0199.md)). The corrected chain, seed, compiled schema, scenarios and communications journey pass on a new PostgreSQL cluster.
- Not done: the full integration suite, `browser-regression`, and a real email through Resend.

## Remaining work

- Release the API. `0198` and `0199` are applied to primary.
- Confirm one real guest invitation after release.
- Provider receipts (bounces, complaints) need the Resend webhook and its restricted target. Until then an accepted email shows as sent.

## References

- [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Outside guests](2026-12-27-calendar-guests.md)
