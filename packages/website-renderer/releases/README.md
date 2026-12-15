# Pinned template releases

Flat `becomuna-template-release/v1` directories committed here are **operator-approved** install candidates. Each release folder contains only `manifest.json` and pack JSON files (data only). Operator approval is recorded in a sibling `*.approval.json` file (external approval digests, not inside the release directory).

Validate before install:

```bash
node packages/website-renderer/validate-release.mjs \
  packages/website-renderer/releases/candidate-portfolio-v0.1.0 \
  "$(jq -r .manifestSha256 packages/website-renderer/releases/candidate-portfolio-v0.1.0.approval.json)" \
  "$(jq -r .sourceRevision packages/website-renderer/releases/candidate-portfolio-v0.1.0.approval.json)"
```

Disposable API integration loads the same directory; it does not synthesize releases from `fixtures.json` at runtime.