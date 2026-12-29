# Messages: keep the reader's place in a conversation

The product owner directed "Add scrolling fix". It is based on Becomuna main `31b601cd`.

## Meaningful changes

- The Brentwood pin moves to `8378f8ec`. A message that arrives while someone reads earlier ones no longer moves them; a button takes them to the latest. Their own reply always comes into view.
- The first change came from [Brentwood pull request 78](https://github.com/bryanhkelly/brentwood/pull/78). A review of it added the reply, keyboard focus and screen reader corrections.
- No application source, migration, API or SDK change.

## Verification

- Brentwood: the Messages stories, types, lint, unit, foundation, contract and packaged consumer checks pass. The new reply story fails against the earlier component.
- Becomuna: types, web unit tests, lint, documentation, architecture and Brentwood checks pass locally. Main needs exact CI, which includes the browser regression.
- The scrolling itself is proven in Brentwood's stories, not in the Becomuna browser regression.

## Remaining work

- Brentwood's size budgets and screenshot comparison still fail, as they did before this change.

## References

- [Messaging and collaboration](../../../product/MESSAGING-AND-COLLABORATION.md)
- [Brentwood dependency evidence](../../../setup/brentwood-dependency.md)
