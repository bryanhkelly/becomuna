# Runtime configuration

| Variable        | Use                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`  | Runtime login connection string. Absent in contract generation.                                                                                                                                                                                                                                                                                                                                    |
| `DATABASE_NAME` | Optional name check after connect.                                                                                                                                                                                                                                                                                                                                                                 |
| `RUNTIME_ROLE`  | Defaults to `becomuna_api_runtime`.                                                                                                                                                                                                                                                                                                                                                                |
| `APP_ROLE`      | Defaults to `becomuna_app`.                                                                                                                                                                                                                                                                                                                                                                        |
| `DB_POOL_MAX`   | Defaults to 4, maximum 20.                                                                                                                                                                                                                                                                                                                                                                         |
| `OIDC_ISSUER`   | Optional external-adapter token issuer.                                                                                                                                                                                                                                                                                                                                                            |
| `OIDC_AUDIENCE` | Optional external-adapter audience.                                                                                                                                                                                                                                                                                                                                                                |
| `OIDC_JWKS_URI` | Optional external-adapter JWKS document.                                                                                                                                                                                                                                                                                                                                                           |
| `NODE_ENV`      | `production` requires only `DATABASE_URL`; external auth is optional.                                                                                                                                                                                                                                                                                                                              |
| `TRUST_PROXY`   | Proxies whose `X-Forwarded-For` is believed: a hop count (4 with a further CDN in front of Render) or comma-separated addresses or CIDRs. Unset trusts Render's own three when `RENDER` is set, none elsewhere; leave it unset on Render. `forwardedHops` in the request log shows the count. Wrong, every client shares the proxy's address and the per-address sign-in limits lock everyone out. |

A setting left blank counts as not set, for every setting. Logs redact `authorization`, `cookie`, access codes, invitation codes, and `idToken`. The readiness body does not include the connection string. Native session readiness probes the restricted `open_native_session` function.

The isolated test issuer in the integration harness is not a production value. A future approved provider changes the three OIDC variables without changing the canonical session contract or downstream consumers.

## Optional services

Files, scanning, video, recording, email, web push, the AI assistant, payments, badges, site domains and protected resource addresses are each optional. A service with none of its settings is off. A service with only some of them, or with one that cannot be used, is also off: the API starts, logs an error with `service` and the names in `missing`, and never a value, and `/api/v1/health/ready` reports that service as `unavailable`. It never runs on a stand-in, and files are never accepted unscanned because the scanner's settings are broken. Only `DATABASE_URL` in production and a malformed core setting stop the server.

`GLOO_API_KEY` or `OPENAI_API_KEY` without its model turns off Launch Studio's assistant and writing help only. Ask needs the key alone. The scripts that run as their own process (dispatch, payment recovery, maintenance) still refuse to start without their settings.

## Online video

| Setting              | Value                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------ |
| `LIVEKIT_URL`        | The project's address, `wss://…`                                                                       |
| `LIVEKIT_API_KEY`    | The project's API key                                                                                  |
| `LIVEKIT_API_SECRET` | Its secret, at least 32 characters                                                                     |
| `RECORDING_R2_*`     | Optional: `ACCOUNT_ID`, `BUCKET`, `ACCESS_KEY_ID` and `SECRET_ACCESS_KEY` of the bucket for recordings |

One LiveKit project serves the whole platform. Every organization has video from the start; whoever manages it can turn it off in Organization settings. Its rooms, people, usage cap and recordings stay its own: the names of a room and a person derive from the organization that holds the meeting, and every join is authorized by the database. The join credential carries the person's given and family name, because everyone in a meeting sees who is in it; LiveKit receives that name and no email address, organization or record.

In the LiveKit project, set the webhook address to `/api/v1/provider-callbacks/livekit` on the API. The API verifies each event with the project's secret and finds the organization from the room it stored, never from the event. In the same process it closes rooms, removes people and, with recording storage, follows, stops and deletes recordings. It does so soon after a request or a LiveKit event, every few seconds while there is work, and otherwise every 15 minutes so the database can sleep.

For that work the API login takes the role `becomuna_api_media`, which may call five functions and read no table. Migration `0318-platform-video` grants it to `becomuna_api_runtime`; when that login is created after the migrations, run `GRANT becomuna_api_media TO becomuna_api_runtime WITH INHERIT FALSE, SET TRUE`. Without it the log says that online video work failed.

