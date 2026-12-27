# Placement map

Proposal for the product owner's review, 2026-12-27. Nothing here is approved or built, and no screen has changed.

It decides where every signed-in page belongs, so navigation can be fixed without moving the clutter from the menu into the pages. It was made by reading Becomuna at `5c720706` and the Brentwood reference application (the demo) at `08d334e`. Neither was run.

## Rules used

1. **Update before adding.** If an existing page can hold the content or action, it goes there.
2. **Links need a reason.** A page links to something only when it belongs to the record or task in view, and where possible only when there is something to do. No page gets a general list of links.
3. **Menu items are for frequent work.** Everything else has one owner in the menu, which stays highlighted when it is open.
4. **Follow the demo** unless the product owner has already decided otherwise.
5. **Access does not change.** This moves pages; the API still decides who may see what. Old addresses redirect, so bookmarks and emailed links keep working.

## Result

| Decision         | Addresses | Meaning                                                                                                   |
| ---------------- | --------- | --------------------------------------------------------------------------------------------------------- |
| Menu             | 20        | Shown in the left menu for at least one role                                                              |
| Merge            | 44        | Its content becomes a section, tab, filter or action on an existing page; the old address redirects there |
| Open from record | 51        | Keeps its own page, opened from the record or task it belongs to                                          |
| Account          | 10        | Reached from the account menu or Help                                                                     |
| Leave            | 17        | Redirect, or reached from the header or a notification; no placement change                               |
| Retire           | 5         | Removed; the address redirects                                                                            |
| **Total**        | **147**   | Every signed-in address registered in the web app                                                         |

## Menus

| Role        | Left menu                                                          | Compared with the demo                             |
| ----------- | ------------------------------------------------------------------ | -------------------------------------------------- |
| Learner     | Home, My Learning, Assignments, Calendar, Messages, Discover       | Same                                               |
| Family      | Home, My Family, Calendar, Messages, Discover                      | Same                                               |
| Teacher     | Home, My Teaching, Work queue, Calendar, Messages                  | Same                                               |
| Facilitator | Home, My Sessions, Calendar, Messages                              | Same                                               |
| Registrar   | Home, Enrollment, Attendance, Calendar                             | Adds Attendance                                    |
| Site leader | Home, People, Programs, Curriculum, Operations, Calendar, Messages | Adds Curriculum and uses Messages, as you directed |
| Executive   | Home, Intelligence, Calendar                                       | Same as the demo's intelligence role               |
| Platform    | Accounts, Launch approvals, Intelligence, Calendar                 | Accounts serves as Home                            |

Someone with several roles sees one combined menu without repeats. A teacher who is also a parent sees Home, My Teaching, Work queue, My Family, Calendar, Messages and Discover. Home follows the role of the selected workspace.

The groups "Not yet placed", "Needs another role" and "Unassigned links" are removed.

## Decisions for you

1. **Who has People in the menu?** Today everyone does, by an earlier decision recorded in the code. The demo gives it only to site leaders. I recommend following the demo and letting others reach their contacts from Messages and My profile.
2. **Does Marketplace leave the site leader's menu?** It is there today. I recommend moving it inside Programs, as in the demo; Programs already shows its offers.
3. **What do roles the demo does not cover see?** I recommend Attendance for registrars; Home, Student services, Calendar and Messages for student services staff; and Home, Finance, Calendar and Messages for finance staff. Finance would open that section of the organization record.
4. **When do the "Needs another role" links go?** You asked for them so every screen could be found and placed. I recommend removing them once you approve this map.

## Page by page

The **Basis** column says where each placement comes from: **Demo** (Brentwood gives it the same place), **Existing** (Becomuna already works this way) or **Proposed** (my recommendation, which needs your judgment most). 49 are Demo, 46 Existing and 52 Proposed.

### Home

One address, with the page chosen by role. No new page is needed: the five Brentwood role homes are in the version Becomuna already pins.

