# API integration handoff

## Accepted database baseline

- Logical source: `model/logical-model.json`
- Executable source: `schema/schema.sql`
- Generator: `schema/compile_schema.py`
- Migration baseline: `schema/migrations/0001-initial.sql`
- Synthetic seed: `schema/seed_synthetic_ecosystem.sql`
- Canonical runtime namespace: `public`
- Authorization namespace: `becomuna_auth`
- Application role: `becomuna_app`
- Accepted WS-01 revision: main `559c0917da6f4d11f5f1c7c973b44dbadf4c13bd`
- Primary ledger through `0009-programs-permissions` at WS-02 acceptance; see [provenance](../PROVENANCE.md).
- Combined forward sequence through `0017-claim-consent-bind` is in [manifest](../schema/migrations/manifest.json). Isolated Neon `br-odd-paper-bezg6tnb` is ledger-verified through `0017`. Primary advancement of `0010`–`0017` still requires explicit owner authorization.
- Phase 02 adds enrollment consent, funding, marketplace, subscription/license, and completion-policy commands consumed through the generated OpenAPI/SDK.

## Runtime boundary

The API validates the identity-provider session and derives a person/account context. It sets
`becomuna.actor_person_id` only for the duration of a database transaction, then executes one
canonical role and context. Clients must not supply arbitrary SQL or independently choose the
actor GUC. Database migrations use a separate owner role; ordinary API service logins must not
receive table grants or `BYPASSRLS`.

## Canonical write commands

| Stable verb | Function | Required context | Idempotency |
|---|---|---|---|
| Submit learner assignment | `becomuna_auth.submit_assignment` | verified session + recipient | revision/request identities |
| Record attendance | `becomuna_auth.record_attendance` | verified session + participant/revision | participant/revision |
| Grade submission | `becomuna_auth.grade_submission` | verified instructor context | revision/expected-head |
| Release grade | `becomuna_auth.release_grade` | verified instructor context | revision |
| Open instructional session | `becomuna_auth.open_instructional_session` | verified staff/session | run/request identity |
| Finish instructional session | `becomuna_auth.finish_instructional_session` | verified staff/run | event/request |
| Accept room handoff | `becomuna_auth.accept_room_handoff` | verified facilitator duty | request/evidence |
| Book conference | `becomuna_auth.book_conference` | verified session + learner authority | booking/replacement |
| Cancel conference | `becomuna_auth.cancel_conference` | verified session + booking | booking |
| Transfer class | `becomuna_auth.transfer_class` | verified registrar/authorized context | prior/target/new |
| Publish offering | `becomuna_auth.publish_offering` | registrar write_catalog on the operation | idempotency key plus operation |
| Deploy offering | `becomuna_auth.deploy_offering` | registrar write_catalog; published offering | key plus offering version |
| Place class | `becomuna_auth.place_class` | approved operating authorization | key plus deployment and session index |
| Set registration | `becomuna_auth.set_registration_command` | registrar; one window per class | durable command id; exact replay returns saved result |
| Enroll class | `becomuna_auth.enroll_class` | learner or registrar; open window | key plus class and person |
| Claim reserved seat | `becomuna_auth.claim_reserved_seat` | holder of the reservation | reservation plus claim id |
| Author and publish curriculum | `becomuna_auth.author_curriculum`, `review_curriculum`, `publish_curriculum` | registrar, authored structure, approved review, and an active instruction grant | key plus operation and course version |
| Adopt curriculum | `becomuna_auth.adopt_curriculum` | registrar; published unwithdrawn version | key plus class and version |
| Start course attempt | `becomuna_auth.start_course_attempt` | enrolled learner | key plus class enrollment |
| Record room presence | `becomuna_auth.record_room_presence` | active supervision duty | presence/request |
| Start fixed assessment | `becomuna_auth.start_fixed_assessment` | learner session + administration | attempt/grant |
| Save assessment response | `becomuna_auth.save_assessment_response` | learner attempt | response/revision |
| Submit fixed assessment | `becomuna_auth.submit_fixed_assessment` | learner attempt | attempt |
| Issue transcript | `becomuna_auth.issue_transcript` | registrar academic-record authority | issuance/prior |
| Create/publish conference series and slots | `becomuna_auth.create_conference_series`, `publish_conference_series`, `create_conference_slot` | verified teacher `write_conference` on the operation | actor + idempotency key and exact payload |
| Prepare/complete conference | `becomuna_auth.prepare_conference_booking`, `complete_conference_booking` | organizer; held/no-show state and note visibility | booking/note; support action optional |
| Record formal student/placement | `becomuna_auth.create_academic_student`, `place_academic_student` | registrar institutional operation | actor + key and exact payload |
| Record/correct daily attendance | `becomuna_auth.record_daily_attendance_decision` | `write_attendance`; cited WS-03 presence | attendance/prior/evidence |
| Adopt grade and award credit | `becomuna_auth.adopt_official_grade`, `award_academic_credit` | separate `issue_academic_record` decisions | grade/credit IDs |
| Record restricted student evidence | custody, health, support and safeguarding commands | purpose-specific permissions and active operation relationship | resource ID + exact payload |
| Record pickup | `becomuna_auth.record_pickup_decision` | facilitator `write_presence` | pickup ID; active custody always denies |

