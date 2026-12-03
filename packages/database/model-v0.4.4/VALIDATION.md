# V0.4.4 static validation — targeted model candidate

- 357 table identities (9 additions; 5 changed existing definitions).
- 2431 columns, 818 ordinary foreign keys, 26 structured composite foreign keys.
- Primary-key presence, unique column names, unique-key column references, ordinary and composite target existence/type/declared uniqueness, and partial unique column references checked. No errors.
- V0.4.3 preserved unchanged. No database transaction executed; no DDL, trigger, authorization, concurrency, query-plan, or semantic parity validation. Prose constraints still require physical enforcement. Scope-specific authority, duplicate time evidence and interval overlap remain transactional requirements.
- Source: complete legacy catalog and selected direct column comparisons. Not a certification of all 708 consumers.

Outcome evidence now has explicit exactly-one-source CHECK and per-source uniqueness. All 708 matrix rows have valid candidate targets in V0.4.4 or an explicit retirement; 14 rows updated to reflect the delta. These are static checks only.
