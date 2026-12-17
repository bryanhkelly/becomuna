import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  initialOperationValues,
  validateOperationValues,
  type OperationField,
} from '../src/lib/operation-draft.js';

void test('draft validation preserves zero and false but rejects blank required values', () => {
  const fields: OperationField[] = [
    { name: 'quantity', label: 'Quantity', type: 'number', required: true },
    { name: 'enabled', label: 'Enabled', type: 'checkbox', required: true },
    {
      name: 'choice',
      label: 'Choice',
      type: 'select',
      options: [{ value: 'one', label: 'One' }],
    },
  ];
  const values = initialOperationValues(fields);
  assert.equal(values['quantity'], '');
  assert.equal(values['enabled'], false);
  assert.deepEqual(validateOperationValues(fields, values), {
    quantity: 'This field is required.',
  });
  assert.deepEqual(
    validateOperationValues(fields, {
      quantity: 0,
      enabled: false,
      choice: 'one',
    }),
    {},
  );
  assert.deepEqual(
    validateOperationValues(fields, {
      quantity: 1,
      enabled: false,
      choice: 'bad',
    }),
    { choice: 'Select an available option.' },
  );
});

void test('a dependent field resets when the field it follows changes', async () => {
  const { installTestDom } = await import('./dom.js');
  const dom = installTestDom();
  const { renderHook, act } = await import('@testing-library/react');
  const { useOperationDraft } = await import('../src/lib/operation-draft.js');
  const fields: OperationField[] = [
    { name: 'scopeKind', label: 'Applies to', initialValue: 'organization' },
    {
      name: 'scopeId',
      label: 'Assigned record',
      initialValue: 'org-1',
      resetOn: ['scopeKind'],
    },
  ];
  const { result, unmount } = renderHook(() => useOperationDraft(fields));
  act(() => result.current.update('scopeKind', 'organization'));
  assert.equal(result.current.values['scopeId'], 'org-1');
  act(() => result.current.update('scopeKind', 'site'));
  assert.equal(result.current.values['scopeId'], '');
  unmount();
  dom.window.close();
});
