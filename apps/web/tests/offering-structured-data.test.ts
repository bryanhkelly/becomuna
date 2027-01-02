import assert from 'node:assert/strict';
import test from 'node:test';
import {
  offeringStructuredData,
  structuredDataJson,
} from '../src/lib/offering-structured-data.js';

const id = '11111111-1111-4111-8111-111111111111';
const offering = {
  deploymentId: id,
  title: 'Harbor writing </script><script>alert(1)</script>',
  description: 'Weekly studio',
  startsAt: '2027-02-01T15:00:00.000Z',
  endsAt: '2027-04-01T15:00:00.000Z',
  registrationClosesAt: '2027-01-25T00:00:00.000Z',
  prices: [
    { amount: '120.500000', currency: 'USD', validTo: null },
    {
      amount: '0.000000',
      currency: 'USD',
      validTo: '2027-01-10T00:00:00.000Z',
    },
  ],
  action: { path: `/discover/${id}` },
  entry: { step: 'purchase' },
};

void test('offerings map to schema.org courses with dated instances and offers', () => {
  const data = offeringStructuredData([offering], 'https://app.example.test');
  assert.deepEqual(data, {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Course',
        '@id': `https://app.example.test/discover/${id}`,
        name: offering.title,
        url: `https://app.example.test/discover/${id}`,
        description: 'Weekly studio',
        hasCourseInstance: [
          {
            '@type': 'CourseInstance',
            startDate: offering.startsAt,
            endDate: offering.endsAt,
          },
        ],
        offers: [
          {
            '@type': 'Offer',
            price: '120.5',
            priceCurrency: 'USD',
            category: 'Paid',
            url: `https://app.example.test/discover/${id}`,
            validThrough: '2027-01-25T00:00:00.000Z',
          },
          {
            '@type': 'Offer',
            price: '0',
            priceCurrency: 'USD',
            category: 'Free',
            url: `https://app.example.test/discover/${id}`,
            validThrough: '2027-01-10T00:00:00.000Z',
          },
        ],
      },
    ],
  });
});

void test('offerings without a valid destination are left out', () => {
  assert.equal(
    offeringStructuredData(
      [{ ...offering, action: { path: 'https://evil.test/discover/' + id } }],
      'https://app.example.test',
    ),
    undefined,
  );
  assert.equal(
    offeringStructuredData(
      [
        {
          ...offering,
          action: { path: '/discover/22222222-2222-4222-8222-222222222222' },
        },
      ],
      'https://app.example.test',
    ),
    undefined,
  );
  assert.equal(
    offeringStructuredData([], 'https://app.example.test'),
    undefined,
  );
});

void test('serialized data cannot close its script element', () => {
  const data = offeringStructuredData([offering], 'https://app.example.test');
  assert.ok(data);
  const json = structuredDataJson(data);
  assert.equal(json.includes('<'), false);
  assert.deepEqual(JSON.parse(json), data);
});

void test('a program nobody can enter today is listed without a price to buy', () => {
  for (const step of ['closed', 'wait_until_open', 'wait_for_class']) {
    const data = offeringStructuredData(
      [{ ...offering, entry: { step } }],
      'https://app.example.test',
    );
    const [course] = data?.['@graph'] as Record<string, unknown>[];
    assert.equal(course?.['name'], offering.title);
    assert.equal(course?.['offers'], undefined, step);
  }
});
