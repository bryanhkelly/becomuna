import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validatePresentation,
  requirePresentation,
  presentationClasses,
  presentationCss,
} from '../bundle/reference/presentation.mjs';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';

test('every discovered pack has valid independent presentation', () => {
  const reg = loadReferenceRegistry();
  for (const pack of reg.listPacks()) {
    assert.deepEqual(validatePresentation(pack.presentation), [], pack.id);
    for (const cls of presentationClasses(pack).split(' ')) {
      assert.ok(presentationCss().includes('.' + cls + ' '), cls);
    }
  }
});

test('new pack identity requires no stylesheet or renderer registration', () => {
  const reg = loadReferenceRegistry();
  const original = reg.getPack('folio');
  const pack = { ...original, id: 'new-reference-pack' };
  assert.equal(presentationClasses(pack), presentationClasses(original));
  assert.deepEqual(requirePresentation(pack), original.presentation);
  assert.doesNotMatch(presentationCss(), /[.]wt-pack-/);
});

test('unrecognized fields, arbitrary CSS, unsafe fonts and invalid lengths fail closed', () => {
  const reg = loadReferenceRegistry();
  const p = reg.getPack('folio').presentation;
  for (const presentation of [
    { ...p, css: 'body{display:none}' },
    { ...p, fonts: ['</style>', 'Inter'] },
    { ...p, radius: '1px;display:none' },
    { ...p, spacing: '9999' },
    { ...p, variants: { width: 'bogus' } },
    { ...p, variants: { constructor: 'bogus' } },
  ])
    assert.throws(
      () => requirePresentation({ presentation }),
      /Invalid pack presentation/,
    );
});
