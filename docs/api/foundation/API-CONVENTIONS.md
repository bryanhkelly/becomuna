# API conventions

The contract is OpenAPI 3.1 from the Fastify schemas. Operation ids are stable camel-case verbs.

Bearer authentication uses an opaque session credential. The credential is returned only when a session is created or the represented context changes. It is stored as a SHA-256 digest. Cookies are not used, so browser CSRF does not apply to this credential. Clients keep it in memory and send `Authorization: Bearer`.

`GET /api/v1/health/live` does not touch the database or the issuer. `GET /api/v1/health/ready` returns 200 only when the restricted database exposes `open_oidc_session` and identity configuration is present. Otherwise it returns 503 with dependency names and states, and without a connection string.

Command bodies that create or change a record include `idempotencyKey`, matching `^[A-Za-z0-9._:-]{8,128}$`. Grade recording also sends `expectedHead`.

A successful collection is `{ "items": [], "nextCursor": null }`. `limit` is 1 through 99. A cursor that does not decode to the ordering key is 400 `invalid_request`.

The error `code` values used by the foundation are `invalid_request`, `unauthenticated`, `forbidden`, `context_required`, `not_found`, `conflict`, `conflict_revision`, `invalid_precondition`, `unavailable`, `rate_limited`, and `internal_error`.
