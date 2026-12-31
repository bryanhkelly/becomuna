import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  badgeDocument,
  certificateMarkup,
  verificationUrl,
} from '../src/modules/files/award-document.js';
import { logoImage } from '../src/modules/files/logo-image.js';

const award = {
  issuance_id: '00000000-0000-4000-8000-000000000001',
  award_kind: 'digital_badge' as const,
  title: 'Learning <script> & achievement',
  issuer_name: 'Issuer & Co.',
  class_title: 'Synthetic workshop',
  recipient_name: 'Synthetic <Learner>',
  issued_at: new Date('2026-12-01T12:00:00Z'),
  expires_at: new Date('2027-12-01T12:00:00Z'),
  award_source: 'class_completion' as const,
  verified_minutes: null,
  skills: ['Listening', 'Care & prayer'],
  signatory_name: 'Synthetic Signer',
  signatory_title: 'Director',
};
const url = verificationUrl('https://app.example.org', 'synthetic-code');

void test('a badge escapes its labels, leaves the learner out and has a stable digest', () => {
  const result = badgeDocument(award, url);
  const markup = Buffer.from(result.bytes).toString('utf8');
  assert.equal(result.contentType, 'image/svg+xml');
  assert.ok(markup.includes('&lt;script&gt;'));
  assert.ok(markup.includes('&amp;'));
  assert.ok(!markup.includes('<script>'));
  assert.ok(!markup.includes('Synthetic &lt;Learner&gt;'));
  assert.ok(markup.includes('Valid until December 1, 2027'));
  assert.equal(
    result.sha256,
    createHash('sha256').update(result.bytes).digest('hex'),
  );
  assert.equal(badgeDocument(award, url).sha256, result.sha256);
});

void test('a long badge title breaks into lines without losing any of it', () => {
  const title = 'W'.repeat(45) + ' ' + 'word '.repeat(30).trim();
  const markup = Buffer.from(badgeDocument({ ...award, title }).bytes).toString(
    'utf8',
  );
  const shown = [...markup.matchAll(/<text[^>]*>([^<]*)<\/text>/g)]
    .map((match) => match[1])
    .join('')
    .replaceAll(' ', '');
  assert.ok(shown.includes(title.replaceAll(' ', '')));
});

void test('a certificate shows the learner, skills, signature, end and where to check it', () => {
  const markup = certificateMarkup(award, url);
  for (const expected of [
    'Certificate of completion',
    'Synthetic &lt;Learner&gt;',
    'Listening · Care &amp; prayer',
    'Synthetic Signer',
    'Director, Issuer &amp; Co.',
    'Valid until December 1, 2027',
    'href="https://app.example.org/verify/synthetic-code"',
    'app.example.org/verify/synthetic-code',
  ])
    assert.ok(markup.includes(expected), expected);
  assert.ok(!markup.includes('<script>'));
});

void test('verified activity certificates identify participation and time', () => {
  const markup = certificateMarkup({
    ...award,
    award_source: 'verified_activity_time',
    verified_minutes: '150.000000',
  });
  assert.ok(markup.includes('Certificate of participation'));
  assert.ok(markup.includes('2.5 verified hours'));
});

void test('without a public address the certificate names its record instead', () => {
  assert.equal(verificationUrl(undefined, 'synthetic-code'), null);
  assert.equal(verificationUrl('https://app.example.org', null), null);
  const markup = certificateMarkup(award, null);
  assert.ok(markup.includes(award.issuance_id));
  assert.ok(!markup.includes('/verify/'));
});

void test('a logo is placed in the page, and only a printable PNG or JPEG is one', () => {
  const png = (width: number, height: number) => {
    const data = Buffer.alloc(33);
    data.write('89504e470d0a1a0a0000000d49484452', 'hex');
    data.writeUInt32BE(width, 16);
    data.writeUInt32BE(height, 20);
    return data;
  };
  const jpeg = Buffer.from(
    'ffd8ffe000104a46494600010100000100010000ffc0000b080050012c0101',
    'hex',
  );
  assert.equal(logoImage(jpeg)?.type, 'image/jpeg');
  assert.equal(logoImage(png(4001, 10)), undefined);
  assert.equal(logoImage(png(0, 10)), undefined);
  for (const other of ['<svg/>', 'GIF89a', '', '\xff\xd8'])
    assert.equal(logoImage(Buffer.from(other, 'latin1')), undefined);
  const logo = logoImage(png(300, 80));
  assert.ok(logo);
  assert.ok(
    certificateMarkup(award, null, logo).includes(
      `src="data:image/png;base64,${png(300, 80).toString('base64')}"`,
    ),
  );
  assert.ok(!certificateMarkup(award).includes('<img'));
});

void test('an award prints the day at its school', () => {
  const late = { ...award, issued_at: new Date('2027-03-16T03:30:00.000Z') };
  assert.match(
    certificateMarkup({ ...late, time_zone: 'America/Los_Angeles' }),
    /March 15, 2027/,
  );
  // Records made before the zone was kept print as they always did.
  assert.match(certificateMarkup(late), /March 16, 2027/);
});
