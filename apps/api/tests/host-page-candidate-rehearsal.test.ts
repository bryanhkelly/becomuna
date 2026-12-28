import assert from 'node:assert/strict';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import {
  createHostPageDelivery,
  type HostPageSource,
  type HostRenderInput,
} from '../src/modules/launch/host-page-delivery.js';

const candidateRoot = process.env['BECOMUNA_HOST_CANDIDATE_ROOT'];
// Intentionally offline and exact. Never choose a candidate from a request,
// installed tenant contract or mutable version label.
const manifestPath = 'releases/candidate/reference-1.24.0/manifest.json';
const manifestSha256 =
  'eccd22d10a08a552e9d093def8c8b889a039edd5af799ffe859349383ab7b094';

void test(
  'exact 1.24.0 host candidate renders authorized page, form, search, offering and schedule',
  {
    skip: !candidateRoot
      ? 'Set BECOMUNA_HOST_CANDIDATE_ROOT to the extracted reviewed candidate'
      : false,
  },
  async () => {
    if (!candidateRoot) throw Error('Missing candidate');
    const root = resolve(candidateRoot);
    const verifierPath = new URL(
      '../../../packages/website-renderer/verify-reference-bundle.mjs',
      import.meta.url,
    ).href;
    const { verifyReferenceBundle } = (await import(verifierPath)) as {
      verifyReferenceBundle: (
        root: string,
        path: string,
        digest: string,
      ) => {
        manifest: { version: string; inventory: { path: string }[] };
      };
    };
    const { manifest } = verifyReferenceBundle(
      root,
      manifestPath,
      manifestSha256,
    );
    assert.equal(manifest.version, 'reference-1.24.0');
    const inventory = new Set(manifest.inventory.map((entry) => entry.path));
    const moduleUrl = (path: string) => {
      assert.ok(inventory.has(path));
      return pathToFileURL(join(root, path)).href;
    };
    const { loadReferenceRegistry } = (await import(
      moduleUrl('reference/registry.mjs')
    )) as {
      loadReferenceRegistry: (root: string) => {
        getPack: (id: string) => Record<string, unknown>;
        getBrand: (id: string) => Record<string, unknown>;
        getWebsite: (id: string) => HostRenderInput['website'];
      };
    };
    const { createHostPageCache } = (await import(
      moduleUrl('reference/host-page-cache.mjs')
    )) as {
      createHostPageCache: (options: { registry: unknown }) => {
        render: (options: HostRenderInput) => {
          html: string;
          cacheStatus: string;
        };
      };
    };
    const { bindPublicOfferings } = (await import(
      moduleUrl('reference/becomuna-offerings.mjs')
    )) as {
      bindPublicOfferings: (
        response: unknown,
        options: { appOrigin: string; timeZone?: string },
      ) => {
        items: NonNullable<HostRenderInput['website']['items']>;
      };
    };
    const registry = loadReferenceRegistry(root);
    const cache = createHostPageCache({ registry });
    const website = structuredClone(registry.getWebsite('shcu-demo'));
    const collection = website.pages.find((page) => page.id === 'learn');
    assert.ok(collection);
    collection.offerings = 'open-registration';
    const definition = {
      pack: registry.getPack('community'),
      brand: registry.getBrand('community'),
      website,
    };
    const id = '00000000-0000-4000-8000-000000000001';
    const snapshot = {
      template_contract: {},
      brand_tokens: {},
      content: {},
      media: [],
    };
    const origin = 'https://public.example';
    const host = 'school--campus';
    const previewToken = 'test-preview-token-never-in-markup';
    const source: HostPageSource = {
      visibility: 'published',
      publicationId: id,
      snapshot,
      events: [
        {
          event_id: id,
          title: 'Real delivery schedule example',
          description: null,
          event_state: 'scheduled',
          purpose: 'community',
          site_name: null,
          starts_at: new Date('2027-06-01T10:00:00Z'),
          ends_at: new Date('2027-06-01T11:00:00Z'),
          timezone: 'UTC',
        },
      ],
      offerings: {
        appOrigin: origin,
        timeZone: 'UTC',
        response: {
          items: [
            {
              deploymentId: id,
              title: 'Rehearsal live offering',
              description: 'Current offering',
              creditEligible: false,
              startsAt: null,
              endsAt: null,
              registrationClosesAt: null,
              prices: [],
              action: { kind: 'register', path: '/discover/' + id },
            },
          ],
        },
      },
    };
    const statuses: string[] = [];
    const delivery = createHostPageDelivery({
      resolveMedia: () => Promise.resolve(snapshot.media),
      resolvePublic: () => Promise.resolve(source),
      resolvePreview: () =>
        Promise.resolve({
          visibility: 'preview',
          expiresAt: new Date(Date.now() + 60_000),
          snapshot,
          events: [],
        }),
      // This is the exact upstream acceptance website, not an installed or
      // tenant-authored snapshot. No production contract is being approved.
      bindSnapshot: () => definition,
      bindOfferings: (input) =>
        bindPublicOfferings(input.response, input).items,
      render: (input) => {
        const result = cache.render(input);
        statuses.push(result.cacheStatus);
        return result;
      },
      inquiry: {
        issue: () =>
          Promise.resolve({
            action: '/public/websites/' + host + '/inquiries',
            submissionToken: 'a'.repeat(48),
            consentText: 'Consent',
          }),
      },
    });
    const home = await delivery.publicPage(host, 'home', origin);
    assert.match(home.html, /rel="canonical"/);
    assert.doesNotMatch(home.html, /<script[\s>]/i);
    await delivery.publicPage(host, 'home', origin);
    assert.deepEqual(statuses, ['miss', 'hit']);
    const search = await delivery.publicPage(
      host,
      'search-mixed',
      origin,
      'community',
    );
    assert.match(search.html, /name="q"/);
    assert.equal(statuses.at(-1), 'bypass');
    const schedule = await delivery.publicPage(host, 'schedule-mixed', origin);
    assert.match(schedule.html, /Real delivery schedule example/);
    assert.equal(statuses.at(-1), 'bypass');
    const form = await delivery.publicPage(host, 'interest', origin);
    assert.match(form.html, /name="submissionToken"/);
    assert.match(form.html, /Consent/);
    assert.equal(statuses.at(-1), 'bypass');
    const preview = await delivery.previewPage(previewToken, 'interest');
    assert.doesNotMatch(preview.html, /rel="canonical"|name="submissionToken"/);
    assert.ok(!preview.html.includes(previewToken));
    assert.equal(statuses.at(-1), 'bypass');
    const offering = await delivery.publicPage(host, 'offering-' + id, origin);
    assert.match(offering.html, /Rehearsal live offering/);
    assert.ok(offering.html.includes(origin + '/discover/' + id));
  },
);
