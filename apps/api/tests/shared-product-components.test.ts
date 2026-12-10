import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  discoverWorkspace,
  type BecomunaClientOptions,
  exportCalendar,
  exportClassCalendar,
  prepareSurveySubmission,
  projectQuestionnaire,
} from '../../../packages/sdk/src/index.js';
import { projectConsentStatus } from '../src/foundation/consent-privacy.js';
import {
  createCensusGeocoder,
  normalizeSiteAddress,
} from '../src/foundation/geography.js';
import {
  createImageProcessor,
  thumbnailStoredImage,
} from '../src/modules/files/media-processing.js';
import { createR2Storage } from '../src/modules/files/storage.js';

const id = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';

void test('discovery keeps authorization, bounds and source status', async () => {
  const options: BecomunaClientOptions = {
    baseUrl: 'https://example.org',
    accessToken: () => 'synthetic',
    fetch: (input) => {
      const request = input instanceof Request ? input : new Request(input);
      const url = new URL(request.url);
      assert.equal(request.headers.get('authorization'), 'Bearer synthetic');
      assert.equal(request.headers.get('x-becomuna-organization'), id);
      if (url.pathname.endsWith('/people')) {
        assert.equal(url.searchParams.get('name'), 'North');
        return Promise.resolve(Response.json({}, { status: 403 }));
      }
      assert.ok(url.pathname.endsWith('/sites'));
      return Promise.resolve(
        Response.json({
          items: [
            { id, name: 'North Hall' },
            { id: other, name: 'South Hall' },
          ],
          nextCursor: 'opaque-next',
        }),
      );
    },
  };
  const result = await discoverWorkspace(options, {
    organizationId: id,
    query: 'North',
    kinds: ['site', 'person'],
    maxPagesPerKind: 1,
  });
  assert.deepEqual(result, {
    items: [{ id, title: 'North Hall', kind: 'site' }],
    sources: [
      { kind: 'site', state: 'truncated' },
      { kind: 'person', state: 'restricted' },
    ],
  });
  await assert.rejects(
    discoverWorkspace(options, {
      organizationId: id,
      query: '%_',
      kinds: ['person'],
    }),
  );
});

void test('discovery ranks authorized hits and rejects normalized wildcards', async () => {
  const options: BecomunaClientOptions = {
    baseUrl: 'https://example.org',
    accessToken: () => 'synthetic',
    fetch: () =>
      Promise.resolve(
        Response.json({
          items: [
            { id: 'one', name: 'Far North' },
            { id: 'two', name: 'North Hall' },
            { id: 'three', name: 'North' },
          ],
          nextCursor: null,
        }),
      ),
  };
  const input = {
    organizationId: id,
    query: 'North',
    kinds: ['site' as const],
  };
  const result = await discoverWorkspace(options, input);
  assert.deepEqual(
    result.items.map((hit) => hit.id),
    ['three', 'two', 'one'],
  );
  await assert.rejects(discoverWorkspace(options, { ...input, query: '％＿' }));
});

const questionnaire = {
  versionId: id,
  questions: [
    {
      id: 'format',
      key: 'format',
      position: 1,
      prompt: 'Choose a format',
      kind: 'multiple_choice' as const,
      required: true,
      configuration: { options: ['onsite', 'online'] },
    },
    {
      id: 'reason',
      key: 'reason',
      position: 2,
      prompt: 'Why onsite?',
      kind: 'text' as const,
      required: true,
      configuration: {},
    },
    {
      id: 'available',
      key: 'available',
      position: 3,
      prompt: 'Available?',
      kind: 'boolean' as const,
      required: true,
      configuration: {},
    },
  ],
  branches: [
    {
      id: other,
      sourceId: 'format',
      targetId: 'reason',
      predicate: { op: 'equals' as const, value: 'onsite' },
    },
  ],
};

