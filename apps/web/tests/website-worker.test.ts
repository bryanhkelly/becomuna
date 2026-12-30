import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import worker, { forwardedRequest } from '../worker/index.js';

const api = 'https://api.example.test';
const site = 'https://school.example.test/public/websites/harbor--main';

void test('only website pages and inquiries reach the API, without credentials', () => {
  const page = forwardedRequest(
    new Request(site + '/pages/find?q=boats&token=x', {
      headers: { authorization: 'Bearer secret', cookie: 'a=b' },
    }),
    api,
  );
  assert.equal(
    page?.url,
    api + '/public/websites/harbor--main/pages/find?q=boats',
  );
  assert.equal(page.headers.get('authorization'), null);
  assert.equal(page.headers.get('cookie'), null);
  const picture = `/media/00000000-0000-4000-8000-000000000001/${'a'.repeat(64)}`;
  const media = forwardedRequest(
    new Request(site + picture + '?q=x', { headers: { cookie: 'a=b' } }),
    api,
  );
  assert.equal(media?.url, api + '/public/websites/harbor--main' + picture);
  assert.equal(media.headers.get('cookie'), null);
  assert.equal(media.headers.get('accept'), 'image/*');
  for (const [path, method] of [
    [picture, 'POST'],
    ['/media/x/y', 'GET'],
    [picture + '/more', 'GET'],
    ['', 'GET'],
    ['/events/1', 'GET'],
    ['/pages/home/extra', 'GET'],
    ['/pages/home', 'DELETE'],
    ['/inquiries', 'GET'],
    ['/pages/..%2F..%2Fapi', 'GET'],
  ] as const)
    assert.equal(
      forwardedRequest(new Request(site + path, { method }), api),
      undefined,
      method + path,
    );
});

void test('an inquiry is forwarded once, and files are left to the web app', async (t) => {
  const sent: { url: string; body: string }[] = [];
  t.mock.method(globalThis, 'fetch', (request: Request, init?: RequestInit) => {
    sent.push({
      url: request.url,
      body: init?.body
        ? new TextDecoder().decode(init.body as ArrayBuffer)
        : '',
    });
    return Promise.resolve(new Response('ok'));
  });
  const env = {
    API_ORIGIN: api,
    ASSETS: { fetch: () => Promise.resolve(new Response('app')) },
  };
  const post = (body: string) =>
    worker.fetch(
      new Request(site + '/inquiries', {
        method: 'POST',
        body,
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      }),
      env,
    );
  assert.equal(await (await post('name=Ana')).text(), 'ok');
  assert.deepEqual(sent, [
    { url: api + '/public/websites/harbor--main/inquiries', body: 'name=Ana' },
  ]);
  assert.equal((await post('a'.repeat(8193))).status, 413);
  assert.equal(sent.length, 1);
  assert.equal(
    await (await worker.fetch(new Request(site), env)).text(),
    'app',
  );
});

void test('a page the API cannot answer says so', async (t) => {
  t.mock.method(globalThis, 'fetch', () => Promise.reject(new Error('down')));
  const answer = await worker.fetch(new Request(site + '/pages/home'), {
    API_ORIGIN: api,
    ASSETS: { fetch: () => Promise.reject(new Error('unused')) },
  });
  assert.equal(answer.status, 502);
  assert.match(await answer.text(), /unavailable right now/);
});

void test('Netlify forwards the same paths to the same API', () => {
  const read = (name: string) =>
    readFileSync(new URL('../' + name, import.meta.url), 'utf8');
  const origin = /"API_ORIGIN": "([^"]+)"/.exec(read('wrangler.jsonc'))?.[1];
  assert.ok(origin);
  for (const path of ['pages/:page', 'media/:asset/:digest', 'inquiries'])
    assert.ok(
      read('netlify.toml').includes(
        `to = "${origin}/public/websites/:hostname/${path}"`,
      ),
      path,
    );
});
