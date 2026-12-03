# V0.4.1 review disposition

Source: supplied review of files 01–06; complete V0.4 JSON and all seven domain dictionaries inspected. This is a logical revision, not DDL execution.

## Decisions
- Missing tables: initiatives and metric_definitions are in 06; document_versions in 07; refunds complete in source. Domain numbers now accompany references.
- Entity registry: exactly one reusable row per institutional entity; multiple consumers reference it. Explicit kind and named CHECK, partial unique endpoint indexes. No person endpoint: personal case access requires a narrowly scoped explicit grant, not general institutional roles. Detailed case-grant physical design remains open.
- All state/status/kind/decision/grant_kind/aggregation columns now carry candidate allowed values. Review domain-specific transitions before implementation. Reporting aggregation describes disclosure granularity, not statistical aggregation; metric versions define calculation. Identifiable disclosure is not enabled by default and requires independently approved purpose and lawful scope.
- Current decision chains: partial unique current head, unique predecessor, unique root, atomic correction, same business key, no forks/cycles. No DDL or concurrency verification yet. Official grade key is student record plus class enrollment, not mutable outcome identifier. Consent scope uses subject plus purpose; purpose granularity must be confirmed before implementation.
- Website active publication: website ID with composite revision FK and partial unique active release. Published payload remains immutable.
- Effective periods: timestamp ranges half-open, strict end; inclusive date periods allow equality. Numeric checks no longer say 'when supplied' for mandatory values.
- Class grading policy overlap: exclusion constraint with btree_gist. Gradebook evidence: cross-record validation, preserve noncredit grading.
- Business keys: added proposed unique keys in model, including payment/provider, refund/payment, campaigns and contact records. Normalization of contact addresses and destination-level campaign deduplication remain physical design tasks.
- Currency: supported ISO 4217 lookup, invoice/payment currency match, refund inherits payment currency and cannot exceed settled amount. Settlement rounding/precision and provider account namespace must be confirmed. One subscription per offering version; bundled offering supported, multi-offering subscriptions deferred.
- Health: restricted change audit, avoid indiscriminate duplication. Consent and media rights restricted. Academic records only visible to authorized subject, representative or appropriately scoped academic staff.
- Pickup: transaction-level current authority and custody hold checks; no broad role bypass. Guardian verifier scope is a policy check. Work-task and hierarchical relationship cycles require serialized validation.
- Versioned definition immutability: proposed triggers; operational entities remain unversioned.
- Remaining editorial issues: index access patterns, detailed table-specific verbs, release timestamps/transition enforcement and specialized domain coverage require physical review.

## Access resolution (proposed, deny by default)
1. Authenticate active account/session; resolve an active, nonrevoked account-to-person representation grant. This determines acting identity only, not access to every record of that person.
2. Evaluate role assignments for acting person, requested permission, exact resource scope and validity; derive resource ownership via typed relationships. No implicit transitive affiliation access.
3. When acting across organizations, require explicit current delegated authority grant covering the permission and resource, backed by a valid accepted relationship, in addition to staff role authority.
4. For dependent records, require current verified guardian authority for the specific purpose and resource; do not treat guardian as the dependent's identity. Account delegation is not guardianship.
5. For individual case access use narrowly scoped case assignment/grant and policy, not a generic institutional role or account impersonation. Physical case-grant schema still to be specified.
6. Check consent, qualifications, statutory/institutional authority, confidentiality and custody restrictions. Explicit restrictions override ordinary grants. Deny if necessary evidence is missing.
7. Reporting is independently authorized by active reporting grant, metric and disclosure scope, effective dates, and minimum cell threshold. Never treat reporting grants as operational record access. Attribution does not grant disclosure.
8. Audit consequential decisions and sensitive reads. Database privileges and RLS must enforce isolation for non-owner runtime roles; policy implementation and adversarial tests are outstanding.

## Retention and erasure
Define retention by record category, jurisdiction, purpose and legal hold. Restrict deletion of authoritative records while required; delete or anonymize eligible personal identifiers, purge associated assets and revoke credentials/grants through controlled transactions. Minimize sensitive audit payloads; separate restricted logs. Verify references, reports, backups and retention expiry. Legal and institutional policy approval is needed before declaring compliance; no blanket permanent retention and no automatic cascade of academic or safeguarding history.