void test('questionnaire discards hidden answers and preserves false', () => {
  const result = projectQuestionnaire(questionnaire, {
    format: ['online'],
    reason: 'stale draft',
    available: false,
  });
  assert.equal(result.complete, true);
  assert.equal(result.fields[1]?.visible, false);
  assert.deepEqual(result.answers, [
    { questionId: 'format', value: ['online'] },
    { questionId: 'available', value: false },
  ]);
  const required = projectQuestionnaire(questionnaire, {
    format: ['onsite'],
    available: true,
  });
  assert.equal(required.complete, false);
  assert.equal(required.fields[1]?.issue, 'required');
  const invalid = projectQuestionnaire(questionnaire, {
    format: ['online', 'online'],
    available: true,
  });
  assert.equal(invalid.fields[0]?.issue, 'invalid');
});

void test('consent projection distinguishes expiry, scope and ambiguity', () => {
  const identity = {
    subjectId: id,
    consentScopeId: other,
    policyRevision: '1',
  };
  const head = {
    ...identity,
    id,
    isCurrent: true,
    decision: 'granted' as const,
    recordedAt: new Date('2026-01-01T00:00:00Z'),
    expiresAt: new Date('2026-06-01T00:00:00Z'),
  };
  const asOf = new Date('2026-06-01T00:00:00Z');
  assert.deepEqual(projectConsentStatus(identity, [head], asOf), {
    status: 'expired',
    decisionId: id,
  });
  assert.equal(
    projectConsentStatus(
      identity,
      [{ ...head, expiresAt: head.recordedAt }],
      asOf,
    ).status,
    'unconfirmed',
  );
  assert.equal(
    projectConsentStatus(identity, [head, head], asOf).status,
    'unconfirmed',
  );
  assert.equal(
    projectConsentStatus(identity, [{ ...head, consentScopeId: id }], asOf)
      .status,
    'missing',
  );
  assert.equal(
    projectConsentStatus(identity, [{ ...head, decision: 'revoked' }], asOf)
      .status,
    'revoked',
  );
});

void test('calendar export preserves UTC and escapes injected properties', () => {
  const occurrence = {
    id,
    title: 'É'.repeat(65) + ', session\nATTENDEE:private@example.org',
    startsAt: new Date('2026-03-08T09:30:00Z'),
    endsAt: new Date('2026-03-08T10:30:00Z'),
    state: 'cancelled' as const,
  };
  const input = {
    occurrences: [occurrence],
    generatedAt: new Date('2026-03-01T00:00:00Z'),
  };
  const ics = exportCalendar(input);
  assert.ok(ics.includes('DTSTART:20260308T093000Z'));
  assert.ok(ics.includes('STATUS:CANCELLED'));
  assert.ok(!ics.split('\r\n').some((line) => line.startsWith('ATTENDEE:')));
  assert.ok(ics.split('\r\n').every((line) => Buffer.byteLength(line) <= 75));
  assert.ok(ics.replaceAll('\r\n ', '').includes('\\nATTENDEE:'));
  assert.throws(() =>
    exportCalendar({ ...input, occurrences: [occurrence, occurrence] }),
  );
  assert.throws(() =>
    exportCalendar({
      ...input,
      occurrences: [
        {
          ...occurrence,
          endsAt: new Date(occurrence.startsAt.getTime() + 100),
        },
      ],
    }),
  );
});

const address = {
  street: ' 4600 Silver Hill Rd ',
  city: 'Washington',
  region: 'dc',
  postalCode: '20233',
  countryCode: 'us',
};

