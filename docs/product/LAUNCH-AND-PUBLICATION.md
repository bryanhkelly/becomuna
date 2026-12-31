# Launch and publication

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Configure community sites and publish authorized, branded public experiences.

## Actors

Organization/site leaders, launch operators, brand administrators and public visitors.

## Capabilities

Tasks, dependencies, requirements, qualification, evidence, brand and website versions, previews, publication and Go Links. A published website accepts a public inquiry and lists open summer and after-school classes. Family, student and staff start pages point each audience at the next school action.

Launch Studio is a guided setup that opens with forms. Its sections are Locations and programs (two questions, for whole-organization administrators, answered in organization settings), Site details, Website and brand, Your team, Programs and classes, and Opening readiness. Site details (in person, hybrid or online, the physical and mailing addresses, what the site is, community served, public contact and current website) are the same details as in site settings, saved by one command (`updateSiteSetupDetails`), so a save in either place shows in both. The other sections point to the page that owns them, each with its progress read from the site's own records (`getLaunchSetupProgress`: websites and published websites, invitations sent and accepted, programs and classes, and missing site details). Those pages offer a link back to Launch Studio. A "Set up with" toggle inside Launch Studio switches to the assistant, and the choice is saved in the person's account preferences (`getMyLaunchStudioMode`, `setMyLaunchStudioMode`). When the assistant is unavailable, Launch Studio uses forms. Site settings lists every Launch Studio item, with its progress and a link to where it is changed. The assistant (Gloo) version has eleven sections, each a private brief: Your site, Delivery, Network, Website and brand, Programs, Faculty and staff, Outreach, Enrollment, Operations, Readiness and Handoff to operations. Each is a conversation, and each section's form on the launch overview remains the way to answer without it. Some facts are collected only by the assistant. Answers a person accepts in the Your site and Delivery sections (site name, description, community served, public contact, and in person, both or online, saved as in person, hybrid or online) are saved to the same site records the forms use. The brief shows the site's saved values for questions not yet answered. `/site/new` lands on Launch Studio. A signed-in person whose site setup is unfinished (a launch still open, or never started) returns to it from `/site/new`: directly when the site is in the selected workspace, otherwise after choosing between continuing it and creating another site (`/site/new?another=1`). `/site/settings`, also in the menu as Site settings, opens the settings of a site in the selected workspace, or lists the person's sites to choose from. Both read `listMySites` (migration `0154-my-sites`).

Site settings is arranged like personal settings, with a menu of sections: Overview, Profile, Location and delivery, Rooms and spaces, Website and brand, Site address (URL), People and access and Close site. A site teaches in person, hybrid (in person and online) or online. An in-person or hybrid site needs the physical address where learning happens; its mail goes there unless a mailing address is given. An online site needs a mailing address and may record a physical address that is not a learning location and is never published. Rooms are physical: a room needs an in-person or hybrid site with a physical address, and online classes get meeting links when they are scheduled (migration `0156-site-location-delivery`).

## Business rules

A conversation turn is append-only. The assistant's suggested answers become a proposal that a person adds to the brief or declines; the assistant cannot confirm a fact, change an approved decision or write outside its section. A section has at most one reply in flight, and an organization at most 200 assistant replies in any 24 hours. A reply that may have reached the provider without an answer is recorded as uncertain and not retried automatically. An accepted answer that the site's records would refuse (for example a malformed phone number, or online while the site has in-person learning spaces) stays in the brief and is not saved to the site. A site with in-person learning spaces can't be made online only; the form says so before the person tries. A site can't go live until it has a description and a public contact (`site_details_incomplete`). Task dependencies are acyclic. Publish immutable snapshots; public reads expose only active publication. Preview token is purpose-bound, revocable and not a bearer credential. Keep Brentwood as authenticated product authority; public partner branding is a distinct surface.

