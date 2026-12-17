import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import { CollectionState } from '../src/components/collection-state.js';

const dom = installTestDom();
const { cleanup, fireEvent, render } = await import('@testing-library/react');
afterEach(cleanup);
after(() => dom.window.close());

void test('only a confirmed complete read may present an empty state', () => {
  const base = {
    loading: false,
    error: undefined,
    refetch: () => Promise.resolve(),
  };
  const view = render(
    <CollectionState
      query={{ ...base, data: { complete: false } }}
      itemCount={0}
      loadingLabel="Loading records"
      emptyLabel="No records"
      incompleteLabel="Partial records"
    >
      <p>Authorized content</p>
    </CollectionState>,
  );
  assert.ok(view.getByText('Partial records'));
  assert.equal(view.queryByText('No records'), null);
  view.rerender(
    <CollectionState
      query={{ ...base, data: { complete: true } }}
      itemCount={0}
      loadingLabel="Loading records"
      emptyLabel="No records"
      incompleteLabel="Partial records"
    >
      <p>Authorized content</p>
    </CollectionState>,
  );
  assert.ok(view.getByText('No records'));
  assert.equal(view.queryByText('Authorized content'), null);
});

void test('loading and unknown failures do not expose stale content or claim emptiness', () => {
  let retries = 0;
  const base = {
    data: undefined,
    refetch: () => {
      retries += 1;
      return Promise.reject(new Error('Retry failed'));
    },
  };
  const view = render(
    <CollectionState
      query={{ ...base, loading: true, error: undefined }}
      itemCount={0}
      loadingLabel="Loading records"
      emptyLabel="No records"
      incompleteLabel="Partial records"
    >
      <p>Authorized content</p>
    </CollectionState>,
  );
  assert.ok(view.getByText('Loading records'));
  assert.equal(view.queryByText('Authorized content'), null);
  view.rerender(
    <CollectionState
      query={{ ...base, loading: false, error: 'unknown failure' }}
      itemCount={0}
      loadingLabel="Loading records"
      emptyLabel="No records"
      incompleteLabel="Partial records"
    >
      <p>Authorized content</p>
    </CollectionState>,
  );
  assert.ok(view.getByText('The collection could not be loaded.'));
  assert.equal(view.queryByText('No records'), null);
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  assert.equal(retries, 1);
});

void test('a permitted next step appears only on a confirmed empty result', () => {
  const base = {
    loading: false,
    error: undefined,
    refetch: () => Promise.resolve(),
  };
  const view = render(
    <CollectionState
      query={{ ...base, data: { complete: false } }}
      itemCount={0}
      loadingLabel="Loading records"
      emptyLabel="No staff members yet"
      emptyAction={<button type="button">Invite staff member</button>}
      incompleteLabel="Partial records"
    >
      <p>Authorized content</p>
    </CollectionState>,
  );
  assert.equal(view.queryByText('Invite staff member') === null, true);
  view.rerender(
    <CollectionState
      query={{ ...base, data: { complete: true } }}
      itemCount={0}
      loadingLabel="Loading records"
      emptyLabel="No staff members yet"
      emptyAction={<button type="button">Invite staff member</button>}
      incompleteLabel="Partial records"
    >
      <p>Authorized content</p>
    </CollectionState>,
  );
  assert.ok(view.getByRole('button', { name: 'Invite staff member' }));
});
