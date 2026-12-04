# Table access classification

Access is classified by business sensitivity and intended runtime, not by a target RLS count.

## Sensitive learner records

Tables with forced RLS and `becomuna_app` read grants remain subject to exact subject/resource
authorization. The canonical 38-table set is enforced and registered in `verify_schema.py`.

## Authorization projections

Sensitive data is read through `becomuna_auth` functions. Functions use explicit actor/scope
predicates and must be granted to `becomuna_app`, never to `PUBLIC`.

## Business reference and configuration

Organizations, sites, operations, calendar/configuration and published public content may be
directly readable only if a specific contract is granted. Raw-table access is not the HTTP
surface.

## Restricted financial and commercial records

Invoices, payments, allocations, refunds, funding, obligations and purchase lineage are exposed
through scoped payer/buyer/seller operations. Organizational affiliation alone does not confer
financial authority.

## Restricted institutional and partnership records

Academic records, custody, safeguarding, private notes, disclosure evidence, reporting grants,
observations and issued reports require purpose, role, scope and effective-date checks. Aggregate
reporting additionally requires grant validation and minimum-cell suppression.

WS-05 does not grant raw-table access for custody, safeguarding, health, support,
daily attendance, official grades, or conference notes. The restricted
functions validate active operation/subject relationships and explicit
permissions or case/guardian grants before returning data. Custody projection
returns status and effective dates, not unrestricted reasons. Conference
`staff_private` notes are visible only to the organizer.

## Write boundary

Normal application role: no direct writable public tables. `becomuna_app` executes narrowly
defined command functions and read projections. Migration/install duties use a separate owner
role. No privileged application role receives `BYPASSRLS`.
