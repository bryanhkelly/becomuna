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

void test('a program page is described for search engines and link previews', async (t) => {
  const programId = '00000000-0000-4000-8000-0000000000aa';
  const program = {
    programId,
    title: 'Associate of Arts',
    organizationName: 'Harbor </script><b>College',
    offerings: [
      {
        organizationName: 'Harbor',
        siteNames: ['Main'],
        startsAt: '2027-01-18T14:00:00.000Z',
        endsAt: null,
      },
    ],
    settings: {
      page: { headline: null, summary: 'Study "from" home & church.' },
      calendar: { deliveryMode: 'online_live' },
      pricing: { priceModel: 'free' },
    },
  };
  let answer: () => Promise<Response> = () =>
    Promise.resolve(Response.json(program));
  const asked: string[] = [];
  t.mock.method(globalThis, 'fetch', (address: URL) => {
    asked.push(address.href);
    return answer();
  });
  const app = '<html><head><title>Becomuna</title></head><body></body></html>';
  const env = {
    API_ORIGIN: api,
    ASSETS: {
      fetch: (request: Request) =>
        Promise.resolve(
          request.url.endsWith('/robots.txt')
            ? new Response('User-agent: *\n')
            : new Response(app, {
                headers: { 'content-type': 'text/html', etag: 'x' },
              }),
        ),
    },
  };
  const origin = 'https://school.example.test';
  const open = async (path: string) =>
    worker.fetch(new Request(origin + path), env);
  const page = await open(`/public/programs/${programId}`);
  const html = await page.text();
  assert.deepEqual(asked, [`${api}/api/v1/public/programs/${programId}`]);
  assert.equal(page.headers.get('etag'), null);
  assert.match(html, /<title>Associate of Arts, Harbor &#60;/);
  assert.match(html, /name="description" content="Study &#34;from&#34; home/);
  assert.equal(html.split('</script>').length, 2, 'text cannot end the script');
  const data = JSON.parse(
    /<script type="application\/ld\+json">(.*)<\/script>/.exec(html)?.[1] ?? '',
  ) as Record<string, unknown>;
  assert.equal(data['@type'], 'Course');
  assert.deepEqual(data['hasCourseInstance'], [
    {
      '@type': 'CourseInstance',
      startDate: '2027-01-18T14:00:00.000Z',
      courseMode: 'Online',
      location: { '@type': 'Place', name: 'Main' },
      organizer: { '@type': 'Organization', name: 'Harbor' },
    },
  ]);
  // A program that cannot be read still opens the web app.
  for (const failure of [
    () => Promise.reject(new Error('down')),
    () => Promise.resolve(new Response('', { status: 404 })),
  ]) {
    answer = failure;
    assert.equal(
      await (await open(`/public/programs/${programId}`)).text(),
      app,
    );
  }
  assert.equal(await (await open('/public/programs/unknown')).text(), app);
  assert.equal(
    await (await open('/robots.txt')).text(),
    `User-agent: *\n\nSitemap: ${origin}/sitemap.xml\n`,
  );
  assert.equal(
    forwardedRequest(new Request(`${origin}/sitemap.xml?x=1`), api)?.url,
    `${api}/public/sitemap.xml`,
  );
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
  assert.ok(
    read('netlify.toml').includes(`to = "${origin}/public/sitemap.xml"`),
  );
});