**A launch can be finished, and a room retired (owner directed December 31, 2026).** Whoever runs a site's launch finishes it on the launch overview once the launch approval is in force and every launch task is done. It then takes no more changes, its answers stay readable, the site is no longer listed as unfinished setup, and the site may start another launch. An organization administrator retires a room from site settings ("Rooms you no longer use") once no class or event ahead holds it. A retired room takes no more bookings and can't be brought back; past bookings keep it. A site moves online once its in-person rooms are retired (migration `0286-finish-launch-and-retire-room`).

## Lifecycle

Establish site, evaluate requirements, prepare/version brand and content, preview, publish, withdraw/revoke, finish the launch.

## Authorization

Scoped site administration; anonymous public resolution only via canonical approved contracts.

**Launch approval (0183, reads corrected in 0184).** A site's own organization cannot approve itself. A manager of the site's organization asks for launch approval from Launch Studio's Approval section or site settings' Launch approval section. A manager of that site may read the approval. A platform administrator (the `approve_site_launch` permission of `platform_operator`) approves or declines it under Launch approvals (`/platform/launch-approvals`); a decline carries a note the site's leaders see, and they may ask again. The pending queue is oldest first. Approval records the qualification decision and grants the site's operation an institutional operating authorization issued by the administrator's platform organization, which placing Classes requires. The older `ws06_decide_qualification` and `ws06_grant_operating_authorization` commands also require `approve_site_launch`. An approval may have a last day, which counts in the site's time zone, and a platform administrator may withdraw one with a reason the site's leaders see (0222). Either way the site's web address closes and it cannot add programs or classes; classes already running continue. The site's leaders are told 30 days before the last day, when it ends and when it is withdrawn, and may ask again from 30 days before. A renewal that waits or is declined leaves the approval in force until its last day. While deciding, the administrator reads the site's documents and what is recommended and missing.

**Drafts from AI (0305).** On Website and brand, someone who manages the site can ask for a draft of the headline, welcome, about, vision and community story. It stands beside their own text, fills the form only when they put it there, and is saved and published like anything else they write. The leader's welcome is theirs to write. Launch Studio's assistant is not told about people: a message that names a learner, an applicant or their family is refused, and earlier ones are left out.

**Site leaders approve their own work (owner decision, December 27, 2026).** An action a site leader or organization administrator may take needs no second person, including approving a website revision they made. Two exceptions: platform approval, such as launch approval above, and approval that belongs to a higher level of the organization's hierarchy. The database still refuses a reviewer who made the website revision until migration `0202-site-leader-self-approval` is applied to it.

**One launch approval covers every program (0203, owner directed December 27, 2026).** Offering a program asks for no approval reference: the site's current launch approval is found and covers everything its operation runs. If that approval no longer stands, no further program or class starts. An authorization granted for a single program still covers one. Website approval needs no evidence document; evidence that is named must belong to the organization.

**A published website has an address on Becomuna (0210, owner directed December 27, 2026).** It needs no DNS: `/public/websites/<organization>--<site>`, made from the claimed site address names, or the organization and site names when none are claimed. It opens while the website is published and the site's launch approval stands, whichever came first; Website and brand shows it. It never changes once given.

**A site can use its own domain (0216, owner directed December 27, 2026).** A site leader requests it in Website and brand, adds the one CNAME record shown, and requests it again to check. Once Cloudflare reports the domain and its certificate active it opens the published website, while the site's launch approval stands; nobody else approves it. One website holds a domain, waiting or connected, and Becomuna's own names are refused. The domain shows the website only: sign-in and every other page open on Becomuna. It needs the [domain configuration](../api/foundation/RUNTIME-CONFIGURATION.md); without it a request is saved and stays pending. Removing a domain is not built.

**Each page of a published website has its own address (owner directed December 30, 2026).** Visitors move between real pages, on Becomuna or on the school's own address, and can link to one. Form, search and calendar pages work there; a preview says so in their place. An inquiry sent from a page is kept like any other. Pages run no scripts and never see a Becomuna session. A picture saved with the published version is shown where its `purpose` says: `hero` on the home page, or `<role>_page_<page>` and `<role>_item_<item>`. The roles are `hero`, `detail`, `editorial` and `band`, and for an item also `card` and `portrait`. It opens only while that version is published. The studio has no way to add one yet, and no description is kept with it, so a screen reader passes over it.

