import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { MemoryRouter } from 'react-router-dom';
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

void test('a roster learner links to that person and class', () => {
  const view = render(
    <MemoryRouter>
      <ClassRosterPanel
        classId="class-1"
        roster={{
          loading: false,
          refetch: () => Promise.resolve(),
          setData: () => undefined,
          error: undefined,
          data: {
            nextCursor: null,
            items: [
              {
                id: 'roster-1',
                personId: 'person-1',
                givenName: 'Ada',
                familyName: 'Lovelace',
                state: 'active',
                creditMode: 'credit',
              },
            ],
          },
        }}
      />
    </MemoryRouter>,
  );
  assert.equal(
    view.getByRole('link', { name: 'Class curriculum' }).getAttribute('href'),
    '/teaching/classes/class-1?view=curriculum',
  );
  assert.equal(
    view.getByRole('link', { name: 'Attendance' }).getAttribute('href'),
    '/attendance?learnerId=person-1',
  );
  assert.equal(
    view.getByRole('link', { name: 'Support and safety' }).getAttribute('href'),
    '/teaching/classes/class-1/support/person-1',
  );
  assert.equal(
    view.getByRole('link', { name: 'Issued records' }).getAttribute('href'),
    '/registrar?learnerId=person-1',
  );
});
