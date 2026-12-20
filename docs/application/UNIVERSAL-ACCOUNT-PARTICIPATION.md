# Universal account participation contract

## Decision

One person identity across organizations, with a self-account personal workspace
independent of institutional roles. Personal records are authorized by the
authenticated actor and applicable record-specific policies, not the currently
selected organization. Delegated guardian and institutional authority stay
separate. No client-side removal of scope controls on institutional APIs.

## Verified starting point

- The canonical identity service distinguishes account, actor, represented
  subject, self/other grant, and selected organization/operation/site.
- `becomuna_auth.my_classes` in `packages/database/schema/security.sql`
  selects Class enrollments by `ce.person_id = becomuna_auth.actor()` without
  an organization predicate. Its API list uses cursor pagination and returns
  Class placement data, not full participation outcomes or organization names.
- Existing workspace dashboard, instructional and calendar projections have
  institutional selection semantics. They must not be silently repurposed.
- The initial `/me/activity` page reads the actor-bound Class list without
  institutional selection headers and does not claim event or credential
  coverage, organization attribution, or unrestricted historical content.

## Required vertical slices

1. Explicit self-context API authorization; deny delegated or forged personal
   requests. Keep actor and represented person distinct.
2. Canonical personal participation projection with stable participation
   identity, source record, provider/organizer attribution, type, lifecycle,
   dates and released evidence. Preserve distinct attempts and registrations.
   No duplicate authoritative participation tables or inference of attendance.
3. Date-range-based personal calendar across authorized experiences. Keep
   institutional calendars separately scoped; do not leak invitation details.
4. Common Events capability, registration, session attendance, completion,
   credentials and relevant commerce/communications. See EVENTS-RECOVERY.md.
5. Personal home, learning, events, activity and credential routes using
   explicit personal authorization, with scoped resource handoffs. Default
   ordinary learners to personal home only after these contracts are verified.
6. Retention and revocation: past participation remains visible where policy
   permits; a revoked institutional grant must not grant access to staff
   records, private content or unreleased grades. Guardian access is purpose
   bound and never an automatic copy of the adult's personal rights.

## Acceptance

Use two independent organizations, a person with historical and current
credit/noncredit placements and event registrations in both, another person
with overlapping memberships, a guardian grant and an institutional staff
grant. Verify personal reads without organization selection, complete paging,
multiple attempts, cross-org source attribution, scope isolation, revocation,
released outcomes, calendar recurrence/cancellation, and exact detail route
authorization. Verify institutional views cannot read the other organization
or the learner's unrelated history. Do not mark complete until authenticated
API/SDK scenarios and persisted independent readback pass.

Launch Studio is outside the application-wiring workstream.

## Personal participation API increment

`GET /api/v1/me/participation` explicitly rejects non-self context and
reads the existing actor-bound Class enrollment projection. The response
retains the enrollment identity, Class identity, credit mode, deployment
and operation identifiers and existing dates and state. It is paginated
by enrollment identity, preserving repeated placements. My Activity
consumes this endpoint rather than the general learning list.

Only the Class source is implemented; organization display attribution,
Event participation, outcomes and credentials still require separate
verified source projections. No new authoritative participation store
or database migration is introduced by this increment.

## Event registration history

Migration 0042 introduces a restricted actor-owned read of existing community
event registrations. The new personal Events API and My Events screen share
that projection with My Activity. The registered person's exact universal
identity is required; prospect contact details are not returned. Owner and
calendar operation must agree, and registration state is distinct from event
schedule state. Historical records do not require current membership.

This increment covers person-linked interest-event registrations only.
Anonymous prospects, invitation-only calendar participants, generic managed
event creation, event session attendance, public registration, and credentials
are not inferred or restored by this read. Class and event histories have
independent stable cursors. An authenticated two-organization integration
scenario is part of the existing reference suite. Primary migration remains
subject to verified acceptance.

## Universal personal calendar

Migration 0043 adds a date-range projection of canonical calendar occurrences
for the authenticated self. The read includes eligible Class sessions and
person-linked community event registrations. A registration cancellation
excludes that person's event, whereas cancellation of a scheduled event remains
visible. One canonical calendar event ID appears at most once, even if multiple
placements or registrations establish access. Historical Class visibility is
bounded by the effective placement dates; it does not imply attendance.

The self-only `GET /api/v1/me/calendar` endpoint accepts a positive range of
up to 93 days and paginates by canonical event UUID. My Calendar requests the
selected month and sorts the collected pages by start time. It reports
incomplete reads rather than claiming all records are present. The workspace
calendar is a separate read of learning, teaching, conferences, supervision,
and facilitation for the selected workspace. Its screen is titled Workspace
calendar. It does not include personal appointments or community events, and
My Calendar does not include conferences, supervision, or facilitation.

A personal appointment belongs to the person, with or without an organization
(migration 0155). It may be related to an organization, program or class; the
relation gives nobody else access.

Migration 0073 includes a personal appointment when the actor is a participant
on an owner calendar. Its source is `personal`. My Calendar labels that source
Personal appointment and opens the appointment record, where an invitee can
respond. Class sessions stay Class session and open My Activity. Community
registrations stay Community event and open My Events. Period counts of class
sessions and community events omit personal appointments. Conference bookings,
supervision, staff duties, generic event administration, and public
registration remain outside this account read.