**A school's own address opens only for a website made from a template (owner directed December 30, 2026).** The default address and the site's own domain both stay closed while the published website uses no template the renderer draws, and such a website is given no default address. A template that fails to render stays closed too. The address on Becomuna still shows a plain page of facts for a website made without a template.

**A published website has a default address under the platform's domain (owner directed December 29, 2026).** Publishing gives it `<organization>.<domain>`, or `<organization>--<site>.<domain>` when another of the organization's websites has the first or the platform keeps that name. It uses only the claimed site address names, so no site can take one that reads as another organization; without them there is none until they are saved and the website is published again, or a site leader requests the address in Website and brand. It opens and closes with the publication and the launch approval, and stays the same if the organization is renamed. The site's own domain works beside it. It needs `SITE_ADDRESS_DOMAIN` in the [runtime configuration](../api/foundation/RUNTIME-CONFIGURATION.md).

**Search engines find programs (December 31, 2026).** `/sitemap.xml` lists every live program page and `/robots.txt` names it. The web app's Worker writes the program's name, summary and schema.org course into the page it sends, for search engines and link previews that run no script; when the program cannot be read in time, the page opens without them. Netlify serves the sitemap but does not write the description. Published websites are not in the sitemap yet.

## Dependencies

Identity, programs, resources, professional profiles and communications.

## Implementation

- [launch module](../../apps/api/src/modules/launch), including the [section conversations](../../apps/api/src/modules/launch/conversation-service.ts) and the [platform assistant](../../apps/api/src/launch-conversation-assistant.ts)
- [Launch Studio page](../../apps/web/src/pages/launch-studio-page.tsx), rendering Brentwood's `LaunchStudioPage`
- [organization module](../../apps/api/src/modules/organization), including site setup details (migrations `0148-launch-studio-site-setup` and `0151-launch-studio-shared-facts`)
- [shared site details hook](../../apps/web/src/lib/site-setup-details.ts), used by Launch Studio and site settings
- [setup progress and return links](../../apps/web/src/lib/launch-setup.ts), used by Launch Studio, site settings and the destination pages
- [WS-06 detailed consumer contract](../api/workstreams/ws-06/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [launch-workflows integration scenarios](../../apps/api/tests/integration/launch-workflows.test.ts), the [section conversation scenario](../../apps/api/tests/integration/launch-conversation.test.ts), the [site setup details scenario](../../apps/api/tests/integration/site-setup-details.test.ts), the [shared launch facts scenario](../../apps/api/tests/integration/launch-studio-shared-facts.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Friendly URL #55 and managed Go Link #56 require coordinated reconciliation and migration allocation. Review [active development state](../development/STATE.json) before assigning work.

## Declarative public website composition

The renderer owns supported rendering capabilities; the registry owns available, versioned declarative definitions; the website specification owns composition, information architecture, selected identities and content/action bindings. Distinguish a site design pack (visual language/defaults), reusable page composition (ordered regions and component tree), governed component/variant definitions (implemented capabilities), and intent metadata (recommendation, not executable dispatch). A page can combine multiple purposes. Neither ten nor fifteen page intents is a runtime vocabulary or an exhaustive catalog. The fewer-than-20 design-pack goal is portfolio curation only, not an engine or registry ceiling.

A complete website prepared as a Website Templates file, with any number of pages, is saved on Website and brand from the file (`?source=file`) and reviewed and published like any other. The studio edits only the five pages it writes; a saved website with more opens as a file.

Adding a compatible data-only pack or page composition requires no renderer code change, deployment or migration. Runtime capability additions require governed component/primitive/action implementation. Preview and publication consume the same pinned renderer and immutable definitions; registry discovery and selection must be dynamic. Operational permissions belong to canonical domain services, not templates or intent metadata. Existing published version references remain immutable. See [renderer assignment](../development/intake/website-renderer/EXECUTION-BRIEF.md) for the active implementation and acceptance scope.
