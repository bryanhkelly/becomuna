# Access resolution and history — V0.4.3

Proposed database contract, not implemented policies.

1. Resolve active account and session, then active account-to-person representation. Representation establishes actor identity only. Guardian authority does not require impersonation.
2. Resolve the requested permission, typed resource, accountable ownership and acting person's effective role assignments. Default deny. Scope inheritance is allowed only where explicitly specified by the permission's resource rules; no arbitrary transitive affiliation inheritance.
3. For delegated institutional authority, require effective accepted relationship, explicit authority grant, compatible grantee, permission and scope. Evaluate valid_from <= as_of and as_of < valid_to (if non-null), and revocation at read time. Relationship acceptance and tags alone confer nothing.
4. Guardian and dependent access requires verified, effective guardian authority, action-specific scope and applicable restrictions. Consent is separately evaluated for the specified controller, recipient, purpose and policy. Current consent is the head of the decision chain; effective permission additionally requires granted and unexpired. Neither consent nor guardian role substitutes for custody clearance.
5. Safeguarding case access uses case-specific grant with purpose and validity. Reporter identity escrow is separately restricted. Health, medical, custody, restricted evidence and confidential survey identity use separate privileges and audited reads. A staff role, generic case grant or reporting grant cannot bypass those boundaries. Non-safeguarding person-specific case grants still require detailed policy design.
6. Reporting requires effective reporting grant, explicitly permitted metric and disclosure granularity, relevant population/scope, time and minimum cell size. Attribution is independent of disclosure. No implied access to identifiable learner data. Revocation applies immediately at read time.
7. Privileges for writers and readers must be separate, ordinary actors cannot update current flags or immutable payload directly, and application-facing database roles must not bypass access restrictions. Implement RLS or restricted views/functions based on actual access design. Retention and lawful erasure depend on record class and applicable requirements; do not copy sensitive payload into broad audit logs.

## History conventions

Published definitions freeze version-specific children as well as parent payload; consequential operational changes use audit or effective dates; decision chains use immutable payload, same-key predecessor, one root, one head and atomic replacement. Uniqueness ensures at most one head, not exactly one. An immutable issuance can have multiple valid instances for separate requests; correction/revocation is explicit. Expiration is a time predicate, not automatically a new historical decision. No reliance on jobs to deny expired access.
