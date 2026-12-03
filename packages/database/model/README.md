# Canonical logical model

The current model contains 400 tables and 3,004 columns. It is the single authored database
source; [the schema compiler](../schema/compile_schema.py) generates
[the executable schema](../schema/schema.sql).

The model combines the learning, curriculum, identity, academic, operational, commercial,
authorization and integration domains. Product tiers and the `may_participate` read contract
are stored in the JSON model. No historical delta is required to reconstruct it.

## Business decisions

- `participation_decision` evaluates authorization, registration, enrollment, entitlement,
  benefit and capacity independently and names the failing gate.
- `registration_availability`, `invoice_line_balance`, and `session_status` are deterministic
  read decisions.
- Activity events require an authenticated study session and an activity in the curriculum
  adopted for the enrollment's class.
- Study and authentication activity clocks advance only forward.
- An invoice cannot be voided while a net payment allocation remains. A voided invoice also
  voids its lines, and those lines report zero outstanding balance.
- Financial visibility is scoped: people see their own invoices; an organizational invoice
  requires `read_finance` for the issuer or payer operation.
- Assignment, participation, assessment, grade, presence, attendance, completion and verified
  learning time remain separate evidence types.
- Capacity, immutable evidence, repeat authorization, invoice allocation, refund, benefit
  consumption and academic issuance are enforced by database transactions.

## Authorization boundary

The canonical 38-table protected set has forced RLS and `becomuna_app` read grants. The actor GUC
is a trusted service assertion, not authentication. Ordinary clients cannot receive arbitrary
SQL access. Direct application-table writes are not granted.

The remaining 362 tables are outside the protected set and require explicit API and deployment
contracts before they can be treated as tenant-isolated. A raw table count is not an acceptance
criterion.

## Source and generation

The model selected from `new-db/main` at
`42d994c0d4cab9b2deacb8e3a7b39b8b82a51784` is unchanged semantically. Canonicalization removes
historical source-baseline and version metadata because that provenance now belongs in
`docs/setup/source-lock.json`.
