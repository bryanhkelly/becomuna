# Public website renderer — candidate 0.1.0

Independent Node ESM prototype, no runtime dependencies. From repository root run `node --test packages/website-renderer/renderer.test.mjs` and `node packages/website-renderer/build.mjs /tmp/website-renderer-0.1.0`. The output contains schema, renderer, fixtures, eight HTML pages and SHA-256 manifest. Serve pages at their declared routes for navigation; flat HTML output is visual evidence only.

`validate(definition)` returns unused content IDs; `renderPage(definition, pageId)` rejects unused content. Design pack, website hierarchy, brand and content are separate objects. Only internal page references are allowed. This is a candidate, not approved installation or publication contract.

| Intent                                                                     | Candidate scope                                                                            |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Home, landing, category, detail, editorial, contact, information, campaign | Shared text/hero/collection sections; no dedicated intent-specific layouts or live actions |
| Collection, directory                                                      | Grid/list of public text items with optional internal page link                            |
| Comparison, multimedia, schedule, search, form                             | Unsupported; rejected as page patterns                                                     |

Media, authorized operational bindings, DNA metadata, canonical publication adapter, immutable version resolution, external distribution approval, browser/accessibility acceptance and CI are outstanding. Existing publication paths and seven registry identities are untouched. No mapping of CAN OS designs. No changes to PR #114. The two design packs are synthetic studies, not final portfolio options.