void test('geocoder records source provenance and approximate coordinates', async () => {
  const adapter = createCensusGeocoder(
    (input, init) => {
      assert.ok(input instanceof URL);
      assert.equal(input.hostname, 'geocoding.geo.census.gov');
      assert.equal(input.searchParams.get('street'), '4600 Silver Hill Rd');
      assert.equal(input.searchParams.get('state'), 'DC');
      assert.equal(init?.redirect, 'error');
      return Promise.resolve(
        Response.json({
          result: {
            input: {
              benchmark: { id: '4', benchmarkName: 'Public_AR_Current' },
              vintage: { id: '4', vintageName: 'Current_Current' },
            },
            addressMatches: [
              {
                matchedAddress: 'Synthetic address match',
                coordinates: { x: -76.9, y: 38.8 },
                geographies: {
                  Counties: [{ GEOID: '24033', NAME: 'Example County' }],
                },
              },
            ],
          },
        }),
      );
    },
    () => new Date('2026-06-01T00:00:00Z'),
  );
  assert.equal(normalizeSiteAddress(address).countryCode, 'US');
  const result = await adapter.geocodePublicSite(address);
  assert.deepEqual(result, [
    {
      source: 'us_census',
      benchmark: '4:Public_AR_Current',
      vintage: '4:Current_Current',
      retrievedAt: '2026-06-01T00:00:00.000Z',
      matchedAddress: 'Synthetic address match',
      latitude: 38.8,
      longitude: -76.9,
      precision: 'address_range',
      areas: [{ layer: 'Counties', code: '24033', name: 'Example County' }],
    },
  ]);
  await assert.rejects(
    adapter.geocodePublicSite({ ...address, countryCode: 'CA' }),
  );
});

void test('geocoder fails closed on an unconfirmed response', async () => {
  const adapter = createCensusGeocoder(() =>
    Promise.resolve(Response.json({ result: {} })),
  );
  await assert.rejects(adapter.geocodePublicSite(address), {
    message: 'Geocoding unavailable',
  });
});

void test('FFmpeg produces a bounded digest-pinned image derivative', async () => {
  const bytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAFAAAAAoCAIAAADmAupWAAAATklEQVR4nO3PAQ3AIADAMEADEhGLrLv4k71VsM197viT9XXA2wzXGa4zXGe4znCd4TrDdYbrDNcZrjNcZ7jOcJ3hOsN1husM1xmuM1z3ABnPAZAa6/C7AAAAAElFTkSuQmCC',
    'base64',
  );
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const media = {
    bytes,
    sha256,
    contentType: 'image/png' as const,
    clearance: {
      provider: 'controlled-scanner',
      reference: 'synthetic-clearance',
      sha256,
      verdict: 'clean' as const,
    },
  };
  const processor = createImageProcessor();
  await assert.rejects(
    processor.thumbnail({ ...media, bytes: Buffer.from('changed') }, 32),
  );
  await assert.rejects(
    processor.thumbnail(
      { ...media, clearance: { ...media.clearance, verdict: 'infected' } },
      32,
    ),
  );
  const result = await processor.thumbnail(media, 32);
  assert.equal(result.sourceSha256, sha256);
  assert.equal(result.width, 32);
  assert.equal(result.height, 16);

  const storage = createR2Storage({
    accountId: 'a'.repeat(32),
    bucket: 'controlled-private',
    accessKeyId: 'synthetic-key',
    secretAccessKey: 'synthetic-secret',
    namespace: 'test',
  });
  const source = {
    organizationId: other,
    assetId: id,
    contentType: media.contentType,
    size: bytes.byteLength,
    sha256,
  };
  let reads = 0;
  let served = Buffer.from(bytes);
  const request: typeof fetch = (input, init) => {
    assert.ok(typeof input === 'string');
    assert.equal(
      new URL(input).hostname,
      'a'.repeat(32) + '.r2.cloudflarestorage.com',
    );
    assert.equal(init?.redirect, 'error');
    reads += 1;
    return Promise.resolve(
      new Response(new Uint8Array(served), {
        headers: {
          'content-type': source.contentType,
          'content-length': String(served.byteLength),
        },
      }),
    );
  };
  const scanner = {
    scan: () => Promise.resolve(media.clearance),
  };
  const stored = await thumbnailStoredImage(
    storage,
    scanner,
    processor,
    source,
    32,
    request,
  );
  assert.equal(stored.sourceSha256, source.sha256);
  assert.equal(stored.sha256, result.sha256);
  await assert.rejects(
    thumbnailStoredImage(
      storage,
      {
        scan: () =>
          Promise.resolve({ ...media.clearance, verdict: 'infected' as const }),
      },
      processor,
      source,
      32,
      request,
    ),
  );
  assert.equal(reads, 1);
  served = Buffer.alloc(bytes.byteLength);
  await assert.rejects(
    thumbnailStoredImage(storage, scanner, processor, source, 32, request),
  );
  assert.equal(reads, 2);
  assert.equal(
    result.sha256,
    createHash('sha256').update(result.bytes).digest('hex'),
  );
});

