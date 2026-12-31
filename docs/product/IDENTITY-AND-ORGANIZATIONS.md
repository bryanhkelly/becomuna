# Identity and organizations

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Authenticate people and organize authority across providers, sites and networks.

## Actors

Platform and organization administrators, staff, learners and guardians.

## Capabilities

Identity invitations, verified identity binding, role assignments, scoped organizations/operations/sites, guardian authority and networks. A signed-in person may save a site and choose whether that site may receive contact details. Each person is one identity with many roles: the People directory lists a person once with every role and where it applies, and a person record (`getOrganizationPerson`) gathers roles, program profiles, account access, teaching, learning, guardianship and derived activity for directory readers. The record also carries a schedule and teaching load (`getOrganizationPersonSchedule`), and deeper sections (`getOrganizationPersonDetails`), each returned only to readers permitted to see it: age designation, class age policies, release collectors, communication preferences, audit trail, admissions, purchases, invoices, credentials and professional records. Managers set role end dates, offboard a person with a recorded reason, and record, verify and revoke professional records; People and access lists records expiring within 60 days. The directory filters by site and status and searches names (first, last, preferred or a whole name in either order), local identifiers and, for people the reader manages, exact email.

## Business rules

Anyone can create a site ([site sign-up](../development/log/2026-12/2026-12-18-site-signup.md)). A person without an account starts at `/site/new` (`requestSiteSignup`) with the site name, an optional responsible organization name, whether learning happens in person or online, their name and email. Nothing is created until they redeem the emailed 8-digit code and choose a password (`completeSiteSignup`); that one transaction creates their person, account, private access code, a new organization, one operation and the site, makes them `organization_administrator` of that organization only, and signs them in to its Launch Studio. A signed-in person creates a site the same way without the email step (`createOwnSite`). The request answers the same whether or not the email can sign up, an email that already has an account or a pending invitation is not recorded, and one person can found at most ten organizations a day. Creating a site publishes no website, creates no program, opens no enrollment and grants nothing in any other organization. Establishing an organization for someone else, and adding sites to an existing organization, still need `establish_organization` or `manage_organization`.

Anyone 13 or older creates their own account at `/start`, without an invitation ([joining a program](../development/log/2026-12/2026-12-28-program-joining-and-my-sites.md)). One person has one account. It belongs to no site, holds no role and enrolls nobody, and nobody is asked to choose a church or school to get one. Where a person belongs is read from the programs they apply to and join: account settings list their sites as enrolled, waiting for a decision, on record or past, for the sites that deliver the program. Following a site is private, separate and grants nothing. A site sees only the applications and enrollments of its own programs. An adult gives their birth date once, when a program checks ages; a school receives it only when they apply or register there.

A parent or guardian creates a family account at `/start/family` and adds children who have no account ([families start on their own](../development/log/2026-12/2026-12-28-family-self-service.md)). Adding a child gives authority for enrollment only; the school confirms the relationship and grants the rest. All of this is implemented and awaits its migrations on primary.

Sign-up asks for a birthday first, without saying what it changes ([child and teen accounts](../development/log/2026-12/2026-12-30-child-and-teen-accounts.md), migration `0250-child-and-teen-accounts`). A child under 13 gives a first name and a parent's email (`requestChildAccount`). The parent, once signed in with that confirmed address, approves or declines in My Family (`decideMyGuardianRequest`); declining deletes the request, and approving adds the child as if the parent had added them. The parent may then give the child a username and password, replace the password or turn the sign-in off (`setMyChildSignIn`, `closeMyChildSignIn`); a username works in place of an email at sign-in and never receives email. Someone 13 to 17 signs up with their own email and names a parent's. Until that parent agrees, the teenager may correct the address or, after a refusal, ask another parent (`getMyParentRequest`, `changeMyParentEmail`); the earlier address can no longer answer. If the wrong person approved, the teenager sees who acts for them and removes them, then asks someone else (`listMyGuardians`, `revokeGuardianAuthority`), until a school has confirmed that person. Staff who may confirm a guardian may remove one instead, including one a colleague confirmed at their school. Programs the removed person approved wait for a new answer, a sign-in they set up is turned off, and enrollments already made stay. Until they turn 18, a parent they are linked to approves each program before they apply or enroll themself (`requestMyProgramApproval`, `decideMyProgramApproval`); a parent or staff member acting for them needs no approval. The database enforces this for every way into a program. A minor by their own or their parent's declaration cannot change that birth date, buy, found a site or hold a role other than learner. A parent's email shows control of an address, not legal guardianship: the school still confirms the relationship before a parent sees any record.

