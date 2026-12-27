import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { compactResourceId } from '@becomuna/sdk';

const id = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const short = compactResourceId(id);

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: `https://app.example/classes/${id}?view=roster`,
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  Element: dom.window.Element,
  HTMLElement: dom.window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { act, cleanup, fireEvent, render, screen } =
  await import('@testing-library/react');
const { Link, Route, Routes, useNavigate, useParams } =
  await import('react-router-dom');
const { AddressRouter } = await import('../src/components/address-router.js');
const { clearAddresses, nameAddress } = await import('../src/lib/address.js');

afterEach(() => {
  cleanup();
  clearAddresses();
});

const shown = () => dom.window.location.pathname + dom.window.location.search;

function ClassPage() {
  const { classId = '' } = useParams();
  const navigate = useNavigate();
  return (
    <>
      <p>{classId}</p>
      <Link to={`/classes/${other}`}>Other class</Link>
      <a href={`/classes/${other}`}>Plain anchor</a>
      <button onClick={() => void navigate(-1)}>Back</button>
    </>
  );
}

void test('pages receive UUIDs while the browser shows names and short ids', async () => {
  render(
    <AddressRouter>
      <Routes>
        <Route path="/classes/:classId" element={<ClassPage />} />
      </Routes>
    </AddressRouter>,
  );
  // An old UUID bookmark opens and takes the short form without a new entry.
  screen.getByText(id);
  assert.equal(shown(), `/classes/${short}?view=roster`);
  const entries = dom.window.history.length;
  act(() => nameAddress(id, 'Algebra 1'));
  assert.equal(shown(), `/classes/algebra-1-${short}?view=roster`);
  assert.equal(dom.window.history.length, entries);

  const next = `/classes/${compactResourceId(other)}`;
  assert.equal(
    screen.getByRole('link', { name: 'Other class' }).getAttribute('href'),
    next,
  );
  const anchor = screen.getByRole('link', { name: 'Plain anchor' });
  fireEvent.pointerOver(anchor);
  assert.equal(anchor.getAttribute('href'), next);

  fireEvent.click(screen.getByRole('link', { name: 'Other class' }));
  screen.getByText(other);
  assert.equal(shown(), next);
  const popped = new Promise((resolve) =>
    dom.window.addEventListener('popstate', resolve, { once: true }),
  );
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await popped;
  });
  screen.getByText(id);
  assert.equal(shown(), `/classes/algebra-1-${short}?view=roster`);
});
