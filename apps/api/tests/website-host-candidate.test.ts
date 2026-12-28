import assert from 'node:assert/strict';
import { test } from 'node:test';
import type {
  Database,
  TransactionOptions,
} from '../src/foundation/database.js';
import type { HostRenderInput } from '../src/modules/launch/host-page-delivery.js';
import { createWebsiteHostCandidate } from '../src/website-host-candidate.js';

const hostname = 'school--campus';
const id = (suffix: number) =>
  '00000000-0000-4000-8000-' + String(suffix).padStart(12, '0');
const publication = id(1);
const form = id(2);
const version = id(3);
const asset = id(4);
const sha256 = 'a'.repeat(64);
const origin = 'https://public.example';

void test('host composition uses the canonical scoped database queries and SIS receipt command', async () => {
  const calls: {
    options: TransactionOptions;
    text: string;
    values: readonly unknown[];
  }[] = [];
  let publicationId = publication;
  const database: Database = {
    run(options, work) {
      return work({
        query(text, values = []) {
          calls.push({ options, text, values });
          let rows: unknown[];
          if (text.includes('ws06_resolve_public_website_with_media')) {
            rows = [
              {
                website_id: id(5),
                publication_id: publicationId,
                revision_id: id(6),
                revision: 1,
                template_contract: {},
                brand_tokens: {},
                content: {},
                published_at: new Date(),
                media: [
                  {
                    source: 'website',
                    purpose: 'hero',
                    organizationId: id(7),
                    assetId: asset,
                    contentType: 'image/png',
                    sha256,
                    size: 68,
                  },
                ],
              },
            ];
          } else if (text.includes('public_website_time_zone')) {
            rows = [{ time_zone: 'UTC' }];
          } else if (
            text.includes('public_website_offerings') ||
            text.includes('public_website_events')
          ) {
            rows = [];
          } else if (text.includes('list_public_website_inquiry_forms')) {
            rows = [
              {
                form_id: form,
                version_id: version,
                kind: 'inquiry',
                consent_text: 'Consent',
              },
            ];
          } else if (text.includes('submit_public_website_inquiry')) {
            rows = [
              { id: values[0], submitted_at: new Date('2027-01-01T00:00:00Z') },
            ];
          } else {
            throw Error('Unexpected query: ' + text);
          }
          return Promise.resolve({ rows } as never);
        },
      });
    },
    readiness: () => Promise.resolve({ ok: true }),
    close: () => Promise.resolve(),
  };
  const rendered: HostRenderInput[] = [];
  const candidate = createWebsiteHostCandidate(database, {
    publicAppOrigin: origin,
    inquirySecret: Buffer.alloc(32, 1),
    signMedia: () => {
      throw Error('An unauthorized media lookup must not sign');
    },
    renderer: {
      bindSnapshot: () => ({
        pack: {},
        brand: {},
        website: {
          id: 'site',
          pages: [{ id: 'form', intent: 'form', title: 'Inquiry' }],
        },
      }),
      bindOfferings: () => [],
      render: (input) => {
        rendered.push(input);
        return { html: '<!DOCTYPE html>' };
      },
      placements: () =>
        Promise.resolve([
          {
            assetId: asset,
            sha256,
            page: 'form',
            role: 'hero',
            width: 1,
            height: 1,
            alt: 'Authorized asset',
          },
          {
            assetId: id(999),
            sha256,
            page: 'form',
            role: 'card',
            width: 1,
            height: 1,
            alt: 'Unauthorized asset',
          },
        ]),
    },
  });
  await candidate.publicPage(hostname, 'form', origin);
  assert.ok(
    calls
      .slice(0, 4)
      .every(
        (call) =>
          call.options.readOnly && call.options.isolation === 'serializable',
      ),
  );
  assert.ok(calls.slice(0, 4).every((call) => call.values[0] === hostname));
  const token = rendered[0]?.hostBindings?.inquiries?.[0]?.submissionToken;
  assert.ok(token);
  assert.equal(rendered[0]?.hostBindings?.media?.length, 1);
  assert.equal(
    rendered[0]?.hostBindings?.media?.[0]?.src,
    '/public/websites/' + hostname + '/media/' + asset + '/' + sha256,
  );
  const body = new URLSearchParams({
    submissionToken: token,
    name: 'Visitor',
    email: 'visitor@example.org',
    message: 'Interested',
  }).toString();
  const receipt = await candidate.submitInquiry(hostname, body);
  assert.deepEqual(await candidate.submitInquiry(hostname, body), receipt);
  const writes = calls.filter((call) => !call.options.readOnly);
  assert.equal(writes.length, 2);
  assert.match(writes[0]?.text ?? '', /submit_public_website_inquiry/);
  assert.deepEqual(writes[0]?.values, writes[1]?.values);
  assert.deepEqual(writes[0]?.values.slice(1), [
    hostname,
    form,
    version,
    'Visitor',
    'visitor@example.org',
    'Interested',
  ]);
  const readsBeforeMedia = calls.length;
  await assert.rejects(
    candidate.publicMedia(hostname, id(999), sha256),
    /unavailable/,
  );
  assert.equal(calls.length - readsBeforeMedia, 1);
  assert.match(
    calls.at(-1)?.text ?? '',
    /ws06_resolve_public_website_with_media/,
  );
  publicationId = id(8);
  await assert.rejects(candidate.submitInquiry(hostname, body));
  assert.equal(calls.filter((call) => !call.options.readOnly).length, 2);
});
