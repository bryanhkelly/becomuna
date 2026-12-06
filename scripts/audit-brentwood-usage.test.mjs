import assert from 'node:assert/strict';
import test from 'node:test';
import { auditUsage } from './audit-brentwood-usage.mjs';

const catalog = {
  version: '1.0.0-alpha.1',
  exports: [
    { name: 'Notice', canonicalName: 'Notice', deprecated: false },
    { name: 'WorkspaceNotice', canonicalName: 'Notice', deprecated: true },
  ],
};

test('audit counts aliased canonical component usage and rejects legacy imports', () => {
  const report = auditUsage(
    new Map([
      [
        'canonical.tsx',
        "import { Notice as Feedback } from '@becomuna/brentwood'; export const view = <Feedback tone='info' />;",
      ],
      [
        'legacy.tsx',
        "import { WorkspaceNotice } from '@becomuna/brentwood'; export const view = <WorkspaceNotice />;",
      ],
      [
        'local.tsx',
        "export const view = <div className='page-stack' role='status' />;",
      ],
    ]),
    catalog,
  );
  assert.equal(report.auditedFiles, 3);
  assert.deepEqual(report.components, { Notice: 1, WorkspaceNotice: 1 });
  assert.deepEqual(report.localLayouts, { 'page-stack': 1 });
  assert.equal(report.rawFeedback.length, 1);
  assert.match(report.violations[0], /deprecated Brentwood export/);
});

test('audit rejects missing exports and unreviewable namespace imports', () => {
  const report = auditUsage(
    new Map([
      [
        'missing.tsx',
        "import { Unknown } from '@becomuna/brentwood'; import * as BW from '@becomuna/brentwood';",
      ],
    ]),
    catalog,
  );
  assert.equal(report.violations.length, 2);
});
