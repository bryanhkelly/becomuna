# Launch Studio: a Gloo conversation for each launch section

Date: 2026-12-18. Product-owner directed: Launch Studio is a guided setup, and the experience moves from a set of forms to a Gloo chat for each section. The owner chose the full set of launch sections, migration `0145` for the chats, which became `0147` (`0145` went to retiring the calendar activity identifiers and, on the owner's direction, `0146` to account self-service, which was ready first), and live Gloo now.

Status: **implemented and verified on disposable databases; Brentwood page promoted. Not applied to primary. The deployed API needs `GLOO_API_KEY` and `GLOO_MODEL` before any live reply.**

## Meaningful changes

- **Sections.** A launch now has eleven sections. Three are new: Your site (`site_identity`: name, responsible organization, purpose, community served, address and contact), Delivery (`delivery`: in person, online or both, facility, platform, schedule and accessibility) and Network (`network_affiliation`: independent or affiliate, network name and reason). The other eight are the existing workstreams; the requested Programs and Readiness sections are the existing `programs_curriculum` and `opening_readiness_review`, so they were not duplicated.
- **Migration `0147-launch-studio-conversations`** (only adds, so it may be applied before the API release; its wrapper guards the `0146-account-self-service` ledger row):
  - widens `launch_workstreams_key_allowed` to the eleven keys, and `launch_open_workspace` adds any missing section to a launch opened earlier;
  - adds the forward-owned, append-only `launch_conversation_turns`: a person's message and the assistant's reply, the reply moving only from pending to submitted to completed, failed or uncertain, with its provider, model, request digest, artifact digest and proposal. No application-role table access;
  - `launch_post_conversation_message` records a message and reserves its reply. It is idempotent, allows one reply in flight per section (409 `assistant_replying`), settles a reservation older than five minutes as uncertain, and limits an organization to 200 assistant replies in any 24 hours (429 `assistant_limit_reached`);
  - `launch_claim_conversation_reply`, `launch_complete_conversation_reply` and `launch_settle_conversation_reply_failure` record dispatch and outcome; only the person who asked can settle their reply, and a proposal must be an assistant proposal in the same section by the same person;
  - `launch_find_open` and `launch_read_conversation` read the open launch and a section's newest 200 turns.
- **Assistant.** `launch-conversation-assistant.ts` registers the `launch.conversation` v1 AI job and a platform Gloo (or OpenAI) provider from `GLOO_API_KEY` and `GLOO_MODEL`, routed through the existing job gateway. The task sends the section's guidance, field definitions, current brief, approved paths, the site's name and delivery and the newest conversation within 28,000 characters; no person or organization identifiers. Output is validated strictly: a reply of at most 4,000 characters, changes only to unapproved fields of that section, never `user_confirmed`, and findings. Invalid output records nothing from the model.
- **Service.** A message is recorded in one transaction, the provider is called outside any transaction, and the reply is settled in another. A reply with changes becomes an assistant proposal; nothing reaches the brief until a person adds it. A provider failure after dispatch settles as uncertain and is not retried; without a configured assistant the reply is failed `assistant_unavailable`.
- **API** (OpenAPI and SDK regenerated): `GET …/sites/{siteId}/launches/current`, `GET …/launches/{launchId}/studio`, `GET …/workstreams/{workstream}/conversation` and `POST …/workstreams/{workstream}/conversation/messages`.
- **Web.**
  - `/organizations/:organizationId/operations/:operationId/sites/:siteId/launches/:launchId/studio` renders Brentwood's `LaunchStudioPage`. It opens the workspace if needed, shows section progress, the conversation, suggestions to add or decline and the section's brief, and links to the section's form.
  - The site's launch page sends a person with an open launch to its studio, and a new launch opens there, so site sign-up continues into the guided setup.
  - The launch overview links to the studio, and its form opens at the section the studio names.
  - The studio route is classified `workspace` under the launch page's existing activity identity.
- **Brentwood** `937be69` adds `LaunchStudioPage`; `2a32048` marks unanswered optional answers as optional; `41ed6bc` merges the account settings exports Becomuna main already pinned and is pinned (`apps/web/vendor`).
- **Docs.** [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md), [runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md) and the [migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md).

## Verification

- `db:apply`, `db:verify`, `db:migration-equivalence` (fresh install, historical upgrade and compiled catalog match) and `migrations:check` pass.
- [`launch-conversation.test.ts`](../../../../apps/api/tests/integration/launch-conversation.test.ts) on a disposable database with a scripted provider: current launch, eleven sections, a reply with an assistant proposal that does not touch the brief until accepted, replay without a second provider call, a reply proposing nothing, invalid output, an uncertain provider failure not retried, one reply in flight per section, the daily limit, append-only turns, the unassisted path, another organization denied, and no runtime-role table access.
- `launch-workspace.test.ts` and `site-signup.test.ts` pass; the API unit suite passes, including the conversation task tests.
- Typecheck, lint, formatting, architecture, `brentwood:check`, `brentwood:pages`, `brentwood:audit`, `docs:check`, `docs:test` and the web unit suite pass.
- The browser regression adds the studio: with no assistant configured, the site leader sees the unavailable state, each section's brief from the canonical API, and the link to the section's form.

## Remaining work

- No live Gloo reply has been made. The deployed API needs `GLOO_API_KEY` and `GLOO_MODEL`; each reply is a paid provider call.
- `0147` is not applied to primary; that needs separate owner authorization.
- Replies are not streamed, and attachments are not part of a section conversation.
- At phone widths the eleven sections are a long list above the conversation.
- Independent acceptance remains open.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Migration](../../../../packages/database/schema/forward/0147-launch-studio-conversations.sql)
- [Integration test](../../../../apps/api/tests/integration/launch-conversation.test.ts)
- [Conversation service](../../../../apps/api/src/modules/launch/conversation-service.ts)
- [Launch Studio page](../../../../apps/web/src/pages/launch-studio-page.tsx)
