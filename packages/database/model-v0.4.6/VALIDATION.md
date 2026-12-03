# V0.4.6 static validation

391 tables, 2864 columns, 1022 ordinary FKs, 79 composite FKs, 341 named CHECK candidates. 20 additions and 36 revised existing definitions. Validated PK presence, unique column names, target existence/type/declared uniqueness for ordinary and composite FKs, unique and partial-index column references, duplicate constraint names. No errors. SQL not executed or parsed by PostgreSQL; prose guards, lifecycle transitions, concurrency, actual permissions and consumer semantics remain unverified.

Committed readback: V0.4.5 plus V0.4.6 delta reproduces all 391 table definitions exactly. Coverage reconciliation checked all 708 unique legacy keys and all candidate targets, 35 entries revised. The initial duplicate financial receipt constraint name was removed before commit; the existing constraint was retained. No PostgreSQL execution.
