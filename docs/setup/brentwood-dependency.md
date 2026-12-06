# Brentwood dependency evidence

The integration branch consumes the exact clean package from Brentwood PR #26, not a mutable version label or a source copy.

| Evidence             | Selected candidate                                                                                                                                              |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package              | `@becomuna/brentwood@1.0.0-alpha.1`                                                                                                                             |
| Source               | [43da2de](https://github.com/bryanhkelly/brentwood/commit/43da2de43d866bad98afcf37dff258b1252bc05d)                                                             |
| Merged main revision | [2cebc62](https://github.com/bryanhkelly/brentwood/commit/2cebc623158e2f111aff1b37d3ef26539ce69ba3), identical Git tree `0d4a6cf3a033617272db0d2f7130a1a81530d` |
| Verified run         | [47612501977](https://github.com/bryanhkelly/brentwood/actions/runs/47612501977)                                                                                |
| Integration artifact | [15972032561](https://github.com/bryanhkelly/brentwood/actions/runs/47612501977/artifacts/15972032561)                                                          |
| SHA-256              | `a165c98ac6afba67191a27eb6550afa89794f0d61d458395c275a2e9d09e78bf`                                                                                              |
| Previous source      | `ff793e563b20f8a106931a65235c96393cfc96d0`                                                                                                                      |

The archive filename and alpha package version did not change. The source revision, archive checksum, npm integrity and CI provenance did change, and all are pinned. Promotion uses the retained CI archive, never a locally rebuilt substitute. The upstream binding-aware migration replaces deprecated imports without changing business strings or authorization. The application gate checks the package manifest, lock, artifact and catalog against each other; the installed-package audit enforces canonical public names.

The source package's successful checks include Chromium, Firefox, WebKit, RTL, dark theme, compact density, visual review, package compatibility and a Becomuna consumer preflight. These are not substitutes for this branch's full authenticated browser regression. The app adds adaptation screenshots and structural reflow checks, not an automatically approved pixel baseline. Application release acceptance requires fresh CI and review of the resulting screenshot evidence.

## Subsequent consumer acceptance

At reviewed Becomuna revision `23adc30f01cea843098a2c6082ea6af96b84d4c0`, [CI run 47618263453](https://github.com/bryanhkelly/becomuna/actions/runs/47618263453) passed both verify and browser-regression, including the installed export audit and zero visual overrides gate. Browser acceptance reported 10 personas, 43 destinations and 134 persona-route checks. This is integration-branch evidence, not production or owner pixel-baseline approval. The retained artifact remains the sole authenticated visual package; PR #105 concerns application route loading, not a second Brentwood implementation. See the [consolidation checkpoint](../engineering/CONSOLIDATION-CHECKPOINT.md).
