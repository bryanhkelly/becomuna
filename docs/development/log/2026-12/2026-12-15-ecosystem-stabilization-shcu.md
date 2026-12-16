# Ecosystem stabilization: SHCU institutional integration

Owner expands WS-ECOSYSTEM-STABILIZATION to four repositories. Reviewed SHCU main 75b0ae405eea152e6fb1e5ed61f9f0d9ef9847cc and Becomuna baseline f3e4e81c5d79f759af1d8b25393518e2a11b8640.

## Meaningful changes

Extend canonical work specification, intake and state; establish SHCU repository boundary, preview preservation, SC-03 real institution vs synthetic acceptance and read-only publication verification. The probe uses the generated SDK and requires an independently confirmed website UUID. It does not claim registration or rendering acceptance or change a production record.

## Verification

Source inspected: current SHCU is static HTML with local navigation/filter/search/share; README says enrollment backend is not connected. Existing Becomuna resolvePublicWebsite contract returns website, publication, revision, content, brand and template data. Extended existing Launch integration acceptance to execute the actual CLI over disposable HTTP after publication, for a mismatched identity, unknown hostname and after withdrawal. The existing test uses the Harbor fixture, not the real SHCU domain or a claim of full SC-03 completion. Live readback is unverified; no authorized target publication UUID has been confirmed. Candidate exact CI and probe execution remain required.

## Remaining work

Confirm production institutional identity and approval, run synthetic SC-03 regression in disposable environments, then establish the real institution through canonical authorized production workflows, verify website publication and reusable renderer, then bind real program/discovery/apply/register routes and authenticated learning. Review branding, editorial claims and asset rights. No primary migration, production cutover or synthetic production data. Preserve independent gates.

## Production target readiness

Owner direction: SHCU is a real production tenant, not an isolated pilot database. Read-only inspection of Neon project becomuna-v2-db, primary main branch, database becomuna_v1, PostgreSQL 18.7: 75 migration rows through 0075-indexed-learning-lookups; every stored model and schema checksum matches the manifest at Becomuna main f3e4e81c5d79f759af1d8b25393518e2a11b8640. Fifteen canonical migrations 0076 through 0090 remain unapplied. Main CI 49711025285 completed successfully. No matching SHCU/South Hayward organization, site, website name or SHCU domain was found by read-only name/domain lookup. Confirm other possible institutional identities with the owner to avoid duplicates. Production API database binding and real platform owner session are not yet verified. No primary writes, migrations, live enrollment or domain changes were performed. Separate exact-target migration authorization and normal platform owner provisioning/acceptance gates remain required.

## References

- [SHCU repository](https://github.com/bryanhkelly/shcu)
- [SC-03](../../../scenarios/03-SOUTH-HAYWARD-UNIVERSITY.md)
- [Execution brief](../../intake/ecosystem-stabilization/EXECUTION-BRIEF.md)
