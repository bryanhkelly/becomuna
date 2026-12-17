# December 10, 2026 — Lesson design and issue gate

## Scope and ownership

WS-KNOWLEDGE-TO-PRODUCT, typed production. Extends the existing instruction task and places the issue register in front of it. No database, route, OpenAPI or SDK change.

## Meaningful changes

- `lesson-design.ts` stops a design request while rights issues are open or provider permission is missing, then makes one request and validates the reply.
- `instruction-design/v2` accepts authored objectives and items, selected blocks and cautions. Input is bounded at 60,000 characters and output at 12,000 tokens.
- Private lesson candidates report the open issues that block release.

## Verification

- `lesson-design.test.ts` LD-01 to LD-04 use invented content and controlled replies.
- A local dry run over a private eight-session course with a stub provider prepared every session within bounds using the authors' objectives, and sent nothing when permission was not recorded.
- No live provider was called. Lesson quality is therefore unproven.

## Remaining work

- Put assessment and speech adapters behind the same gate; render preserved notices into learner artifacts; persist registers and decisions.
- Live evaluation after permission, provider terms and a spending limit are confirmed.

## References

- [Document intelligence](../../../engineering/DOCUMENT-INTELLIGENCE.md)