| Address                 | Decision         | What happens                                                                                                                                                                                   | Basis    |
| ----------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `/`                     | Menu             | Learners get `LearnerDashboardPage`, families `GuardianDashboardPage` and site leaders `SiteLeaderDashboardPage`. Teachers keep their current home. Registrars see the `/registrar` page here. | Demo     |
| `/registrar`            | Menu             | Becomes the registrar's Home. The work queue leads; its row of school links goes (see Enrollment and Operations).                                                                              | Demo     |
| `/intelligence`         | Menu             | A menu item only for executive and platform roles. Everyone else opens it from a "View reporting" action on Home.                                                                              | Demo     |
| `/intelligence/:domain` | Open from record | A section of Intelligence.                                                                                                                                                                     | Existing |
| `/reports`              | Merge            | Into Intelligence as its report list. The two pages already share one component and one navigation.                                                                                            | Existing |
| `/reports/:reportKey`   | Open from record | Opened from Intelligence, or from the class or session it reports on.                                                                                                                          | Existing |

### My Learning (learner)

Update `/learning`. Its Brentwood page already accepts sections, so these merges need no new page. The row of 11 links is removed.

| Address                       | Decision         | What happens                                                                                                                                | Basis    |
| ----------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `/learning`                   | Menu             | Sections: Overview, Classes, Programs, Applications (all existing), plus Records.                                                           | Demo     |
| `/learning/classes/:classId`  | Open from record | Opened from the class card. Holds that class's curriculum, assignments, grades, schedule and messages.                                      | Demo     |
| `/learning/assignments`       | Menu             | Stays a menu item: daily work across all classes.                                                                                           | Demo     |
| `/learning/grades`            | Merge            | Into the class's Grades tab, with recent releases on Home. The all-class list becomes part of Records.                                      | Proposed |
| `/learning/attendance`        | Merge            | Into Records.                                                                                                                               | Proposed |
| `/learning/records`           | Merge            | Into Records, as transcripts.                                                                                                               | Proposed |
| `/learning/report-cards`      | Merge            | Into Records.                                                                                                                               | Proposed |
| `/learning/credentials`       | Merge            | Into Records, as certificates and badges. The Brentwood page also has an achievements slot.                                                 | Proposed |
| `/learning/classroom-connect` | Open from record | A "Join" action on today's session, on Home and in the class.                                                                               | Proposed |
| `/learning/course-changes`    | Merge            | A "Request a change" action on the class, with its status shown there.                                                                      | Proposed |
| `/learning/field-trips`       | Merge            | Assigned trips appear on Home and Calendar until they are over.                                                                             | Proposed |
| `/learning/school`            | Retire           | Shows an empty class list and 12 links. Its three real lists move: trips to Home, course changes to the class, released records to Records. | Proposed |
| `/learning/support`           | Open from record | Opened from the learner's profile. Kept separate because it is sensitive.                                                                   | Proposed |

### My Family (family)

Update `/family`. Each child is the starting point, as in the demo; records and requests belong to a child, not to the menu.

| Address                                 | Decision         | What happens                                                                                          | Basis    |
| --------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------- | -------- |
| `/family`                               | Menu             | Choose a child, then see their classes, records and requests. The 15 separate page links are removed. | Demo     |
| `/family/classes/:classId/grades`       | Open from record | Opened from the child's class. Replaces the "Class reference" box.                                    | Existing |
| `/family/classes/:classId/study-groups` | Open from record | Opened from the child's class when permission is needed.                                              | Existing |
| `/family/attendance`                    | Merge            | Into the child's Records.                                                                             | Demo     |
| `/family/records`                       | Merge            | Into the child's Records, as transcripts.                                                             | Demo     |
| `/family/report-cards`                  | Merge            | Into the child's Records.                                                                             | Demo     |
| `/family/credentials`                   | Merge            | Into the child's Records.                                                                             | Demo     |
| `/family/credential-delivery`           | Merge            | Into the child's Records, beside the credential it delivers.                                          | Proposed |
| `/family/records-transfer`              | Merge            | A "Transfer records" action in the child's Records, with its status.                                  | Proposed |
| `/family/course-changes`                | Merge            | A "Request a change" action on the child's class.                                                     | Proposed |
| `/family/health`                        | Merge            | An "Update health information" action on the child.                                                   | Proposed |
| `/family/field-trips`                   | Merge            | A permission request on Home and on the child, shown only while a trip needs an answer.               | Proposed |
| `/family/enrichment`                    | Merge            | Into Discover, as a summer and after-school filter.                                                   | Proposed |
| `/family/support`                       | Open from record | Opened from the child. Kept separate because it is sensitive.                                         | Proposed |

### Discover

For learners and families.