WS-03 `0010-instruction-delivery` restricted commands:

| Stable verb | Function | Required context | Idempotency |
| --- | --- | --- | --- |
| Assign/schedule/reschedule Class instruction | `instruction_assign_class_staff`, `instruction_schedule_occurrence`, `instruction_change_occurrence` | operation `write_catalog`, valid placement and expected timestamps | assignment/occurrence/event IDs |
| Reserve room | `instruction_reserve_room` | operation/site `write_catalog`, active capacity and no overlap | reservation ID |
| Create and staff supervision | `instruction_create_supervision_block`, `instruction_assign_supervision_staff` | operation `manage_supervision`, confirmed room, current eligible staffing decision | block/supervision-staff IDs |
| Record supervision duty | `instruction_record_supervision_duty` | self-attributed active assignment and current eligibility | duty event/request IDs |
| Release activity and record participation | `instruction_release_activity`, `instruction_record_activity_response`, `instruction_record_participation` | assigned session staff or the authenticated participant as applicable | release/response/evidence and request IDs |
| Register/pair/cleanup device | `instruction_register_device`, `instruction_set_pairing`, `instruction_pair_device`, `instruction_disconnect_device` | scoped device administrator or participant, effective site policy and expiring digest token | device/connection/run IDs |
| Authorize pickup | `instruction_checkout_presence` | checked-in primary, canonical pickup authorization, guardian authority and no custody hold | pickup event ID |
| Project session/delivery scope | `instruction_delivery_scope`, `instruction_supervision_scope`, `instruction_session_participants`, `my_facilitated_sessions` | actor's current assignment/enrollment and selected workspace | read-only |

Organization and access commands, added by `0004-identity-organizations`:

| Stable verb | Function | Required context | Idempotency |
|---|---|---|---|
| Establish organization | `becomuna_auth.establish_organization` | `establish_organization` | organization id |
| Establish operation, site, space, network, tag | `establish_operation`, `establish_site`, `establish_space`, `establish_network`, `establish_tag` | `manage_organization` | resource id |
| Invite, bind, accept, revoke, assign role | `invite_staff`, `bind_staff_identity`, `accept_role_assignment`, `revoke_role_assignment`, `assign_role` | `manage_organization` covering the target scope; acceptance is the invited person; a new binding requires a covered pending invitation, a pending account, and the verified issuer and subject; exact replay writes nothing; an active account rejects a new identity | assignment or identity id |
| Propose, accept, revoke affiliation | `propose_affiliation`, `accept_affiliation`, `revoke_affiliation` | manager of the relevant organization | relationship id |
| Assign or remove tag | `assign_tag`, `remove_tag` | `manage_organization` | entity-tag id |
| Set channel choice | `set_channel_choice` | own person | preference id |
| Suspend organizational access | `suspend_organization_access` | `manage_organization` covering the person's assignments; not self | person and organization |
| Restore organizational access | `restore_organization_access` | covered manager | refused; assign a new role |
| Set global account status | `set_account_status` | `administer_accounts`, not self | person and requested status |
| Establish or revoke guardian authority | `establish_guardian_authority`, `revoke_guardian_authority` | covered manager, or the verifying person for revocation | authority id |
| Upsert person-operation profile | `upsert_person_operation_profile` | manager of the operation or a linked site | profile id |

An organization-wide permission requires an organization-scoped assignment. Operation, site, network, and class assignments stay inside `scope_covers`. Tags and affiliations do not grant role permissions. Reads include `list_organizations`, `get_organization`, `list_operations`, `list_sites`, `list_spaces`, `list_people`, `list_role_assignments`, `list_networks`, `list_affiliations`, `list_tags`, `list_records`, `list_channel_choices`, `organization_account`, `my_guardian_authorities`, and `list_person_operation_profiles`. Directory reads return only covered rows.

The database owns state transitions, uniqueness, immutable evidence, balance, capacity and
expected-head constraints. The API owns IdP/OIDC verification, provider verification, provider
credentials, HTTP idempotency headers, notifications and external payment/provider retries.

## Read contracts

Current projections:

`my_classes`, `class_schedule`, `my_assignments`, `my_gradebook`, `my_participation`,
`my_supervision`, `my_facilitated_sessions`, `instruction_session_participants`,
`my_benefit_balance`, `my_teaching_classes`, `class_roster`, `my_conferences`,
`my_dependents`, `my_supervision`, `my_invoices`, `my_entitlements`, and
`becomuna_auth.invoice_balance`.

