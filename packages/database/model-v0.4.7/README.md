# V0.4.7 — structural integrity and product spine

Current full model: 397 tables, 2,977 columns, 1,083 ordinary and 146 composite foreign keys. Six additions and 65 revised definitions relative to V0.4.6. Product tiers and the `may_participate` read contract live in the logical model. 123 tables are core, 249 are modules, 25 are later.

## What changed

- Same-person, same-attempt and same-payer scope is a composite foreign key on score pins, official assessment adoption, repeat authorization, invoice lines, eligibility pins, audit, presence and pickup.
- Formative administrations cannot be gradebook columns. An assessment-backed evaluation cites an assessed attempt and an accepted review.
- Restricted attempts cite a time-bounded access grant. One started instrument attempt per administration and enrollment.
- Re-enrollment and in-enrollment course retry are different facts. A course attempt does not consume a repeat authorization.
- Invoice state is draft, issued or void. Settled, partial and overdue are read from allocations. Claim payment is a disbursement.
- Funding consumption is an append-only reservation keyed by award and cost group. Budget version is provenance. Cost groups are a controlled code.
- School-day attendance can pin physical presence. One open presence per person. Supervision has one open primary and one open backup, and duty pins an eligible staffing decision.
- Shared sessions cite the registered device and that site's policy. Delegated grants require a purpose and an end. Session mode matches grant kind.
- Official grades, credit, transcripts, graduation and assessment adoption require the operation capability `institutional_academic_record`.
- Birth date and operation-specific display name live on `person_operation_profiles`. A prospect converts to a person. A professional engagement can fill a class staff assignment or a supervision slot.
- Self-paced classes have no session. Completion, registration audience and credential time are columns.
- Graduation lines cite `requirement_versions`, the same requirement chain as qualification and staffing. Assurance remediation already points at `work_tasks`.

## Decisions

An in-enrollment course retry is `course_attempts`. Authorized re-enrollment is `class_repeat_authorizations` consumed by a later class enrollment. Practice still uses the shared assessment machinery and does not enter the gradebook. Obligation balance is still derived from settled allocations. A shared device does not authenticate a person. Guardian authority does not create a representation grant. Two open primary supervisors are the rejected double coverage; a backup is allowed. `may_participate` is a read-time conjunction of authorization, registration, enrollment, entitlement, benefit and capacity. None of those facts creates another.

These decisions are compiled into [schema/v0.4.7.sql](../schema/v0.4.7.sql). PostgreSQL 18 is the supported acceptance target and the catalog includes check expressions, purchase/fulfillment lineage and application authorization contracts. `participation_decision` implements `may_participate` and names the failing gate. `assessment_responses` indexes `attempt_item_id`.

`registration_availability`, `invoice_line_balance`, and `session_status` are read decisions in the same shape as `participation_decision`. `held_seats(class, at)` is the one capacity clock. Auth, study, and activity clocks reject a backward move, an event outside the session, and activity after revocation. Revocation ends the open context and the active study session.

Forced row-level security covers 18 tables: the original learner records plus auth sessions, session contexts, study sessions, activity events, attendance, invoices, invoice lines, payment allocations, and financial obligations. Affiliation and guardian authority do not grant those rows. A consent `individual_access_grant` does, until it is revoked. The other 379 tables are not isolated, and school-day, semester, conference, funding, launch, and impact-report scenarios are still unreplayed. This JSON remains the authored source; regenerate the SQL with `schema/compile_schema.py` rather than editing it.

Older dictionaries and V0.4.3 through V0.4.6 are historical.