| Address                   | Decision         | What happens                                                                     | Basis    |
| ------------------------- | ---------------- | -------------------------------------------------------------------------------- | -------- |
| `/discover`               | Menu             | Adds a summer and after-school filter.                                           | Demo     |
| `/discover/:deploymentId` | Open from record | Opened from a result.                                                            | Demo     |
| `/register/:classId`      | Open from record | The Register action on an opportunity.                                           | Demo     |
| `/enrichment`             | Merge            | Learners and families use the Discover filter. Staff open seasons from Programs. | Proposed |

### Teaching and sessions

For teachers and facilitators. Class work stays in the class workspace, which already has the needed tabs.

| Address                                        | Decision         | What happens                                                                                                   | Basis    |
| ---------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------- | -------- |
| `/teaching`                                    | Menu             | "My Teaching".                                                                                                 | Demo     |
| `/teaching/gradebook`                          | Menu             | Becomes "Work queue": work to review and grades to release across classes. Each class keeps its own gradebook. | Demo     |
| `/teaching/classes/:classId`                   | Open from record | Opened from My Teaching. **Class completion is added to its roster**, beside attendance and grade evidence.    | Demo     |
| `/teaching/classes/:classId/support/:personId` | Open from record | Opened from a learner on the roster.                                                                           | Existing |
| `/classes/:classId/announcements`              | Merge            | A tab in the class for staff and learners, in place of a header link.                                          | Proposed |
| `/assessment-scoring/:scoringAssignmentId`     | Open from record | Opened from the work queue.                                                                                    | Demo     |
| `/facilitation`                                | Menu             | "My Sessions", for facilitators. Teachers see today's sessions on Home and in each class.                      | Demo     |
| `/sessions/:occurrenceId`                      | Open from record | Opened from a session on Home, Calendar or the class schedule.                                                 | Demo     |
| `/sessions/:occurrenceId/support/:personId`    | Open from record | Opened from a learner in the session.                                                                          | Existing |

### Calendar and messages

For everyone with a workspace.

| Address                           | Decision         | What happens                                                                                                          | Basis    |
| --------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------- | -------- |
| `/calendar`                       | Menu             | Keep.                                                                                                                 | Demo     |
| `/calendar/new`                   | Open from record | The Create action on Calendar.                                                                                        | Existing |
| `/calendar/appointments/:eventId` | Open from record | Opened from Calendar.                                                                                                 | Existing |
| `/calendar/events/:eventId`       | Open from record | Opened from Calendar.                                                                                                 | Existing |
| `/calendar/:source/:eventId`      | Open from record | Opened from Calendar.                                                                                                 | Existing |
| `/conferences`                    | Open from record | Reached from Calendar, a child or a booking notification, not the menu. The page itself is rebuilt without typed IDs. | Demo     |
| `/messages`                       | Menu             | Keep.                                                                                                                 | Demo     |
| `/notifications`                  | Leave            | The bell in the header.                                                                                               | Existing |
| `/alerts/:alertId`                | Leave            | Opened from the alert's notification.                                                                                 | Existing |
| `/surveys/:invitationId`          | Leave            | Opened from the survey invitation.                                                                                    | Existing |

### People (site leader)

Two People pages exist today: a personal one and the organization's.

| Address                                           | Decision         | What happens                                                                               | Basis    |
| ------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------ | -------- |
| `/people`                                         | Menu             | The site leader's People. For other roles, see decision 1.                                 | Demo     |
| `/organizations/:organizationId/people`           | Merge            | Into People, as its invite and access management. One People destination, not two.         | Proposed |
| `/organizations/:organizationId/people/:personId` | Open from record | Opened from any person's name. Records, attendance and support for that person start here. | Demo     |

### Programs and Curriculum (site leader)

Update `/programs`. It already lists programs and shows marketplace offers; its six destination cards are replaced by the program record.

