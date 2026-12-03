# V0.4.3 static validation

- Parsed V0.4.2 complete JSON: 321 tables, 2119 columns, 700 column FK references.
- Revised model: 348 unique tables; 2343 columns; 782 ordinary FK references.
- 17 explicit composite FK candidates checked for target uniqueness and matching type/order.
- 213 named CHECK candidates; 33 partial unique index candidates; 5 exclusion candidates. Unique generated names <=63 bytes.
- All tables have one primary key, unique column names; ordinary FK targets resolve and types match; declared unique columns exist.
- All four questioned cross-domain tables present. No Section, Class Version, Class Offering or separate noncredit registration entity.
- 27 new tables, 165 changed (including vocabulary metadata), zero removed, relative to V0.4.2.

Not verified: PostgreSQL parsing/execution, exact CHECK semantic validity, all prose constraints, triggers, concurrent writes, security, complete parity, query plans, retention policies. The SQL fragments are not a complete DDL. No live writes.

Delivery verification: independently parsed all seven domain JSON parts, reassembled 348 table definitions and compared exact equality with complete canonical JSON.
