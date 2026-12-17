# Brentwood dependency evidence

The integration branch consumes the exact clean package from Brentwood PR #26, not a mutable version label or a source copy.

| Evidence            | Selected candidate                                                                                                                                                                        |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package             | `@becomuna/brentwood@1.0.0-alpha.1`                                                                                                                                                       |
| Source              | `b9a2d5c243dd0d48bfa4c22239430c1062315abf`                                                                                                                                                |
| Brentwood main base | [4b96fdc](https://github.com/bryanhkelly/brentwood/commit/4b96fdc93ffab5f3d3bf9efad4a364a4c5e290ce)                                                                                       |
| Verified run        | None. This archive was built locally. `ciRunId` is null                                                                                                                                   |
| SHA-256             | `ada5a5767a6802ca2a17f404041a42d688dc713adfa83c2b7eff88d0e69cce85`                                                                                                                        |
| Previous CI source  | [43da2de](https://github.com/bryanhkelly/brentwood/commit/43da2de43d866bad98afcf37dff258b1252bc05d), run [47612501977](https://github.com/bryanhkelly/brentwood/actions/runs/47612501977) |

The archive filename and alpha package version did not change. The current pin is a local library build of Brentwood main `4b96fdc` plus the organization-settings save confirmation and the retained `loading`, `error` and `eyebrow` props. Those commits are not on GitHub. The previous consumer archive did not export `AccountSettingsDirectory` or `InstitutionalSettingsPage`. The application gate checks the package manifest, lock, artifact and catalog against each other.

The source package's successful checks include Chromium, Firefox, WebKit, RTL, dark theme, compact density, visual review, package compatibility and a Becomuna consumer preflight. These are not substitutes for this branch's full authenticated browser regression. The app adds adaptation screenshots and structural reflow checks, not an automatically approved pixel baseline. Application release acceptance requires fresh CI and review of the resulting screenshot evidence.

## Subsequent consumer acceptance

At reviewed Becomuna revision `23adc30f01cea843098a2c6082ea6af96b84d4c0`, [CI run 47618263453](https://github.com/bryanhkelly/becomuna/actions/runs/47618263453) passed both verify and browser-regression for the previous archive `43da2de`. That run does not accept the local archive `b9a2d5c`. See the [consolidation checkpoint](../engineering/CONSOLIDATION-CHECKPOINT.md).
