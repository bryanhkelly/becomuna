import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';

const dom = installTestDom();
for (const name of ['sessionStorage', 'localStorage'] as const)
  Object.defineProperty(globalThis, name, {
    value: dom.window[name],
    configurable: true,
  });
// Vite supplies the API address at build time; tests run without Vite.
registerHooks({
  load: (url, context, next) =>
    /\/src\/lib\/config\.ts(?:\?|$)/.test(url)
      ? {
          format: 'module',
          shortCircuit: true,
          source:
            "export const webConfiguration = { apiBaseUrl: 'https://api.example' };",
        }
      : next(url, context),
});
const { cleanup, render } = await import('@testing-library/react');
const { MemoryRouter, Route, Routes } = await import('react-router-dom');
const { awardDate, credentialUrl, linkedInUrl } =
  await import('../src/lib/credential-sharing.js');
const { PublicCredentialPage } =
  await import('../src/pages/public-credential-page.js');
// The public client keeps the fetch it first sees, so only its answer changes.
let answer = { status: 200, body: undefined as unknown };
const realFetch = globalThis.fetch;
globalThis.fetch = () =>
  Promise.resolve(Response.json(answer.body, { status: answer.status }));

afterEach(cleanup);
after(() => {
  globalThis.fetch = realFetch;
  dom.window.close();
});

const award = {
  title: 'Listening & prayer',
  kind: 'completion_certificate',
  source: 'class_completion',
  issuerName: 'Riverside School',
  recipientName: null,
  issuedAt: '2026-12-31T23:30:00.000Z',
  expiresAt: '2028-01-01T00:00:00.000Z',
  timeZone: 'UTC',
  status: 'current',
  summary: null,
  criteria: null,
  skills: ['Listening'],
  signatoryName: null,
  signatoryTitle: null,
};

let codes = 0;
/** Opens the page on a code of its own, so no answer is reused. */
function open(status: number, body: unknown) {
  codes += 1;
  answer = { status, body };
  return render(
    <MemoryRouter initialEntries={[`/verify/code-${codes}`]}>
      <Routes>
        <Route path="/verify/:code" element={<PublicCredentialPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

void test('an award links to its public page and fills in the LinkedIn form', () => {
  const url = credentialUrl('3f1c 9a', 'https://learn.example.org');
  assert.equal(url, 'https://learn.example.org/verify/3f1c%209a');
  const link = new URL(linkedInUrl(award, url, '3f1c 9a'));
  assert.equal(
    link.origin + link.pathname,
    'https://www.linkedin.com/profile/add',
  );
  assert.deepEqual(Object.fromEntries(link.searchParams), {
    startTask: 'CERTIFICATION_NAME',
    name: 'Listening & prayer',
    organizationName: 'Riverside School',
    certUrl: url,
    certId: '3f1c 9a',
    issueYear: '2026',
    issueMonth: '12',
    expirationYear: '2028',
    expirationMonth: '1',
  });
});

void test('an award date is the day at its school, as on the certificate', () => {
  const late = '2027-03-16T03:30:00.000Z';
  assert.match(awardDate(late, 'America/Los_Angeles'), /15/);
  // Without a known school zone, the day the older certificates print.
  assert.match(awardDate(late, null), /16/);
  assert.equal(awardDate(null, null), 'Not recorded');
  const link = new URL(
    linkedInUrl(
      {
        ...award,
        issuedAt: '2027-02-01T04:00:00.000Z',
        timeZone: 'America/Los_Angeles',
      },
      'https://learn.example.org/verify/a',
      'a',
    ),
  );
  assert.equal(link.searchParams.get('issueMonth'), '1');
});

void test('the public page says how an award stands, and names nobody unasked', async () => {
  for (const [status, standing] of [
    ['current', /^Valid\./],
    ['expired', /^Expired\./],
    ['superseded', /^Replaced\./],
    ['revoked', /^Not valid\./],
    ['source_invalid', /^Not valid\./],
  ] as const) {
    const view = open(200, { ...award, status });
    await view.findByText(standing);
    assert.ok(view.getByText(/^This page does not name the person\./));
    assert.equal(view.queryByText('Awarded to'), null);
    cleanup();
  }
  const named = open(200, { ...award, recipientName: 'Lena Quill' });
  await named.findByText('Lena Quill');
  assert.equal(named.queryByText(/does not name the person/), null);
});

void test('a code that matches nothing is told apart from a failed check', async () => {
  const body = { code: 'not_found', message: 'No.', correlationId: 'x' };
  await open(404, body).findByText('No certificate or badge has this code');
  cleanup();
  await open(500, body).findByText('This award could not be checked.');
});