| Address                                                                              | Decision         | What happens                                                                                                | Basis    |
| ------------------------------------------------------------------------------------ | ---------------- | ----------------------------------------------------------------------------------------------------------- | -------- |
| `/programs`                                                                          | Menu             | The program list, with Create program.                                                                      | Demo     |
| `/programs/overview`                                                                 | Retire           | The same page at a second address. Redirect to `/programs`.                                                 | Existing |
| `/programs/new`                                                                      | Open from record | The Create program action.                                                                                  | Existing |
| `/programs/:programId`                                                               | Open from record | The center of program work: overview, offerings, classes and learners (existing tabs).                      | Demo     |
| `/programs/:programId/studio`                                                        | Open from record | The Edit action on a program.                                                                               | Existing |
| `/catalog`                                                                           | Merge            | Publishing an offering moves to the program's Offerings tab.                                                | Proposed |
| `/catalog/organizations/:organizationId/offering-versions/:offeringVersionId/prices` | Open from record | Opened from an offering.                                                                                    | Existing |
| `/deployments`                                                                       | Merge            | "Offer this program" becomes an action on the Offerings tab, which lists where it runs.                     | Proposed |
| `/deployments/:deploymentId`                                                         | Open from record | Opened from the Offerings tab.                                                                              | Demo     |
| `/deployments/:deploymentId/credentials`                                             | Open from record | Opened from the deployment.                                                                                 | Existing |
| `/classes`                                                                           | Open from record | The all-classes view, opened from Programs. Each program shows its own classes.                             | Demo     |
| `/classes/:classId`                                                                  | Open from record | Opened from any class name. Gains the class's completion policy.                                            | Demo     |
| `/classes/:classId/credentials`                                                      | Open from record | Opened from the class.                                                                                      | Existing |
| `/completion`                                                                        | Merge            | Publishing a policy moves to the program; adopting one moves to the class. Replaces the ID and JSON fields. | Proposed |
| `/marketplace`                                                                       | Open from record | Opened from Programs, which already shows its offers. See decision 2.                                       | Demo     |
| `/marketplace/:listingId`                                                            | Open from record | Opened from an offer.                                                                                       | Demo     |
| `/curriculum`                                                                        | Menu             | Kept in the menu at your direction. The demo places it inside Programs.                                     | Existing |
| `/curriculum/new`                                                                    | Open from record | The Create action. Its separate ID forms become steps on the course record.                                 | Proposed |
| `/curriculum/:courseId`                                                              | Open from record | Opened from Curriculum. Review, publish, adopt and withdraw happen here.                                    | Demo     |

### Enrollment and student records

For registrars. A site leader reaches Enrollment through Operations.

| Address                                            | Decision         | What happens                                                                       | Basis    |
| -------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------- | -------- |
| `/enrollments`                                     | Menu             | "Enrollment": applications, places, waitlists and changes.                         | Demo     |
| `/registrar/course-changes`                        | Merge            | Into Enrollment, as a queue.                                                       | Proposed |
| `/registrar/inquiries`                             | Merge            | Into Enrollment, as the queue before applications.                                 | Proposed |
| `/registrar/health-review`                         | Merge            | Into Enrollment, as a queue, shown only to health reviewers.                       | Proposed |
| `/registrar/records-transfer`                      | Merge            | Into the registrar's Home queue; the handoff happens on the student.               | Proposed |
| `/registrar/credential-delivery`                   | Merge            | An action on the student's credential.                                             | Proposed |
| `/registrar/diplomas`                              | Merge            | The step after a graduation decision, on the student.                              | Proposed |
| `/registrar/school-year`                           | Open from record | Opened from Operations and the registrar's Home. Used a few times a year.          | Demo     |
| `/attendance`                                      | Menu             | "Attendance", for registrars. See decision 3.                                      | Proposed |
| `/site-day`                                        | Merge            | Into Attendance, as a Today filter. It shows the same records for one date.        | Proposed |
| `/field-trips`                                     | Open from record | Opened from Operations; each trip also appears on Calendar.                        | Demo     |
| `/student-services`                                | Open from record | Opened from Operations, or a menu item for student services staff. See decision 3. | Demo     |
| `/student-services/support`                        | Merge            | Into Student services, as the caseload view.                                       | Proposed |
| `/student-services/safeguarding`                   | Open from record | Opened from Student services. Kept separate because access is restricted.          | Demo     |
| `/student-services/safeguarding/:caseId/:personId` | Open from record | Opened from Safeguarding.                                                          | Existing |

### Operations: sites (site leader)

Update the existing site settings page, which already has sections for profile, rooms, documents, approval and website.