Each signed-in person manages their own account in settings ([account self-service](../development/log/2026-12/2026-12-18-account-self-service.md)), only while acting for themselves; a represented context is refused. They correct their name, preferred name and one contact phone (`updateMyPersonalInformation`). Changing the sign-in email (`requestMyEmailChange`, `confirmMyEmailChange`) and turning on two-step verification need a sign-in or confirmation within the last 10 minutes; the new email must not belong to another account and takes effect only when the code sent to it is redeemed, and the old address is told. Changing the password (`changeMyPassword`) needs the current password and signs out the person's other sessions unless they choose otherwise. With two-step verification on, a correct password answers `two_step_required` and a code is emailed; the session opens only with that code (`createTwoStepSession`). Email-code sign-in is unaffected. Preferences (`getMyPreferences`, `updateMyPreferences`) hold language, time zone, date and time format, accessibility and appearance. A person downloads their own data (`exportMyData`). Requesting closure (`requestMyAccountClosure`) schedules it 30 days ahead and can be cancelled until then; nothing is deleted yet, because the deletion step is not built.

An organization says whether it teaches at more than one location and whether it runs separate programs with their own staff, enrollment and records ([simple mode](../development/log/2026-12/2026-12-28-simple-mode-and-event-people.md), migration `0232-organization-structure`). Both answers start as No. A No leaves that level out of the header, role forms and the organization page: a role then applies as widely as it can. A Yes brings the level back, and nothing is redone. A level with more than one open record always counts as Yes and cannot be answered No (`getOrganizationStructure`, `setOrganizationStructure`). The answers change what screens show, never what anyone may do.

The authenticated actor never changes when a represented person is selected. Scope headers narrow selection; they do not grant permission. Guardian authority is purpose-bound. Organization administration does not imply every domain grant.

Whoever runs an organization or a site has the highest access there ([administrators and site leaders](../development/log/2026-12/2026-12-31-administrators-highest-access.md), migration `0280-administrators-highest-access`). An organization administrator can do what a registrar, a teacher's class tools and the finance role allow, in the whole organization. A site leader can do the same at their own site, without money. For a site leader, a class or offering counts only when it runs at that site alone, and work on a whole program only when the program does. The course catalog and academic records belong to the whole organization, so work on them outside a class needs the organization to have no other site. Some work still goes to named people and never comes with leading: safeguarding, health, support and custody records, supervising children in a room, awards, and platform work. Grading a class or taking a session's attendance still needs a place on its staff. An administrator can add someone to the staff.

## Lifecycle

Invite, verify and activate identities; assign or revoke scoped authority; select workspace independently of identity. An invitation to an email already held by an established member of the organization is refused (`person_exists`) so another role is added to the existing person instead of creating a duplicate. Accepting the invitation activates the account, not the role: a person whose only roles are still offered meets a full-screen step before the workspace, where they accept each role or leave it for later. Until then the People page lists them as invited, under Everyone and under the organization. Staff of one organization (administrators, site leaders, registrars, teachers, room facilitators and partner administrators) see each other's names and roles in People. Learners and guardians neither appear in that list nor receive it, and contact details still need the directory permission. Program profiles can be corrected in place, with an audit event. An invitation made on the People pages is emailed; the page says whether the email was accepted and always shows the private code, so it can be shared another way.

## Authorization

Verified token binding, restricted database context and concealed unauthorized resources.

## Dependencies

Programs, SIS, communications and every protected domain.

## Implementation

- [identity module](../../apps/api/src/modules/identity)
- [organization module](../../apps/api/src/modules/organization)
- [workspaces module](../../apps/api/src/modules/workspaces)
- [WS-01 detailed consumer contract](../api/workstreams/ws-01/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [organization-journeys integration scenarios](../../apps/api/tests/integration/organization-journeys.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Explicit versus inferred site propagation and bounded operation expansion remain active scope work. Review [active development state](../development/STATE.json) before assigning work.
