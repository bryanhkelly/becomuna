# Partnerships and marketplace

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Coordinate providers, advisors and professionals without inventing separate commerce or task engines.

## Actors

Provider administrators, professional service providers, clients, partners and marketplace operators.

## Capabilities

Professional profile publication, service request/match/completion, earnings, partner networks and scoped qualifications.

## Business rules

Profile and publication consent are distinct from identity. Service completion records earnings but does not implicitly schedule a session or create a task. Use canonical commerce, task and qualification contracts. External funding or partnership agreements are not implied by synthetic scenarios.

Who may use the curriculum Marketplace (migration 0205):

| Person                                 | Browse and see licenses                       | Order curriculum | Sell in the Publisher hub                 |
| -------------------------------------- | --------------------------------------------- | ---------------- | ----------------------------------------- |
| Leader of the organization's only site | Yes                                           | Yes              | Yes, except setting the price of an offer |
| Leader of one of several sites         | Yes                                           | Yes              | No                                        |
| Role for the whole organization        | With curriculum, finance or manager authority | With finance     | With manager authority                    |

An ordered license belongs to the whole organization. Paying an invoice needs finance permission. A draft site does not count as a second site; when a second one opens, the first leader keeps ordering and stops selling. The server answers what applies through `GET /organizations/{organizationId}/marketplace-access`.

**An organization's own courses** (migration `0313-first-program`). An organization that owns a course can offer it to others itself, for free, with "Offer a course for free" in the Publisher hub. No second organization is needed. A paid offer still needs a distributor and a revenue share, because each sale is divided between two organizations. A free order has no invoice or payment: the owner issues the license under Sales and payouts, and the other organization then chooses "Use in a class" next to it. Its class gets the sessions, quizzes, staff guides and staff files of the course. Staff of the class open the staff material through the license; learners cannot.

The courses that Becomuna owns belong to an operation of the platform organization, of the kind "Online learning", because every file belongs to an operation. It needs no site. A person who administers both organizations does each half in that organization's workspace.

## Lifecycle

Publish authorized profile, request service, match engagement, complete with receipt; reuse scheduling or launch commands explicitly.

## Authorization

Scoped provider/client authority, publication permissions and financial access.

## Dependencies

Identity, launch, commerce, scheduling and reporting.

## Implementation

- [commerce module](../../apps/api/src/modules/commerce)
- [organization module](../../apps/api/src/modules/organization)
- [launch module](../../apps/api/src/modules/launch)
- [WS-06 detailed consumer contract](../api/workstreams/ws-06/consumer-contract.md)
- [WS-08 detailed consumer contract](../api/workstreams/ws-08/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [phase02-closure integration scenarios](../../apps/api/tests/integration/phase02-closure.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Reconcile saved professional-profile diagnostics and verify actual engagement and publication flows; no claim of executed partnership agreements. Review [active development state](../development/STATE.json) before assigning work.
