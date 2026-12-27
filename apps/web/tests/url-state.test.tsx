import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import {
  urlChoice,
  useUrlChoice,
  useUrlText,
  withUrlValue,
} from '../src/lib/url-state.js';

const dom = installTestDom();
const { act, cleanup, fireEvent, render } =
  await import('@testing-library/react');
const { MemoryRouter, useLocation } = await import('react-router-dom');
const { AddressRouter } = await import('../src/components/address-router.js');
afterEach(() => {
  cleanup();
  dom.window.history.replaceState(null, '', '/');
});
after(() => dom.window.close());

void test('unknown or missing values fall back to the default', () => {
  const choices = ['upcoming', 'all'] as const;
  assert.equal(urlChoice('all', choices, 'upcoming'), 'all');
  assert.equal(urlChoice('<script>', choices, 'upcoming'), 'upcoming');
  assert.equal(urlChoice(null, choices, 'upcoming'), 'upcoming');
});

void test('defaults are omitted and other parameters are preserved', () => {
  const current = new URLSearchParams('cursor=abc&range=all');
  assert.equal(
    withUrlValue(current, 'range', 'upcoming', 'upcoming').toString(),
    'cursor=abc',
  );
  assert.equal(
    withUrlValue(current, 'type', 'teaching', 'all').toString(),
    'cursor=abc&range=all&type=teaching',
  );
  assert.equal(current.toString(), 'cursor=abc&range=all');
});

function RangeChooser() {
  const [range, setRange] = useUrlChoice(
    'range',
    ['upcoming', 'all'],
    'upcoming',
  );
  const location = useLocation();
  return (
    <>
      <p>Range: {range}</p>
      <p>Address: {location.pathname + location.search}</p>
      <button type="button" onClick={() => setRange('all')}>
        Show all
      </button>
    </>
  );
}

void test('a selection is restored from the address and written back to it', () => {
  const restored = render(
    <MemoryRouter initialEntries={['/calendar?range=all']}>
      <RangeChooser />
    </MemoryRouter>,
  );
  assert.ok(restored.getByText('Range: all'));
  cleanup();
  const view = render(
    <MemoryRouter initialEntries={['/calendar']}>
      <RangeChooser />
    </MemoryRouter>,
  );
  assert.ok(view.getByText('Range: upcoming'));
  fireEvent.click(view.getByRole('button', { name: 'Show all' }));
  assert.ok(view.getByText('Range: all'));
  assert.ok(view.getByText('Address: /calendar?range=all'));
});

function Filters() {
  const [state, setState] = useUrlChoice('state', ['any', 'late'], 'any');
  const [history, setHistory] = useUrlChoice(
    'history',
    ['current', 'all'],
    'current',
  );
  const [search, setSearch] = useUrlText('q');
  return (
    <>
      <p>{`Filters: ${state} ${history} ${search}`}</p>
      <button type="button" onClick={() => setState('late')}>
        Late
      </button>
      <button type="button" onClick={() => setState('any')}>
        Any
      </button>
      <button type="button" onClick={() => setHistory('all')}>
        All
      </button>
      <button type="button" onClick={() => setSearch('ada')}>
        Search
      </button>
    </>
  );
}

// The router draws a new address after it has changed. Clicks inside one `act`
// all land before that drawing, as quick filter changes do on a slow page.
void test('filters changed before the page redraws are all kept', () => {
  dom.window.history.replaceState(null, '', '/attendance?cursor=abc');
  const view = render(
    <AddressRouter>
      <Filters />
    </AddressRouter>,
  );
  const press = (name: string) => view.getByRole('button', { name }).click();
  act(() => {
    press('Late');
    press('All');
    press('Search');
  });
  assert.equal(
    dom.window.location.search,
    '?cursor=abc&state=late&history=all&q=ada',
  );
  assert.ok(view.getByText('Filters: late all ada'));
  act(() => {
    press('Any');
    press('Late');
    press('Any');
  });
  assert.equal(dom.window.location.search, '?cursor=abc&history=all&q=ada');
  assert.ok(view.getByText('Filters: any all ada'));
});
