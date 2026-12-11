# December 10, 2026 — Source issue tags

## Scope and ownership

WS-KNOWLEDGE-TO-PRODUCT, document intelligence. Tags rights, conflict, safety and quality issues on source passages. No database, route, OpenAPI or SDK change.

## Meaningful changes

- `issue-register.ts` detects issues, accepts issues reported by people, and applies recorded decisions without altering the register.
- Knowledge Packages pin the register digest and list the issues each block inherits. Package digests therefore change; none are persisted yet.

## Verification

- `issue-register.test.ts` IR-01 to IR-05 use invented fixtures and cover exact passages, contradictions and agreement, block inheritance, misquotation and decisions.
- Local run over a private trainer series produced the expected rights, safety, placeholder and ownership-conflict tags. Its content is not in this repository.

## Remaining work

- Persist registers and decisions; enforce open issues before external generation and release.
- Conflicts held in images or in differently worded prose are not detected and must be reported by a person.

## References

- [Document intelligence](../../../engineering/DOCUMENT-INTELLIGENCE.md)
