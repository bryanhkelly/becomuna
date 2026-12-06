import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import { clearQueryCache } from '../src/lib/query.js';
import { OperationForm } from '../src/components/operation-form.js';

const dom = installTestDom();
const { act, cleanup, fireEvent, render, waitFor } =
  await import('@testing-library/react');
afterEach(cleanup);
after(() => dom.window.close());

void test('failed command retries reuse the draft key; edits create a new key', async () => {
  const calls: Record<string, unknown>[] = [];
  const view = render(
    <OperationForm
      fields={[{ name: 'title', label: 'Title', initialValue: 'Draft' }]}
      submitLabel="Save record"
      onSubmit={(values) => {
        calls.push(values);
        if (calls.length < 3)
          return Promise.reject(new Error('Connection lost'));
        return Promise.resolve({ accepted: true });
      }}
    />,
  );
  fireEvent.click(view.getByRole('button', { name: 'Save record' }));
  await view.findByText('Connection lost', { exact: false });
  fireEvent.click(view.getByRole('button', { name: 'Save record' }));
  await waitFor(() => assert.equal(calls.length, 2));
  await view.findByText('Connection lost', { exact: false });
  assert.equal(calls[0]?.['idempotencyKey'], calls[1]?.['idempotencyKey']);
  fireEvent.change(view.getByRole('textbox', { name: 'Title' }), {
    target: { value: 'Revised' },
  });
  fireEvent.click(view.getByRole('button', { name: 'Save record' }));
  await view.findByText('Command applied.');
  assert.notEqual(calls[1]?.['idempotencyKey'], calls[2]?.['idempotencyKey']);
  assert.equal(calls[2]?.['title'], 'Revised');
});

void test('pending forms prevent edits and duplicate submits', async () => {
  let complete: (value: unknown) => void = () => undefined;
  let calls = 0;
  const response = new Promise<unknown>((resolve) => {
    complete = resolve;
  });
  const view = render(
    <OperationForm
      fields={[{ name: 'title', label: 'Title' }]}
      submitLabel="Save record"
      onSubmit={() => {
        calls += 1;
        return response;
      }}
    />,
  );
  fireEvent.click(view.getByRole('button', { name: 'Save record' }));
  const input = view.getByRole('textbox', {
    name: 'Title',
  }) as HTMLInputElement;
  assert.equal(input.disabled, true);
  const form = input.closest('form');
  assert.ok(form);
  fireEvent.submit(form);
  assert.equal(calls, 1);
  await act(async () => {
    complete({ accepted: true });
    await response;
  });
  await view.findByText('Command applied.');
  assert.equal(input.disabled, false);
});

void test('an accepted write is not reported as a failed command when readback fails', async () => {
  const view = render(
    <OperationForm
      fields={[]}
      submitLabel="Save record"
      onSubmit={() => Promise.resolve({ accepted: true })}
      onSuccess={() => Promise.reject(new Error('Readback unavailable'))}
    />,
  );
  fireEvent.click(view.getByRole('button', { name: 'Save record' }));
  await view.findByText('Command applied.');
  await view.findByText(
    'The command was accepted, but the refreshed view could not be loaded.',
    { exact: false },
  );
  assert.equal(view.queryByText('Command not applied.'), null);
});

void test('scope invalidation removes pending draft and ignores its late receipt', async () => {
  let complete: (value: unknown) => void = () => undefined;
  let accepted = 0;
  const response = new Promise<unknown>((resolve) => {
    complete = resolve;
  });
  const view = render(
    <OperationForm
      fields={[{ name: 'title', label: 'Title' }]}
      submitLabel="Save record"
      onSubmit={() => response}
      onSuccess={() => {
        accepted += 1;
      }}
    />,
  );
  fireEvent.change(view.getByRole('textbox', { name: 'Title' }), {
    target: { value: 'Prior scope' },
  });
  fireEvent.click(view.getByRole('button', { name: 'Save record' }));
  act(() => clearQueryCache());
  assert.equal(
    (view.getByRole('textbox', { name: 'Title' }) as HTMLInputElement).value,
    '',
  );
  await act(async () => {
    complete({ accepted: true });
    await response;
  });
  assert.equal(accepted, 0);
  assert.equal(view.queryByText('Command applied.'), null);
});

void test('field validation prevents invalid commands and clears after an edit', async () => {
  let calls = 0;
  const view = render(
    <OperationForm
      fields={[
        {
          name: 'title',
          label: 'Title',
          validate: (value) =>
            String(value).trim().length < 3
              ? 'Enter a longer title.'
              : undefined,
        },
      ]}
      submitLabel="Save record"
      onSubmit={() => {
        calls += 1;
        return Promise.resolve({ accepted: true });
      }}
    />,
  );
  fireEvent.click(view.getByRole('button', { name: 'Save record' }));
  await view.findByText('Enter a longer title.');
  assert.equal(calls, 0);
  fireEvent.change(view.getByRole('textbox', { name: 'Title' }), {
    target: { value: 'Valid title' },
  });
  fireEvent.click(view.getByRole('button', { name: 'Save record' }));
  await view.findByText('Command applied.');
  assert.equal(calls, 1);
});
