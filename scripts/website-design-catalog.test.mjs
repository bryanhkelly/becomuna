import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import { siteReleaseInstallPayload } from '../packages/website-renderer/site-release.mjs';
import { designCatalogSql } from './website-design-catalog.mjs';

const version = '0193-website-design-catalog-class-pages';
const artifact = new URL(
  `../packages/database/schema/forward/${version}.sql`,
  import.meta.url,
);

test('the design catalog migration seeds exactly the pinned release', () => {
  const sql = readFileSync(artifact, 'utf8').replace(/\r\n/g, '\n');
  assert.equal(sql, designCatalogSql(version));
  const json = sql.match(/\$catalog\$(.*)\$catalog\$/s)?.[1];
  const packs = JSON.parse(json ?? 'null');
  const bundle = siteReleaseInstallPayload().packs;
  assert.equal(packs.length, 11);
  assert.deepEqual(packs, bundle);
});
