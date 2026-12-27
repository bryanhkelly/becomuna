# Proposal: lists to choose from, and the Marketplace for one site

Status: **approved by the product owner on 2026-12-27** ("Proposal approved. Proceed") and built the same day; see the [log entry](../../log/2026-12/2026-12-27-record-choices-and-site-marketplace.md). Neither migration is applied to the primary database, which needs its own go-ahead.

Input for [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md), cycle 1 after the [placement map](PLACEMENT-MAP.md). It was made by reading the registered API contract, the database functions and the web forms on 2026-12-27.

## What it fixes

Some forms still ask for a long reference, because nothing lists the records it names. People should choose by name. The owner also decided that the Marketplace should be available to single sites.

It takes two migrations, because they carry different risk:

| Migration              | Changes                                              | Order                                           |
| ---------------------- | ---------------------------------------------------- | ----------------------------------------------- |
| A. Lists               | Adds reads only. No table, rule or stored data moves | May go to the database before its API release   |
| B. Marketplace by site | Changes who may use existing Marketplace commands    | API release first, then the database (required) |

They are 0204 (`0204-record-choices`) and 0205 (`0205-marketplace-for-sites`).

## Migration A: lists

Each list shows only what the person may already manage, inside the organization they selected, in pages. Each has a test that another organization and a person without the role get nothing.

| Where                       | New list                                                                                | Who sees it                               |
| --------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------- |
| People and partners         | The organization's networks, and the names of networks it belongs to                    | Organization managers                     |
| Classification              | Which record carries which tag, so a tag can be removed later                           | Organization managers                     |
| Surveys                     | Surveys with their status and questions, and their collection rounds                    | Organization managers                     |
| Campaigns                   | Verified senders and recruitment lists                                                  | Organization managers                     |
| Funding                     | Opportunities, applications, awards and claims, for the sponsor and for the funded side | Finance, and managers for applications    |
| Enrollment                  | Held seats, cohorts and permissions to repeat a class                                   | Registrars and enrollment staff           |
| Student records             | Enrollments ready to place, grades ready to adopt, graduation requirements              | Registrars                                |
| Marketplace                 | Curriculum files, distribution grants, and licenses recorded directly                   | Organization managers and finance         |
| Assessments                 | Assessment versions, item banks, administrations and results awaiting review            | Teachers for their classes, catalog staff |
| Learner's class             | Assessments open to this learner                                                        | The learner                               |
| Reports                     | Coverage proposals awaiting a decision                                                  | People who may decide them                |
| Launch, brands, credentials | The organization's documents, brands and competency versions                            | People who can already use them           |

**Added while building.** These forms also asked for a reference, and the person using them could not read the record any other way: a class's calendar, rooms and sessions that may still change, a learner's place in a class, study group rules, admission offers, past observations of a measure, and files registered without rights.

**Partners stay on a reference.** A list would let any organization browse every other one. The partner gives you the reference from its own organization page.

**Survey answers are not included.** The list shows questions and status only.

## Migration B: Marketplace for single sites

Today the database opens the Marketplace only to someone whose role covers the whole organization. A site leader's role covers one site, so they see an explanation instead.

Recommended rule:

| Person                                 | Browse and see licenses | Get curriculum | Sell (Publisher hub) |
| -------------------------------------- | ----------------------- | -------------- | -------------------- |
| Leader of the organization's only site | Yes                     | Yes            | Yes                  |
| Leader of one of several sites         | Yes                     | Yes            | No                   |
| Role for the whole organization        | As today                | As today       | As today             |

- **Getting curriculum.** A site leader can order it without a second person, in line with the owner's rule for site leaders in 0202. Paying an invoice still needs finance permission.
- **The license stays the organization's.** Licenses already cover the whole organization, so one ordered by a site can be used by its other sites too. A license for one site only would be a separate, larger change.
- **Selling** sets prices and terms for the whole organization, so with several sites it stays with organization-wide roles.
- **If a second site opens,** the leader of the first keeps buying but no longer sells.

## No database change needed

These forms ask for a reference the app can already look up. They are part of the same cycle:

- Scheduling: the session, room and calendar for a class session, a room booking, a change or a cancellation.
- Attendance: the learner's enrollment.
- Credentials and gradebook sharing: the learner's class placement.
- Classification: the organization's tags. Done; step 8 had wrongly recorded that nothing lists them.

## How it is accepted

- No form in this proposal asks for a typed reference, except a partner's.
- Someone can leave a survey, a funding application or a cohort, return another day and find it by name.
- A single-site leader orders a free curriculum from Home; one of several sites cannot open the Publisher hub.
- Another organization, another site and a person without the role are refused, tested with restricted database roles.

## Limits

- Each list's exact columns are settled while building. If one turns out to need a new table or a change to a rule, it comes back to the owner first.
- Forms for a receipt or a bank reference keep a typed field, because the person holds the paper or message it comes from.