These settings of earlier releases are ignored and can be deleted: `LIVEKIT_OWNER_ORGANIZATION_ID`, `LIVEKIT_PROVIDER_CONNECTION_ID`, `LIVEKIT_RECEIPT_DATABASE_URL`, `LIVEKIT_RECEIPT_DATABASE_NAME` and `BECOMUNA_LIVEKIT_RECEIPTS_ENABLED`.

## Calendar reminders

`npm run calendar:reminders -w @becomuna/api` issues due calendar reminders as
in-app notifications. It uses the same explicit communications worker target
as dispatch (`BECOMUNA_COMMUNICATIONS_WORKER_ENABLED=1`,
`COMMUNICATIONS_WORKER_DATABASE_URL`, `COMMUNICATIONS_WORKER_DATABASE_NAME`)
and needs no email provider. Schedule it at least every 15 minutes: reminders
go one day and one hour before an event, and a reminder more than its grace
past due is skipped rather than sent late. The dispatch pass also issues
reminders first, so an opted-in one-day reminder's email is queued promptly.
Only the count is logged.

## Queued email sent by the API

The API process sends queued email itself: campaign, notification, summary and
outside guest email, web push, and the calendar reminders that lead to them. A
request that may have changed something starts a pass within seconds. With
nothing happening it checks every 15 minutes, for reminders and retries, so
the database can sleep between checks. It is on when the service is deployed
(`NODE_ENV=production`, or on Render) and email is configured:

| Setting    | Read from, in order                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------ |
| Transport  | `RESEND_API_KEY`                                                                                 |
| Sender     | `COMMUNICATIONS_NOTIFICATION_SENDER`, then `AUTH_EMAIL_FROM`                                     |
| Web origin | `BECOMUNA_WEB_ORIGIN`, then `PUBLIC_APP_ORIGIN`, then the first `https` origin in `CORS_ORIGINS` |
| API origin | `BECOMUNA_API_ORIGIN`, then Render's `RENDER_EXTERNAL_URL`; it adds one-click unsubscribe        |

`BECOMUNA_EMAIL_DISPATCH=off` stops it. `on` also runs it outside a deployed
service. The startup log says whether queued email is sent, with the web origin
or the reason it is not.

It connects with `DATABASE_URL` on one extra connection and takes the
`becomuna_api_email` role, which holds only the functions a pass calls.
Migration `0199-api-queued-email` grants it to `becomuna_api_runtime`; that
login must never hold `becomuna_communications_worker`, which 0030 refuses. When that login is created after the
migrations, grant the role along with `becomuna_app`:
`GRANT becomuna_api_email TO becomuna_api_runtime WITH INHERIT FALSE, SET TRUE`.
While the service sleeps or is down, email waits.

## Standalone dispatch command (optional)

The command below runs the same passes under a separate restricted login. It is
not needed when the API sends queued email; leases make running both safe.

The communications module provides the Resend transport and a durable dispatch
pass. `EMAIL_PROVIDER=resend` and `RESEND_API_KEY` configure transport;
configuration alone does not send email. The command
`npm run communications:dispatch -w @becomuna/api` requires a built API,
`BECOMUNA_COMMUNICATIONS_WORKER_ENABLED=1`, an explicit
`COMMUNICATIONS_WORKER_DATABASE_URL` and
`COMMUNICATIONS_WORKER_DATABASE_NAME`. The login must be the restricted
`becomuna_communications_worker_runtime` role, not the ordinary API login.
`COMMUNICATIONS_WORKER_BATCH_SIZE` defaults to 20 and accepts 1–100.

Each pass claims due work, rechecks eligibility, records uncertainty before
transport, persists the outcome and stops on uncertainty or provider backpressure.
Only counts are logged. The pass does not start a scheduler or run at API startup.
Migrations 0030 and 0031 must be verified on the intended target before activation.
The canonical provider callback is `POST /api/v1/providers/resend/webhook`.
Set `BECOMUNA_RESEND_WEBHOOK_ENABLED=1` and `RESEND_WEBHOOK_SECRET` to
activate receipt ingestion for the explicit restricted worker target. The
endpoint verifies exact request bytes and all three Svix headers before writing.
Bind the secret to the intended Resend account; do not enable the callback
until migrations and the intended deployment have been verified.

