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
  assert.ok(view.getByText('No one is on this roster yet'));
  assert.ok(view.getByText(/Follow up lists everyone who is enrolled/));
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
  assert.equal(view.queryByText('No one is on this roster yet'), null);
  assert.ok(view.getByText(/More roster records/));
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
  assert.equal(view.queryByText('No one is on this roster yet'), null);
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

void test('roster filters do not hide the bounded-read warning or claim there are no learners', () => {
  const view = render(
    <MemoryRouter>
      <ClassRosterPanel
        classId="class-1"
        roster={{
          loading: false,
          refetch: () => Promise.resolve(),
          error: undefined,
          data: {
            nextCursor: 'more',
            items: [
              {
                id: 'roster-1',
                personId: 'person-1',
                givenName: 'Ada',
                familyName: 'Lovelace',
                state: 'active',
                creditMode: 'credit',
              },
              {
                id: 'roster-2',
                personId: 'person-2',
                givenName: 'Grace',
                familyName: 'Hopper',
                state: 'completed',
                creditMode: 'noncredit',
              },
            ],
          },
        }}
      />
    </MemoryRouter>,
  );
  fireEvent.change(view.getByLabelText('Find a learner'), {
    target: { value: 'grace' },
  });
  assert.equal(view.queryByText('Ada Lovelace'), null);
  assert.ok(view.getByText('Grace Hopper'));
  fireEvent.change(view.getByLabelText('Enrollment status'), {
    target: { value: 'active' },
  });
  assert.ok(view.getByText('No matching learners in the loaded roster'));
  assert.ok(view.getByText(/More roster records/));
  fireEvent.click(view.getByRole('button', { name: 'Clear filters' }));
  assert.ok(view.getByText('Ada Lovelace'));
  assert.ok(view.getByText('Grace Hopper'));
});

void test('a learner who shares with the teacher shows until when', () => {
  const learner = (id: string, givenName: string) => ({
    id: `roster-${id}`,
    personId: id,
    givenName,
    familyName: 'Learner',
    state: 'active',
    creditMode: 'credit',
  });
  const screen = (failed: boolean) => (
    <MemoryRouter>
      <ClassRosterPanel
        classId="class-1"
        shared={{
          failed,
          until: new Map(failed ? [] : [['ada', '2027-02-01T12:00:00.000Z']]),
        }}
        roster={{
          loading: false,
          refetch: () => Promise.resolve(),
          error: undefined,
          data: {
            nextCursor: null,
            items: [learner('ada', 'Ada'), learner('ben', 'Ben')],
          },
        }}
      />
    </MemoryRouter>
  );
  const view = render(screen(false));
  const shown = view.getAllByText(/^Shared with you until /);
  assert.equal(shown.length, 1);
  assert.match(shown[0]?.closest('li')?.textContent ?? '', /Ada Learner/);
  view.rerender(screen(true));
  assert.equal(view.queryByText(/^Shared with you until /), null);
  assert.ok(view.getByText(/could not be loaded/));
});
