# API reconciliation acceptance inventory

Transient evidence requirements; transfer outcomes into existing capability/scenario registers, not a second permanent backlog. Each scenario applies only to approved implementation scope; unresolved items are explicit dependencies or owner-approved deferrals, never implied passes.

| ID | Scenario and required evidence |
| --- | --- |
| AR-00 | Enumerate current reference routes and actual data interactions with exact revisions and source locations; every interaction dispositioned against native model, registered operation, SDK, authorization and test evidence. Refresh source at review; record unsupported fiction. |
| AR-01 | Existing or unmerged capability recovered before any new route/model; record owner and evidence of why extend/new is necessary. |
| AR-02 | Personal learning across two authorized institutions without manual context switching; third unauthorized institution absent; guardian only sees authorized dependent; credit and noncredit share native records. |
| AR-03 | Resume activity and progress survive reload and fresh API session; credential/skill projections trace to released evidence; failed or pending evidence not represented as completed. |
| AR-04 | Calendar range/timezone and stable source identity open the correct authorized assignment, class occurrence or event; canceled occurrence and DST boundary reconcile correctly. |
| AR-05 | Personal/institutional event creation, invitation, waitlist, attendance and feedback where approved; competing claims cannot overbook; unauthorized edit and stale update denied. |
| AR-06 | Global search across authorized types, public vs private, pagination; forbidden entity absent from results, snippets, counts and cached results even after access revocation. |
| AR-07 | Compose, draft, attachment upload/download, threaded reply, read/dismiss/archive where approved; unauthorized recipient/file denied; idempotent send, safe rich content and moderation. |
| AR-08 | Broadcast vs personal receipts distinct; read/dismiss and channel preferences persist; no external delivery when opted out or unauthorized; truthful failure status. |
| AR-09 | Instructional activity progress and resume; assignment draft/submission/revision request/release; previous released grade remains visible until authorized new release. |
| AR-10 | Facilitator room readiness/handoff/incident evidence remains scoped to assignment/run; session attendance distinct from official daily attendance; no unauthorized student record disclosure. |
| AR-11 | Discover only published eligible catalog records; stable provider attribution and destination; save/follow/share/preferences scoped to actor; no disclosure of private profiles or enrollment. |
| AR-12 | Independent educator accepts versioned agreement, proposes class to one host, receives scoped approval, publishes and pins agreement/curriculum; second site has independent authorization; revocation/withdrawal preserve history. |
| AR-13 | Publisher lists immutable version; institution acquires scoped license, adopts and supplements within rights; listing withdrawal preserves valid acquired license; expired/revoked rights enforced. |
| AR-14 | Service offer/booking/delivery/acceptance; concurrent booking conflict; authorized payer and beneficiary distinct; settlement not reported before actual evidence. |
| AR-15 | Tuition/licensing/sponsorship allocations and refund/retry reconciliation; repeated request no duplicate financial effect; uncertain payment explicitly reconciled; no live external charge in disposable test. |
| AR-16 | Sponsored opportunity nomination/application/endorsement/referral/outcome; separate site and network authority; no unapproved data transmission or false partnership claim. |
| AR-17 | Same metric version and scope reconcile aggregate, time series, geography and drilldown; grant denial, minimum population and differencing protections prevent leakage. |
| AR-18 | Ask retrieves only authorized evidence with citations; malicious source cannot grant tools or egress; proposed action requires authorized explicit approval, persisted command and truthful receipt. |
| AR-19 | Public/private educator and institution projections obey publication grants, affiliation revocation and consent; profile preferences persist without duplicating person identity. |
| AR-20 | Generated OpenAPI and SDK exactly match registered source; representative consumer contract tests use shared SDK and no UI-owned persistence or authorization. |
| AR-21 | Fresh and upgrade database tests, restricted non-owner role negative tests, concurrency/idempotency, persisted readback, applicable CI on exact head; no acceptance by source or mocks alone. |
| AR-22 | Independent review, integrated revision and durable evidence in canonical registers/log; remaining blocked/deferred scope explicit; no production UI integration or deployment claim. |

## Required evidence per slice

- Exact reviewed baseline and proposed/integrated revision; source paths, operation IDs, affected schema, authority and consumer references.
- Actual request/response and persisted outcome, including reload/new session; denied actor/tenant/represented subject, stale/replay/concurrent attempts and correction history as applicable.
- Regenerate contracts and SDK; run contracts:check, sdk:check, architecture:check, db:verify, relevant database scenarios and restricted API integration, docs:check and docs:test. Follow canonical CI including verify and browser-regression on the same proposed head; verify main separately.
- External provider mocks prove local behavior only; live acceptance and primary migration require separate owner authorization. Do not weaken tests, skip failures or conflate Gate E with Gate F.
