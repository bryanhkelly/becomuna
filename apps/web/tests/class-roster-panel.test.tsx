import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import { ClassRosterPanel } from '../src/components/class-roster-panel.js';

const dom = installTestDom();
const { cleanup, fireEvent, render } = await import('@testing-library/react');
afterEach(cleanup);
after(() => dom.window.close());

void test('authorized empty roster is distinct from a denied or failed roster', () => {
  let retries = 0;
  const base = {
    loading: false,
    refetch: () => {
      retries += 1;
      return Promise.resolve();
    },
    setData: () => undefined,
  };
  const view = render(
    <ClassRosterPanel
      classId="class-one"
      roster={{
        ...base,
        data: { items: [], nextCursor: null },
        error: undefined,
      }}
    />,
  );
  assert.ok(view.getByText('No authorized roster records'));
  view.rerender(
    <ClassRosterPanel
      classId="class-one"
      roster={{
        ...base,
        data: { items: [], nextCursor: 'more' },
        error: undefined,
      }}
    />,
  );
  assert.equal(view.queryByText('No authorized roster records'), null);
  assert.ok(view.getByText(/Additional authorized roster records/));
  view.rerender(
    <ClassRosterPanel
      classId="class-one"
      roster={{
        ...base,
        data: undefined,
        error: new Error('Roster access denied'),
      }}
    />,
  );
  assert.ok(view.getByText('Roster access denied', { exact: false }));
  assert.equal(view.queryByText('No authorized roster records'), null);
  fireEvent.click(view.getByRole('button', { name: /retry/i }));
  assert.equal(retries, 1);
});
