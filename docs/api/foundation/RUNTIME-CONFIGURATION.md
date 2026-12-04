# Runtime configuration

| Variable        | Use                                                               |
| --------------- | ----------------------------------------------------------------- |
| `DATABASE_URL`  | Runtime login connection string. Absent in contract generation.   |
| `DATABASE_NAME` | Optional name check after connect.                                |
| `RUNTIME_ROLE`  | Defaults to `becomuna_api_runtime`.                               |
| `APP_ROLE`      | Defaults to `becomuna_app`.                                       |
| `DB_POOL_MAX`   | Defaults to 4, maximum 20.                                        |
| `OIDC_ISSUER`   | Expected token issuer.                                            |
| `OIDC_AUDIENCE` | Expected token audience.                                          |
| `OIDC_JWKS_URI` | JWKS document used by `jwtVerify`.                                |
| `NODE_ENV`      | `production` requires the database URL and all three OIDC values. |

Empty strings are treated as unset. Logs redact `authorization`, `cookie`, and `idToken`. The readiness body does not include the connection string.

The isolated test issuer in the integration harness is not a production value. A live provider, when approved, changes these three OIDC variables and no verification code.

## Email transport (not activated)

The communications module provides a typed email transport and a Resend adapter.
`EMAIL_PROVIDER=resend` selects it; `RESEND_API_KEY` supplies the credential.
An absent configuration returns no transport and incomplete or unsupported
configuration fails closed. A provider receipt means acceptance, not delivery.
The adapter is not wired to an authorized delivery worker yet; no live email
is sent by configuring these variables alone. Never log credentials or message
content. Signed callbacks can be verified and normalized using the Resend
webhook adapter; no callback route or receipt writer is activated. The owner
must deduplicate event IDs and independently bind the delivery and provider
reference before applying any state change. The owner must persist the immutable intent, select and pin the
provider, recheck eligibility and reconcile uncertain outcomes before retrying.

## Private storage provider

`FILE_STORAGE_PROVIDER=r2` explicitly selects the existing R2 adapter. Legacy
complete R2 configuration continues to select the same adapter if the variable
is omitted. Unknown providers and incomplete configuration fail closed.
Application composition and file consumers depend on the `FileStorage` contract.
Changing providers requires an implemented adapter, verified object access and
a migration or routing strategy for existing assets; changing configuration alone
must not orphan stored objects.

## AI provider (not activated)

`AI_PROVIDER=gloo`, `GLOO_API_KEY` and `GLOO_MODEL` select the guarded Gloo
transport. Missing configuration does not fall back to another service.
The consuming domain must authorize and minimize input, validate generated
output against its own contract, and record provenance before publishing or
applying any result. Configuration alone does not activate a user-facing route,
send tenant data, or certify live provider acceptance.

## Electronic signatures (not activated)

`SIGNATURE_PROVIDER=dropbox_sign`, `DROPBOX_SIGN_API_KEY`,
`DROPBOX_SIGN_CLIENT_ID` and an explicit `DROPBOX_SIGN_TEST_MODE=true` or
`false` configure the embedded signing adapter. The business owner must
authorize the document version and signer, persist the envelope before
submission, reconcile uncertain creation and independently verify completed
documents before recording legal evidence. Never log signing URLs or document
content. No signing route, callback handler or live account acceptance is
activated by configuration alone.