| Address                                                                                          | Decision         | What happens                                                                                             | Basis    |
| ------------------------------------------------------------------------------------------------ | ---------------- | -------------------------------------------------------------------------------------------------------- | -------- |
| `/site/settings`                                                                                 | Menu             | "Operations". Opens the current site.                                                                    | Demo     |
| `/organizations/:organizationId/sites/:siteId/settings`                                          | Open from record | The page Operations opens. **Site qualification and operating authorization join its Approval section.** | Demo     |
| `/organizations/:organizationId/sites/:siteId/settings/:section`                                 | Open from record | Its sections.                                                                                            | Existing |
| `/organizations/:organizationId/operations/:operationId/sites/:siteId/website`                   | Open from record | Opened from the Website section.                                                                         | Demo     |
| `/website-templates`                                                                             | Merge            | Into Website, as "Choose a design". It is already linked there.                                          | Proposed |
| `/organizations/:organizationId/sites/:siteId/launch`                                            | Open from record | Opened from site setup until the site is live.                                                           | Demo     |
| `/organizations/:organizationId/operations/:operationId/sites/:siteId/launches/:launchId`        | Open from record | Opened from site setup.                                                                                  | Existing |
| `/organizations/:organizationId/operations/:operationId/sites/:siteId/launches/:launchId/studio` | Open from record | Opened from site setup.                                                                                  | Existing |
| `/site/new`                                                                                      | Open from record | A Create site action on the organization, and the sign-in page.                                          | Demo     |

### Operations: organization (site leader)

Update the existing organization record. It already has section navigation, but with up to 12 entries in one flat list. Group them as People and partners, Communications, Finance, and Settings.

| Address                                                | Decision         | What happens                                                                                | Basis    |
| ------------------------------------------------------ | ---------------- | ------------------------------------------------------------------------------------------- | -------- |
| `/organizations`                                       | Open from record | The list, for people with more than one organization.                                       | Demo     |
| `/organizations/:organizationId`                       | Open from record | The organization record.                                                                    | Demo     |
| `/organizations/:organizationId/relationships`         | Merge            | Section: People and partners.                                                               | Proposed |
| `/organizations/:organizationId/campaigns`             | Merge            | Section: Communications.                                                                    | Proposed |
| `/organizations/:organizationId/campaigns/:campaignId` | Open from record | Opened from a campaign.                                                                     | Existing |
| `/organizations/:organizationId/surveys`               | Merge            | Section: Communications.                                                                    | Proposed |
| `/organizations/:organizationId/alerts`                | Merge            | Section: Communications.                                                                    | Proposed |
| `/organizations/:organizationId/billing`               | Merge            | Section: Finance. **Subscriptions belong here.**                                            | Proposed |
| `/organizations/:organizationId/billing/:invoiceId`    | Open from record | Opened from an invoice.                                                                     | Existing |
| `/organizations/:organizationId/online-sales`          | Merge            | Section: Finance.                                                                           | Proposed |
| `/organizations/:organizationId/purchasing`            | Merge            | Section: Finance.                                                                           | Proposed |
| `/organizations/:organizationId/funding`               | Merge            | Section: Finance.                                                                           | Proposed |
| `/organizations/:organizationId/professional-services` | Open from record | Opened from the organization. **Matching and completing a request happen on that request.** | Demo     |
| `/organizations/:organizationId/settings`              | Merge            | Section: Settings.                                                                          | Proposed |
| `/organizations/:organizationId/classification`        | Merge            | Section: Settings.                                                                          | Proposed |
| `/organizations/:organizationId/go-links`              | Merge            | Section: Settings.                                                                          | Proposed |

### Platform administration

For platform staff only.

| Address                      | Decision | What happens                                | Basis |
| ---------------------------- | -------- | ------------------------------------------- | ----- |
| `/platform/accounts`         | Menu     | The platform administrator's accounts page. | Demo  |
| `/platform/launch-approvals` | Menu     | Keep.                                       | Demo  |

### Account menu and help

None of these belong in the left menu, which today lists 15 personal settings pages.

