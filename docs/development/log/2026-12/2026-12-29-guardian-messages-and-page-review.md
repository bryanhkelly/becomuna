# Messages for guardians, and the page review

The product owner directed "make the remaining changes" after the Messages release. The work is on `claude/blissful-mayer-vfiuah` in both repositories, based on Becomuna main `66592540` and Brentwood main `03937564`.

## Meaningful changes

- A guardian sees **Your children** in the Messages sidebar. A child opens what staff and that child write to each other, over the existing child conversation reads. The guardian can search, read and report. They never reply, and nothing is marked read for the child. It needs the same current authority as My Family, and the API decides every read.
- Reporting and hiding a message share one form, `MessageReasonForm`.
- The Brentwood pin moves to `325191d9`. It carries the review fixes: Get help stays within reach in class channels and open conversations on a phone, titles stay readable at large text sizes, and the open class stays in view.
- No migration, API or SDK change.

## Verification

- Complete local browser regression against the production build, the real API and all 241 migrations: every journey ran, including a new one where a guardian finds, reads and reports a child's conversation and has no way to reply. The run ends in 30 accessibility reports, all on `/calendar` (past-day contrast 4.48 against 4.5, and one partly covered target). Unmodified main `66592540` gives the same 30 in the same local browser, while its CI run passed.
- Web unit tests, types, lint, format, architecture, migration, documentation and Brentwood checks pass.
- Brentwood: 1,138 story tests, unit, foundation, contract, naming and packaged consumer checks pass. An independent automated review requested changes; all fifteen findings are addressed, and it has not looked again.
- Exact CI has not run on either branch.

## Remaining work

- The wording around safety alerts needs a qualified safeguarding review.
- Owner visual review of the page, and confirmation of Messages while signed in on the deployed site.
- `325191d9` is on a Brentwood branch, not yet on Brentwood main.

## References

- [Messaging and collaboration](../../../product/MESSAGING-AND-COLLABORATION.md)
- [First Messages record](2026-12-28-messages-inbox-and-channels.md)
- [Brentwood dependency evidence](../../../setup/brentwood-dependency.md)