void test('Class calendar uses authorized schedule and fails on a denied page', async () => {
  const row = {
    id,
    state: 'scheduled',
    title: 'Class session',
    startsAt: '2026-03-08T09:30:00Z',
    endsAt: '2026-03-08T10:30:00Z',
    actualStart: null,
    actualEnd: null,
    deliveryMode: 'online_live',
  };
  let denyNextPage = false;
  const options = {
    baseUrl: 'https://example.org',
    accessToken: () => 'synthetic',
    fetch: (input: Parameters<typeof fetch>[0]) => {
      const request = input instanceof Request ? input : new Request(input);
      const url = new URL(request.url);
      assert.equal(url.pathname, '/api/v1/classes/' + id + '/schedule');
      assert.equal(request.headers.get('authorization'), 'Bearer synthetic');
      assert.equal(request.headers.get('x-becomuna-organization'), other);
      if (url.searchParams.has('cursor')) {
        return Promise.resolve(
          denyNextPage
            ? Response.json({}, { status: 403 })
            : Response.json({ items: [], nextCursor: null }),
        );
      }
      return Promise.resolve(
        Response.json({ items: [row], nextCursor: 'next' }),
      );
    },
  };
  const query = { classId: id, organizationId: other };
  const result = await exportClassCalendar(options, query);
  assert.equal(result.contentType, 'text/calendar');
  assert.equal(result.occurrenceCount, 1);
  assert.ok(result.content.includes('SUMMARY:Class session'));
  assert.ok(result.content.includes('UID:' + id + '@becomuna'));
  denyNextPage = true;
  await assert.rejects(exportClassCalendar(options, query), {
    message: 'Calendar export unavailable',
  });
});

void test('survey submission pins invitation and version and excludes hidden answers', () => {
  const form = {
    ...questionnaire,
    invitationId: id,
    campaignId: other,
    mode: 'identified' as const,
    state: 'issued' as const,
  };
  const identity = {
    invitationId: id,
    campaignId: other,
    versionId: id,
    id,
    receiptKey: other,
  };
  const draft = { format: ['online'], reason: 'hidden', available: false };
  const prepared = prepareSurveySubmission(form, identity, draft);
  assert.deepEqual(prepared.body.answers, [
    { questionId: 'format', value: ['online'] },
    { questionId: 'available', value: false },
  ]);
  assert.equal(prepared.body.receiptKey, other);
  assert.deepEqual(
    prepareSurveySubmission({ ...form, state: 'redeemed' }, identity, draft),
    prepared,
  );
  assert.throws(() =>
    prepareSurveySubmission(form, { ...identity, versionId: other }, draft),
  );
  assert.throws(() =>
    prepareSurveySubmission(form, identity, { format: ['onsite'] }),
  );
  const confidential = { ...form, mode: 'confidential' as const };
  assert.throws(() => prepareSurveySubmission(confidential, identity, draft));
  assert.equal(
    prepareSurveySubmission(
      confidential,
      { ...identity, confidentialConsentId: other },
      draft,
    ).body.confidentialConsentId,
    other,
  );
  const wrongConsent = { ...identity, confidentialConsentId: other };
  assert.throws(() => prepareSurveySubmission(form, wrongConsent, draft));
});
