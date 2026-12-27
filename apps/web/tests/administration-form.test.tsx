import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import { useAdministrationForm } from '../src/lib/administration-form.js';

const dom = installTestDom();
const { act, cleanup, renderHook, waitFor } =
  await import('@testing-library/react');
afterEach(cleanup);
after(() => dom.window.close());

void test('record selection restarts both the draft and its accepted receipt', async () => {
  const submitted: Array<{ record: string; value: string }> = [];
  const { result, rerender } = renderHook(
    ({ record }: { record: string }) =>
      useAdministrationForm({
        initial: { value: record },
        draftKey: record,
        validate: () => ({}),
        submit: (draft) => {
          submitted.push({ record, value: draft.value });
          return Promise.resolve({ id: record });
        },
      }),
    { initialProps: { record: 'a' } },
  );
  act(() => result.current.onDraftChange({ value: 'edited a' }));
  act(() => result.current.onSubmit());
  await waitFor(() => assert.equal(result.current.command.kind, 'accepted'));
  assert.deepEqual(result.current.acceptedResult, { id: 'a' });
  rerender({ record: 'b' });
  assert.equal(result.current.command.kind, 'idle');
  assert.equal(result.current.acceptedResult, undefined);
  assert.deepEqual(result.current.draft, { value: 'b' });
  act(() => result.current.onDraftChange({ value: 'edited b' }));
  assert.equal(result.current.dirty, true);
  act(() => result.current.onSubmit());
  await waitFor(() => assert.equal(result.current.command.kind, 'accepted'));
  assert.deepEqual(result.current.acceptedResult, { id: 'b' });
  assert.deepEqual(submitted, [
    { record: 'a', value: 'edited a' },
    { record: 'b', value: 'edited b' },
  ]);
});
