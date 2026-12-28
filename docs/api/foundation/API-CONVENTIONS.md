# API conventions

The contract is OpenAPI 3.1 from the Fastify schemas. Operation ids are stable camel-case verbs.

Bearer authentication uses an opaque session credential. The credential is returned only when a session is created or the represented context changes. It is stored as a SHA-256 digest. Cookies are not used, so browser CSRF does not apply to this credential. Clients keep it in memory and send `Authorization: Bearer`.

`GET /api/v1/health/live` does not touch the database or an external issuer. `GET /api/v1/health/ready` returns 200 when the restricted database exposes `open_native_session` and its migration ledger records every manifest migration with matching checksums; external identity configuration is optional. The one exception is a trailing run of unrecorded migrations whose manifest entries are marked `"releaseFirst": true`, which the register applies only after the API that lists them is released; the API logs them as awaiting application. Otherwise it returns 503 with dependency names and states, and without a connection string.

Command bodies that create or change a record include `idempotencyKey`, matching `^[A-Za-z0-9._:-]{8,128}$`. Grade recording also sends `expectedHead`.

A successful collection is `{ "items": [], "nextCursor": null }`. `limit` is 1 through 99. A cursor that does not decode to the ordering key is 400 `invalid_request`.

The error `code` values used by the foundation are `invalid_request`, `unauthenticated`, `forbidden`, `context_required`, `not_found`, `conflict`, `conflict_revision`, `invalid_precondition`, `unavailable`, `rate_limited`, and `internal_error`.

## Request limits

A signed-in session may send 1,200 requests a minute. Requests without a working session share 1,200 a minute for their network address. Beyond that the answer is 429 `rate_limited` with `Retry-After` in seconds; send nothing until then.

- Sessions are never counted by address, so people at one school do not use up each other's requests.
- A credential counts against its address only when it is refused. Trying many stops that address; sessions already working there continue.
- Health checks and signed provider messages (`/api/v1/health`, `/api/v1/providers`, `/api/v1/provider-callbacks`) are not limited.
- Each API process counts by itself and forgets at restart, so several instances allow several times as much. The limits stop runaway clients and floods. Sign-in, email codes and paid services keep their own stricter limits, which the database holds for every instance.

## Operation access

Default to the existing opaque-session bearer scheme for every operation. Existing exact health and session-bootstrap routes are the only implicit exceptions. For a legitimate new public or purpose-token operation, WS-00 integrates an explicit component registry `operation_access` record containing `operation_id`, `method` (lowercase), `path`, `mode` (public or purpose-token), `workstream`, `policy`, `test_ref`, `positive` and `negative` evidence markers. A purpose-token record also names `security_scheme`, distinct from bearerAuth and declared in OpenAPI. Component must be verified; demand-driven components must own the activated operation. Public routes explicitly declare operation-level security as an empty array; purpose-token routes explicitly declare only their named scheme. An absent security declaration does not authorize a public operation.

Public reads expose only published, effective, approved fields; public capture commands have validation, abuse controls and no implicit account/role access. Preview, survey invitation and unsubscribe tokens are resource/purpose-bound, expiry/revocation checked and non-interchangeable with session credentials; avoid logging or reflecting secrets, and apply replay rules appropriate to the purpose. Provider receipt authentication follows the actual verified provider contract. Every exception requires executable integration evidence for valid access and invalid/private/revoked/wrong-scope access as applicable. Test disclosure and nonmutation on rejection. Do not use public or token mode as a substitute for protected authorization. Existing bearer operations remain protected.