WS-05 adds `organizer_conference_series`, `conference_booking_notes`,
`my_academic_students`, `my_daily_attendance`, `my_academic_transcripts`,
`graduation_eligibility`, `my_restricted_student_records`,
`actor_workspace_items`, and `actor_dashboard_highlights`. Conference mutations
also emit transactional outbox events that are materialized into WS-07
notification intents in the same transaction.

Programs projections: `visible_programs`, `visible_offerings`, `visible_deployments`,
`deployment_detail`, `deployment_classes`, `class_registration`, `class_curriculum`, and
`my_enrollment_placements`. An open registration window makes that deployment visible. Curriculum
reads require a catalog role or a class enrollment. Cohort membership does not.

Read functions cap page sizes, use UUID cursor ordering and require a valid asserted actor.
Positive and negative authorization remains persona-specific; raw protected tables are not HTTP
contracts.

## Lifecycle dictionary

- **Login session**: account authentication and revocation, distinct from instructional session.
- **Represented context**: a purpose-bound actor assertion under an account grant.
- **Instructional Class Session**: scheduled or actual occurrence of a class.
- **Study session**: learner activity interval tied to an auth session and enrollment.
- **Enrollment**: deployment/class placement; entitlement does not create enrollment.
- **Published grade**: released grade revision, not an academic credit.
- **Academic credit**: explicit institutional grade/adoption/credit award lineage.
- **Purchase order**: buyer/seller commitment with pinned offer and price snapshots.
- **Fulfillment**: entitlement, license or subscription actually produced by a purchase line.
- **Invoice**: draft, issued or void; settlement is derived from payment allocations.
- **Refund**: separate payment reversal with line allocation and net settlement semantics.
- **Entitlement**: effective package access, not authority to enroll or view learner records.
- **Published site**: immutable website publication, not automatic enrollment activation.
- **Launch open**: qualification plus launch actions and enrollment enablement.

## Deferred external responsibilities

No real provider, email, SMS, payout or IdP side effect is inferred from synthetic records.
Those integrations remain in the API/application layer and receive durable database receipts
and replay keys.

## Live Neon development target

Use `becomuna_v1` in the `becomuna-v2-db` Neon project, not either older database. Connect as `becomuna_api_runtime` and use transaction-local `SET LOCAL ROLE becomuna_app` and verified actor assertion. The owner is migration-only. Configure the runtime connection string as a secret; never commit it. See [PROVENANCE.md](../PROVENANCE.md) for actual execution evidence and outstanding acceptance gates.

## WS-02 corrective contracts

`assert_class_enrollment_eligible` and `enrollment_actor_may_represent` are private implementation helpers, not application-callable functions. Enrollment commands share eligibility and preserve audit-backed command receipts for exact replay. Authorized catalog publication uses `publish_instructional_track`; learner selection uses `select_instructional_track` against an approved adoption and policy. `list_class_instructional_tracks` is the scoped projection. These contracts are represented in the generated OpenAPI and SDK.

## WS-06 launch, qualification and publication contracts

Forward migration `0010-ws06-launch` activates bounded `becomuna_auth.ws06_*` commands only for `becomuna_app`. PUBLIC retains no execution on any function. The application role receives no table privileges.

| Business area | Canonical functions |
| ------------- | ------------------- |
| Launch and tasks | `ws06_create_launch`, `ws06_create_task`, `ws06_add_task_dependency`, `ws06_assign_task`, `ws06_complete_task`, `ws06_list_tasks`, `ws06_list_task_history`, `ws06_launch_readiness`, `ws06_launch_overview` |
| Requirement/evidence | `ws06_publish_requirement`, `ws06_evaluate_requirement`, `ws06_list_requirement_evaluations` |
| Qualification | `ws06_publish_qualification`, `ws06_create_qualification_application`, `ws06_submit_qualification_application`, `ws06_request_qualification_evidence`, `ws06_submit_qualification_evidence`, `ws06_decide_qualification` |
| Operating authority | `ws06_grant_operating_authorization` |
| Brand and website | `ws06_publish_brand`, `ws06_list_website_templates`, `ws06_create_website`, `ws06_create_website_revision`, `ws06_activate_website_domain`, `ws06_list_website_publications` |
| Preview/publication | `ws06_grant_website_preview`, `ws06_resolve_website_preview`, `ws06_revoke_website_preview`, `ws06_approve_website_revision`, `ws06_publish_website`, `ws06_withdraw_website`, `ws06_resolve_public_website` |
| Audience and links | `ws06_publish_website_form`, `ws06_capture_website_interest`, `ws06_create_go_link`, `ws06_revoke_go_link`, `ws06_resolve_go_link` |
| Introduction | `ws06_publish_launch_package`, `ws06_create_interest_event` |

The public/purpose-token functions accept only a digest, hostname, form version/prospect/consent evidence, or opaque Go code. They do not accept actor or tenant assertions. Qualification is not operating authority, publication does not enable enrollment, and enrollment remains a WS-02 command.
