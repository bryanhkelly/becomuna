import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  normalizeCampaignEmail,
  previewEmailAudience,
} from '../src/modules/communications/audience.js';

void describe('WS-07 campaign audience preview', () => {
  void it('normalizes email without constructing provider acceptance', () => {
    assert.equal(
      normalizeCampaignEmail('  PERSON@SCHOOL.EDU '),
      'person@school.edu',
    );
    assert.equal(normalizeCampaignEmail('not an address'), null);
  });

  void it('deduplicates destinations and requires consent, preference and verified sender', () => {
    const audience = previewEmailAudience(
      [
        {
          prospectId: '02',
          destination: 'PERSON@SCHOOL.EDU',
          personId: 'person-2',
          consentGranted: true,
          preference: 'opted_in',
          suppressed: false,
        },
        {
          prospectId: '01',
          destination: 'person@school.edu',
          personId: 'person-1',
          consentGranted: true,
          preference: 'opted_in',
          suppressed: false,
        },
        {
          prospectId: '03',
          destination: 'third@school.edu',
          personId: null,
          consentGranted: true,
          preference: 'opted_in',
          suppressed: false,
        },
        {
          prospectId: '04',
          destination: 'fourth@school.edu',
          personId: 'person-4',
          consentGranted: true,
          preference: 'opted_out',
          suppressed: false,
        },
      ],
      true,
      false,
    );
    assert.deepEqual(audience.eligible, [
      { prospectId: '01', normalizedDestination: 'person@school.edu' },
    ]);
    assert.deepEqual(
      audience.excluded.map((item) => item.reason),
      ['duplicate_destination', 'consent_missing', 'recipient_opted_out'],
    );
    assert.equal(audience.complete, false);
  });

  void it('rejects preview of more than 1,000 candidates instead of silently truncating', () => {
    const candidate = {
      prospectId: 'id',
      destination: 'one@school.edu',
      personId: 'person',
      consentGranted: true,
      preference: 'opted_in' as const,
      suppressed: false,
    };
    assert.throws(
      () =>
        previewEmailAudience(
          Array.from({ length: 1001 }, (_, index) => ({
            ...candidate,
            prospectId: String(index),
          })),
          true,
          true,
        ),
      RangeError,
    );
  });
});
