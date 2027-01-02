# Stored text files verify when storage compresses

The first curriculum import on production stopped with "The uploaded object could not be verified". The file had reached R2 with its declared size and type.

## Meaningful changes

- **Files are read uncompressed.** `fetch` accepts compressed answers by default, and Cloudflare can compress text such as JSON on the way. The size and encoding checks then refuse the file. Every server read of a stored file now asks for the file's own bytes: upload verification, curriculum JSON and captions, scanning, media processing, artifacts and website pictures. The checks themselves are unchanged.
- **The log says why a stored file was refused.** The person still sees the same message; the log adds the status, length, type and encoding received. It holds no address, key or content.

## Verification

- A new test reads JSON from a local server that compresses for whoever accepts it. It fails without the change, with the same refusal, and passes with it.
- Passed: the API unit tests that read stored files, typecheck, lint of the changed files and `architecture:check`.

## Remaining work

- That R2 compressed this file is inferred: production's log could not be read, and the import has to be tried again after the release.

## References

- [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md)
- [Build and release](../../../setup/BUILD-RELEASE-DEPLOYMENT.md)
