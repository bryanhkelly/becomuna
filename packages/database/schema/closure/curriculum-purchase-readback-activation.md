# Curriculum purchase recovery activation and supplier settlement handoff

This is the bounded continuation of [WS-CURRICULUM-MARKETPLACE](../../../../docs/development/work/CURRICULUM-MARKETPLACE.md) and [issue #134](https://github.com/bryanhkelly/becomuna/issues/134). The temporary verification ref targets main; the purchase readback is registered as 0131 and supplier settlement as 0134.

## Purchase recovery promotion

Done: migration `0131-curriculum-purchase-readback` installs the read-only command; the list and detail routes are registered through the existing Commerce composition and are in the generated OpenAPI and SDK. The staging script, candidate file and rehearsal overlay are removed; the curriculum scenario and the WS06 HTTP journey run against the installed function. Primary application is separate.

## Supplier settlement and post-settlement recovery

Done in migration `0134-curriculum-supplier-payouts`. The product owner decided that Becomuna pays suppliers directly.

- **Evidence:** each supplier transfer is append-only evidence keyed to the payment, the paid payable, the supplier's connected account and the provider transfer.
- **Payable states:** approval alone is not payout. Only the recorded transfer marks the payable paid, and a payable finance changed to another amount holds the sale.
- **Recovery:** a refund or lost dispute after payout is a proportional supplier transfer reversal (share × amount ÷ gross, rounded down, capped at what remains). The original paid payable and amount are kept.
- **Example:** a 100 USD sale at 70% pays 70. A 40 USD refund then recovers 28 and a 60 USD lost dispute recovers the remaining 42.
- **Scope limits:** only single-payment, single-line orders in one currency are paid out, and a sale whose split leaves the seller nothing is held.
- **Verification:** the scenario `curriculum-license-fulfillment-scenario.sql` exercises the whole path and rolls it back.
