# Brentwood dependency evidence

## Selected candidate

| Item                | Value                                                                                                                        |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Repository          | `bryanhkelly/brentwood` (renamed from `design-system`)                                                                       |
| Source SHA          | `c47d407dab84e714c7955c5b8bf28b51920da61a`                                                                                   |
| Package             | `@becomuna/brentwood@1.0.0-alpha.1`                                                                                          |
| CI run              | [47043607705](https://github.com/bryanhkelly/brentwood/actions/runs/47043607705) — success                                   |
| Artifact            | [integration-candidate 15689687274](https://github.com/bryanhkelly/brentwood/actions/runs/47043607705/artifacts/15689687274) |
| Retained tarball    | `apps/web/vendor/becomuna-brentwood-1.0.0-alpha.1.tgz`                                                                       |
| Tarball SHA-256     | `956e96d12b93b46fedf62b41c033ec49e168814f40e22ff472e1f40e0b4f8f25`                                                           |
| npm integrity       | `sha512-hURBHDDXByXg+yO/9HGHjQQjHw8vO/EfOO3bWamy6bY+kloeuTwnn+emQLARTnv11qfqt7OrCMJccHb/61igOA==`                            |
| Package build Node  | `v24.22.3`                                                                                                                   |
| Local consumer Node | `v24.22.1`                                                                                                                   |
| Peer runtime        | React and React DOM `^19.2.0`                                                                                                |

The downloaded candidate contained matching `SHA256SUMS` and `provenance.json`; provenance reports `sourceClean: true`. The tarball is the only dependency input. No source files, tokens, fonts, or components were copied from Brentwood.

## Current-head distinction

Brentwood current `main` advanced to `ca536350454fa261b4b7a743f26cab245b269423` and its latest verification run failed. It does not replace the successful, explicitly selected candidate above. The package remains private and alpha.

The checksum in the original setup directive referred to an earlier candidate description. The downloaded artifact's own signed-in-provenance checksum is different and is therefore used for this independently verified pin.

## Consumer verification

The web workspace is an isolated package-consumer fixture:

```tsx
import '@becomuna/brentwood/styles.css';
import { Button } from '@becomuna/brentwood';
```

Only Brentwood imports are allowed for package UI. The fixture has no routes, application shell, authorization, or business data. Its production compile is included in the root build.

## Open acceptance

Owner visual signoff, reporting/intelligence acceptance, browser reflow against the Becomuna app, stable `1.0.0` publication, and the whole-system design lock remain separate decisions. Installation and compilation do not satisfy those gates.
