# Placement map

Approved by the product owner on 2026-12-27, including the suggested answers to the open questions. All eight steps of the [order of work](#order-of-work) are built, with the limits recorded under each. The same day the owner asked for six usability changes to them, recorded where they apply below and in their [log](../../log/2026-12/2026-12-27-menus-queue-and-safety-report.md): Messages in every menu, a bar on phones, one icon for each item, a Work queue ordered by urgency, items that open the exact request, and a safety report written for learners.

It decides where every signed-in page belongs, so navigation can be fixed without moving the clutter from the menu into the pages. It was made by reading Becomuna at `5c720706`, the Brentwood reference application (the demo) at `08d334e` and the Hadalian publisher hub (`hadalian-test`) at `bd21767`. None of them was run.

## Rules used

1. **Update before adding.** If an existing page can hold the content or action, it goes there.
2. **Links need a reason.** A page links to something only when it belongs to the record or task in view, and where possible only when there is something to do. No page gets a general list of links.
3. **Menu items are for frequent work.** Everything else has one owner in the menu, which stays highlighted when it is open.
4. **Follow the demo** unless the product owner has decided otherwise.
5. **Access does not change.** This moves pages; the API still decides who may see what. Old addresses redirect, so bookmarks and emailed links keep working.

## Result

| Decision         | Addresses | Meaning                                                                                                   |
| ---------------- | --------- | --------------------------------------------------------------------------------------------------------- |
| Menu             | 19        | Shown in the left menu for at least one role                                                              |
| Merge            | 45        | Its content becomes a section, tab, filter or action on an existing page; the old address redirects there |
| Open from record | 51        | Keeps its own page, opened from the record or task it belongs to                                          |
| Account          | 10        | Reached from the account menu or Help                                                                     |
| Leave            | 17        | Redirect, or reached from the header or a notification; no placement change                               |
| Retire           | 5         | Removed; the address redirects                                                                            |
| **Total**        | **147**   | Every signed-in address registered in the web app                                                         |

The only new address is the shared Work queue, which replaces `/teaching/gradebook`.

## Menus

| Role        | Left menu                                                                                   | Compared with the demo                                                        |
| ----------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Learner     | Home, My Learning, Assignments, Calendar, Messages, Discover                                | Same                                                                          |
| Family      | Home, My Family, Calendar, Messages, Discover                                               | Same                                                                          |
| Teacher     | Home, Work queue, My Teaching, Calendar, Messages                                           | Same items                                                                    |
| Facilitator | Home, My Sessions, People, Calendar, Messages                                               | Adds People                                                                   |
| Registrar   | Home, Work queue, Front desk, Enrollment, Student records, People, Calendar, Messages       | Adds Work queue, Front desk, Student records, People and Messages             |
| Site leader | Home, Work queue, People, Programs, Curriculum, Marketplace, Operations, Calendar, Messages | Adds Work queue, Curriculum and Marketplace; Messages replaces Communications |
| Executive   | Home, Reports, Calendar, Messages                                                           | Adds Messages                                                                 |
| Platform    | Home, Accounts, Launch approvals, Reports, Calendar, Messages                               | Adds Accounts and Messages                                                    |

Someone with several roles sees one combined menu without repeats. When some of those roles are work and others are their own, the menu is grouped: Home, then Work, then Family (or Learning), then what both share. Home follows the role of the selected workspace. Every item that can appear in a menu has its own icon, and a test fails if two share one.

### On a phone

A bar at the bottom holds four items and More, which opens the full menu. Someone with several roles gets the bar of the role their Home follows.

| Role             | Phone bar                                     |
| ---------------- | --------------------------------------------- |
| Learner          | Home, My Learning, Assignments, Messages      |
| Family           | Home, My Family, Calendar, Messages           |
| Teacher          | Home, Work queue, My Teaching, Messages       |
| Facilitator      | Home, My Sessions, Calendar, Messages         |
| Registrar        | Home, Work queue, Enrollment, Student records |
| Site leader      | Home, Work queue, People, Messages            |
| Executive        | Home, Reports, Calendar, Messages             |
| Platform         | Home, Accounts, Launch approvals, Messages    |
| Student services | Home, Student services, Calendar, Messages    |
| Finance          | Home, Finance, Calendar, Messages             |
| No other role    | Home, Calendar, Messages, Discover            |

The groups "Not yet placed", "Needs another role" and "Unassigned links" are removed.

## Decided by the product owner

- **Home** is the same place for every role. `/registrar` is not a home page.
- **Work queue** is for teachers, facilitators, registrars and site leaders.
- **Registrars do not take attendance.** They keep the official record.
- **Marketplace** is a different job for a site leader and a learner.
- **Learners will buy more than classes and programs,** such as tutoring and materials.
- **People is in the menu for site leaders, registrars and room facilitators.** Messages links to it for everyone.
- **Everyone can send private messages,** whatever their role.
- **Learners under 18 cannot message each other privately.**
- **Guardians can see private messages between staff and their child under 18,** except safety alerts.
- **A separate safety alert** lets a child tell staff something without guardians seeing it. It goes to the whole safeguarding team.
- **The site leader keeps all nine menu items for now.** Merging is reviewed after people have used it.

## Work queue

One page, with the same name and layout for all four roles, showing only what the person is allowed to act on. Home shows the first few items and opens the full list.

| Role        | Items                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------- |
| Teacher     | Work to grade, grades to release, attendance not recorded                                   |
| Facilitator | Attendance not recorded, room duties                                                        |
| Registrar   | Absence calls, applications, absence excuses and notices, course changes, transfer requests |
| Site leader | Approvals, unfinished setup, attendance gaps                                                |

The list is ordered by urgency: Overdue, Today, then Waiting, oldest first, and can be narrowed to one type. Only work with a real date can be overdue: attendance for a past day, an absence notice for a past day, or records not sent by a learner's last day. Everything else is Waiting, because it has no deadline to miss. Each item opens the exact request, day or duty, and a line above the page offers the next item.

Facilitators have the queue on Home rather than in the menu, because their work belongs to today's sessions. There is no single API for this list, so it is assembled from existing ones. Where one of those loads only part of the data, the count says "at least".

## People and Messages

| Role             | What People shows                                                    | Today                                                                      |
| ---------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Site leader      | Everyone in the organization, with invitations and access            | The directory works; invitations are on the second People page             |
| Registrar        | The same directory, for looking people up                            | Their role already allows it                                               |
| Room facilitator | Learners and staff in their own sessions, not the whole organization | Nearly empty: the page knows only about classes someone teaches or attends |
| Everyone else    | People from their classes, study groups and family                   | Works                                                                      |

- **People and Student records differ.** People finds anyone; Student records is for work such as transcripts and report cards. Both open the same person record.
- **Enrollment affiliates a learner** (product owner, 2026-12-27). An enrolled learner is in People and has a record without holding a role. Applicants are not. A learner who has left is under Former learners, and their record still opens for registrars and site leaders. Built ([log](../../log/2026-12/2026-12-27-enrollment-affiliates-learners.md)). An administrator, or the leader of a site that runs the learner's program, may add their guardian ([log](../../log/2026-12/2026-12-27-guardians-for-enrolled-learners.md)).
- **Facilitators' people come from their sessions.** The app already loads each session's participants, so this probably needs no database change. Confirm before building.
- **Messages has one New message button.** It opens People; choosing someone returns to Messages with that person selected. Today People opens the class's messages and the person must be chosen again.
- **Everyone can open People from Messages.** A People button sits beside New message, so a role without a People menu item still reaches it.
- **No dead ends.** Message appears only for people the viewer may message.

### Who can message whom

Everyone can send private messages. Today the rules allow only conversations tied to a class, between its teachers, its registrar, its learners and their guardians. Site leaders, room facilitators and other staff cannot start one in those roles, and neither can two teachers or two learners. Changing this needs a database change, so it is separate work.

Proposed limits. The rules for learners under 18 are decided; the rest are for the owner to confirm:

| Person             | Can message                                                                                           |
| ------------------ | ----------------------------------------------------------------------------------------------------- |
| Staff, in any role | Other staff in their organization, and the learners and guardians they work with                      |
| Guardian           | Their child, and staff who work with their child                                                      |
| Adult learner      | Their staff, classmates, study group members and any guardian                                         |
| Learner under 18   | Their staff and guardians, but not other learners. They still have class discussions and study groups |

Guardians can read private messages between staff and their child under 18. Proposed details:

- Only guardians with current authority over the child's learning can read them, and access ends at 18.
- Both the child and the staff member see a notice that guardians can read the conversation.
- It applies to new conversations. Existing ones were started without that notice.

### Safety alert

A separate type of message, chosen from New message. It builds on the safety report already in the app (`/api/v1/safeguarding-reports`) instead of adding a second system. The name is "Safety alert" because the app already uses "alert" for organization announcements.

| Part                                      | Today                                                            | Needed                                                                                   |
| ----------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| A learner tells staff something privately | Works, as a form on the support page, in words a child would use | Offer it in New message; have a safeguarding expert review the wording                   |
| Only the safeguarding team can open it    | Works: report access is limited to them                          | Also exclude a team member who is that child's guardian, or whom the alert is about      |
| The team is told at once                  | No notification found; the report waits in a queue               | Notify the team, without details in the notification                                     |
| Staff and child can reply                 | Not possible: the child gets only a receipt                      | A private conversation on the report                                                     |
| Guardians never see it                    | They have no access to the report                                | Also keep it out of notifications, email, activity and anything else a guardian can open |

Proposed rules:

- **Only the type decides.** Staff cannot hide an ordinary conversation from guardians. If a child shares something unsafe there, staff file their own report, which teachers and facilitators can already do.
- **The child knows the difference before writing.** Ordinary messages say guardians can read them; a safety alert says who will read it, and that staff may need to act on it to keep someone safe.
- **It is not an emergency service.** The page shows where to get immediate help.
- **It is offered only where a safeguarding team is set up.** The existing report already refuses otherwise. Elsewhere the page shows the organization's own way to report.
- **Shared devices.** It stays out of the ordinary conversation list, where someone at home could see it.

Replies, team notifications and the guardian exclusion probably need database changes. Do not present this to children as an alert until the team is notified. Someone qualified should review the rules on mandatory reporting and guardians' rights to records first.

## Publisher hub

Modeled on the Hadalian publisher hub, as the owner suggested. It is shown only to organizations that sell or are set up to sell; others see an invitation to start.

| Section           | From Hadalian                                              | In Becomuna                                                                                                           |
| ----------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Overview          | Totals, publishing stages and one "needs attention" notice | Active listings, licenses sold, sales, and listings waiting on someone                                                |
| Listings          | Products by state, each opening its own record             | Curriculum listings by state: propose, accept or withdraw, with distribution rights and revenue shares on the listing |
| Sales and payouts | Shown there but switched off                               | Already in the app: payments, refunds, disputes, payout setup and supplier payables                                   |

Worth copying: the status-first overview, the single attention notice, a record for each listing, and the link between browsing and publishing. Not worth copying: two rows of number cards, tabs that do nothing yet, and six separate upload buttons.

## What learners can buy

| Item                                          | Today                                                                                 | Needs                                                |
| --------------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Classes and programs                          | Already in the app                                                                    | Nothing                                              |
| Tutoring sold as a program with its own class | Fits the existing purchase                                                            | A product decision that this is good enough to start |
| Tutoring or services sold on their own        | Staff can request a service, but learners cannot, and it has no price list or payment | A database change, including the matching fix below  |
| Materials sold on their own                   | Not possible: every price belongs to a program offering                               | A database change                                    |

**Do not connect service matching to a screen yet.** The database function behind it (`match_professional_engagement`) records whichever provider is named as holding a verified certification, issued by "synthetic-test", without checking anything. That must be fixed before tutors or service providers are offered to families.

All of these belong in Discover as types of result, as the demo does for educator services. Discover shows a type only once it can be bought, so there are no empty sections.

## Open questions, answered with the approval

1. **What do roles the demo does not cover see?** Agreed: Home, Student services, Calendar and Messages for student services staff; Home, Finance, Calendar and Messages for finance staff. Finance opens that section of the organization record.
2. **When do the "Needs another role" links go?** The owner asked for them so every screen could be found and placed. Agreed: once this map is approved.

## Page by page

The **Basis** column says where each placement comes from: **Demo** (Brentwood gives it the same owner), **Existing** (Becomuna already works this way) or **Proposed** (my recommendation, which needs your judgment most). 46 are Demo, 46 Existing and 55 Proposed.

### Home

Home is `/` for everyone, whatever their role. The Brentwood layouts are already in the version Becomuna pins.

| Address                 | Decision         | What happens                                                                                                                                                                                                                                                                                                     | Basis    |
| ----------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `/`                     | Menu             | Always called Home, at one address, with the same order of parts for every role: what needs you, today, then your work. The Brentwood layout for the role supplies the content: `LearnerDashboardPage`, `GuardianDashboardPage`, `TeachingDashboardPage`, `RegistrarDashboardPage` or `SiteLeaderDashboardPage`. | Demo     |
| `/registrar`            | Menu             | Stops being a home page and becomes **Student records**: students, report cards, transcripts, credits and graduation. Its row of school links goes.                                                                                                                                                              | Proposed |
| `/intelligence`         | Menu             | A menu item only for executive and platform roles. Everyone else opens it from a "View reporting" action on Home.                                                                                                                                                                                                | Demo     |
| `/intelligence/:domain` | Open from record | A section of Intelligence.                                                                                                                                                                                                                                                                                       | Existing |
| `/reports`              | Merge            | Into Intelligence as its report list. The two pages already share one component and one navigation.                                                                                                                                                                                                              | Existing |
| `/reports/:reportKey`   | Open from record | Opened from Intelligence, or from the class or session it reports on.                                                                                                                                                                                                                                            | Existing |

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

The marketplace, as a learner or family uses it.

| Address                   | Decision         | What happens                                                                                                                                                                              | Basis    |
| ------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `/discover`               | Menu             | Where learners and families find and pay for everything: classes, programs, tutoring and materials. Adds a summer and after-school filter. Learners do not get a second Marketplace item. | Demo     |
| `/discover/:deploymentId` | Open from record | Opened from a result.                                                                                                                                                                     | Demo     |
| `/register/:classId`      | Open from record | The Register action on an opportunity.                                                                                                                                                    | Demo     |
| `/enrichment`             | Merge            | Learners and families use the Discover filter. Staff open seasons from Programs.                                                                                                          | Proposed |

### Teaching and sessions

For teachers and facilitators. Class work stays in the class workspace, which already has the needed tabs.

| Address                                        | Decision         | What happens                                                                                                | Basis    |
| ---------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------- | -------- |
| `/teaching`                                    | Menu             | "My Teaching".                                                                                              | Demo     |
| `/teaching/gradebook`                          | Merge            | Into the shared Work queue, as work to grade and grades to release. Each class keeps its own gradebook.     | Demo     |
| `/teaching/classes/:classId`                   | Open from record | Opened from My Teaching. **Class completion is added to its roster**, beside attendance and grade evidence. | Demo     |
| `/teaching/classes/:classId/support/:personId` | Open from record | Opened from a learner on the roster.                                                                        | Existing |
| `/classes/:classId/announcements`              | Merge            | A tab in the class for staff and learners, in place of a header link.                                       | Proposed |
| `/assessment-scoring/:scoringAssignmentId`     | Open from record | Opened from the Work queue.                                                                                 | Demo     |
| `/facilitation`                                | Menu             | "My Sessions", for facilitators. Teachers see today's sessions on Home and in each class.                   | Demo     |
| `/sessions/:occurrenceId`                      | Open from record | Opened from a session on Home, Calendar or the class schedule.                                              | Demo     |
| `/sessions/:occurrenceId/support/:personId`    | Open from record | Opened from a learner in the session.                                                                       | Existing |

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
| `/messages`                       | Menu             | Keep. A New message button opens People, in place of the instruction to find a class first.                           | Proposed |
| `/notifications`                  | Leave            | The bell in the header.                                                                                               | Existing |
| `/alerts/:alertId`                | Leave            | Opened from the alert's notification.                                                                                 | Existing |
| `/surveys/:invitationId`          | Leave            | Opened from the survey invitation.                                                                                    | Existing |

### People

One page for everyone, with contents that depend on role. Two exist today: a personal one and the organization's. See "People and Messages" above.

| Address                                           | Decision         | What happens                                                                                                                     | Basis    |
| ------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `/people`                                         | Menu             | In the menu for site leaders, registrars and room facilitators. Everyone else opens it from the People button in Messages.       | Proposed |
| `/organizations/:organizationId/people`           | Merge            | Into People, as its invite and access management. One People destination, not two.                                               | Proposed |
| `/organizations/:organizationId/people/:personId` | Open from record | Opened from any person's name. Records, attendance and support for that person start here. Built for lists that name the person. | Demo     |

### Programs and Curriculum (site leader)

Update `/programs`. It already lists programs. Its six destination cards are replaced by the program record, and the marketplace offers it shows move to Marketplace.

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
| `/curriculum`                                                                        | Menu             | Kept in the menu at your direction, for review after feedback.                                              | Existing |
| `/curriculum/new`                                                                    | Open from record | The Create action. Its separate ID forms become steps on the course record.                                 | Proposed |
| `/curriculum/:courseId`                                                              | Open from record | Opened from Curriculum. Review, publish, adopt and withdraw happen here.                                    | Demo     |

### Marketplace (site leader)

One menu item with two sections: **Browse**, for getting curriculum, and **Publisher hub**, for managing what the organization sells. See "Publisher hub" above.

| Address                                       | Decision         | What happens                                                                                                                                  | Basis    |
| --------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `/marketplace`                                | Menu             | Opens Browse: curriculum other organizations offer, plus what this organization has bought and licensed.                                      | Demo     |
| `/marketplace/:listingId`                     | Open from record | Opened from an offer or a listing.                                                                                                            | Demo     |
| `/organizations/:organizationId/purchasing`   | Merge            | Split by job. Buying and licenses held go to Browse; listings, distribution rights, revenue shares and supplier payables go to Publisher hub. | Proposed |
| `/organizations/:organizationId/online-sales` | Merge            | Into Publisher hub, as Sales and payouts: payments, refunds, disputes and payout setup. Finance staff open the same section.                  | Proposed |

### Enrollment and student records

For registrars. A site leader reaches Enrollment through Operations.

| Address                                            | Decision         | What happens                                                                                                                                                                                                                              | Basis    |
| -------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `/enrollments`                                     | Menu             | "Enrollment": applications, places, waitlists and changes.                                                                                                                                                                                | Demo     |
| `/registrar/course-changes`                        | Merge            | Into Enrollment, as a queue.                                                                                                                                                                                                              | Proposed |
| `/registrar/inquiries`                             | Merge            | Into Enrollment, as the queue before applications.                                                                                                                                                                                        | Proposed |
| `/registrar/health-review`                         | Merge            | Into Enrollment, as a queue, shown only to health reviewers.                                                                                                                                                                              | Proposed |
| `/registrar/records-transfer`                      | Merge            | Requests go to the Work queue; the handoff happens on the student.                                                                                                                                                                        | Proposed |
| `/registrar/credential-delivery`                   | Merge            | An action on the student's credential.                                                                                                                                                                                                    | Proposed |
| `/registrar/diplomas`                              | Merge            | The step after a graduation decision, on the student.                                                                                                                                                                                     | Proposed |
| `/registrar/school-year`                           | Open from record | Opened from Operations and Student records. Used a few times a year.                                                                                                                                                                      | Demo     |
| `/attendance`                                      | Open from record | The official record: history, corrections, excuses and absence notices. Opened from Student records. Teachers and facilitators take attendance in the class or session. Front office staff with permission can still record the day here. | Proposed |
| `/site-day`                                        | Merge            | Into the official attendance page, as a Today filter. It shows the same records for one date.                                                                                                                                             | Proposed |
| `/field-trips`                                     | Open from record | Opened from Operations; each trip also appears on Calendar.                                                                                                                                                                               | Demo     |
| `/student-services`                                | Open from record | Opened from Operations, or a menu item for student services staff. See open question 1.                                                                                                                                                   | Demo     |
| `/student-services/support`                        | Merge            | Into Student services, as the caseload view.                                                                                                                                                                                              | Proposed |
| `/student-services/safeguarding`                   | Open from record | Opened from Student services. Kept separate because access is restricted.                                                                                                                                                                 | Demo     |
| `/student-services/safeguarding/:caseId/:personId` | Open from record | Opened from Safeguarding.                                                                                                                                                                                                                 | Existing |

### Operations: sites (site leader)

Update the existing site settings page, which already has sections for profile, rooms, documents, approval and website.

| Address                                                                                          | Decision         | What happens                                                                                                             | Basis    |
| ------------------------------------------------------------------------------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------ | -------- |
| `/site/settings`                                                                                 | Menu             | "Operations". What needs attention, the person's sites, then students, communications, money and organization. Built.    | Demo     |
| `/organizations/:organizationId/sites/:siteId/settings`                                          | Open from record | A site's settings, opened from Operations. **Site qualification and operating authorization join its Approval section.** | Demo     |
| `/organizations/:organizationId/sites/:siteId/settings/:section`                                 | Open from record | Its sections.                                                                                                            | Existing |
| `/organizations/:organizationId/operations/:operationId/sites/:siteId/website`                   | Open from record | Opened from the Website section.                                                                                         | Demo     |
| `/website-templates`                                                                             | Merge            | Into Website, as "Choose a design". It is already linked there.                                                          | Proposed |
| `/organizations/:organizationId/sites/:siteId/launch`                                            | Open from record | Opened from site setup until the site is live.                                                                           | Demo     |
| `/organizations/:organizationId/operations/:operationId/sites/:siteId/launches/:launchId`        | Open from record | Opened from site setup.                                                                                                  | Existing |
| `/organizations/:organizationId/operations/:operationId/sites/:siteId/launches/:launchId/studio` | Open from record | Opened from site setup.                                                                                                  | Existing |
| `/site/new`                                                                                      | Open from record | A Create site action on the organization, and the sign-in page.                                                          | Demo     |

### Operations: organization (site leader)

Update the existing organization record. It already has section navigation, but with up to 12 entries in one flat list. Group them as People and partners, Communications, Finance, and Settings. Built.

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
| `/organizations/:organizationId/funding`               | Merge            | Section: Finance.                                                                           | Proposed |
| `/organizations/:organizationId/professional-services` | Open from record | Opened from the organization. **Matching and completing a request happen on that request.** | Demo     |
| `/organizations/:organizationId/settings`              | Merge            | Section: Settings.                                                                          | Proposed |
| `/organizations/:organizationId/classification`        | Merge            | Section: Settings.                                                                          | Proposed |
| `/organizations/:organizationId/go-links`              | Merge            | Section: Settings.                                                                          | Proposed |

### Platform administration

For platform staff only.

| Address                      | Decision | What happens                              | Basis |
| ---------------------------- | -------- | ----------------------------------------- | ----- |
| `/platform/accounts`         | Menu     | A menu item of its own; Home is separate. | Demo  |
| `/platform/launch-approvals` | Menu     | Keep.                                     | Demo  |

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

| Workflow                             | Where it goes                         | Ready to build?                                                                                |
| ------------------------------------ | ------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Record class completion              | Roster in the teacher's class         | Built, with a Completion tab on the class record for registrars and administrators. See step 4 |
| Match and complete a service request | The request, on Professional services | No. The database function behind it must be fixed first; see What learners can buy             |
| Site qualification and authorization | Approval section of Operations        | Built as launch approval: last day, withdrawal and documents (cycle 6)                         |
| Issue and cancel subscriptions       | None                                  | Not built. Nothing bills a subscription, so none can be started (cycle 6)                      |
| Benefit balances                     | Checkout, and Purchases & receipts    | Shown in Purchases & receipts and My Family (cycle 6). Checkout is not built                   |

## Where not to copy the demo

The demo's Operations tab is itself a list of 16 links in three panels. Copying it would break rule 2. Use its grouping, but show status and what needs attention in each section.

## Brentwood work needed first

- **Probably none:** the menu, redirects, the role homes and the My Learning sections.
- **Changes to existing pages:** People and Messages (session people, New message), My Family (child records and requests), Programs (offerings, deployments and policies), Marketplace (Publisher hub), Enrollment (added queues), Operations and the organization record (grouped sections), and class completion.
- **One new page:** the shared Work queue.

Each needs its slots confirmed against the pinned version before work starts.

## Order of work

1. **Menus and redirects.** Lands with step 2, so no page becomes unreachable.
2. **Role homes and My Learning,** with the queue's first items on Home.

   Built with step 1. Of the 73 pages that were under "Unassigned links", 47 have a settled place and 26 wait in the folded "More" group for steps 3 to 8. Until step 4 the Gradebook keeps the Work queue's place in the teacher menu.

3. **My Family and Conferences.** The heaviest typed-ID screens that families see.

   Built ([log](../../log/2026-12/2026-12-27-my-family-and-conferences.md)). 49 of the 73 pages now have a settled place and 24 wait in "More". Teachers reach Conferences from Create event on Calendar. A guardian's own account still cannot read a child's report cards, transcripts and certificates; that is part of the separate guardian access work.

4. **Work queue and teacher class,** including completion.

   Built ([work queue log](../../log/2026-12/2026-12-27-work-queue.md), [completion log](../../log/2026-12/2026-12-27-class-completion.md)). The queue is at `/work`. Announcements are a tab in the class; their own address stays for guardians and notifications.

   The owner decided that both record completion: teachers for the classes they teach, registrars and administrators for any class they manage. Only registrars and administrators choose the policy and undo, with a reason. This needs migration 0201 and its API release. A policy is published on the program record.

5. **People and Messages.** The facilitator's People menu item appears once their session people do.

   Built ([log](../../log/2026-12/2026-12-27-people-and-messages.md)) with today's rules for who may message whom. Private messaging for every role and Safety alerts followed ([log](../../log/2026-12/2026-12-27-private-messages-and-safety-alerts.md)); New message now finds people by name inside Messages. Guardians read a child's messages with staff on the child's page in My Family ([log](../../log/2026-12/2026-12-27-guardians-read-child-messages.md)).

6. **Programs, Enrollment and Student records.**

   Built ([log](../../log/2026-12/2026-12-27-programs-enrollment-records.md)). Offering a program still needs an approval reference typed in, and ten Enrollment and Student records forms still need one, because no read lists those records. Removing them needs a database change.

7. **Marketplace and Publisher hub.**

   Built ([log](../../log/2026-12/2026-12-27-marketplace-publisher-hub.md)). Distribution rights and Record a license still need a reference typed in, because no read lists those records. A site leader whose role covers one site cannot use the Marketplace, which the database opens only to organization-wide roles. Both need a database change.

8. **Operations and the organization record.**

   Built ([log](../../log/2026-12/2026-12-27-organization-record-sections.md)). An organization administrator's "More" now holds only Discover. Website templates left the menu but keeps its own page, because Brentwood's Website and Launch pages always link to it. Surveys, funding, networks and senders are not listed by any read, so returning to one still needs its reference; listing them needs a database change. Not built: site qualification, subscriptions and benefit balances (each waits for the owner's answer) and service matching (its database function must be fixed first).

The nine-item site leader menu is reviewed once people have used it. On 2026-12-27 the live site held page openings from only one administrator, all from before the current menus, so the nine items stay. Selling tutoring and materials on their own is separate work, because it needs a database change. So is private messaging for every role; it should come before or with step 5. Safety alerts ship with it, because guardians should not gain access to a child's messages before the child has a private way to reach staff.

A page leaves the menu only after its new entry point works. Until then it stays where it is.

## How each step is accepted

- A person in the role completes the real task from Home, on phone and desktop, without typing an ID or address.
- Every old address opens the right place.
- Someone without access still cannot open the page.
- The navigation test still finds one owner for every address, and a new check fails if a role's menu differs from the approved list.

## Limits

- Placements marked Proposed are judgments from reading code. The journeys in the order above are the real test.
- Some merged views may need names or lists the API does not return. Where that would need a database change, the view ships without that detail.
- Public pages, sign-in and the classroom display are outside this map.
- Search finds pages and people, classes, programs and sites from one box ([log](../../log/2026-12/2026-12-27-record-search.md)). Assignments, applications, events, conversations, certificates and invoices are found too ([log](../../log/2026-12/2026-12-30-search-more-records.md)). Documents are not.
