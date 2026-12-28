import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { createPdfDocumentRenderer } from '../../src/modules/files/pdf-renderer.js';

void test('renders a real multipage PDF', async () => {
  const renderer = createPdfDocumentRenderer();
  const result = await renderer.render(
    {
      title: 'Program completion record',
      issuer: 'Harbor Learning Center',
      accentColor: '#123456',
      sections: [
        {
          heading: 'Completion evidence',
          paragraphs: ['Learner completed the program.'],
          table: {
            headers: ['Class', 'Result'],
            rows: [['Digital skills', 'Complete']],
          },
        },
        {
          heading: 'Academic record',
          pageBreakBefore: true,
          paragraphs: ['Approved by the learning center.'],
        },
      ],
    },
    {
      headerText: 'Harbor Learning Center',
      footerText: 'Recipient copy',
      watermark: 'CONFIDENTIAL',
      format: 'Letter',
    },
  );
  assert.equal(result.contentType, 'application/pdf');
  assert.equal(result.renderer, 'chromium-pdf-v1');
  assert.equal(
    result.sha256,
    createHash('sha256').update(result.bytes).digest('hex'),
  );
  const pdf = Buffer.from(result.bytes);
  assert.equal(pdf.subarray(0, 5).toString('ascii'), '%PDF-');
  const info = execFileSync('pdfinfo', ['-'], {
    input: pdf,
    encoding: 'utf8',
  });
  assert.match(info, /^Pages:\s+2$/m);
  assert.match(info, /^Page size:\s+612 x 792 pts/m);
  const text = execFileSync('pdftotext', ['-layout', '-', '-'], {
    input: pdf,
    encoding: 'utf8',
  });
  assert.match(text, /Program completion record/);
  assert.match(text, /Digital skills/);
  assert.match(text, /Academic record/);
  assert.match(text, /Page 1 of 2/);
  assert.match(text, /Page 2 of 2/);
  assert.equal((text.match(/Recipient copy/g) ?? []).length, 2);
});

void test('invalid design fails before rendering', async () => {
  const renderer = createPdfDocumentRenderer();
  await assert.rejects(
    renderer.render(
      { title: 'Test', issuer: 'Test', accentColor: '#123456', sections: [] },
      { bodySizePt: 100 },
    ),
  );
});

void test('renders wait their turn, and a long queue is refused', async () => {
  const renderer = createPdfDocumentRenderer();
  const content = {
    title: 'Queued record',
    issuer: 'Harbor Learning Center',
    accentColor: '#123456',
    sections: [{ heading: 'Evidence', paragraphs: ['Complete.'] }],
  };
  const settled = await Promise.allSettled(
    Array.from({ length: 7 }, () => renderer.render(content)),
  );
  assert.deepEqual(
    settled.map(({ status }) => status),
    [...Array.from({ length: 5 }, () => 'fulfilled'), 'rejected', 'rejected'],
  );
  // The refusals leave the renderer usable.
  assert.equal((await renderer.render(content)).contentType, 'application/pdf');
});
