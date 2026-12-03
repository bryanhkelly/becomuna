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
