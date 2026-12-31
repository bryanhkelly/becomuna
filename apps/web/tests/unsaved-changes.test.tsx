import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import { OperationForm } from '../src/components/operation-form.js';
import { UnsavedChangesGuard } from '../src/components/unsaved-changes-guard.js';
import {
  operationDraftChanged,
  operationDraftEdited,
} from '../src/lib/operation-draft.js';
import {
  discardUnsavedChanges,
  hasUnsavedChanges,
  interceptableNavigation,
} from '../src/lib/unsaved-changes.js';

const dom = installTestDom();
// jsdom does not implement modal dialogs; Brentwood opens them natively.
const dialogPrototype = dom.window.HTMLDialogElement.prototype;
dialogPrototype.showModal = function showModal(this: HTMLDialogElement) {
  this.setAttribute('open', '');
};
dialogPrototype.close = function close(this: HTMLDialogElement) {
  this.removeAttribute('open');
};
const { cleanup, fireEvent, render, waitFor } =
  await import('@testing-library/react');
const { MemoryRouter, Link, Route, Routes } = await import('react-router-dom');
afterEach(() => {
  cleanup();
  discardUnsavedChanges();
});
after(() => dom.window.close());

const plainClick = {
  button: 0,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  defaultPrevented: false,
};
const here = {
  origin: 'https://app.example',
  pathname: '/calendar',
  search: '',
};
/** The Brentwood dialog stays mounted; `open` reflects whether it is shown. */
function promptOpen(): boolean {
  return Array.from(document.querySelectorAll('dialog')).some(
    (dialog) =>
      dialog.hasAttribute('open') &&
      dialog.textContent?.includes('Discard unsaved changes?') === true,
  );
}
function anchor(href: string, target = '', download = false) {
  return { href, target, hasAttribute: () => download };
}

void test('only plain same-origin page changes are intercepted', () => {
  assert.equal(
    interceptableNavigation(
      plainClick,
      anchor('https://app.example/classes?view=roster#top'),
      here,
    ),
    '/classes?view=roster#top',
  );
  assert.equal(
    interceptableNavigation(
      plainClick,
      anchor('https://app.example/calendar#plan-event'),
      here,
    ),
    null,
  );
  assert.equal(
    interceptableNavigation(
      plainClick,
      anchor('https://elsewhere.example/'),
      here,
    ),
    null,
  );
  assert.equal(
    interceptableNavigation(
      { ...plainClick, metaKey: true },
      anchor('https://app.example/classes'),
      here,
    ),
    null,
  );
  assert.equal(
    interceptableNavigation(
      plainClick,
      anchor('https://app.example/classes', '_blank'),
      here,
    ),
    null,
  );
  assert.equal(
    interceptableNavigation(
      plainClick,
      anchor('https://app.example/file.ics', '', true),
      here,
    ),
    null,
  );
});

void test('a draft is dirty only while it differs from its initial values', () => {
  const fields = [
    { name: 'title', label: 'Title', initialValue: 'Draft' },
    { name: 'confirm', label: 'Confirm', type: 'checkbox' as const },
  ];
  assert.equal(
    operationDraftChanged(fields, { title: 'Draft', confirm: false }),
    false,
  );
  assert.equal(
    operationDraftChanged(fields, { title: 'Revised', confirm: false }),
    true,
  );
  assert.equal(
    operationDraftChanged(fields, { title: 'Draft', confirm: true }),
    true,
  );
});

void test('edited forms warn, accepted forms stop warning, and no draft is stored', async () => {
  const before = { ...dom.window.localStorage };
  const view = render(
    <OperationForm
      fields={[{ name: 'note', label: 'Note' }]}
      submitLabel="Save note"
      onSubmit={() => Promise.resolve({ accepted: true })}
    />,
  );
  assert.equal(view.queryByText('You have unsaved changes.') === null, true);
  assert.equal(hasUnsavedChanges(), false);
  fireEvent.change(view.getByRole('textbox', { name: 'Note' }), {
    target: { value: 'Private detail' },
  });
  await view.findByText('You have unsaved changes.');
  assert.equal(hasUnsavedChanges(), true);
  assert.deepEqual({ ...dom.window.localStorage }, before);
  assert.equal(dom.window.sessionStorage.length, 0);
  fireEvent.click(view.getByRole('button', { name: 'Save note' }));
  await view.findByText('Changes saved.');
  await waitFor(() => assert.equal(hasUnsavedChanges(), false));
  assert.equal(view.queryByText('You have unsaved changes.') === null, true);
});

void test('leaving a dirty form asks first; staying keeps the draft, discarding navigates', async () => {
  const view = render(
    <MemoryRouter initialEntries={['/form']}>
      <UnsavedChangesGuard />
      <Routes>
        <Route
          path="/form"
          element={
            <>
              <Link to="/elsewhere">Elsewhere</Link>
              <OperationForm
                fields={[{ name: 'note', label: 'Note' }]}
                submitLabel="Save note"
                onSubmit={() => Promise.resolve({})}
              />
            </>
          }
        />
        <Route path="/elsewhere" element={<p>Arrived elsewhere</p>} />
      </Routes>
    </MemoryRouter>,
  );
  // Without edits, navigation is not interrupted.
  assert.equal(hasUnsavedChanges(), false);
  fireEvent.change(view.getByRole('textbox', { name: 'Note' }), {
    target: { value: 'Unsent' },
  });
  await waitFor(() => assert.equal(hasUnsavedChanges(), true));
  // MemoryRouter does not change window.location, so the guard compares
  // against the jsdom page URL; the link target differs from it.
  fireEvent.click(view.getByRole('link', { name: 'Elsewhere' }));
  await waitFor(() => assert.equal(promptOpen(), true));
  fireEvent.click(view.getByRole('button', { name: 'Stay on this page' }));
  await waitFor(() => assert.equal(promptOpen(), false));
  assert.equal(
    (view.getByRole('textbox', { name: 'Note' }) as HTMLInputElement).value,
    'Unsent',
  );
  fireEvent.click(view.getByRole('link', { name: 'Elsewhere' }));
  await waitFor(() => assert.equal(promptOpen(), true));
  fireEvent.click(view.getByRole('button', { name: 'Discard changes' }));
  await view.findByText('Arrived elsewhere');
  assert.equal(hasUnsavedChanges(), false);
});

void test('a starting value that moves on under an untouched form is not an edit', () => {
  const opened = { startsAt: '2026-12-31T09:00' };
  const aMinuteLater = [
    { name: 'startsAt', label: 'Starts', initialValue: '2026-12-31T09:01' },
  ];
  assert.equal(operationDraftEdited(aMinuteLater, opened, opened), false);
  const typed = { startsAt: '2026-12-31T10:00' };
  assert.equal(operationDraftEdited(aMinuteLater, typed, opened), true);
  // Once saved, going back to the first value is an edit again.
  const saved = [
    { name: 'startsAt', label: 'Starts', initialValue: typed.startsAt },
  ];
  assert.equal(operationDraftEdited(saved, typed, typed), false);
  assert.equal(operationDraftEdited(saved, opened, typed), true);
});
