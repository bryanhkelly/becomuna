# ClamAV settings and a switch to skip scanning

The product owner asked for ClamAV to be set up and skipped for now, so that files can be uploaded in production before a scanner runs there.

## Meaningful changes

- **Skip switch.** `FILE_SCANNER_SKIP=1` accepts files without a malware check. Each records the scan provider `skipped`, never a clean result. Any other value than `0` or `1` stops the API from starting. Without the switch nothing changes: no scanner still means 503.
- **Readiness.** It reports `file_storage` and `file_scanner`. Missing storage settings in production had shown only as a refused import.
- **ClamAV.** The settings for the official image and for the API are in [runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md#file-scanner).

## Verification

- Unit tests cover the switch with and without ClamAV settings, and that a real scanner cannot answer `skipped`.
- The scanner ran against `clamav/clamav:1.4` (1.4.7) with those settings and a limit of 2 GiB: a clean file passed, the EICAR test file was refused, and a file of 100 MiB passed in 5 seconds. Memory was about 1 GiB. Signature updates could not be tried, because that network is closed here.
- Not exercised: real storage, production, or an upload through the browser.

## Remaining work

- Set `R2_*` and `FILE_SCANNER_SKIP=1` on the API in production, and release this change.
- Start ClamAV as a private service, set its address, then remove the switch.
- While scanning is skipped, upload screens still say that files are checked for malware.
- Files accepted meanwhile are not scanned later. Nothing rescans them; find them by the scan provider `skipped`.

## References

- [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md#file-scanner)
