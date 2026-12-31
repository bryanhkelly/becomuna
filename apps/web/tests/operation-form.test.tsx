import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import { clearQueryCache } from '../src/lib/query.js';
import { OperationForm } from '../src/components/operation-form.js';
import { discardUnsavedChanges } from '../src/lib/unsaved-changes.js';

const dom = installTestDom();
const dialogPrototype = dom.window.HTMLDialogElement.prototype;
dialogPrototype.showModal = function showModal(this: HTMLDialogElement) {
  this.open = true;
};
dialogPrototype.close = function close(this: HTMLDialogElement) {
  this.open = false;
};
const { act, cleanup, fireEvent, render, waitFor, within } =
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
  await view.findByText('Changes saved.');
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
  await view.findByText('Changes saved.');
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
  await view.findByText('Changes saved.');
  await view.findByText(
    'Your changes were saved, but this page could not refresh.',
    { exact: false },
  );
  assert.equal(view.queryByText('Changes were not saved.'), null);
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
  assert.equal(view.queryByText('Changes saved.'), null);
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
  await view.findByText('Changes saved.');
  assert.equal(calls, 1);
});

void test('a recoverable form comes back after its tab closed, without private fields', async () => {
  const key = 'becomuna.draft.v1:account:person:-:application-details:one';
  const storage = window.localStorage;
  const form = (
    <OperationForm
      recover={{ key, fields: ['message'] }}
      fields={[
        { name: 'message', label: 'Message' },
        { name: 'phone', label: 'Phone' },
      ]}
      submitLabel="Save record"
      onSubmit={() => Promise.resolve({ accepted: true })}
    />
  );
  const type = (view: ReturnType<typeof render>, name: string, value: string) =>
    fireEvent.change(view.getByRole('textbox', { name }), {
      target: { value },
    });
  const typed = (view: ReturnType<typeof render>, name: string) =>
    (view.getByRole('textbox', { name }) as HTMLInputElement).value;

  const first = render(form);
  assert.equal(storage.getItem(key), null);
  type(first, 'Phone', '555 0100');
  assert.equal(storage.getItem(key), null);
  type(first, 'Message', 'We are moving in May.');
  assert.ok(!storage.getItem(key)?.includes('555 0100'));
  first.unmount();

  const second = render(form);
  assert.equal(typed(second, 'Message'), 'We are moving in May.');
  assert.equal(typed(second, 'Phone'), '');
  second.getByText('We brought back what you wrote', { exact: false });
  fireEvent.click(second.getByRole('button', { name: 'Start over' }));
  assert.equal(typed(second, 'Message'), '');
  assert.equal(storage.getItem(key), null);

  type(second, 'Message', 'Saved this time.');
  assert.ok(storage.getItem(key));
  fireEvent.click(second.getByRole('button', { name: 'Save record' }));
  await second.findByText('Changes saved.');
  // The draft goes in an effect that may run just after the message appears.
  await waitFor(() => assert.equal(storage.getItem(key), null));
  second.unmount();

  // Choosing to leave without saving gives the draft up.
  const third = render(form);
  type(third, 'Message', 'Not worth keeping.');
  act(discardUnsavedChanges);
  assert.equal(storage.getItem(key), null);
});

void test('a change that is hard to undo is asked about first, and only then sent', async () => {
  const calls: Record<string, unknown>[] = [];
  const view = render(
    <OperationForm
      fields={[{ name: 'title', label: 'Title', initialValue: 'Monday' }]}
      submitLabel="Cancel session"
      submitTone="danger"
      confirm={(values) =>
        values['title'] === 'Draft'
          ? undefined
          : { title: 'Cancel this session?', description: 'It is final.' }
      }
      onSubmit={(values) => {
        calls.push(values);
        return Promise.resolve({ accepted: true });
      }}
    />,
  );
  const press = () =>
    fireEvent.click(view.getByRole('button', { name: 'Cancel session' }));
  press();
  const dialog = await view.findByRole('dialog', {
    name: 'Cancel this session?',
  });
  assert.equal(calls.length, 0);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => assert.equal(view.queryByRole('dialog'), null));
  assert.equal(calls.length, 0);
  press();
  fireEvent.click(
    within(await view.findByRole('dialog')).getByRole('button', {
      name: 'Cancel session',
    }),
  );
  await view.findByText('Changes saved.');
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.['title'], 'Monday');
});
