import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import { urlChoice, useUrlChoice, withUrlValue } from '../src/lib/url-state.js';

const dom = installTestDom();
const { cleanup, fireEvent, render } = await import('@testing-library/react');
const { MemoryRouter, useLocation } = await import('react-router-dom');
afterEach(cleanup);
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
