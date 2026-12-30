# A failed message pass names the part that failed

From the December 30 engineering review, item 2.

## Meaningful changes

- Every part of a dispatch pass (campaign, notification, summary and guest email, push, and each reminder job) reports its own failure and cause. The API log and the dispatch command name the parts instead of saying only that a pass failed.
- A database failure while sending campaigns no longer keeps notification, summary and guest email from their turn in that pass. A provider that stops a batch still ends email for the pass, and nothing already accepted is sent again.
- An outage is logged once, and again when different parts start to fail.

The email database role is unchanged.

## Verification

API unit tests cover a refused campaign lane with the other lanes still running, and the named reminder failure.

## Remaining work

- Send one real message through the deployed provider and read its receipt back. This needs an address the product owner chooses.

## References

- [Communications](../../work/COMMUNICATIONS.md)
