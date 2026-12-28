import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accessibilityFindings,
  describeFindings,
} from './accessibility-check.mjs';

const violation = (id, impact) => ({
  id,
  impact,
  help: `Help for ${id}`,
  nodes: [{ target: ['#field'], failureSummary: 'Fix this' }],
});

test('critical, serious and unrated violations stop a release', () => {
  const { findings, blocking } = accessibilityFindings(
    [
      violation('label', 'critical'),
      violation('color-contrast', 'serious'),
      violation('new-rule', null),
      violation('region', 'moderate'),
      violation('tabindex', 'minor'),
    ],
    'Settings',
    390,
  );
  assert.equal(findings.length, 5);
  assert.deepEqual(
    blocking.map(({ rule }) => rule),
    ['label', 'color-contrast', 'new-rule'],
  );
  assert.match(
    describeFindings(blocking),
    /^Settings at 390: critical label \(Help for label\), 1 element\(s\): #field\nFix this/,
  );
});

test('a page without violations has nothing to report', () => {
  assert.deepEqual(accessibilityFindings([], 'Home', 320), {
    findings: [],
    blocking: [],
  });
});
