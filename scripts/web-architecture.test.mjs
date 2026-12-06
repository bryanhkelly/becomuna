import assert from 'node:assert/strict';
import test from 'node:test';
import {
  duplicateBodies,
  inspectWeb,
  newViolations,
} from './web-architecture.mjs';

const page = 'apps/web/src/pages/a.tsx';
const other = 'apps/web/src/pages/b.tsx';

test('detects page coupling, SDK construction, direct HTTP and cycles', () => {
  const files = new Map([
    [page, "import './b.js'; createApi(context); fetch('/resource');"],
    [other, "import './a.js';"],
  ]);
  const result = [...inspectWeb(files).keys()].join('\n');
  assert.match(result, /page imports page/);
  assert.match(result, /SDK construction outside infrastructure/);
  assert.match(result, /direct HTTP outside SDK/);
  assert.match(result, /circular dependency/);
});

test('baseline prevents additional occurrences and new debt', () => {
  const previous = inspectWeb(new Map([[page, 'createApi(context);']]));
  const current = inspectWeb(
    new Map([[page, 'createApi(context); createApi(context);']]),
  );
  assert.equal(newViolations(current, previous).length, 1);
  assert.deepEqual(newViolations(previous, previous), []);
  assert.deepEqual(newViolations(new Map(), previous), []);
});

test('reports substantial matching bodies across different files', () => {
  const body = Array.from(
    { length: 12 },
    (_, i) => `  consume('a substantial statement ${i}');`,
  ).join('\n');
  const first = `function first() {\n${body}\n}`;
  const second = `function second() {\n${body}\n}`;
  assert.deepEqual(
    duplicateBodies(
      new Map([
        [page, first],
        [other, second],
      ]),
    ),
    [[page, other]],
  );
  assert.deepEqual(duplicateBodies(new Map([[page, first]])), []);
});