| Address                    | Decision | What happens                                                                       | Basis    |
| -------------------------- | -------- | ---------------------------------------------------------------------------------- | -------- |
| `/me/settings`             | Account  | "Settings".                                                                        | Existing |
| `/me/settings/:section`    | Account  | Its sections.                                                                      | Existing |
| `/me/settings/activity`    | Account  | A section.                                                                         | Existing |
| `/me/settings/purchases`   | Account  | A section. **Benefit balances belong here and at checkout.**                       | Existing |
| `/me/purchases/:invoiceId` | Account  | Opened from a purchase.                                                            | Existing |
| `/me/professional-profile` | Account  | Opened from My profile, for people who teach or offer services.                    | Demo     |
| `/me/role-invitation`      | Account  | Into My organizations. Pending invitations also show on Home.                      | Proposed |
| `/help`                    | Account  | "Help" in the account menu and on the sign-in page.                                | Proposed |
| `/privacy`                 | Account  | Linked from Help and the sign-in page.                                             | Proposed |
| `/terms`                   | Account  | Linked from Help and the sign-in page.                                             | Proposed |
| `/start/family`            | Retire   | Loads no dependents, so it shows none even when some exist. Redirect to `/family`. | Proposed |
| `/start/student`           | Retire   | Shows an empty class list. Redirect to `/learning`.                                | Proposed |
| `/start/staff`             | Retire   | An empty profile with two links. Redirect to `/me/professional-profile`.           | Proposed |

### Redirects and return addresses

No visible page of their own. Leave as they are.

| Address                  | Decision | What happens                            | Basis    |
| ------------------------ | -------- | --------------------------------------- | -------- |
| `/me/activity`           | Leave    | To account settings.                    | Existing |
| `/me/purchases`          | Leave    | To account settings.                    | Existing |
| `/purchases/:outcome`    | Leave    | Return from payment.                    | Existing |
| `/finance/payout-return` | Leave    | Return from payout setup.               | Existing |
| `/guardian/attendance`   | Leave    | Update to point at the child's Records. | Existing |
| `/guardian/health`       | Leave    | To family support.                      | Existing |
| `/guardian/students`     | Leave    | To My Family.                           | Existing |
| `/student`               | Leave    | To Home.                                | Existing |
| `/student/courses`       | Leave    | To My Learning.                         | Existing |
| `/student/assignments`   | Leave    | To Assignments.                         | Existing |
| `/student/notifications` | Leave    | To Notifications.                       | Existing |
| `/student/support`       | Leave    | To support.                             | Existing |
| `/teacher/gradebook`     | Leave    | To Work queue.                          | Existing |
| `/class/:classId`        | Leave    | To the class.                           | Existing |

## Unfinished workflows

Each joins an existing page. No new page is proposed.

| Workflow                             | Where it goes                         | Ready to build?                                                                      |
| ------------------------------------ | ------------------------------------- | ------------------------------------------------------------------------------------ |
| Record class completion              | Roster in the teacher's class         | Yes. The demo shows it, and program requirements already update when it is recorded. |
| Match and complete a service request | The request, on Professional services | Confirm a real user, then design in Brentwood                                        |
| Site qualification and authorization | Approval section of Operations        | Confirm how it relates to today's launch approval                                    |
| Issue and cancel subscriptions       | Finance section of the organization   | Confirm a real user, then design in Brentwood                                        |
| Benefit balances                     | Checkout, and Purchases & receipts    | Confirm a real user, then design in Brentwood                                        |

## Where not to copy the demo

The demo's Operations tab is itself a list of 16 links in three panels. Copying it would break rule 2. Use its grouping, but show status and what needs attention in each section.

## Brentwood work needed first

- **Probably none:** the menu, redirects, the three role homes and the My Learning sections.
- **Changes to existing pages:** My Family (child records and requests), Programs (offerings, deployments and policies), Enrollment (added queues), Operations and the organization record (grouped sections), and class completion.

Each needs its slots confirmed against the pinned version before work starts.

## Order of work

1. **Menus and redirects.** Lands with step 2, so no page becomes unreachable.
2. **Role homes and My Learning.** Little or no Brentwood work.
3. **My Family and Conferences.** The heaviest typed-ID screens that families see.
4. **Teacher class,** including completion.
5. **Programs, Enrollment and student records.**
6. **Operations and the organization record.**

A page leaves the menu only after its new entry point works. Until then it stays where it is.

## How each step is accepted

- A person in the role completes the real task from Home, on phone and desktop, without typing an ID or address.
- Every old address opens the right place.
- Someone without access still cannot open the page.
- The navigation test still finds one owner for every address, and a new check limits each role's menu to seven items.

## Limits

- Placements marked Proposed are judgments from reading code. The journeys in the order above are the real test.
- Some merged views may need names or lists the API does not return. Where that would need a database change, the view ships without that detail.
- Public pages, sign-in and the classroom display are outside this map.
- Search across records is a separate workstream. "Find a page" keeps working, but finds only menu pages, so it should also cover the pages that leave the menu.