Every campaign email ends with an unsubscribe link and carries a
`List-Unsubscribe` header pointing at `<BECOMUNA_WEB_ORIGIN>/unsubscribe/<token>`,
so the dispatch command refuses to start without `BECOMUNA_WEB_ORIGIN`. The
token is the delivery's first attempt id, so retries send identical content.
The page records the choice only when the person presses Unsubscribe. When
`BECOMUNA_API_ORIGIN` (the https origin of this API) is also set, the header
points at the API's public one-click endpoint instead and adds
`List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058), so mail
clients unsubscribe without opening the page. Migration
`0110-notification-actions` must be applied to the target first, and
`0139-notification-delivery-controls` before relying on one-click. Without
`BECOMUNA_API_ORIGIN`, optional notification email and summaries name
`<BECOMUNA_WEB_ORIGIN>/me/settings/notifications` in `List-Unsubscribe`,
which needs the signed-in person, and send no one-click header. Security,
emergency and transactional email has no unsubscribe header.

Notification email is a second pass in the same command, with the same role,
provider and batch size. It runs only when both
`COMMUNICATIONS_NOTIFICATION_SENDER` (an address, or `Name <address>`,
verified with the provider) and `BECOMUNA_WEB_ORIGIN` (the https web origin
used for links) are set; setting only one is a configuration error. It is
skipped when the campaign pass stops. With both set, provider receipts are
matched against notification deliveries as well as campaign deliveries.
Migration `0106-notification-feed` must be applied to the target first.

Email to outside calendar guests is the last email pass, with the notification
sender and `BECOMUNA_WEB_ORIGIN`. Apply migration `0197-calendar-guests` to the
target before running a build that includes it. With `BECOMUNA_API_ORIGIN` set,
the message carries a one-click header that stops invitation email.

Optional notification settings, read by the same pass:

- `COMMUNICATIONS_TRANSACTIONAL_SENDER` sends security, emergency and
  transactional email (sign-in notices, urgent alerts, receipts) from a
  separate verified address, so mandatory mail keeps its reputation when
  optional mail is marked as spam. Use a separate sending subdomain for each
  sender, each with its own SPF, DKIM and DMARC records at the provider. When
  unset, `COMMUNICATIONS_NOTIFICATION_SENDER` sends everything.
- `BECOMUNA_API_ORIGIN` adds one-click `List-Unsubscribe` and
  `List-Unsubscribe-Post` headers to optional notification email (activity,
  needs-attention) and to summaries. Mandatory email never carries them.

Web push is a third pass in the same command
(`0141-notification-web-push`). It runs only when all three of
`BECOMUNA_VAPID_PUBLIC_KEY`, `BECOMUNA_VAPID_PRIVATE_KEY` (a P-256 key pair,
URL-safe base64: the 65-byte uncompressed public point and the 32-byte private
scalar) and `BECOMUNA_VAPID_SUBJECT` (`mailto:` or `https:` contact for push
services) are set; setting only some is a configuration error. The API reads
the same public key to give browsers in `GET /api/v1/me/push-subscriptions`;
without it the routes report push as off and saving a browser returns 503.
Generate the pair once per environment and keep the private key in the
secret store: replacing it invalidates every saved browser subscription.

## Open Badges

`BECOMUNA_BADGE_SIGNING_KEYS` turns downloaded badges into signed Open Badges 3.0 files. It holds an RSA private key of 2048 bits or more in PEM form (`openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048`); line breaks may be written as `\n`. It requires `BECOMUNA_API_ORIGIN`, the public HTTPS origin of this API. Unusable settings stop the API from starting. Without a key, badges are plain images.

Issued badges point to that origin for their key, issuer and status, so use an address that will not change: moving it, or losing the key, makes badges already downloaded fail to check. To replace the key, put the new private key first and keep the earlier key's public half after it. Keep the private key in the secret store.

## Private storage provider

`FILE_STORAGE_PROVIDER=r2` explicitly selects the existing R2 adapter. Legacy
complete R2 configuration continues to select the same adapter if the variable
is omitted. Unknown providers and incomplete configuration fail closed.
Application composition and file consumers depend on the `FileStorage` contract.
Changing providers requires an implemented adapter, verified object access and
a migration or routing strategy for existing assets; changing configuration alone
must not orphan stored objects.

## File scanner

Uploaded files are kept only after ClamAV clears them. Without scanner settings, finishing an upload answers 503.

| API setting                                      | Value                                                 |
| ------------------------------------------------ | ----------------------------------------------------- |
| `FILE_SCANNER_PROVIDER`                          | `clamav`                                              |
| `CLAMAV_HOST`                                    | The private host name of the ClamAV service           |
| `CLAMAV_PORT`, `CLAMAV_TIMEOUT_MS`, `CLAMAV_TLS` | Optional: `3310`, `120000` and `0`                    |
| `FILE_SCANNER_SKIP`                              | `1` switches scanning off; `0` or absent leaves it on |

`FILE_SCANNER_SKIP=1` accepts every file without a malware check, with or without the ClamAV settings. The API logs a warning at start, readiness reports `file_scanner` as `skipped`, and each file records the scan provider `skipped`. Size and SHA-256 are still verified. Turning scanning on later does not scan files that were skipped. Use it only by the product owner's decision.

ClamAV needs private storage settings to be present. Run the official image `clamav/clamav:1.4` as a private service on the API's network, never on a public address, because clamd has no sign-in. It listens on port 3310, updates its own signatures and used about 1 GiB of memory in a test, so give it 2 GiB. Set on that service:

| ClamAV setting                        | Value  |
| ------------------------------------- | ------ |
| `CLAMD_CONF_StreamMaxLength`          | `110M` |
| `CLAMD_CONF_MaxFileSize`              | `110M` |
| `CLAMD_CONF_MaxScanSize`              | `400M` |
| `CLAMD_CONF_ConcurrentDatabaseReload` | `no`   |

Readiness also reports `file_storage`. Both name only whether settings are present, not whether the service answers, and neither fails readiness.

## AI provider

`AI_PROVIDER=gloo`, `GLOO_API_KEY` and `GLOO_MODEL` select the guarded Gloo
transport. Missing configuration does not fall back to another service.
The consuming domain must authorize and minimize input, validate generated
output against its own contract, and record provenance before publishing or
applying any result.

Launch Studio's section conversations and writing help are the two consumers
activated by this configuration. With `GLOO_API_KEY` and `GLOO_MODEL` set, the API sends a
section's brief, its definitions, the site's name and delivery and the
section's recent conversation to Gloo from the server, never from the browser,
and records each reply's model, request digest and artifact digest on the
conversation turn. A suggested answer becomes an assistant proposal that a
person must add to the brief. Each organization is limited to 200 replies in
any 24 hours, enforced by the database. Without the configuration the
conversation records the person's message, marks the reply unavailable and
points them to the section's form; nothing else changes. A message that names
a learner, an applicant or their family is refused, and earlier turns and brief
answers that do are left out of what is sent.

Writing help sends what a member of staff has written in a form, a few saved
facts of the program or the words of their own document, and returns a draft.
See [AI execution contracts](../../engineering/AI-EXECUTION.md#writing-help)
for what is and is not sent. The database limits it to 40 drafts for a person
and 200 for an organization in any 24 hours. These limits count requests, not
money: set a spending limit with the provider before adding a key. Without the
configuration no draft can be asked for and the screens say so.

### Providers for Ask

`apps/api/src/modules/ai/provider-catalog.ts` lists every text provider and the
one address its requests go to. A provider is connected when its key is set on
the server. Only keys are environment variables; everything else about Ask is a
setting in Becomuna.

| Provider     | Key                   | Requests go to                                 |
| ------------ | --------------------- | ---------------------------------------------- |
| Gloo         | `GLOO_API_KEY`        | `platform.ai.gloo.com`                         |
| OpenAI       | `OPENAI_API_KEY`      | `api.openai.com`                               |
| Claude       | `ANTHROPIC_API_KEY`   | `api.anthropic.com`                            |
| Gemini       | `GEMINI_API_KEY`      | `generativelanguage.googleapis.com`            |
| DeepSeek     | `DEEPSEEK_API_KEY`    | `api.deepseek.com`                             |
| Qwen         | `QWEN_API_KEY`        | `dashscope-intl.aliyuncs.com` (Singapore)      |
| Kimi         | `KIMI_API_KEY`        | `api.moonshot.ai`                              |
| Hugging Face | `HUGGINGFACE_API_KEY` | `router.huggingface.co`, then the model's host |

A Hugging Face model may name its host after a colon, as `maker/model:host`. A
Qwen key must come from the international (Singapore) Model Studio.

Platform administrators choose the provider, the model of each provider and
whether children's details may be sent (`GET` and `PUT
/api/v1/platform/ask-settings`). A change applies from the next question, with
no deploy or restart. A provider without a key or a model cannot be chosen. If
the chosen provider later loses its key or fails, Ask says it is unavailable; no
other provider steps in.

Ask starts with Gloo and the model `gloo-anthropic-claude-sonnet-5.5`, a name
taken from Gloo's documentation that has not been tried against the live
service. The other providers have no model until an administrator sets one.

Ask does not read `AI_PROVIDER`, `GLOO_MODEL` or `OPENAI_MODEL`. Launch Studio
and writing help take those as before and accept only Gloo or OpenAI.

## Generation workers (not activated)

The knowledge-to-product backend contains controlled speech and dialogue
transports for Kokoro, Qwen3-TTS, MOSS-TTS, MOSS-TTSD, CosyVoice 3, VoxCPM2,
ElevenLabs and Azure Speech. Open-weight transports require a separately
implemented and approved private inference service; they do not download or
run models in the API process. No automatic fallback is permitted.

The inactive worker target resolver requires
`BECOMUNA_GENERATION_WORKER_ENABLED=1`, an explicit
`GENERATION_WORKER_DATABASE_URL` and `GENERATION_WORKER_DATABASE_NAME`.
It selects the proposed `becomuna_generation_worker_runtime` login and
`becomuna_generation_worker` application role. Neither role nor the required
canonical execution SQL commands are installed by this checkpoint. The
proposed `execute_generation_provider` capability is not registered or granted.
Do not set activation variables until the coordinated migration, restricted
commands, rights, provider configuration, budget and worker acceptance pass.
Configuration alone does not authorize execution or publication.

## Electronic signatures (not activated)

`SIGNATURE_PROVIDER=dropbox_sign`, `DROPBOX_SIGN_API_KEY`,
`DROPBOX_SIGN_CLIENT_ID` and an explicit `DROPBOX_SIGN_TEST_MODE=true` or
`false` configure the embedded signing adapter. The business owner must
authorize the document version and signer, persist the envelope before
submission, reconcile uncertain creation and independently verify completed
documents before recording legal evidence. Never log signing URLs or document
content. No signing route, callback handler or live account acceptance is
activated by configuration alone.

## Payments (not activated)

`PAYMENT_PROVIDER=stripe`, `STRIPE_API_KEY`, `STRIPE_SUCCESS_URL` and
`STRIPE_CANCEL_URL` configure hosted checkout, payment readback and refund
transport. Amounts are integer minor units; Commerce owns exact currency
conversion, authorization, ledger allocation and refund limits. Signed Stripe
events are signals for reconciliation, not authority to change a ledger.
For a trusted single connected-account adapter, optional
`STRIPE_CONNECTED_ACCOUNT` binds every checkout, payment read and refund
request to the configured account. When absent, the adapter uses the platform
account. Never choose an account from a browser request or webhook body;
future multi-tenant merchant resolution must bind the authorized seller,
provider account, environment and ledger evidence before selecting the adapter.
No payment endpoint or callback route is activated by configuration alone.

Optional checkout settings:

- `PAYMENT_TERMS_URL`, `PAYMENT_REFUND_POLICY_URL` and `PAYMENT_SUPPORT_URL` (https, owner-authored policies) are returned with deployment prices so the purchase panel links them before payment. The refund and support links also appear in the Stripe Checkout submit message, beside the merchant-of-record notice.
- `STRIPE_AUTOMATIC_TAX=inclusive` enables Stripe Tax with tax-inclusive prices, so the checkout total stays equal to the invoice. It needs Stripe Tax registrations on the account.
- `STRIPE_REQUIRE_TERMS=1` requires acceptance of the terms of service URL set in the Stripe dashboard.
- Any other value fails startup.

The payment worker runs `payments:reconcile` on a schedule. It uses `PAYMENT_RECONCILIATION_HOURS` (default 72) and an optional https `PAYMENT_ALERT_WEBHOOK_URL`.

Seller payouts (Stripe Connect, separate charges and transfers):

- `STRIPE_CONNECT_RETURN_URL` (https) enables payouts. Point it at the web app's `/finance/payout-return`; Stripe onboarding returns there with the organization, and the app continues on that organization's Sales and payouts in the Marketplace. It cannot be combined with `STRIPE_CONNECTED_ACCOUNT`.
- `PAYMENT_PLATFORM_FEE_BPS` is the platform fee in basis points (default 0, at most 10000; 750 is 7.5%). It is copied onto each seller account when the account is opened, so a later change applies to new accounts only.
- The payment worker runs `payments:payout` daily. `PAYMENT_PAYOUT_HOLD_HOURS` (default 168) is how long a settled sale waits before its net share is transferred. Exit code 2 means an item failed and will be retried by the next pass.

## Domains (not activated)

`CLOUDFLARE_DOMAIN_API_TOKEN`, `CLOUDFLARE_DOMAIN_ZONE_ID` and
`CLOUDFLARE_DOMAIN_TARGET` (with optional `DOMAIN_PROVIDER=cloudflare`)
connect sites' own domains through Cloudflare for SaaS. Set all three or
none: a partial set stops the API from starting. The target is the name a
site's CNAME record points to, such as `sites.example.com`, and its parent is
the zone. No site may connect a name in that zone or `PUBLIC_APP_ORIGIN`'s
host. Nothing is registered at startup, only when a site leader requests a
domain. Provider status alone does not open a website: it must be published
and its site's launch approval must stand.

In the zone, the target needs a proxied, originless DNS record, must be the
fallback origin, and a Worker route must send connected domains to the web
Worker. A `*/*` route also catches the zone's own proxied names, so give those
their own routes with no Worker. The web build needs `VITE_APP_ORIGIN`, the
application's HTTPS origin; without it no host is treated as a site's domain.

`WEBSITE_INQUIRY_SECRET` (at least 32 characters) signs the inquiry forms open
on published website pages. Unset, each API start makes its own, so a restart
asks a visitor with an open form to reload it, and several API instances refuse
each other's forms. Set it in production, to the same random value on every
instance. Forms stay open for 15 minutes; changing the value closes the ones
open then. Without it the API still starts: it logs one warning, and
`GET /api/v1/health/ready` reports `website_inquiry_secret` as
`not_configured` without failing. Neither ever shows the value.

Pictures on these pages come from the private file storage, through
`/public/websites/{address}/media/{asset}/{sha256}`. The API checks the
current publication for every picture and never gives out a storage address.
Without file storage the pages open with no pictures and every
picture address is not found. The web Worker, Netlify and `vite preview`
forward that address with the page addresses, so release the API and the web
app together.

`SITE_ADDRESS_DOMAIN` (a bare domain such as `example.com`) gives each
published website a default address under it, such as `school.example.com`. It
works without the three settings above and needs no custom hostnames. Unset,
no site has one. Set it only after its zone is ready, because the application
then shows these addresses as links:

- a proxied wildcard DNS record, whose certificate covers one level of names;
- a `*.example.com/*` Worker route to the web Worker;
- a route with no Worker for each name that has its own proxied record;
- a web build with `VITE_APP_ORIGIN`.

The names no site may have are in `apps/api/src/modules/launch/site-address.ts`.
Add a name there before using it for the platform.

## Documents

The common document renderer produces bounded, escaped, print-ready HTML with
a content digest. The Chromium adapter renders the same content to PDF, with
versioned print settings, tables, page breaks, repeating headers/footers,
page numbers and an optional watermark. Trusted WOFF2 assets can be supplied
without a remote font request; the default uses platform fonts. Provision the
pinned browser using `npx --no-install playwright install --with-deps chromium`.
On Render the API build does this itself: `postbuild` installs the pinned
headless browser inside `node_modules`, makes one PDF with it and records the
result. A failure is logged and never stops the release. `GET
/api/v1/health/ready` reports it as `document_files`: `configured` when PDF
files work, `unavailable` when the build could not make one, and
`not_configured` where no Render build ran.
The existing CI runs `npm run test:pdf -w @becomuna/api` with Poppler to inspect
actual PDF page size, count and extracted text. The renderer accepts generated
content only, disables page JavaScript, blocks service workers and network
requests, and bounds rendering time, output size and concurrency per instance.
Production process isolation and deployment-specific browser provisioning,
brand font assets and domain-specific templates remain consumer work. Print v1
uses the Brentwood neutral ink, muted, surface and border palette from
`61f3d0c`, with rectangular table geometry and print-specific type sizes.
The API does not import Brentwood or depend on its web package. Generated
documents must be persisted through the existing Files and document-version
lifecycle. Issued transcripts, diplomas and awards are the PDF routes; there
is no background worker.

## Webhook verification

The foundation provides shared timestamp, HMAC, constant-time comparison
and authenticated JSON parsing primitives used by Resend and Stripe adapters.
HTTP ingestion, provider-account binding, persistent event deduplication and
business transitions remain the consuming domain's responsibility.
